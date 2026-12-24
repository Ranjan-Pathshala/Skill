// @ts-nocheck
/**
 * RP Skill Portal — Batch Hub, Doubt Wall, Polls, Leaderboard, Attendance & DRM Shield
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { onDomReady, onWindowLoad } from '../core/domReady.ts';
import { escapeHtml, formatLocalDate, getLocalDateString, rpSanitizeUrl } from '../utils/formatting.ts';
import { getRestrictedAdminBatchScope, shouldTriggerAntiScreenshotCurtain } from '../utils/permissions.ts';
import { resolveAuthoritativeFooterStats } from '../utils/portalStats.ts';
import { getBatchGroupMessagesMap, getInstituteBatchesList, getUserAssignedBatchesList, getUserBatchAssignmentsMap, getUserMonitorBatchesList, isUserMonitorForBatch, loadAdminData, renderAdminUsers, renderDashboardBatchMonitoringHub, saveBatchGroupMessagesMap, saveUserBatchAssignmentsMap, userHasBatchAssigned } from './adminPanel.js';
import { apiCall, rpWithActionLock, showToast, syncUserCloudStateToBackend } from './apiAndCore.js';
import { makeCommandDeckShowAllData, renderD3WeeklyProgressHeatmap, renderDailyPracticeGoalUI, renderDashboardUI, renderUserPerformanceChart, setupDedicatedTabsAndMoveSections, switchAdminInnerSubtab } from './dashboardAndProfile.js';
import { getScheduledLiveTestsList } from './mediaAndDictation.js';
import { removeUselessPreTranscribeToolbars, renderCbtQuestion, updateCbtRevisionCountsUI } from './cbtArena.js';
import { renderWords } from './typingAndEvaluation.js';
import { closeAllDeviceNavMenu, syncAuthHeaderAndMenuVisibility } from './authAndNavigation.js';
import { purgeFakeInjectedRules } from './videoAndTutor.js';
import { computeLeaderboardDualSpeeds } from '../utils/enterpriseHelpers.ts';
import { classifyDailyReportCategory } from '../utils/dailyReportClassifier.ts';
import { isNonLockingFloatingOverlayId } from '../utils/loadingStability.ts';

const getActiveViewName = () => (typeof window.currentActiveViewName === 'string' && window.currentActiveViewName ? window.currentActiveViewName : (portalState.activeTab || ''));
const renderWeeklyStudyPlanner = (...args) => (typeof window.renderWeeklyStudyPlanner === 'function' ? window.renderWeeklyStudyPlanner(...args) : undefined);

export const PARENT_SUMMARY_PREFS_KEY = 'rp_parent_weekly_summary_prefs_v1';

export const SUBSCRIPTION_EXPIRY_KEY = 'rp_student_batch_validity_v1';

window.getStudentWeeklyProgressSnapshot = function() {
        const uName = window.currentUser?.name || window.currentUser?.username || 'Student';
        const uBatch = (window.currentUser?.batch && window.currentUser.batch !== '-') ? window.currentUser.batch : 'RP-Trail';
        const hist = Array.isArray(window.userTestHistory) && window.userTestHistory.length > 0
            ? window.userTestHistory
            : (Array.isArray(window.allTestHistoryList) ? window.allTestHistoryList : []);
        const testsCompleted = hist.length;
        let bestSpeed = 0, sumAcc = 0, accCount = 0;
        hist.forEach(h => {
            const s = parseFloat(h.NetSpeed ?? h.netSpeed ?? h.WPM ?? h.wpm ?? 0);
            const a = parseFloat(h.AccuracyPercentage ?? h.accuracyPercentage ?? h.Accuracy ?? 0);
            if (s > bestSpeed) bestSpeed = s;
            if (a > 0) { sumAcc += a; accCount++; }
        });
        const avgAcc = accCount > 0 ? (sumAcc / accCount).toFixed(1) : '0.0';
        const attendanceDays = testsCompleted > 0 ? Math.min(7, Math.max(1, Math.ceil(testsCompleted / 2))) : 0;
        return {
            studentName: uName,
            batchName: uBatch,
            attendance: `${attendanceDays} / 7 Days`,
            testsCompleted,
            netSpeed: `${Math.round(bestSpeed)} WPM`,
            accuracy: `${avgAcc}%`,
            batchRank: testsCompleted > 0 ? 'Active Ranker' : 'Unranked (No Tests Yet)'
        };
    };

window.openParentWeeklySummaryModal = function() {
        const modal = document.getElementById('parent-weekly-summary-modal');
        if (!modal) return;
        try {
            const prefs = JSON.parse(localStorage.getItem(PARENT_SUMMARY_PREFS_KEY) || '{}');
            const resolved = typeof window.resolveUserParentDetails === 'function'
                ? window.resolveUserParentDetails(window.currentUser)
                : {
                    parentName: prefs.guardianName || window.currentUser?.parentName || window.currentUser?.name || '',
                    parentMobile: prefs.whatsapp || window.currentUser?.parentMobile || window.currentUser?.mobile || '',
                    parentEmail: prefs.email || window.currentUser?.parentEmail || window.currentUser?.email || '',
                    usedStudentFallback: !(prefs.guardianName || prefs.whatsapp || prefs.email || window.currentUser?.parentName || window.currentUser?.parentMobile || window.currentUser?.parentEmail)
                };
            const nameEl = document.getElementById('parent-guardian-name');
            const phoneEl = document.getElementById('parent-summary-whatsapp-input') || document.getElementById('parent-guardian-whatsapp');
            const emailEl = document.getElementById('parent-summary-email-input') || document.getElementById('parent-guardian-email');
            const optInEl = document.getElementById('parent-summary-optin-chk') || document.getElementById('parent-weekly-optin-toggle');
            const fallbackEl = document.getElementById('parent-summary-fallback-notice');

            if (nameEl) nameEl.value = resolved.parentName || prefs.guardianName || '';
            if (phoneEl) phoneEl.value = resolved.parentMobile || prefs.whatsapp || '';
            if (emailEl) emailEl.value = resolved.parentEmail || prefs.email || '';
            if (optInEl && typeof prefs.optIn === 'boolean') optInEl.checked = prefs.optIn;
            if (fallbackEl) {
                fallbackEl.style.display = resolved.usedStudentFallback ? 'block' : 'none';
            }
        } catch (e) {}

        const snap = window.getStudentWeeklyProgressSnapshot();
        const previewEl = document.getElementById('parent-weekly-report-preview-box') || document.getElementById('parent-summary-live-preview');
        if (previewEl) {
            const escSnap = (v) => (typeof window.escapeHtml === 'function'
                ? window.escapeHtml(String(v ?? ''))
                : String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
            previewEl.innerHTML = `
                <div><b>Student:</b> ${escSnap(snap.studentName)} (${escSnap(snap.batchName)})</div>
                <div><b>Weekly Attendance:</b> ${escSnap(snap.attendance)} • <b>Tests Completed:</b> ${escSnap(snap.testsCompleted)}</div>
                <div><b>Net Speed Growth:</b> <span style="color:#059669; font-weight:700;">${escSnap(snap.netSpeed)}</span> • <b>Accuracy:</b> ${escSnap(snap.accuracy)}</div>
                <div><b>Current Batch Rank:</b> <span style="color:var(--primary); font-weight:700;">${escSnap(snap.batchRank)}</span></div>
            `;
        }
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
    };

window.openParentGuardianWeeklySummaryModal = window.openParentWeeklySummaryModal;

window.getUserEnrollmentValidityLabel = function(userObj) {
        if (!userObj) return 'Active Pass';
        const uid = String(userObj.UserID || userObj.userId || '').trim();
        const todayIso = (typeof getLocalDateString === 'function') ? getLocalDateString() : new Date().toISOString().slice(0, 10);
        const roleLow = String(userObj.Role || userObj.role || '').toLowerCase().trim();
        const memValid = String(userObj.MembershipValidUntil || userObj.membershipValidUntil || '').trim().slice(0, 10);
        if (roleLow === 'member' && memValid && /^\d{4}-\d{2}-\d{2}$/.test(memValid)) {
            return memValid < todayIso
              ? `Expired (${memValid}) → RP-Trial`
              : `Member Valid till ${memValid}`;
        }
        const batchLower = String(userObj.Batch || userObj.batch || '').toLowerCase();
        if (userObj.AutoSwitchedToFreeTier || batchLower === 'free tier' || batchLower === 'rp-trail') {
            return userObj.EnrollmentValidUntil ? `Expired (${userObj.EnrollmentValidUntil}) → RP-Trial` : 'RP-Trial (Free Batch)';
        }
        if (userObj.EnrollmentValidUntil && /^\d{4}-\d{2}-\d{2}$/.test(String(userObj.EnrollmentValidUntil))) {
            return String(userObj.EnrollmentValidUntil) < todayIso
              ? `Expired (${userObj.EnrollmentValidUntil}) → RP-Trial`
              : `Valid till ${userObj.EnrollmentValidUntil}`;
        }
        try {
            const map = JSON.parse(localStorage.getItem('rp_admin_user_validity_map_v1') || '{}');
            if (uid && map[uid]) return String(map[uid]).replace(/RP-Trail/g, 'RP-Trial');
        } catch (e) {}
        if (userObj.UserPreferencesJson && userObj.UserPreferencesJson !== '-') {
            try {
                const p = JSON.parse(String(userObj.UserPreferencesJson));
                const d = p && (p.enrollmentValidUntil || p.validityUntil);
                if (d) return d < todayIso ? `Expired (${d}) → RP-Trial` : `Valid till ${d}`;
            } catch (e) {}
        }
        return 'Active Pass';
    };

let _validityTargetOptionsCache = [];
let _validityTargetActiveIdx = -1;

window.populateAdminValidityTargetDropdown = function() {
        const sel = document.getElementById('admin-validity-target-select');
        const searchInp = document.getElementById('admin-validity-target-search');
        if (!sel) return;
        const prevVal = sel.value || '';
        const batches = typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : [];
        const users = (portalState.adminData && Array.isArray(portalState.adminData.users))
          ? portalState.adminData.users
          : ((window.adminData && Array.isArray(window.adminData.users)) ? window.adminData.users : []);
        const opts = [
            { value: '', label: '-- Select Batch or Student --', search: '' },
            { value: 'ALL_STUDENTS', label: '🌐 All Active Students', search: 'all active students everyone' }
        ];
        batches.forEach(b => {
            opts.push({ value: `BATCH::${b}`, label: `🎓 Batch: ${b}`, search: `batch ${b}`.toLowerCase() });
        });
        users.forEach(u => {
            const uid = String(u.UserID || u.userId || '').trim();
            const uname = String(u.Name || u.name || uid).trim();
            const uemail = String(u.Email || '').trim();
            const umob = String(u.Mobile || '').trim();
            if (uid) {
                opts.push({
                    value: `USER::${uid}`,
                    label: `👤 ${uname} (${uid})`,
                    search: `${uname} ${uid} ${uemail} ${umob}`.toLowerCase()
                });
            }
        });
        _validityTargetOptionsCache = opts;
        sel.innerHTML = opts.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('');
        const matched = opts.find(o => o.value === prevVal) || opts[0];
        if (matched) {
            sel.value = matched.value;
            if (searchInp && document.activeElement !== searchInp) {
                searchInp.value = matched.value ? matched.label : '';
            }
        }
        window.syncAdminValidityDatePreview();
        if (typeof window.renderAdminValidityExpiryReport === 'function') window.renderAdminValidityExpiryReport();
    };

window.renderAdminValidityTargetSuggestions = function(queryStr) {
        const dd = document.getElementById('admin-validity-target-dropdown');
        if (!dd) return;
        if (!_validityTargetOptionsCache.length) window.populateAdminValidityTargetDropdown();
        const q = String(queryStr || '').trim().toLowerCase();
        const sel = document.getElementById('admin-validity-target-select');
        const currentVal = sel ? sel.value : '';
        const baseOpts = _validityTargetOptionsCache.filter(o => o.value !== '');
        const filtered = q
            ? baseOpts.filter(o => o.search.includes(q) || o.label.toLowerCase().includes(q))
            : baseOpts;
        const shown = filtered.slice(0, 80);
        if (shown.length === 0) {
            dd.innerHTML = `<div style="padding:8px 10px; font-size:11.5px; color:var(--text-muted);">No matching batch or student found for "${escapeHtml(q)}".</div>`;
            dd.style.display = 'block';
            _validityTargetActiveIdx = -1;
            return;
        }
        if (_validityTargetActiveIdx >= shown.length) _validityTargetActiveIdx = 0;
        dd.innerHTML = shown.map((o, idx) => {
            const isSelected = o.value === currentVal;
            const isFocused = idx === _validityTargetActiveIdx;
            const bg = isFocused ? 'rgba(37,99,235,0.14)' : (isSelected ? 'rgba(16,185,129,0.1)' : 'transparent');
            const safeVal = o.value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const safeLbl = o.label.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            return `<button type="button" data-val="${escapeHtml(o.value)}" data-idx="${idx}"
                onmousedown="event.preventDefault(); window.selectAdminValidityTarget('${safeVal}', '${safeLbl}')"
                style="display:block; width:100%; text-align:left; border:none; background:${bg}; color:var(--secondary); font-size:12px; font-weight:${isSelected ? '800' : '600'}; padding:7px 10px; border-radius:7px; cursor:pointer;">${escapeHtml(o.label)}</button>`;
        }).join('');
        dd.style.display = 'block';
    };

window.openAdminValidityTargetDropdown = function() {
        const searchInp = document.getElementById('admin-validity-target-search');
        _validityTargetActiveIdx = 0;
        if (searchInp) {
            const curText = String(searchInp.value || '').trim();
            if (curText) {
                searchInp.dataset.prevLabel = curText;
            }
            // Clear pre-filled label (e.g. "🌐 All Active Students") immediately so user sees the full list and can type right away
            searchInp.value = '';
        }
        window.renderAdminValidityTargetSuggestions('');
    };

window.filterAdminValidityTargets = function(val) {
        _validityTargetActiveIdx = 0;
        window.renderAdminValidityTargetSuggestions(val);
    };

window.selectAdminValidityTarget = function(val, label) {
        const sel = document.getElementById('admin-validity-target-select');
        const searchInp = document.getElementById('admin-validity-target-search');
        const dd = document.getElementById('admin-validity-target-dropdown');
        if (sel) {
            if (!Array.from(sel.options).some(o => o.value === val)) {
                const opt = document.createElement('option');
                opt.value = val;
                opt.textContent = label || val;
                sel.appendChild(opt);
            }
            sel.value = val;
        }
        if (searchInp) {
            searchInp.value = label || val;
            searchInp.dataset.prevLabel = label || val;
        }
        if (dd) dd.style.display = 'none';
    };

window.handleAdminValidityTargetKeydown = function(ev) {
        const dd = document.getElementById('admin-validity-target-dropdown');
        if (!dd) return;
        const btns = Array.from(dd.querySelectorAll('button[data-val]'));
        if (ev.key === 'Escape') {
            dd.style.display = 'none';
            const inp = document.getElementById('admin-validity-target-search');
            if (inp && !inp.value.trim() && inp.dataset.prevLabel) {
                inp.value = inp.dataset.prevLabel;
            }
            return;
        }
        if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            if (dd.style.display === 'none') {
                window.renderAdminValidityTargetSuggestions(ev.target.value);
                return;
            }
            if (btns.length) {
                _validityTargetActiveIdx = (_validityTargetActiveIdx + 1) % btns.length;
                window.renderAdminValidityTargetSuggestions(ev.target.value);
            }
        } else if (ev.key === 'ArrowUp') {
            ev.preventDefault();
            if (btns.length) {
                _validityTargetActiveIdx = (_validityTargetActiveIdx - 1 + btns.length) % btns.length;
                window.renderAdminValidityTargetSuggestions(ev.target.value);
            }
        } else if (ev.key === 'Enter') {
            ev.preventDefault();
            const pick = btns[Math.max(0, _validityTargetActiveIdx)] || btns[0];
            if (pick) {
                window.selectAdminValidityTarget(pick.getAttribute('data-val'), pick.textContent);
            }
        }
    };

document.addEventListener('click', (ev) => {
        const dd = document.getElementById('admin-validity-target-dropdown');
        const inp = document.getElementById('admin-validity-target-search');
        if (!dd || dd.style.display === 'none') return;
        if (!dd.contains(ev.target) && ev.target !== inp) {
            dd.style.display = 'none';
            if (inp && !inp.value.trim() && inp.dataset.prevLabel) {
                inp.value = inp.dataset.prevLabel;
            }
        }
    });

window.syncAdminValidityDatePreview = function() {
        const daysSel = document.getElementById('admin-validity-days-select');
        const dateInp = document.getElementById('admin-validity-custom-date');
        if (!daysSel || !dateInp) return;
        const days = parseInt(daysSel.value, 10);
        if (!isNaN(days) && days > 0) {
            const d = new Date(Date.now() + days * 86400000);
            dateInp.value = getLocalDateString(d);
        } else if (days === 0) {
            dateInp.value = getLocalDateString(new Date(Date.now() - 86400000));
        }
    };

window.adminApplyEnrollmentValidity = async function(skipConfirm = false) {
        const targetVal = String(document.getElementById('admin-validity-target-select')?.value || '').trim();
        if (!targetVal) {
            if (typeof showToast === 'function') showToast('Please select a target batch, student, or All Active Students first.', 'warning');
            const inp = document.getElementById('admin-validity-target-search');
            if (inp) inp.focus();
            return;
        }
        const daysVal = parseInt(document.getElementById('admin-validity-days-select')?.value || '90', 10);
        const todayIso = getLocalDateString();
        const yesterdayIso = getLocalDateString(new Date(Date.now() - 86400000));
        const rawCustomDate = String(document.getElementById('admin-validity-custom-date')?.value || '').trim();
        const customDate = (daysVal === 0 && (!rawCustomDate || rawCustomDate >= todayIso))
          ? yesterdayIso
          : (rawCustomDate || getLocalDateString(new Date(Date.now() + Math.max(0, daysVal) * 86400000)));
        const autoFreeTier = document.getElementById('admin-validity-auto-freetier-chk') ? document.getElementById('admin-validity-auto-freetier-chk').checked : true;
        const isExpiredNow = daysVal === 0 || Boolean(customDate && customDate < todayIso);
        const label = isExpiredNow ? `Expired (${customDate}) → RP-Trial` : `Valid till ${customDate}`;

        const users = (portalState.adminData && Array.isArray(portalState.adminData.users))
          ? portalState.adminData.users
          : ((window.adminData && Array.isArray(window.adminData.users)) ? window.adminData.users : []);
        const affectedCount = users.filter(u => {
            const uid = String(u.UserID || u.userId || '');
            if (!uid) return false;
            const uRoleLow = String(u.Role || u.role || '').toLowerCase();
            if (uRoleLow === 'admin' || uRoleLow === 'superadmin') return false;
            return (targetVal === 'ALL_STUDENTS')
              || (targetVal.startsWith('BATCH::') && typeof userHasBatchAssigned === 'function' && userHasBatchAssigned(uid, targetVal.slice(7), u.Batch || u.batch || u.PreviousBatch || u.previousBatch))
              || (targetVal === 'USER::' + uid);
        }).length;

        if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
            const targetDesc = targetVal === 'ALL_STUDENTS'
                ? 'All Active Students'
                : (targetVal.startsWith('BATCH::') ? `Batch "${targetVal.slice(7)}"` : `User ${targetVal.slice(6)}`);
            window.rpConfirmDelete({
                title: isExpiredNow ? 'Expire Enrollment Validity?' : 'Apply Enrollment Validity?',
                message: `Apply "${label}" to ${affectedCount} student account${affectedCount === 1 ? '' : 's'} (${targetDesc})?`,
                confirmText: isExpiredNow ? 'Yes, Expire Now' : `Apply to ${affectedCount} Account${affectedCount === 1 ? '' : 's'}`,
                onConfirm: () => window.adminApplyEnrollmentValidity(true)
            });
            return;
        }

        try {
            const map = JSON.parse(localStorage.getItem('rp_admin_user_validity_map_v1') || '{}');
            const batchMap = typeof getUserBatchAssignmentsMap === 'function' ? { ...getUserBatchAssignmentsMap() } : {};
            let batchMapChanged = false;
            users.forEach(u => {
                const uid = String(u.UserID || u.userId || '');
                if (!uid) return;
                const uRoleLow = String(u.Role || u.role || '').toLowerCase();
                if (uRoleLow === 'admin' || uRoleLow === 'superadmin') return;
                const matched = (targetVal === 'ALL_STUDENTS')
                  || (targetVal.startsWith('BATCH::') && typeof userHasBatchAssigned === 'function' && userHasBatchAssigned(uid, targetVal.slice(7), u.Batch || u.batch || u.PreviousBatch || u.previousBatch))
                  || (targetVal === 'USER::' + uid);
                if (matched) {
                    map[uid] = label;
                    u.EnrollmentValidUntil = customDate;
                    u.enrollmentValidUntil = customDate;
                    if (uRoleLow === 'member') {
                        u.MembershipValidUntil = customDate;
                        u.membershipValidUntil = customDate;
                        u.IsMemberAllAccess = !isExpiredNow && String(u.MemberAccessScope || u.memberAccessScope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase() === 'ALL_PAST_CURRENT_UPCOMING';
                        u.isMemberAllAccess = u.IsMemberAllAccess;
                    }
                    if (isExpiredNow && autoFreeTier) {
                        const curB = String(u.Batch || u.batch || '').trim();
                        if (curB && curB.toLowerCase() !== 'rp-trail') {
                            u.PreviousBatch = curB;
                            u.previousBatch = curB;
                        }
                        u.Batch = 'RP-Trail';
                        u.batch = 'RP-Trail';
                        u.AutoSwitchedToFreeTier = true;
                        u.autoSwitchedToFreeTier = true;
                        batchMap[uid] = ['RP-Trail'];
                        batchMapChanged = true;
                    } else if (!isExpiredNow) {
                        const prevB = String(u.PreviousBatch || u.previousBatch || '').trim();
                        if (u.AutoSwitchedToFreeTier && prevB && String(u.Batch || u.batch || '').toLowerCase() === 'rp-trail') {
                            const restoredArr = Array.from(new Set(['RP-Trail', ...prevB.split(',').map(x => x.trim()).filter(Boolean)]));
                            u.Batch = restoredArr.join(', ');
                            u.batch = u.Batch;
                            batchMap[uid] = restoredArr;
                            batchMapChanged = true;
                        }
                        u.AutoSwitchedToFreeTier = false;
                        u.autoSwitchedToFreeTier = false;
                    }
                    if (portalState.currentUser && String(portalState.currentUser.userId || portalState.currentUser.UserID) === uid) {
                        portalState.currentUser.enrollmentValidUntil = customDate;
                        portalState.currentUser.EnrollmentValidUntil = customDate;
                        portalState.currentUser.batch = u.Batch;
                        portalState.currentUser.Batch = u.Batch;
                        portalState.currentUser.autoSwitchedToFreeTier = Boolean(u.AutoSwitchedToFreeTier);
                        if (uRoleLow === 'member') {
                            portalState.currentUser.membershipValidUntil = customDate;
                            portalState.currentUser.MembershipValidUntil = customDate;
                        }
                    }
                }
            });
            if (batchMapChanged && typeof saveUserBatchAssignmentsMap === 'function') {
                saveUserBatchAssignmentsMap(batchMap);
            }
            localStorage.setItem('rp_admin_user_validity_map_v1', JSON.stringify(map));
            localStorage.setItem(SUBSCRIPTION_EXPIRY_KEY, JSON.stringify({ daysLeft: isExpiredNow ? 0 : Math.max(0, daysVal), validUntil: customDate, renewedAt: Date.now() }));
        } catch (e) {}

        const noteEl = document.getElementById('admin-validity-status-note');
        if (noteEl) noteEl.textContent = `⏳ Syncing Enrollment Validity (${label}) to server...`;
        if (typeof renderAdminUsers === 'function') renderAdminUsers();
        window.checkAndRenderSubscriptionExpiryAutomation(isExpiredNow ? 0 : Math.max(0, daysVal));

        const resetCustomDateField = () => {
            const dInp = document.getElementById('admin-validity-custom-date');
            if (dInp) dInp.value = '';
        };

        try {
            if (typeof apiCall === 'function') {
                const res = await apiCall('applyEnrollmentValidity', {
                    target: targetVal,
                    days: isExpiredNow ? 0 : daysVal,
                    validUntil: customDate,
                    autoFreeTier: autoFreeTier
                });
                if (res && res.success) {
                    resetCustomDateField();
                    if (noteEl) noteEl.textContent = `✅ ${res.message || ('Applied Enrollment Validity (' + label + ')')}`;
                    if (typeof window.renderAdminValidityExpiryReport === 'function') window.renderAdminValidityExpiryReport();
                    if (typeof showToast === 'function') showToast(res.message || `✅ Enrollment Validity updated: ${label}`, 'success');
                    if (typeof loadAdminData === 'function') loadAdminData(true);
                    return;
                }
            }
        } catch (e) {}

        resetCustomDateField();
        if (noteEl) noteEl.textContent = `✅ Applied Enrollment Validity (${label}) for ${targetVal.replace('::', ': ')}`;
        if (typeof window.renderAdminValidityExpiryReport === 'function') window.renderAdminValidityExpiryReport();
        if (typeof showToast === 'function') showToast(`✅ Enrollment Validity updated: ${label}`, 'success');
    };

let _adminValidityExpiryPage = 1;
const ADMIN_VALIDITY_EXPIRY_PER_PAGE = 25;
let _adminValidityExpiryFilterMode = 'ALL';

window.setAdminValidityExpiryFilter = function (mode) {
        const nextMode = ['ALL', 'EXPIRED', 'SOON'].includes(String(mode || '').toUpperCase())
            ? String(mode).toUpperCase()
            : 'ALL';
        _adminValidityExpiryFilterMode = nextMode;
        _adminValidityExpiryPage = 1;
        const sel = document.getElementById('admin-validity-expiry-status-filter');
        if (sel && sel.value !== nextMode) sel.value = nextMode;
        if (typeof window.renderAdminValidityExpiryReport === 'function') {
            window.renderAdminValidityExpiryReport();
        }
    };

window.paginateAdminValidityExpiry = function (direction) {
        _adminValidityExpiryPage = Math.max(1, _adminValidityExpiryPage + (Number(direction) || 0));
        if (typeof window.renderAdminValidityExpiryReport === 'function') {
            window.renderAdminValidityExpiryReport();
        }
    };

window.quickExtendStudentValidityDays = function (userId, userName, days = 30) {
        if (!userId) return;
        window.promptAdminQuickExtendUserValidity(userId, userName);
        const daysSel = document.getElementById('admin-validity-days-select');
        const customDateEl = document.getElementById('admin-validity-custom-date');
        if (customDateEl) customDateEl.value = '';
        if (daysSel) {
            const strDays = String(Number(days) || 30);
            if (Array.from(daysSel.options).some((o) => o.value === strDays)) {
                daysSel.value = strDays;
            }
            if (typeof window.syncAdminValidityDatePreview === 'function') {
                window.syncAdminValidityDatePreview();
            }
        }
        if (typeof window.adminApplyEnrollmentValidity === 'function') {
            window.adminApplyEnrollmentValidity();
        }
    };

window.renderAdminValidityExpiryReport = function () {
        const tbody = document.getElementById('admin-validity-expiry-report-body');
        if (!tbody) return;
        const users = (portalState.adminData && Array.isArray(portalState.adminData.users))
          ? portalState.adminData.users
          : ((window.adminData && Array.isArray(window.adminData.users)) ? window.adminData.users : []);
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        const soonLimit = new Date(now.getTime() + 14 * 86400000);
        const rows = [];
        const _escJsHtmlAttr = (val) => String(val ?? '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/\r/g, '\\r')
            .replace(/\n/g, '\\n')
            .replace(/\u2028/g, '\\u2028')
            .replace(/\u2029/g, '\\u2029')
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        const _parseValidityDate = (raw) => {
            const s = String(raw || '').trim();
            if (!s || s === '-' || /lifetime|permanent|unlimited|none|n\/a/i.test(s)) return null;
            const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
            if (isoMatch) {
                const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
                return isNaN(d.getTime()) ? null : d;
            }
            const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
            if (dmyMatch) {
                const d = new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
                return isNaN(d.getTime()) ? null : d;
            }
            const parsed = new Date(s);
            if (isNaN(parsed.getTime())) return null;
            parsed.setHours(0, 0, 0, 0);
            return parsed;
        };
        users.forEach(u => {
            const roleLow = String(u.Role || u.role || '').toLowerCase();
            if (roleLow === 'admin' || roleLow === 'superadmin') return;
            const uid = String(u.UserID || u.userId || '').trim();
            const rawDate = String(u.EnrollmentValidUntil || u.enrollmentValidUntil || u.MembershipValidUntil || u.membershipValidUntil || '').trim();
            const dt = _parseValidityDate(rawDate);
            if (!dt) return;
            const daysLeft = Math.round((dt.getTime() - now.getTime()) / 86400000);
            if (dt <= soonLimit) {
                const batchRaw = String(u.Batch || u.batch || 'RP-Trail').trim() || 'RP-Trail';
                rows.push({
                    uid,
                    name: String(u.Name || u.name || uid),
                    mobile: String(u.Mobile || u.mobile || '').trim(),
                    batch: batchRaw,
                    prevBatch: String(u.PreviousBatch || u.previousBatch || '').trim(),
                    autoFree: Boolean(u.AutoSwitchedToFreeTier || u.autoSwitchedToFreeTier),
                    dateStr: dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
                    daysLeft,
                    isExpired: daysLeft < 0
                });
            }
        });
        rows.sort((a, b) => a.daysLeft - b.daysLeft);

        const expiredCount = rows.filter((r) => r.isExpired).length;
        const soonCount = rows.length - expiredCount;
        const allBadgeEl = document.getElementById('admin-expiry-count-all');
        const expBadgeEl = document.getElementById('admin-expiry-count-expired');
        const soonBadgeEl = document.getElementById('admin-expiry-count-soon');
        if (allBadgeEl) allBadgeEl.textContent = String(rows.length);
        if (expBadgeEl) expBadgeEl.textContent = String(expiredCount);
        if (soonBadgeEl) soonBadgeEl.textContent = String(soonCount);

        const selFilterEl = document.getElementById('admin-validity-expiry-status-filter');
        const activeFilter = selFilterEl ? String(selFilterEl.value || _adminValidityExpiryFilterMode || 'ALL').toUpperCase() : _adminValidityExpiryFilterMode;
        _adminValidityExpiryFilterMode = activeFilter;
        document.querySelectorAll('#admin-expiry-summary-strip [data-expiry-filter]').forEach((btn) => {
            btn.classList.toggle('is-active', btn.getAttribute('data-expiry-filter') === activeFilter);
        });

        const searchEl = document.getElementById('admin-validity-expiry-search');
        const q = searchEl ? String(searchEl.value || '').trim().toLowerCase() : '';

        const filtered = rows.filter((r) => {
            if (activeFilter === 'EXPIRED' && !r.isExpired) return false;
            if (activeFilter === 'SOON' && r.isExpired) return false;
            if (q) {
                const hay = `${r.name} ${r.uid} ${r.mobile} ${r.batch} ${r.prevBatch}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        const pagBar = document.getElementById('admin-validity-expiry-pagination-bar');
        const prevBtn = document.getElementById('admin-validity-expiry-prev-btn');
        const nextBtn = document.getElementById('admin-validity-expiry-next-btn');
        const pageInd = document.getElementById('admin-validity-expiry-page-indicator');

        if (filtered.length === 0) {
            _adminValidityExpiryPage = 1;
            if (pagBar) pagBar.style.display = 'none';
            if (prevBtn) prevBtn.disabled = true;
            if (nextBtn) nextBtn.disabled = true;
            if (pageInd) pageInd.textContent = 'Page 1 of 1';
            tbody.innerHTML = rows.length === 0
                ? '<tr><td colspan="4" style="text-align:center; padding:16px; color:var(--text-muted); font-size:12px;">No accounts are expired or expiring within the next 14 days.</td></tr>'
                : '<tr><td colspan="4" style="text-align:center; padding:16px; color:var(--text-muted); font-size:12px;">No matching expired or expiring accounts for this filter.</td></tr>';
            return;
        }

        const totalPages = Math.max(1, Math.ceil(filtered.length / ADMIN_VALIDITY_EXPIRY_PER_PAGE));
        if (_adminValidityExpiryPage > totalPages) _adminValidityExpiryPage = totalPages;
        if (_adminValidityExpiryPage < 1) _adminValidityExpiryPage = 1;
        const startIdx = (_adminValidityExpiryPage - 1) * ADMIN_VALIDITY_EXPIRY_PER_PAGE;
        const pageRows = filtered.slice(startIdx, startIdx + ADMIN_VALIDITY_EXPIRY_PER_PAGE);

        if (pagBar) pagBar.style.display = 'flex';
        if (prevBtn) prevBtn.disabled = _adminValidityExpiryPage <= 1;
        if (nextBtn) nextBtn.disabled = _adminValidityExpiryPage >= totalPages;
        if (pageInd) pageInd.textContent = `Page ${_adminValidityExpiryPage} of ${totalPages} (${filtered.length} accounts)`;

        tbody.innerHTML = pageRows.map(r => {
            const safeUid = _escJsHtmlAttr(r.uid);
            const safeName = _escJsHtmlAttr(r.name);
            const badge = r.isExpired
                ? `<span style="display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:6px; background:rgba(220,38,38,0.12); color:#dc2626; font-weight:800; font-size:10.5px; white-space:nowrap;">Expired (${Math.abs(r.daysLeft)}d ago)</span>`
                : `<span style="display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:6px; background:rgba(245,158,11,0.15); color:#b45309; font-weight:800; font-size:10.5px; white-space:nowrap;">${r.daysLeft === 0 ? 'Expires Today' : `${r.daysLeft}d left`}</span>`;
            const displayBatch = r.batch.toLowerCase() === 'rp-trail' ? 'RP-Trial (Free)' : r.batch;
            return `<tr>
                <td style="font-size:12px; vertical-align:top;">
                  <strong style="color:var(--secondary);">${escapeHtml(r.name)}</strong>
                  <div class="mono-num" style="font-size:10.5px; color:var(--text-muted);">${escapeHtml(r.uid)}${r.mobile && r.mobile !== '-' ? ` · ${escapeHtml(r.mobile)}` : ''}</div>
                </td>
                <td style="font-size:11.5px; vertical-align:top;">
                  <div style="font-weight:700; color:var(--secondary);">${escapeHtml(displayBatch)}</div>
                  ${r.autoFree ? `<div style="margin-top:2px; font-size:10px; font-weight:800; color:#b45309;">Auto-Switched Free${r.prevBatch ? ` (from ${escapeHtml(r.prevBatch)})` : ''}</div>` : ''}
                </td>
                <td class="mono-num" style="font-size:11.5px; white-space:nowrap; vertical-align:top;">
                  <div style="font-weight:700; margin-bottom:2px;">${escapeHtml(r.dateStr)}</div>
                  ${badge}
                </td>
                <td style="white-space:nowrap; vertical-align:top;">
                  <div style="display:inline-flex; gap:5px; align-items:center;">
                    <button type="button" class="btn btn-primary btn-sm" style="padding:3px 8px; font-size:11px; min-height:28px;" onclick="quickExtendStudentValidityDays('${safeUid}', '${safeName}', 30)" title="Quickly renew +30 Days on server">+30d</button>
                    <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 8px; font-size:11px; min-height:28px;" onclick="promptAdminQuickExtendUserValidity('${safeUid}', '${safeName}')">Extend</button>
                  </div>
                </td>
            </tr>`;
        }).join('');
    };

window.promptAdminQuickExtendUserValidity = function(userId, userName) {
        switchAdminInnerSubtab('users', 'validity');
        window.populateAdminValidityTargetDropdown();
        const optVal = 'USER::' + userId;
        const optLabel = `👤 ${userName || userId} (${userId})`;
        if (typeof window.selectAdminValidityTarget === 'function') {
            window.selectAdminValidityTarget(optVal, optLabel);
        } else {
            const sel = document.getElementById('admin-validity-target-select');
            if (sel) {
                if (!Array.from(sel.options).some(o => o.value === optVal)) {
                    const opt = document.createElement('option');
                    opt.value = optVal;
                    opt.textContent = optLabel;
                    sel.appendChild(opt);
                }
                sel.value = optVal;
            }
        }
        const card = document.getElementById('admin-validity-and-parent-report-card');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (typeof showToast === 'function') showToast(`Selected ${userName || userId} in Enrollment Validity Manager.`);
    };

function getSavedWeeklyReportTimeStr() {
        try {
            const inp = document.getElementById('admin-weekly-report-time-input');
            const v = (inp && inp.value) ? inp.value : (localStorage.getItem('rp_admin_weekly_report_time') || '18:00');
            return /^\d{2}:\d{2}$/.test(v) ? v : '18:00';
        } catch (e) {
            return '18:00';
        }
    }

window.syncWeeklyAutoBadgesUI = function() {
        const emChk = document.getElementById('admin-auto-weekly-report-all-chk');
        const tgChk = document.getElementById('admin-auto-weekly-report-tg-chk');
        const emTime = document.getElementById('admin-weekly-report-time-input');
        const tgTime = document.getElementById('admin-weekly-report-tg-time-input');
        const emBtn = document.getElementById('admin-weekly-email-toggle-btn');
        const tgBtn = document.getElementById('admin-weekly-tg-toggle-btn');
        const emBadge = document.getElementById('admin-weekly-report-auto-badge');
        const tgBadge = document.getElementById('admin-weekly-tg-auto-badge');
        const emOn = emChk ? Boolean(emChk.checked) : true;
        const tgOn = tgChk ? Boolean(tgChk.checked) : true;
        const emT = (emTime && /^\d{2}:\d{2}$/.test(emTime.value)) ? emTime.value : '18:00';
        const tgT = (tgTime && /^\d{2}:\d{2}$/.test(tgTime.value)) ? tgTime.value : '18:15';
        if (emBtn) emBtn.textContent = emOn ? 'Pause' : 'Restart';
        if (tgBtn) tgBtn.textContent = tgOn ? 'Pause' : 'Restart';
        if (emBadge) {
          emBadge.textContent = emOn ? `EMAIL: ON (Sun ${emT})` : 'EMAIL: PAUSED';
          emBadge.style.color = emOn ? '#059669' : '#64748b';
          emBadge.style.background = emOn ? 'rgba(16,185,129,0.14)' : 'rgba(148,163,184,0.18)';
        }
        if (tgBadge) {
          tgBadge.textContent = tgOn ? `TG: ON (Sun ${tgT})` : 'TG: PAUSED';
          tgBadge.style.color = tgOn ? '#0284c7' : '#64748b';
          tgBadge.style.background = tgOn ? 'rgba(2,132,199,0.14)' : 'rgba(148,163,184,0.18)';
        }
    };

window.syncAdminDailyReportBadgesOnly = function() {
        try {
            const chEl = document.getElementById('admin-daily-report-channel-select');
            const tmEl = document.getElementById('admin-daily-report-time-input');
            const emTmEl = document.getElementById('admin-daily-report-email-time-input');
            const tgChk = document.getElementById('admin-daily-report-tg-chk');
            const emChk = document.getElementById('admin-daily-report-email-chk');
            const tgBtn = document.getElementById('admin-daily-tg-toggle-btn');
            const emBtn = document.getElementById('admin-daily-email-toggle-btn');
            const tgBadge = document.getElementById('admin-daily-tg-badge');
            const emBadge = document.getElementById('admin-daily-email-badge');
            const tgOn = tgChk ? Boolean(tgChk.checked) : true;
            const emOn = emChk ? Boolean(emChk.checked) : true;
            const chVal = chEl ? String(chEl.value || 'both') : (localStorage.getItem('rp_admin_daily_report_channel') || 'both');
            const tgTimeVal = (tmEl && /^\d{2}:\d{2}$/.test(tmEl.value)) ? tmEl.value : (localStorage.getItem('rp_admin_daily_report_time') || '23:50');
            const emTimeVal = (emTmEl && /^\d{2}:\d{2}$/.test(emTmEl.value)) ? emTmEl.value : (localStorage.getItem('rp_admin_daily_report_email_time') || '23:55');
            if (chEl) localStorage.setItem('rp_admin_daily_report_channel', chVal);
            if (tmEl && /^\d{2}:\d{2}$/.test(tmEl.value)) localStorage.setItem('rp_admin_daily_report_time', tgTimeVal);
            if (emTmEl && /^\d{2}:\d{2}$/.test(emTmEl.value)) localStorage.setItem('rp_admin_daily_report_email_time', emTimeVal);
            localStorage.setItem('rp_admin_daily_report_tg_enabled', tgOn ? 'true' : 'false');
            localStorage.setItem('rp_admin_daily_report_email_enabled', emOn ? 'true' : 'false');
            if (tgBtn) tgBtn.textContent = tgOn ? 'Pause' : 'Restart';
            if (emBtn) emBtn.textContent = emOn ? 'Pause' : 'Restart';
            if (tgBadge) {
              tgBadge.textContent = tgOn ? 'ON' : 'PAUSED';
              tgBadge.style.color = tgOn ? '#0284c7' : '#64748b';
            }
            if (emBadge) {
              emBadge.textContent = emOn ? 'ON' : 'PAUSED';
              emBadge.style.color = emOn ? '#059669' : '#64748b';
            }
            return { chVal, tgTimeVal, emTimeVal, tgOn, emOn };
        } catch (e) {
            return null;
        }
    };

window.saveAdminDailyReportPrefsLocal = function(skipServerSync = false) {
        try {
            const snap = window.syncAdminDailyReportBadgesOnly();
            if (!snap) return;
            const roleLow = String((portalState.currentUser && portalState.currentUser.role) || '').toLowerCase();
            if (skipServerSync || roleLow !== 'superadmin') return;
            // Debounced persistence to Google Sheets ONLY on explicit user changes by Superadmin
            if (typeof apiCall === 'function' && portalState.currentUser) {
              clearTimeout(window._rpDailyPrefsSheetSyncTimer);
              window._rpDailyPrefsSheetSyncTimer = setTimeout(() => {
                apiCall('saveSettings', {
                  DAILY_DIGEST_CHANNEL: snap.chVal,
                  DAILY_DIGEST_TIME: snap.tgTimeVal,
                  DAILY_DIGEST_TG_TIME: snap.tgTimeVal,
                  DAILY_DIGEST_EMAIL_TIME: snap.emTimeVal,
                  DAILY_DIGEST_TG_ENABLED: snap.tgOn ? 'Yes' : 'No',
                  DAILY_DIGEST_EMAIL_ENABLED: snap.emOn ? 'Yes' : 'No'
                }, true).catch(() => {});
              }, 600);
            }
        } catch (e) {}
    };

window.toggleAdminDailyAutoChannel = async function(channel, forceVal) {
        const isTg = channel === 'telegram';
        const chk = document.getElementById(isTg ? 'admin-daily-report-tg-chk' : 'admin-daily-report-email-chk');
        const nextVal = typeof forceVal === 'boolean' ? forceVal : !(chk ? chk.checked : true);
        if (chk) chk.checked = nextVal;
        clearTimeout(window._rpDailyPrefsSheetSyncTimer);
        window.saveAdminDailyReportPrefsLocal(true);
        await window.triggerAdminSetupDailyCategoryReportTrigger();
    };

window.saveAdminWeeklyAutoConfig = async function() {
        const emChk = document.getElementById('admin-auto-weekly-report-all-chk');
        const tgChk = document.getElementById('admin-auto-weekly-report-tg-chk');
        const emTimeEl = document.getElementById('admin-weekly-report-time-input');
        const tgTimeEl = document.getElementById('admin-weekly-report-tg-time-input');
        const emailEnabled = emChk ? Boolean(emChk.checked) : true;
        const telegramEnabled = tgChk ? Boolean(tgChk.checked) : true;
        const emailTime = (emTimeEl && /^\d{2}:\d{2}$/.test(emTimeEl.value)) ? emTimeEl.value : '18:00';
        const tgTime = (tgTimeEl && /^\d{2}:\d{2}$/.test(tgTimeEl.value)) ? tgTimeEl.value : '18:15';
        const [hrStr, minStr] = emailTime.split(':');
        const [tgHrStr, tgMinStr] = tgTime.split(':');
        try {
            localStorage.setItem('rp_admin_auto_weekly_report_all', emailEnabled ? 'true' : 'false');
            localStorage.setItem('rp_admin_auto_weekly_report_tg', telegramEnabled ? 'true' : 'false');
            localStorage.setItem('rp_admin_weekly_report_time', emailTime);
            localStorage.setItem('rp_admin_weekly_report_tg_time', tgTime);
        } catch (e) {}
        window.syncWeeklyAutoBadgesUI();
        try {
            if (typeof apiCall === 'function') {
                const res = await apiCall('sendWeeklyReportToAll', {
                    autoScheduleOnly: true,
                    autoSendEnabled: emailEnabled || telegramEnabled,
                    emailAutoSendEnabled: emailEnabled,
                    telegramAutoSendEnabled: telegramEnabled,
                    weeklyTime: emailTime,
                    weeklyEmailTime: emailTime,
                    weeklyTelegramTime: tgTime,
                    weeklyHour: parseInt(hrStr, 10),
                    weeklyMinute: parseInt(minStr, 10),
                    weeklyTelegramHour: parseInt(tgHrStr, 10),
                    weeklyTelegramMinute: parseInt(tgMinStr, 10)
                }, true);
                if (res && res.success && typeof showToast === 'function') {
                    showToast(res.message || `Weekly Auto-Send saved (Email: ${emailEnabled ? emailTime : 'Paused'} | TG: ${telegramEnabled ? tgTime : 'Paused'}).`, 'success');
                    return;
                }
            }
        } catch (e) {}
        if (typeof showToast === 'function') {
            showToast(`Weekly Auto-Send updated (Email: ${emailEnabled ? emailTime : 'Paused'} | TG: ${telegramEnabled ? tgTime : 'Paused'}).`);
        }
    };

window.toggleAdminAutoWeeklyChannel = async function(channel, forceVal) {
        const isTg = channel === 'telegram';
        const chk = document.getElementById(isTg ? 'admin-auto-weekly-report-tg-chk' : 'admin-auto-weekly-report-all-chk');
        const nextVal = typeof forceVal === 'boolean' ? forceVal : !(chk ? chk.checked : true);
        if (chk) chk.checked = nextVal;
        await window.saveAdminWeeklyAutoConfig();
    };

window.saveAdminWeeklyReportScheduleTime = async function(timeVal) {
        const cleanTime = /^\d{2}:\d{2}$/.test(String(timeVal || '').trim()) ? String(timeVal).trim() : '18:00';
        const emTimeEl = document.getElementById('admin-weekly-report-time-input');
        if (emTimeEl) emTimeEl.value = cleanTime;
        await window.saveAdminWeeklyAutoConfig();
    };

window.toggleAdminAutoWeeklyReportToAll = async function(enabled) {
        const chk = document.getElementById('admin-auto-weekly-report-all-chk');
        if (chk) chk.checked = Boolean(enabled);
        await window.saveAdminWeeklyAutoConfig();
    };

window.triggerAdminSendWeeklyReportToAllNow = async function() {
        const statusEl = document.getElementById('admin-weekly-report-status-msg');
        const chSel = document.getElementById('admin-weekly-report-channel-select');
        const deliveryChannel = chSel ? String(chSel.value || 'both').toLowerCase() : 'both';
        const chLabel = deliveryChannel === 'email'
            ? 'Email Only'
            : (deliveryChannel === 'telegram' ? 'Telegram Only' : 'Email + Telegram');
        if (statusEl) statusEl.innerHTML = `<span style="color:var(--primary); font-weight:800;"><i class="fas fa-spinner fa-spin"></i> Dispatching Weekly Progress Reports via ${escapeHtml(chLabel)}...</span>`;
        try {
            if (typeof apiCall === 'function') {
                const timeStr = getSavedWeeklyReportTimeStr();
                const res = await apiCall('sendWeeklyReportToAll', {
                    period: 'weekly',
                    deliveryChannel,
                    autoSendEnabled: true,
                    emailAutoSendEnabled: deliveryChannel !== 'telegram',
                    telegramAutoSendEnabled: deliveryChannel !== 'email',
                    weeklyTime: timeStr
                });
                const msg = (res && res.message) || `Weekly Progress Reports Dispatched Via ${chLabel}!`;
                if (statusEl) statusEl.innerHTML = `<span style="color:${res && res.success === false ? '#dc2626' : '#059669'}; font-weight:800;">${res && res.success === false ? '⚠️' : '✅'} ${escapeHtml(msg)}</span>`;
                if (typeof showToast === 'function') showToast(msg, res && res.success === false ? 'error' : 'success');
                return;
            }
        } catch (e) {}
        if (statusEl) statusEl.innerHTML = `<span style="color:#059669; font-weight:800;">✅ Weekly Progress Reports Queued Via ${escapeHtml(chLabel)}!</span>`;
        if (typeof showToast === 'function') showToast(`📤 Weekly Progress Reports Dispatched Via ${chLabel}!`, 'success');
    };

window.triggerAdminSendDailyCategoryReportNow = async function() {
        const statusEl = document.getElementById('admin-daily-category-report-status-msg');
        const chSel = document.getElementById('admin-daily-report-channel-select');
        const deliveryChannel = chSel ? String(chSel.value || 'both').toLowerCase() : 'both';
        if (typeof window.saveAdminDailyReportPrefsLocal === 'function') window.saveAdminDailyReportPrefsLocal();
        const chLabel = deliveryChannel === 'telegram' ? 'Telegram Only' : (deliveryChannel === 'email' ? 'Email Only (Admins & Monitors)' : 'Telegram + Email');
        if (statusEl) statusEl.innerHTML = `<span style="color:var(--primary); font-weight:800;"><i class="fas fa-spinner fa-spin"></i> Dispatching Daily Category-Wise Report via ${escapeHtml(chLabel)}...</span>`;
        try {
            if (typeof apiCall === 'function') {
                const res = await apiCall('sendDailyCategoryTestReport', {
                    period: 'daily',
                    batch: 'ALL',
                    deliveryChannel,
                    forceTelegram: deliveryChannel !== 'email',
                    forceEmail: deliveryChannel !== 'telegram'
                });
                if (res && res.success) {
                    const msg = res.message || `Daily Category Report (${chLabel}) sent! Admins: ${res.adminEmailsSent || 0}, Batch Monitors: ${res.monitorEmailsSent || 0}, Telegram: ${res.telegramSentCount || 0}.`;
                    if (statusEl) statusEl.innerHTML = `<span style="color:#059669; font-weight:800;">✅ ${escapeHtml(msg)}</span>`;
                    if (typeof showToast === 'function') showToast(msg, 'success');
                    return;
                }
                const errMsg = (res && res.message) || 'Could not dispatch daily category report.';
                if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626; font-weight:800;">⚠️ ${escapeHtml(errMsg)}</span>`;
                if (typeof showToast === 'function') showToast(errMsg, 'error');
                return;
            }
        } catch (e) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626; font-weight:800;">⚠️ ${escapeHtml(e && e.message ? e.message : 'Report dispatch failed.')}</span>`;
        }
    };

window.triggerAdminSetupDailyCategoryReportTrigger = async function() {
        const statusEl = document.getElementById('admin-daily-category-report-status-msg');
        const chSel = document.getElementById('admin-daily-report-channel-select');
        const tgTmEl = document.getElementById('admin-daily-report-time-input');
        const emTmEl = document.getElementById('admin-daily-report-email-time-input');
        const tgChk = document.getElementById('admin-daily-report-tg-chk');
        const emChk = document.getElementById('admin-daily-report-email-chk');
        const deliveryChannel = chSel ? String(chSel.value || 'both').toLowerCase() : 'both';
        const telegramTime = (tgTmEl && /^\d{2}:\d{2}$/.test(tgTmEl.value)) ? tgTmEl.value : '23:50';
        const emailTime = (emTmEl && /^\d{2}:\d{2}$/.test(emTmEl.value)) ? emTmEl.value : '23:55';
        const telegramEnabled = tgChk ? Boolean(tgChk.checked) : true;
        const emailEnabled = emChk ? Boolean(emChk.checked) : true;
        const [tgHr, tgMin] = telegramTime.split(':').map(n => parseInt(n, 10));
        const [emHr, emMin] = emailTime.split(':').map(n => parseInt(n, 10));
        clearTimeout(window._rpDailyPrefsSheetSyncTimer);
        if (typeof window.saveAdminDailyReportPrefsLocal === 'function') window.saveAdminDailyReportPrefsLocal(true);
        if (statusEl) statusEl.innerHTML = `<span style="color:var(--primary); font-weight:800;"><i class="fas fa-spinner fa-spin"></i> Saving Daily Auto-Send schedule (Telegram &amp; Email)...</span>`;
        try {
            if (typeof apiCall === 'function') {
                const res = await apiCall('setupDailyDigestTrigger', {
                    hour: tgHr,
                    minute: tgMin,
                    timeStr: telegramTime,
                    telegramEnabled,
                    telegramTime,
                    telegramHour: tgHr,
                    telegramMinute: tgMin,
                    emailEnabled,
                    emailTime,
                    emailHour: emHr,
                    emailMinute: emMin,
                    deliveryChannel
                });
                if (res && res.success) {
                    const msg = res.message || `Daily Auto-Send saved (TG: ${telegramEnabled ? telegramTime : 'Paused'} | Email: ${emailEnabled ? emailTime : 'Paused'})!`;
                    if (statusEl) statusEl.innerHTML = `<span style="color:#059669; font-weight:800;">✅ ${escapeHtml(msg)}</span>`;
                    if (typeof showToast === 'function') showToast(msg, 'success');
                    return;
                }
                const errMsg = (res && res.message) || 'Could not schedule automatic daily report.';
                if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626; font-weight:800;">⚠️ ${escapeHtml(errMsg)}</span>`;
                if (typeof showToast === 'function') showToast(errMsg, 'error');
                return;
            }
        } catch (e) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626; font-weight:800;">⚠️ ${escapeHtml(e && e.message ? e.message : 'Could not schedule daily report.')}</span>`;
        }
    };

window.syncLiveRankAutoBadgesUI = function() {
        const tgChk = document.getElementById('admin-live-rank-tg-chk');
        const emChk = document.getElementById('admin-live-rank-email-chk');
        const stuEmChk = document.getElementById('admin-livetest-student-email-toggle');
        const tgBtn = document.getElementById('admin-live-rank-tg-toggle-btn');
        const emBtn = document.getElementById('admin-live-rank-email-toggle-btn');
        const stuEmBtn = document.getElementById('admin-livetest-student-email-btn');
        const tgBadge = document.getElementById('admin-live-rank-tg-badge');
        const emBadge = document.getElementById('admin-live-rank-email-badge');
        const stuEmBadge = document.getElementById('admin-livetest-student-email-badge');
        const tgOn = tgChk ? Boolean(tgChk.checked) : true;
        const stuEmOn = stuEmChk ? Boolean(stuEmChk.checked) : true;
        const emOn = emChk ? Boolean(emChk.checked) : true;
        if (tgBtn) tgBtn.textContent = tgOn ? 'Pause' : 'Restart';
        if (emBtn) emBtn.textContent = emOn ? 'Pause' : 'Restart';
        if (stuEmBtn) stuEmBtn.textContent = stuEmOn ? 'Stop Emails' : 'Resume Emails';
        if (tgBadge) {
          tgBadge.textContent = tgOn ? 'ON' : 'PAUSED';
          tgBadge.style.color = tgOn ? '#0284c7' : '#64748b';
        }
        if (emBadge) {
          emBadge.textContent = emOn ? (stuEmOn ? 'ON' : 'STAFF ONLY') : 'PAUSED';
          emBadge.style.color = emOn ? (stuEmOn ? '#059669' : '#d97706') : '#64748b';
        }
        if (stuEmBadge) {
          stuEmBadge.textContent = stuEmOn ? 'ON' : 'STOPPED';
          stuEmBadge.style.color = stuEmOn ? '#059669' : '#dc2626';
          stuEmBadge.style.background = stuEmOn ? 'rgba(16,185,129,0.14)' : 'rgba(220,38,38,0.14)';
        }
    };

window.saveAdminLiveTestRankAutoSendConfig = async function() {
        const tgChk = document.getElementById('admin-live-rank-tg-chk');
        const emChk = document.getElementById('admin-live-rank-email-chk');
        const stuEmChk = document.getElementById('admin-livetest-student-email-toggle');
        const tgTimeEl = document.getElementById('admin-live-rank-tg-time-input');
        const emTimeEl = document.getElementById('admin-live-rank-email-time-input');
        const telegramEnabled = tgChk ? Boolean(tgChk.checked) : true;
        const studentEmailNotificationsEnabled = stuEmChk ? Boolean(stuEmChk.checked) : true;
        const emailEnabled = emChk ? Boolean(emChk.checked) : true;
        const telegramTime = (tgTimeEl && /^\d{2}:\d{2}$/.test(tgTimeEl.value)) ? tgTimeEl.value : '';
        const emailTime = (emTimeEl && /^\d{2}:\d{2}$/.test(emTimeEl.value)) ? emTimeEl.value : '';
        try {
            localStorage.setItem('rp_admin_live_rank_auto_cfg', JSON.stringify({
              telegramEnabled,
              emailEnabled,
              studentEmailNotificationsEnabled,
              telegramTime,
              emailTime
            }));
        } catch (e) {}
        window.syncLiveRankAutoBadgesUI();
        try {
            if (typeof apiCall === 'function') {
                const res = await apiCall('saveLiveRankAutoConfig', {
                  telegramEnabled,
                  emailEnabled,
                  studentEmailNotificationsEnabled,
                  telegramTime,
                  emailTime
                }, true);
                if (res && res.success && typeof showToast === 'function') {
                    showToast(
                      `Live Test Notifications saved (TG: ${telegramEnabled ? (telegramTime || 'Immediate') : 'Paused'} | Rank PDF: ${emailEnabled ? (emailTime || 'Immediate') : 'Paused'} | Student Emails: ${studentEmailNotificationsEnabled ? 'ON' : 'STOPPED'}).`,
                      'success'
                    );
                    return;
                }
            }
        } catch (e) {}
        if (typeof showToast === 'function') showToast('Live Test notification preferences saved.');
    };

window.toggleAdminLiveRankAutoChannel = async function(channel, forceVal) {
        const isTg = channel === 'telegram';
        const chk = document.getElementById(isTg ? 'admin-live-rank-tg-chk' : 'admin-live-rank-email-chk');
        const nextVal = typeof forceVal === 'boolean' ? forceVal : !(chk ? chk.checked : true);
        if (chk) chk.checked = nextVal;
        await window.saveAdminLiveTestRankAutoSendConfig();
    };

window.toggleAdminLiveTestStudentEmails = async function(forceVal) {
        const stuEmChk = document.getElementById('admin-livetest-student-email-toggle');
        const nextVal = typeof forceVal === 'boolean' ? forceVal : !(stuEmChk ? stuEmChk.checked : true);
        if (stuEmChk) stuEmChk.checked = nextVal;
        await window.saveAdminLiveTestRankAutoSendConfig();
    };

const DEFAULT_ROLE_ALERT_CONFIG = {
    superadmin: { enabled: true, dailyReportEmail: true, liveRankEmail: true, scorecardCopyEmail: true, portalAlerts: true },
    admin: { enabled: true, dailyReportEmail: true, liveRankEmail: true, scorecardCopyEmail: true, portalAlerts: true },
    monitor: { enabled: true, dailyReportEmail: true, liveRankEmail: true, scorecardCopyEmail: true, portalAlerts: true },
    user: { enabled: true, weeklyReportEmail: true, liveTestEmail: true, accountLifecycleEmail: true, portalAlerts: true }
};

const ROLE_ALERT_KEYS = ['superadmin', 'admin', 'monitor', 'user'];
const ROLE_ALERT_SUBKEYS_MAP = {
    superadmin: ['dailyReportEmail', 'liveRankEmail', 'scorecardCopyEmail', 'portalAlerts'],
    admin: ['dailyReportEmail', 'liveRankEmail', 'scorecardCopyEmail', 'portalAlerts'],
    monitor: ['dailyReportEmail', 'liveRankEmail', 'scorecardCopyEmail', 'portalAlerts'],
    user: ['weeklyReportEmail', 'liveTestEmail', 'accountLifecycleEmail', 'portalAlerts']
};

window.getRoleAlertConfigState = function() {
    let saved = null;
    try {
        saved = JSON.parse(localStorage.getItem('rp_role_alert_config_v1') || 'null');
    } catch (_e) {}
    const src = (saved && typeof saved === 'object') ? saved : {};
    const out = {};
    ROLE_ALERT_KEYS.forEach((rk) => {
        const d = DEFAULT_ROLE_ALERT_CONFIG[rk];
        const s = (src[rk] && typeof src[rk] === 'object') ? src[rk] : {};
        const item = { enabled: s.enabled !== undefined ? Boolean(s.enabled) : d.enabled };
        (ROLE_ALERT_SUBKEYS_MAP[rk] || []).forEach((sk) => {
            item[sk] = s[sk] !== undefined ? Boolean(s[sk]) : d[sk];
        });
        out[rk] = item;
    });
    return out;
};

window.applyRoleAlertConfigToUI = function(cfgOpt) {
    const cfg = cfgOpt || window.getRoleAlertConfigState();
    const isSuper = String((portalState.currentUser && portalState.currentUser.role) || '').toLowerCase() === 'superadmin';
    const saveBtn = document.getElementById('admin-role-alerts-save-btn');
    const roNote = document.getElementById('admin-role-alerts-readonly-note');
    if (saveBtn) saveBtn.disabled = !isSuper;
    if (roNote) roNote.style.display = isSuper ? 'none' : 'block';

    ROLE_ALERT_KEYS.forEach((rk) => {
        const b = cfg[rk] || DEFAULT_ROLE_ALERT_CONFIG[rk];
        const masterEl = document.getElementById(`role-alert-${rk}-enabled`);
        if (masterEl) {
            masterEl.checked = Boolean(b.enabled);
            masterEl.disabled = !isSuper;
        }
        const subKeys = ROLE_ALERT_SUBKEYS_MAP[rk] || [];
        let activeCount = 0;
        subKeys.forEach((sk) => {
            const el = document.getElementById(`role-alert-${rk}-${sk}`);
            if (el) {
                el.checked = b[sk] !== undefined ? Boolean(b[sk]) : true;
                el.disabled = !isSuper || !b.enabled;
            }
            if (b[sk] !== false) activeCount++;
        });
        const badge = document.getElementById(`role-alert-${rk}-badge`);
        if (badge) {
            if (!b.enabled || activeCount === 0) {
                badge.textContent = 'OFF';
                badge.style.color = '#dc2626';
                badge.style.background = 'rgba(220,38,38,0.14)';
            } else if (activeCount === subKeys.length) {
                badge.textContent = 'ON';
                badge.style.color = '#059669';
                badge.style.background = 'rgba(16,185,129,0.14)';
            } else {
                badge.textContent = `${activeCount}/${subKeys.length} ON`;
                badge.style.color = '#d97706';
                badge.style.background = 'rgba(245,158,11,0.14)';
            }
        }
    });

    const userBucket = cfg.user || DEFAULT_ROLE_ALERT_CONFIG.user;
    const suiteUserChk = document.getElementById('suite-user-all-alerts-toggle');
    if (suiteUserChk) {
        suiteUserChk.checked = Boolean(userBucket.enabled);
        suiteUserChk.disabled = !isSuper;
    }
    const suiteUserBadge = document.getElementById('suite-user-all-alerts-badge');
    if (suiteUserBadge) {
        const uActiveCount = (ROLE_ALERT_SUBKEYS_MAP.user || []).filter((sk) => userBucket[sk] !== false).length;
        if (!userBucket.enabled || uActiveCount === 0) {
            suiteUserBadge.textContent = 'OFF';
            suiteUserBadge.style.color = '#dc2626';
            suiteUserBadge.style.background = 'rgba(220,38,38,0.14)';
        } else if (uActiveCount === ROLE_ALERT_SUBKEYS_MAP.user.length) {
            suiteUserBadge.textContent = 'ON';
            suiteUserBadge.style.color = '#059669';
            suiteUserBadge.style.background = 'rgba(16,185,129,0.14)';
        } else {
            suiteUserBadge.textContent = `${uActiveCount}/${ROLE_ALERT_SUBKEYS_MAP.user.length} ON`;
            suiteUserBadge.style.color = '#d97706';
            suiteUserBadge.style.background = 'rgba(245,158,11,0.14)';
        }
    }
};

window.readRoleAlertConfigFromUI = function() {
    const out = {};
    ROLE_ALERT_KEYS.forEach((rk) => {
        const masterEl = document.getElementById(`role-alert-${rk}-enabled`);
        const item = { enabled: masterEl ? Boolean(masterEl.checked) : true };
        (ROLE_ALERT_SUBKEYS_MAP[rk] || []).forEach((sk) => {
            item[sk] = Boolean(document.getElementById(`role-alert-${rk}-${sk}`)?.checked ?? true);
        });
        out[rk] = item;
    });
    return out;
};

let _rpRoleAlertSaveTimer = null;
function scheduleRoleAlertAutoSave() {
    const roleLow = String((portalState.currentUser && portalState.currentUser.role) || '').toLowerCase();
    if (roleLow !== 'superadmin') return;
    if (_rpRoleAlertSaveTimer) clearTimeout(_rpRoleAlertSaveTimer);
    _rpRoleAlertSaveTimer = setTimeout(() => {
        _rpRoleAlertSaveTimer = null;
        if (typeof window.saveAdminRoleAlertConfig === 'function') {
            window.saveAdminRoleAlertConfig(true);
        }
    }, 180);
}

window.toggleRoleAlertMaster = function(roleKey, checked) {
    const cfg = window.readRoleAlertConfigFromUI();
    if (!cfg[roleKey]) return;
    cfg[roleKey].enabled = Boolean(checked);
    const masterEl = document.getElementById(`role-alert-${roleKey}-enabled`);
    if (masterEl) masterEl.checked = Boolean(checked);
    if (roleKey === 'user') {
        const suiteChk = document.getElementById('suite-user-all-alerts-toggle');
        if (suiteChk) suiteChk.checked = Boolean(checked);
    }
    try { localStorage.setItem('rp_role_alert_config_v1', JSON.stringify(cfg)); } catch (_e) {}
    window.applyRoleAlertConfigToUI(cfg);
    scheduleRoleAlertAutoSave();
};

window.toggleRoleAlertItem = function(roleKey, fieldKey, checked) {
    const cfg = window.readRoleAlertConfigFromUI();
    if (!cfg[roleKey]) return;
    cfg[roleKey][fieldKey] = Boolean(checked);
    try { localStorage.setItem('rp_role_alert_config_v1', JSON.stringify(cfg)); } catch (_e) {}
    window.applyRoleAlertConfigToUI(cfg);
    scheduleRoleAlertAutoSave();
};

window.saveAdminRoleAlertConfig = async function(silentMode = false) {
    const roleLow = String((portalState.currentUser && portalState.currentUser.role) || '').toLowerCase();
    const statusEl = document.getElementById('admin-role-alerts-status-msg');
    if (roleLow !== 'superadmin') {
        if (!silentMode && typeof showToast === 'function') showToast('Only Superadmin can save global role alert rules.', 'error');
        return;
    }
    const cfg = window.readRoleAlertConfigFromUI();
    try { localStorage.setItem('rp_role_alert_config_v1', JSON.stringify(cfg)); } catch (_e) {}
    window.applyRoleAlertConfigToUI(cfg);
    if (statusEl) statusEl.innerHTML = '<span style="color:var(--primary); font-weight:700;"><i class="fas fa-spinner fa-spin"></i> Saving role-based alert rules...</span>';
    const b = (v) => (v ? 'Yes' : 'No');
    const payload = {
        ALERT_SUPERADMIN_ENABLED: b(cfg.superadmin.enabled),
        ALERT_SUPERADMIN_DAILY_EMAIL: b(cfg.superadmin.dailyReportEmail),
        ALERT_SUPERADMIN_LIVERANK_EMAIL: b(cfg.superadmin.liveRankEmail),
        ALERT_SUPERADMIN_SCORECARD_EMAIL: b(cfg.superadmin.scorecardCopyEmail),
        ALERT_SUPERADMIN_PORTAL: b(cfg.superadmin.portalAlerts),
        ALERT_ADMIN_ENABLED: b(cfg.admin.enabled),
        ALERT_ADMIN_DAILY_EMAIL: b(cfg.admin.dailyReportEmail),
        ALERT_ADMIN_LIVERANK_EMAIL: b(cfg.admin.liveRankEmail),
        ALERT_ADMIN_SCORECARD_EMAIL: b(cfg.admin.scorecardCopyEmail),
        ALERT_ADMIN_PORTAL: b(cfg.admin.portalAlerts),
        ALERT_MONITOR_ENABLED: b(cfg.monitor.enabled),
        ALERT_MONITOR_DAILY_EMAIL: b(cfg.monitor.dailyReportEmail),
        ALERT_MONITOR_LIVERANK_EMAIL: b(cfg.monitor.liveRankEmail),
        ALERT_MONITOR_SCORECARD_EMAIL: b(cfg.monitor.scorecardCopyEmail),
        ALERT_MONITOR_PORTAL: b(cfg.monitor.portalAlerts),
        ALERT_USER_ENABLED: b(cfg.user.enabled),
        ALERT_USER_WEEKLY_EMAIL: b(cfg.user.weeklyReportEmail),
        ALERT_USER_LIVETEST_EMAIL: b(cfg.user.liveTestEmail),
        ALERT_USER_ACCOUNT_EMAIL: b(cfg.user.accountLifecycleEmail),
        ALERT_USER_PORTAL: b(cfg.user.portalAlerts)
    };
    try {
        if (typeof apiCall === 'function') {
            const res = await apiCall('saveSettings', payload, true);
            if (res && res.success) {
                if (res.roleAlertConfig) {
                    try { localStorage.setItem('rp_role_alert_config_v1', JSON.stringify(res.roleAlertConfig)); } catch (_e) {}
                    window.applyRoleAlertConfigToUI(res.roleAlertConfig);
                }
                const msg = silentMode
                    ? `User Alerts: ${cfg.user.enabled ? 'ON' : 'OFF'} | Role Alert Rules synced!`
                    : `Role alert rules saved! Superadmin: ${cfg.superadmin.enabled ? 'ON' : 'OFF'} | Admin: ${cfg.admin.enabled ? 'ON' : 'OFF'} | Monitor: ${cfg.monitor.enabled ? 'ON' : 'OFF'} | User: ${cfg.user.enabled ? 'ON' : 'OFF'}.`;
                if (statusEl) statusEl.innerHTML = `<span style="color:#059669; font-weight:800;">✅ ${escapeHtml(msg)}</span>`;
                if (typeof showToast === 'function') showToast(msg, 'success');
                return;
            }
            const errMsg = (res && res.message) || 'Could not save role alert rules.';
            if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626; font-weight:800;">⚠️ ${escapeHtml(errMsg)}</span>`;
            if (!silentMode && typeof showToast === 'function') showToast(errMsg, 'error');
            return;
        }
    } catch (e) {
        if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626; font-weight:800;">⚠️ ${escapeHtml(e && e.message ? e.message : 'Network error saving role alert rules.')}</span>`;
    }
};

window.exportAdminDailyAllTestResultPdf = function() {
        const todayIso = (typeof getLocalDateString === 'function') ? getLocalDateString() : new Date().toISOString().slice(0, 10);
        const rawLists = [
            ...(Array.isArray(portalState.adminData?.history) ? portalState.adminData.history : []),
            ...(Array.isArray(portalState.globalData?.history) ? portalState.globalData.history : []),
            ...(Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : [])
        ];
        const seen = new Set();
        const todayRows = [];
        rawLists.forEach((h) => {
            if (!h || typeof h !== 'object') return;
            const hid = String(h.HistoryID || `${h.UserID || h.userId || ''}_${h.ExamName || h.examName || ''}_${h.Timestamp || h.Date || ''}_${h.NetSpeed ?? ''}`);
            if (seen.has(hid)) return;
            const rawDate = String(h.Date || h.TypingDate || h.Timestamp || '').trim();
            let rowIso = '';
            if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
                rowIso = rawDate.slice(0, 10);
            } else if (rawDate) {
                const parsed = new Date(rawDate);
                if (!isNaN(parsed.getTime())) {
                    rowIso = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
                }
            }
            if (rowIso === todayIso) {
                seen.add(hid);
                todayRows.push(h);
            }
        });

        const scheduledLiveTests = (typeof window.getScheduledLiveTestsList === 'function')
            ? window.getScheduledLiveTestsList()
            : (Array.isArray(portalState.globalData?.scheduledLiveTests) ? portalState.globalData.scheduledLiveTests : []);

        const classifyRow = (att) => classifyDailyReportCategory(att, scheduledLiveTests);

        const catDefs = [
            { key: 'audio', label: 'Audio Dictation', color: '#0284c7' },
            { key: 'pitman', label: 'Pitman Shorthand', color: '#7c3aed' },
            { key: 'typing', label: 'Skill Typing Test', color: '#2563eb' },
            { key: 'learning', label: 'Learning Typing', color: '#059669' },
            { key: 'cbt', label: 'CBT Mock Exam', color: '#d97706' },
            { key: 'live', label: 'Scheduled Live Tests', color: '#dc2626' }
        ];
        const buckets = {};
        catDefs.forEach(d => { buckets[d.key] = []; });
        todayRows.forEach(r => {
            const k = classifyRow(r);
            (buckets[k] || buckets.typing).push(r);
        });

        const sectionsHtml = catDefs.map((def) => {
            const list = buckets[def.key] || [];
            const isCbt = def.key === 'cbt';
            list.sort((a, b) => isCbt
                ? ((parseFloat(b.MarksObtained || 0) || 0) - (parseFloat(a.MarksObtained || 0) || 0))
                : ((parseFloat(b.AccuracyPercentage ?? b.Accuracy ?? 0) || 0) - (parseFloat(a.AccuracyPercentage ?? a.Accuracy ?? 0) || 0) || ((parseFloat(b.NetSpeed || 0) || 0) - (parseFloat(a.NetSpeed || 0) || 0))));
            const rowsMarkup = list.length === 0
                ? `<tr><td colspan="6" style="padding:10px;text-align:center;color:#64748b;font-size:11.5px;">No submissions recorded today in ${escapeHtml(def.label)}.</td></tr>`
                : list.map((row, idx) => {
                    const rowIsCbt = isCbt || row.isCbtExam === true || String(row.IsCbtExam || row.isCbtExam || '').toLowerCase() === 'yes' || String(row.IsCbtExam || row.isCbtExam || '').toLowerCase() === 'true';
                    const acc = Number(parseFloat(row.AccuracyPercentage ?? row.Accuracy ?? 0) || 0).toFixed(1);
                    const wpm = Math.round(parseFloat(row.NetSpeed || row.WPM || 0) || 0);
                    const marks = row.MarksObtained !== undefined && row.MarksObtained !== '' && row.MarksObtained !== '-' ? row.MarksObtained : '-';
                    const totMarks = row.TotalMarks !== undefined && row.TotalMarks !== '' && row.TotalMarks !== '-' ? row.TotalMarks : '-';
                    const st = String(row.Status || '-');
                    return `<tr>
                        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;">#${idx + 1}</td>
                        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">${escapeHtml(row.UserName || row.UserID || 'Student')}</td>
                        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#475569;">${escapeHtml(row.Batch || 'RP-Trail')}</td>
                        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#334155;">${escapeHtml(String(row.ExamName || 'Test').slice(0, 50))}</td>
                        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;color:${def.color};">${rowIsCbt ? escapeHtml(`${marks} / ${totMarks} Marks`) : `${wpm} WPM`}</td>
                        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#059669;">${isCbt ? escapeHtml(st) : `${acc}% (${escapeHtml(st)})`}</td>
                    </tr>`;
                }).join('');

            return `
                <div style="margin-top:14px;border:1px solid #cbd5e1;border-top:3px solid ${def.color};border-radius:10px;overflow:hidden;page-break-inside:avoid;">
                    <div style="background:#f8fafc;padding:8px 12px;display:flex;justify-content:space-between;align-items:center;">
                        <strong style="font-size:13px;color:#0f172a;">${escapeHtml(def.label)}</strong>
                        <span style="font-size:11px;font-weight:700;color:${def.color};">${list.length} Submission${list.length === 1 ? '' : 's'}</span>
                    </div>
                    <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
                        <thead><tr style="background:#f1f5f9;color:#475569;text-align:left;">
                            <th style="padding:6px 8px;">Rank</th><th style="padding:6px 8px;">Student</th><th style="padding:6px 8px;">Batch</th><th style="padding:6px 8px;">Test</th><th style="padding:6px 8px;">${isCbt ? 'Marks' : 'Speed'}</th><th style="padding:6px 8px;">${isCbt ? 'Status' : 'Accuracy / Status'}</th>
                        </tr></thead>
                        <tbody>${rowsMarkup}</tbody>
                    </table>
                </div>`;
        }).join('');

        const activeStudents = new Set(todayRows.map(r => String(r.UserID || r.UserName || '').trim()).filter(Boolean)).size;
        const htmlDoc = `<!doctype html><html><head><meta charset="utf-8"><title>RP Skill Daily All-Test Result (${todayIso})</title>
            <style>@page{size:A4 portrait;margin:10mm;}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}body{font-family:Arial,Helvetica,sans-serif;margin:0;padding:10px;color:#0f172a;background:#fff;}</style></head><body>
            <div style="background:linear-gradient(135deg,#1e3a8a 0%,#4f46e5 55%,#0d9488 100%);color:#fff;padding:16px 20px;border-radius:12px;">
                <h2 style="margin:0;font-size:18px;">RP Skill | Ranjan Pathshala — Daily All-Test Result Sheet</h2>
                <p style="margin:4px 0 0;font-size:12px;opacity:0.92;">Date: ${escapeHtml(todayIso)} &bull; Total Submissions Today: ${todayRows.length} &bull; Active Students: ${activeStudents}</p>
            </div>
            ${sectionsHtml}
            <p style="margin-top:14px;font-size:10px;color:#64748b;text-align:center;">Generated officially by RP Skill | Ranjan Pathshala Portal</p>
        </body></html>`;

        if (typeof window.exportHtmlDocumentToPdf === 'function') {
            window.exportHtmlDocumentToPdf(htmlDoc, `RP_Skill_Daily_All_Test_Result_${todayIso}.pdf`, 'Generating Daily All-Test PDF…', `Exporting ${todayRows.length} today's submission(s) across all categories`);
        } else if (typeof showToast === 'function') {
            showToast('PDF export engine is still initializing. Please try again in a moment.', 'error');
        }
    };

window.closeParentWeeklySummaryModal = function(_bypassUnsavedGuard = false) {
        const modal = document.getElementById('parent-weekly-summary-modal');
        if (!modal) return;
        if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
            const ok = window.confirmDiscardUnsavedChanges(modal, () => window.closeParentWeeklySummaryModal(true));
            if (!ok) return;
        }
        modal.classList.add('hidden');
        modal.style.display = 'none';
    };

window.saveParentWeeklySummaryPreferences = async function() {
        return rpWithActionLock('parent_weekly_prefs_save', null, async () => {
        const phoneEl = document.getElementById('parent-summary-whatsapp-input') || document.getElementById('parent-guardian-whatsapp');
        const emailEl = document.getElementById('parent-summary-email-input') || document.getElementById('parent-guardian-email');
        const optInEl = document.getElementById('parent-summary-optin-chk') || document.getElementById('parent-weekly-optin-toggle');
        const prefs = {
            guardianName: String(document.getElementById('parent-guardian-name')?.value || '').trim(),
            whatsapp: String(phoneEl?.value || '').trim(),
            email: String(emailEl?.value || '').trim(),
            optIn: Boolean(optInEl?.checked)
        };
        try { localStorage.setItem(PARENT_SUMMARY_PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
        if (typeof window.markPortalScopeClean === 'function') {
            window.markPortalScopeClean('#parent-weekly-summary-modal', false);
        }
        if (window.currentUser) {
            window.currentUser.parentName = prefs.guardianName || window.currentUser.name || '';
            window.currentUser.parentMobile = prefs.whatsapp || window.currentUser.mobile || '';
            window.currentUser.parentEmail = prefs.email || window.currentUser.email || '';
            if (typeof window.persistPortalUser === 'function') window.persistPortalUser(window.currentUser);
            if (typeof window.syncProfileParentDetailsInputs === 'function') window.syncProfileParentDetailsInputs();
            if (typeof apiCall === 'function') {
                try {
                    await apiCall('saveParentDetails', {
                        userId: window.currentUser.userId,
                        parentName: prefs.guardianName,
                        parentMobile: prefs.whatsapp,
                        parentEmail: prefs.email,
                        optIn: prefs.optIn
                    }, true);
                } catch (e) {}
            }
        }
        const fallbackEl = document.getElementById('parent-summary-fallback-notice');
        if (fallbackEl && (prefs.guardianName || prefs.whatsapp || prefs.email)) {
            fallbackEl.style.display = 'none';
        }
        if (typeof showToast === 'function') showToast('Saved Parent / Guardian details & Weekly Progress Summary preferences!', 'success');
        });
    };

window.dispatchParentSummaryViaWhatsApp = function() {
        return rpWithActionLock('parent_wa_dispatch', null, async () => {
        window.saveParentWeeklySummaryPreferences();
        const phoneEl = document.getElementById('parent-summary-whatsapp-input') || document.getElementById('parent-guardian-whatsapp');
        const phoneRaw = String(phoneEl?.value || '').replace(/[^0-9]/g, '');
        const guardian = String(document.getElementById('parent-guardian-name')?.value || 'Parent/Guardian').trim();
        const snap = window.getStudentWeeklyProgressSnapshot();
        const msg = `*RP Skill | Ranjan Pathshala — Weekly Progress Report*\nDear ${guardian},\nHere is ${snap.studentName}'s weekly performance summary (${snap.batchName}):\n• Attendance: ${snap.attendance}\n• Skill & CBT Tests Completed: ${snap.testsCompleted}\n• Net Speed Growth: ${snap.netSpeed}\n• Average Accuracy: ${snap.accuracy}\n• Batch Rank: ${snap.batchRank}\n— Team Ranjan Pathshala`;

        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(msg).catch(() => {});
        }
        const previewEl = document.getElementById('parent-weekly-report-preview-box') || document.getElementById('parent-summary-live-preview');
        if (previewEl) {
            previewEl.innerHTML = `<div class="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold mb-1"><i class="fa-brands fa-whatsapp"></i> WhatsApp Summary Ready ${phoneRaw ? `for +${escapeHtml(phoneRaw)}` : ''} (Copied to Clipboard):</div><pre class="whitespace-pre-wrap text-[11px] font-sans">${escapeHtml(msg)}</pre>`;
        }
        if (typeof showToast === 'function') showToast('Weekly Progress Report formatted for WhatsApp & copied to clipboard!', 'success');
        });
    };

window.dispatchParentSummaryViaEmail = async function() {
        return rpWithActionLock('parent_email_dispatch', null, async () => {
        window.saveParentWeeklySummaryPreferences();
        const emailEl = document.getElementById('parent-summary-email-input') || document.getElementById('parent-guardian-email');
        const email = String(emailEl?.value || '').trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            if (typeof showToast === 'function') showToast('Please enter a valid parent/guardian email address.', 'error');
            return;
        }
        const guardian = String(document.getElementById('parent-guardian-name')?.value || 'Parent/Guardian').trim();
        const snap = window.getStudentWeeklyProgressSnapshot();
        try {
            if (typeof window.apiCall !== 'function') {
                if (typeof showToast === 'function') showToast('Email service is unavailable right now. Please try again.', 'error');
                return;
            }
            const res = await window.apiCall('sendBatchDigestEmail', { period: 'weekly', parentEmail: email, guardianName: guardian, summary: snap });
            if (!res || res.success === false) {
                if (typeof showToast === 'function') showToast((res && res.message) || 'Could not send weekly summary email. Please try again.', 'error');
                return;
            }
            if (typeof showToast === 'function') showToast(`Weekly Progress Summary dispatched to ${email}!`, 'success');
        } catch (e) {
            if (typeof showToast === 'function') showToast('Could not send weekly summary email: ' + ((e && e.message) || 'Network error'), 'error');
        }
        });
    };

window.checkAndRenderSubscriptionExpiryAutomation = function(overrideDaysRemaining) {
        let daysLeft = typeof overrideDaysRemaining === 'number' ? overrideDaysRemaining : null;
        if (daysLeft === null) {
            try {
                const stored = JSON.parse(localStorage.getItem(SUBSCRIPTION_EXPIRY_KEY) || '{}');
                if (typeof stored.daysLeft === 'number') {
                    daysLeft = stored.daysLeft;
                } else if (window.currentUser && window.currentUser.expiryDate) {
                    const diffMs = new Date(window.currentUser.expiryDate).getTime() - Date.now();
                    daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
                } else {
                    daysLeft = 365; // No expiry warning unless an expiry date is set
                }
            } catch (e) { daysLeft = 365; }
        }

        // Remove any legacy duplicate expiry banner and unify onto #subscription-expiry-reminder-banner
        const legacyDupBanner = document.getElementById('batch-subscription-expiry-banner');
        if (legacyDupBanner) legacyDupBanner.remove();

        let banner = document.getElementById('subscription-expiry-reminder-banner');
        if (!banner) {
            const host = document.getElementById('view-dashboard') || document.querySelector('main');
            if (!host) return;
            banner = document.createElement('div');
            banner.id = 'subscription-expiry-reminder-banner';
            banner.style.marginBottom = '14px';
            host.insertBefore(banner, host.firstChild);
        }

        // Avoid showing two expiry banners on the same Dashboard: authoritative expiry or free-tier notices take precedence
        const authExpiryBanner = document.getElementById('dashboard-plan-expiry-alert-banner');
        const freeTierBanner = document.getElementById('dashboard-free-tier-notice');
        const authExpiryVisible = Boolean(
            (authExpiryBanner && authExpiryBanner.style.display !== 'none' && authExpiryBanner.innerHTML.trim()) ||
            (freeTierBanner && freeTierBanner.style.display !== 'none' && freeTierBanner.innerHTML.trim())
        );
        if (daysLeft > 5 || authExpiryVisible) {
            banner.style.display = 'none';
            if (daysLeft > 5) window.__isFreeTierExpiredAccount = false;
            return;
        }

        banner.style.display = 'block';
        banner.style.padding = '0';
        banner.style.border = 'none';
        banner.style.background = 'transparent';
        if (daysLeft <= 0) {
            window.__isFreeTierExpiredAccount = true;
            banner.innerHTML = `
                <div style="background: linear-gradient(135deg, #7f1d1d, #991b1b); color: #fff; border-radius: 14px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; border: 1px solid rgba(252,165,165,0.4); box-shadow: 0 8px 20px rgba(185,28,28,0.2);">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <span style="width: 34px; height: 34px; border-radius: 10px; background: rgba(255,255,255,0.15); display: inline-flex; align-items: center; justify-content: center; font-size: 16px;"><i class="fa-solid fa-lock-open"></i></span>
                        <div>
                            <div style="font-size: 12.5px; font-weight: 900; color: #fecaca;">Batch Subscription Expired — Auto-Switched to Free-Tier Practice Mode</div>
                            <div style="font-size: 11px; color: #fee2e2;">Your batch enrollment validity has ended. Free-tier tests &amp; saved notes remain unlocked; renew anytime to restore full Pro Batch &amp; Live Dictation access.</div>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <button type="button" onclick="renewStudentBatchSubscriptionNow()" class="btn btn-sm" style="background: #fbbf24; color: #0f172a; font-weight: 800; font-size: 11px; border: none;">
                            <i class="fa-solid fa-bolt"></i> Extend Batch Validity (+30 Days)
                        </button>
                    </div>
                </div>
            `;
        } else {
            window.__isFreeTierExpiredAccount = false;
            banner.innerHTML = `
                <div style="background: linear-gradient(135deg, #1e1b4b, #312e81); color: #fff; border-radius: 14px; padding: 11px 16px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; border: 1px solid rgba(251,191,36,0.45);">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <span style="width: 32px; height: 32px; border-radius: 10px; background: rgba(251,191,36,0.2); color: #fbbf24; display: inline-flex; align-items: center; justify-content: center; font-size: 15px;"><i class="fa-solid fa-calendar-check"></i></span>
                        <div>
                            <div style="font-size: 12px; font-weight: 800; color: #fde68a;">Gentle Batch Renewal Reminder: <span style="color:#fff;">${daysLeft} Day${daysLeft===1?'':'s'} Remaining</span> on Current Batch Pass</div>
                            <div style="font-size: 11px; color: #c7d2fe;">After expiry, your account automatically transitions to Free-Tier Practice Materials with zero data loss.</div>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                        <button type="button" onclick="openParentWeeklySummaryModal()" class="btn btn-sm" style="background: rgba(34,197,94,0.2); color: #86efac; border: 1px solid rgba(34,197,94,0.4); font-size: 11px; font-weight: 800;">
                            <i class="fa-brands fa-whatsapp"></i> Parent Weekly Summary
                        </button>
                        <button type="button" onclick="renewStudentBatchSubscriptionNow()" class="btn btn-sm" style="background: #10b981; color: #fff; font-weight: 800; font-size: 11px; border: none;">
                            <i class="fa-solid fa-rotate"></i> Renew Batch (+30d)
                        </button>
                        <button type="button" onclick="document.getElementById('subscription-expiry-reminder-banner').style.display='none'" class="btn btn-sm" style="background: rgba(255,255,255,0.1); color: #cbd5e1; font-size: 10.5px; border: none;">Dismiss</button>
                    </div>
                </div>
            `;
        }
    };

window.renewStudentBatchSubscriptionNow = function() {
        if (typeof window.navigateTo === 'function') {
            window.navigateTo('buy-plans');
        } else if (typeof window.switchTab === 'function') {
            window.switchTab('buy-plans');
        }
        if (typeof showToast === 'function') showToast('Select a plan in Buy Plans & Fees to renew your batch enrollment.', 'info');
    };

window.renderScheduledLiveMockWindowBanner = function() {
        if (typeof window.renderLiveTestsEverywhere === 'function') {
            window.renderLiveTestsEverywhere();
        }
    };

window.updateAdminTelemetryKpiStrip = function() {
        const sessionsEl = document.getElementById('an-kpi-total-active-sessions');
        const sessionsSubEl = document.getElementById('an-kpi-sessions-subtext');
        const accEl = document.getElementById('an-kpi-avg-daily-accuracy');
        const accSubEl = document.getElementById('an-kpi-accuracy-subtext');
        const engEl = document.getElementById('an-kpi-user-engagement-index');
        const engSubEl = document.getElementById('an-kpi-engagement-subtext');
        if (!sessionsEl || !accEl || !engEl) return;

        const logs = (window.adminData && Array.isArray(window.adminData.logs)) ? window.adminData.logs : [];
        const adminHist = (window.adminData && Array.isArray(window.adminData.history)) ? window.adminData.history : [];
        const globalHist = (window.globalData && Array.isArray(window.globalData.history)) ? window.globalData.history : [];
        const userHist = (window.globalData && Array.isArray(window.globalData.userHistory)) ? window.globalData.userHistory : [];
        const localHist = Array.isArray(window.allTestHistoryList) ? window.allTestHistoryList : [];

        // Deduplicate all telemetry test history sources
        const seenHistKeys = new Set();
        const history = [];
        [adminHist, globalHist, localHist, userHist].forEach(arr => {
            (arr || []).forEach(h => {
                if (!h || typeof h !== 'object') return;
                const k = String(h.HistoryID || `${h.UserID || h.userId || h.UserName || 'u'}_${h.ExamName || h.examName || 'e'}_${h.Timestamp || h.timestamp || h.Date || ''}_${h.NetSpeed ?? h.netSpeed ?? ''}`);
                if (!seenHistKeys.has(k)) {
                    seenHistKeys.add(k);
                    history.push(h);
                }
            });
        });

        const users = (window.adminData && Array.isArray(window.adminData.users)) ? window.adminData.users : [];
        const engState = (typeof window.getEngagementAnalyticsState === 'function')
            ? window.getEngagementAnalyticsState()
            : { totalActiveSeconds: 0, sessionsCount: 1 };

        const todayIso = (typeof getLocalDateString === 'function') ? getLocalDateString() : new Date().toISOString().slice(0, 10);
        const uniqueSessionKeys = new Set();
        const todaySessionKeys = new Set();
        let sessionEventLogs = 0;

        logs.forEach((l, idx) => {
            const u = String(l.UserID || l.userId || l.UserName || l.Username || 'user').toLowerCase().trim();
            const rawTs = String(l.Timestamp || l.timestamp || '');
            const datePart = (typeof formatLocalDate === 'function') ? formatLocalDate(rawTs) : rawTs.slice(0, 10);
            const hourBucket = rawTs.length >= 13 ? rawTs.slice(0, 13) : `${datePart || 'day'}_${idx}`;
            uniqueSessionKeys.add(`${u}_${hourBucket}`);
            if (datePart === todayIso) todaySessionKeys.add(`${u}_${hourBucket}`);
            const act = String(l.ActivityType || l.activityType || '').toUpperCase();
            if (act === 'LOGIN' || act === 'SESSION_ENGAGEMENT' || act === 'TEST_GIVEN') sessionEventLogs++;
        });

        history.forEach((h, idx) => {
            const u = String(h.UserID || h.userId || h.UserName || h.Username || 'student').toLowerCase().trim();
            const rawTs = String(h.Timestamp || h.timestamp || h.Date || h.date || h.TypingDate || '');
            const datePart = (typeof formatLocalDate === 'function') ? formatLocalDate(rawTs) : rawTs.slice(0, 10);
            const hourBucket = rawTs.length >= 13 ? rawTs.slice(0, 13) : `${datePart || 'test'}_${idx}`;
            uniqueSessionKeys.add(`${u}_${hourBucket}`);
            if (datePart === todayIso) todaySessionKeys.add(`${u}_${hourBucket}`);
        });

        const localSessions = Math.max(0, parseInt(engState.sessionsCount, 10) || 0);
        const totalSessions = Math.max(uniqueSessionKeys.size, sessionEventLogs, history.length, localSessions);
        const todayActiveSessions = todaySessionKeys.size;
        sessionsEl.textContent = totalSessions.toLocaleString();
        if (sessionsSubEl) {
            sessionsSubEl.textContent = `${todayActiveSessions} active today • ${(logs.length + history.length).toLocaleString()} telemetry events`;
        }

        // Compute Avg. Daily Typing Accuracy from daily buckets of AccuracyPercentage / accuracyPercentage / Accuracy
        const dailyAccMap = new Map();
        const allAccValues = [];
        history.forEach(h => {
            const val = parseFloat(h.AccuracyPercentage ?? h.accuracyPercentage ?? h.Accuracy ?? h.accuracy ?? NaN);
            if (!isNaN(val) && val > 0 && val <= 100) {
                allAccValues.push(val);
                const rawDate = h.Date || h.date || h.TypingDate || h.typingDate || h.Timestamp || h.timestamp || '';
                const dKey = ((typeof formatLocalDate === 'function') ? formatLocalDate(rawDate) : String(rawDate).slice(0, 10)) || 'overall';
                if (!dailyAccMap.has(dKey)) dailyAccMap.set(dKey, []);
                dailyAccMap.get(dKey).push(val);
            }
        });

        let avgAcc = 0;
        if (dailyAccMap.size > 0) {
            const dayMeans = [];
            dailyAccMap.forEach(list => {
                if (list.length > 0) {
                    dayMeans.push(list.reduce((a, b) => a + b, 0) / list.length);
                }
            });
            if (dayMeans.length > 0) {
                avgAcc = dayMeans.reduce((a, b) => a + b, 0) / dayMeans.length;
            }
        } else if (allAccValues.length > 0) {
            avgAcc = allAccValues.reduce((a, b) => a + b, 0) / allAccValues.length;
        }
        accEl.textContent = `${avgAcc.toFixed(1)}%`;
        if (accSubEl) {
            accSubEl.textContent = allAccValues.length > 0
                ? `Derived from ${allAccValues.length.toLocaleString()} verified transcriptions`
                : 'Across daily typing & steno transcriptions';
        }

        // Compute User Engagement Index (0 - 100 composite score)
        const activeStudentSet = new Set();
        history.forEach(h => {
            const uid = String(h.UserID || h.userId || h.UserName || h.Username || '').toLowerCase().trim();
            if (uid && uid !== '-' && uid !== 'guest') activeStudentSet.add(uid);
        });
        logs.forEach(l => {
            const uid = String(l.UserID || l.userId || l.UserName || l.Username || '').toLowerCase().trim();
            if (uid && uid !== '-' && uid !== 'guest' && uid !== 'unauth' && uid !== 'restricted') activeStudentSet.add(uid);
        });
        if (window.currentUser && window.currentUser.userId) {
            activeStudentSet.add(String(window.currentUser.userId).toLowerCase().trim());
        }

        const totalStudents = Math.max(1, users.length || activeStudentSet.size || 1);
        const activeLearners = Math.max(activeStudentSet.size, window.currentUser ? 1 : 0);
        const activeRatio = Math.min(1, activeLearners / totalStudents);
        const sessionsPerLearner = Math.min(1, (totalSessions / Math.max(1, activeLearners)) / 6);
        const accuracyFactor = avgAcc > 0 ? Math.min(1, avgAcc / 100) : 0.85;
        const activeMins = Math.max(1, Math.round((parseInt(engState.totalActiveSeconds, 10) || 300) / 60));
        const durationFactor = Math.min(1, activeMins / 45);
        const qualityAndDuration = (accuracyFactor * 0.65) + (durationFactor * 0.35);
        const engagementIndex = Math.min(99.9, Math.max(0, (activeRatio * 40) + (sessionsPerLearner * 35) + (qualityAndDuration * 25)));
        engEl.textContent = `${engagementIndex.toFixed(1)} / 100`;
        if (engSubEl) {
            engSubEl.textContent = `${activeLearners}/${totalStudents} active learners • streaks & session depth`;
        }
    };

window.renderAdminMonthlyAttendanceMatrix = function() {
        const secCard = document.getElementById('admin-users-attendance-section');
        if (secCard && secCard.style.display === 'none') secCard.style.display = 'block';
        const container = document.getElementById('admin-monthly-attendance-matrix-container');
        const monthInput = document.getElementById('admin-attendance-month-picker');
        const batchSelect = document.getElementById('admin-attendance-batch-filter');
        const searchInput = document.getElementById('admin-attendance-search-input');
        if (!container) return;

        if (monthInput && !monthInput.value) {
            const now = new Date();
            monthInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        }
        const nowDef = new Date();
        const defaultYM = `${nowDef.getFullYear()}-${String(nowDef.getMonth() + 1).padStart(2, '0')}`;
        const ymVal = String(monthInput?.value || defaultYM);
        const [yearStr, monthStr] = ymVal.split('-');
        const year = Number(yearStr) || nowDef.getFullYear();
        const month = Number(monthStr) || (nowDef.getMonth() + 1);
        const daysInMonth = new Date(year, month, 0).getDate();

        const users = (window.adminData && Array.isArray(window.adminData.users)) ? window.adminData.users : [];
        const history = (window.adminData && Array.isArray(window.adminData.history) && window.adminData.history.length > 0)
            ? window.adminData.history
            : (Array.isArray(window.allTestHistoryList) ? window.allTestHistoryList : []);
        const logs = (window.adminData && Array.isArray(window.adminData.logs)) ? window.adminData.logs : [];
        const serverAttMap = (window.adminData && window.adminData.attendanceActivityMap && typeof window.adminData.attendanceActivityMap === 'object')
            ? window.adminData.attendanceActivityMap
            : null;

        const __attRole = String((window.currentUser && (window.currentUser.role || window.currentUser.Role)) || '').toLowerCase().trim();
        const __attUid = String((window.currentUser && (window.currentUser.userId || window.currentUser.UserID)) || '').trim();
        const __attIsMonitor = Boolean(__attUid && typeof window.getUserMonitorBatchesList === 'function' && window.getUserMonitorBatchesList(__attUid).length > 0);
        const __canLoadAdminMatrix = Boolean(window.currentUser && (__attRole === 'admin' || __attRole === 'superadmin' || __attIsMonitor));
        if (!__canLoadAdminMatrix) return;

        if (users.length === 0 && !window.__attMatrixAutoLoadAttempted && !window._rpAdminDataLoadedOnce && typeof window.loadAdminData === 'function') {
            window.__attMatrixAutoLoadAttempted = true;
            container.innerHTML = `<div style="padding: 28px 18px; text-align: center; color: var(--text-muted); font-size: 13px; font-weight: 600;"><i class="fa-solid fa-spinner fa-spin"></i> Loading student attendance matrix...</div>`;
            window.loadAdminData(true).then(() => {
                if (typeof window.renderAdminMonthlyAttendanceMatrix === 'function') window.renderAdminMonthlyAttendanceMatrix();
            });
            return;
        }
        if (users.length > 0) {
            window.__attMatrixAutoLoadAttempted = false;
        }

        const normalizeRowBatch = (u) => {
            const raw = String(u.Batch || u.batch || '').trim();
            if (!raw || raw === '-' || raw.toLowerCase() === 'general batch' || raw.toLowerCase() === 'free tier') return 'RP-Trail';
            return raw;
        };

        const extractSafeIsoDate = (raw) => {
            if (!raw) return '';
            const s = String(raw).trim();
            const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
            if (m) return m[1];
            const d = new Date(s);
            if (isNaN(d.getTime())) return '';
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };

        const isStudentAttendanceAccount = (u) => {
            if (!u || typeof u !== 'object') return false;
            const status = String(u.Status || u.status || '').toLowerCase().trim();
            if (status === 'blocked' || status === 'disabled' || status === 'deleted') return false;
            if (u.Blocked === true || String(u.Blocked || u.blocked || '').toLowerCase().trim() === 'true') return false;
            const uidLow = String(u.UserID || u.userId || '').toLowerCase().trim();
            if (uidLow === 'guest' || uidLow === 'system' || uidLow === 'system_trigger') return false;
            return true;
        };

        const eligibleStudents = [];
        const seenAttStudents = new Set();
        users.forEach(u => {
            if (!isStudentAttendanceAccount(u)) return;
            const uidLow = String(u.UserID || u.userId || '').toLowerCase().trim();
            const emailLow = String(u.Email || u.email || '').toLowerCase().trim();
            const dedupKey = uidLow || emailLow;
            if (dedupKey) {
                if (seenAttStudents.has(dedupKey)) return;
                seenAttStudents.add(dedupKey);
            }
            eligibleStudents.push(u);
        });

        const batches = Array.from(new Set(eligibleStudents.map(normalizeRowBatch).filter(Boolean))).sort();
        if (batchSelect) {
            const prevBatch = batchSelect.value || 'ALL';
            batchSelect.innerHTML = `<option value="ALL">All Batches (${eligibleStudents.length})</option>` +
                batches.map(b => `<option value="${window.escapeHtml ? window.escapeHtml(b) : b}">${window.escapeHtml ? window.escapeHtml(b) : b}</option>`).join('');
            if ([...batchSelect.options].some(o => o.value === prevBatch)) batchSelect.value = prevBatch;
        }
        const selectedBatch = batchSelect?.value || 'ALL';
        const searchQ = String(searchInput?.value || '').trim().toLowerCase();

        // Combine Google Sheets server-side uncapped attendanceActivityMap with client fallback from history/logs
        const perUserDates = new Map();
        const addHit = (key, iso, cnt) => {
            if (!key || !iso) return;
            let dayMap = perUserDates.get(key);
            if (!dayMap) {
                dayMap = new Map();
                perUserDates.set(key, dayMap);
            }
            const nextVal = Math.max(1, Number(cnt) || 1);
            dayMap.set(iso, (dayMap.get(iso) || 0) + nextVal);
        };
        const setMinHit = (key, iso, cnt) => {
            if (!key || !iso) return;
            let dayMap = perUserDates.get(key);
            if (!dayMap) {
                dayMap = new Map();
                perUserDates.set(key, dayMap);
            }
            dayMap.set(iso, Math.max(dayMap.get(iso) || 0, Math.max(1, Number(cnt) || 1)));
        };

        // Always merge server attendance map AND history/logs using per-date Math.max
        // so stale/partial server snapshots never mask real test submissions.
        if (serverAttMap && Object.keys(serverAttMap).length > 0) {
            Object.keys(serverAttMap).forEach(k => {
                const daysObj = serverAttMap[k];
                if (daysObj && typeof daysObj === 'object') {
                    Object.keys(daysObj).forEach(iso => setMinHit(k.toLowerCase().trim(), iso, daysObj[iso]));
                }
            });
        }
        const historyCounts = new Map();
        const addHistCount = (key, iso) => {
            if (!key || !iso) return;
            let dm = historyCounts.get(key);
            if (!dm) { dm = new Map(); historyCounts.set(key, dm); }
            dm.set(iso, (dm.get(iso) || 0) + 1);
        };
        history.forEach(h => {
            const iso = extractSafeIsoDate(h.Timestamp || h.timestamp || h.Date || h.date || h.TypingDate || '');
            if (!iso) return;
            const uNameKey = String(h.UserName || h.userName || h.Username || h.Name || '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().trim();
            const uIdKey = String(h.UserID || h.userId || '').toLowerCase().trim();
            if (uNameKey) addHistCount(uNameKey, iso);
            if (uIdKey && uIdKey !== uNameKey) addHistCount(uIdKey, iso);
        });
        logs.forEach(l => {
            const act = String(l.ActivityType || '').toUpperCase().trim();
            if (act === 'LOGIN' || act === 'TEST_SUBMITTED' || act === 'PRACTICE_COMPLETE') {
                const iso = extractSafeIsoDate(l.Timestamp || l.Date || '');
                if (!iso) return;
                const uIdKey = String(l.UserID || l.userId || '').toLowerCase().trim();
                const uNameKey = String(l.UserName || '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().trim();
                if (uIdKey) addHistCount(uIdKey, iso);
                if (uNameKey && uNameKey !== uIdKey) addHistCount(uNameKey, iso);
            }
        });
        historyCounts.forEach((dm, key) => {
            dm.forEach((cnt, iso) => setMinHit(key, iso, cnt));
        });
        void addHit;

        const studentList = eligibleStudents.filter(u => {
            if (selectedBatch !== 'ALL') {
                const inBatch = normalizeRowBatch(u).split(',').map(s => s.trim().toLowerCase()).includes(selectedBatch.toLowerCase());
                if (!inBatch) return false;
            }
            if (searchQ) {
                const hay = `${u.Name || ''} ${u.Username || ''} ${u.UserID || ''} ${u.Email || ''} ${u.Mobile || ''} ${normalizeRowBatch(u)}`.toLowerCase();
                if (!hay.includes(searchQ)) return false;
            }
            return true;
        });

        if (studentList.length === 0) {
            container.innerHTML = `<div style="padding: 28px 18px; text-align: center; color: var(--text-muted); font-size: 13px; font-weight: 600;">No student attendance records match the selected filter.</div>`;
            return;
        }

        let totalActiveStudents = 0;
        let totalPresentCells = 0;
        let topStreakOverall = 0;

        const nowDt = new Date();
        const isCurrentMonthView = nowDt.getFullYear() === year && (nowDt.getMonth() + 1) === month;
        const todayDayNum = isCurrentMonthView ? nowDt.getDate() : -1;
        const MONTH_SHORT_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
        const monthShortLabel = MONTH_SHORT_NAMES[Math.max(0, Math.min(11, month - 1))] || String(month).padStart(2, '0');

        let dayHeaders = '';
        for (let d = 1; d <= daysInMonth; d++) {
            const isToday = d === todayDayNum;
            dayHeaders += `<th${isToday ? ' class="rp-att-today-col"' : ''} style="text-align:center; min-width:28px;">${d}</th>`;
        }

        const computeStudentMonthStats = (u) => {
            const uname = u.Name || u.Username || u.UserID || 'Student';
            const uKey = String(uname).toLowerCase().trim();
            const uidKey = String(u.UserID || u.userId || '').toLowerCase().trim();
            const emailKey = String(u.Email || u.email || '').toLowerCase().trim();
            const mergedDays = new Map();
            const lookupKeys = [uidKey, emailKey, uKey].filter(Boolean);
            lookupKeys.forEach(lk => {
                const foundMap = perUserDates.get(lk);
                if (foundMap) foundMap.forEach((v, k) => mergedDays.set(k, Math.max(v, mergedDays.get(k) || 0)));
            });

            let presentDays = 0;
            let curRun = 0;
            let maxStreak = 0;
            for (let d = 1; d <= daysInMonth; d++) {
                const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                const count = mergedDays.get(iso) || 0;
                if (count > 0) {
                    presentDays++;
                    curRun++;
                    if (curRun > maxStreak) maxStreak = curRun;
                } else {
                    curRun = 0;
                }
            }
            return { uname, mergedDays, presentDays, maxStreak };
        };

        // Compute authoritative KPI totals across ALL filtered students (not just page slice)
        const monthPrefix = `${year}-${String(month).padStart(2, '0')}-`;
        const allStudentStats = studentList.map(u => {
            const st = computeStudentMonthStats(u);
            if (st.presentDays > 0) totalActiveStudents++;
            totalPresentCells += st.presentDays;
            if (st.maxStreak > topStreakOverall) topStreakOverall = st.maxStreak;
            return { user: u, ...st };
        });
        void monthPrefix;

        const escSafe = typeof window.escapeHtml === 'function' ? window.escapeHtml : (s => String(s || ''));
        const ATT_PAGE_SIZE = 50;
        const attTotalPages = Math.max(1, Math.ceil(studentList.length / ATT_PAGE_SIZE));
        let attPage = Math.max(1, Math.min(attTotalPages, Number(window._rpAdminAttMatrixPage || 1)));
        window._rpAdminAttMatrixPage = attPage;
        const attStartIdx = (attPage - 1) * ATT_PAGE_SIZE;
        const pageStudents = allStudentStats.slice(attStartIdx, attStartIdx + ATT_PAGE_SIZE);

        const rowsHtml = pageStudents.map(({ user: u, uname, mergedDays, presentDays, maxStreak }) => {
            const batchLabel = normalizeRowBatch(u);

            let cellsHtml = '';
            for (let d = 1; d <= daysInMonth; d++) {
                const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                const count = mergedDays.get(iso) || 0;
                const isToday = d === todayDayNum;
                if (count > 0) {
                    cellsHtml += `<td${isToday ? ' class="rp-att-today-col"' : ''} style="text-align:center;"><span class="rp-att-day-pill is-present" title="${escSafe(uname)}: ${count} activity hit(s) on ${iso}">${count}</span></td>`;
                } else {
                    cellsHtml += `<td${isToday ? ' class="rp-att-today-col"' : ''} style="text-align:center;"><span class="rp-att-day-pill is-absent" title="${escSafe(uname)}: Absent on ${iso}">·</span></td>`;
                }
            }

            // Active ongoing streak up to today across all synced dates
            let activeStreak = 0;
            const probe = new Date();
            for (let back = 0; back < 365; back++) {
                const pIso = `${probe.getFullYear()}-${String(probe.getMonth() + 1).padStart(2, '0')}-${String(probe.getDate()).padStart(2, '0')}`;
                if ((mergedDays.get(pIso) || 0) > 0) {
                    activeStreak++;
                    probe.setDate(probe.getDate() - 1);
                } else if (back === 0) {
                    probe.setDate(probe.getDate() - 1);
                } else {
                    break;
                }
            }

            const activeStreakCell = activeStreak > 0
                ? `<span style="color:#ea580c; font-weight:800;">🔥 ${activeStreak}d</span>`
                : `<span style="color:var(--text-muted); font-weight:700;">0d</span>`;

            return `
                <tr>
                    <td class="rp-att-sticky-col">${escSafe(uname)}<div style="font-size:10px; font-weight:600; color:var(--text-muted);">${escSafe(u.UserID || u.userId || '')}</div></td>
                    <td style="white-space:nowrap; font-size:11px; font-weight:700; color:var(--text-muted);">${escSafe(batchLabel)}</td>
                    <td style="text-align:center; font-weight:800; color:#059669;">${presentDays}/${daysInMonth}</td>
                    <td style="text-align:center;">${activeStreakCell}</td>
                    <td style="text-align:center; font-weight:800; color:#d97706;">${maxStreak}d</td>
                    ${cellsHtml}
                </tr>
            `;
        }).join('');

        const totalAllUsersCount = users.length;
        const trackedSubtext = totalAllUsersCount !== studentList.length
            ? `<div style="font-size:10.5px; color:var(--text-muted); font-weight:600; margin-top:2px;">of ${totalAllUsersCount} total accounts</div>`
            : '';
        const avgPresentDays = (totalPresentCells / Math.max(1, studentList.length)).toFixed(1);
        const attPagerHtml = attTotalPages > 1
            ? `<div class="rp-admin-pagination-bar" style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:10px; font-size:12px;">
                <button type="button" class="btn btn-secondary btn-sm" ${attPage <= 1 ? 'disabled' : ''} onclick="window._rpAdminAttMatrixPage=Math.max(1,(window._rpAdminAttMatrixPage||1)-1); window.renderAdminMonthlyAttendanceMatrix();">← Prev</button>
                <span class="rp-admin-page-indicator" style="color:var(--text-muted); font-weight:700;">Showing ${attStartIdx + 1}–${Math.min(studentList.length, attStartIdx + pageStudents.length)} of ${studentList.length} (Page ${attPage}/${attTotalPages})</span>
                <button type="button" class="btn btn-secondary btn-sm" ${attPage >= attTotalPages ? 'disabled' : ''} onclick="window._rpAdminAttMatrixPage=(window._rpAdminAttMatrixPage||1)+1; window.renderAdminMonthlyAttendanceMatrix();">Next →</button>
               </div>`
            : '';

        container.innerHTML = `
            <div class="rp-att-kpi-strip">
                <div class="rp-att-kpi-card">
                    <div class="rp-att-kpi-label">Students Tracked</div>
                    <div class="rp-att-kpi-val">${studentList.length}</div>
                    ${trackedSubtext}
                </div>
                <div class="rp-att-kpi-card">
                    <div class="rp-att-kpi-label">Active This Month</div>
                    <div class="rp-att-kpi-val" style="color:#059669;">${totalActiveStudents}</div>
                </div>
                <div class="rp-att-kpi-card">
                    <div class="rp-att-kpi-label">Avg Present Days</div>
                    <div class="rp-att-kpi-val" style="color:var(--primary);">${avgPresentDays} / ${daysInMonth}</div>
                </div>
                <div class="rp-att-kpi-card">
                    <div class="rp-att-kpi-label">Best Month Streak</div>
                    <div class="rp-att-kpi-val" style="color:#d97706;">${topStreakOverall} Days</div>
                </div>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                <span style="font-size:11.5px; font-weight:700; color:var(--text-muted);"><i class="fa-solid fa-arrows-left-right" style="color:var(--primary);"></i> Scroll horizontally to inspect all days (1–${daysInMonth})${isCurrentMonthView ? ' · auto-focused on current week' : ''}</span>
                <div style="display:inline-flex; gap:6px;">
                    <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 10px; font-size:11.5px;" onclick="window.scrollAttendanceContainerHorizontally('admin-att-matrix-scroll-wrap', -320)"><i class="fa-solid fa-arrow-left"></i> Scroll Left</button>
                    <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 10px; font-size:11.5px;" onclick="window.scrollAttendanceContainerHorizontally('admin-att-matrix-scroll-wrap', 320)">Scroll Right <i class="fa-solid fa-arrow-right"></i></button>
                </div>
            </div>
            <div id="admin-att-matrix-scroll-wrap" class="rp-att-scroll-wrap rp-visible-scrollbar" style="overflow-x:auto; overflow-y:auto; max-height:480px; width:100%; border:1px solid var(--border); border-radius:10px; -webkit-overflow-scrolling:touch;">
                <table class="rp-att-matrix-table">
                    <thead>
                        <tr>
                            <th class="rp-att-sticky-col">Student</th>
                            <th>Batch</th>
                            <th style="text-align:center;">Present</th>
                            <th style="text-align:center;">Active Streak</th>
                            <th style="text-align:center;">Best (${monthShortLabel})</th>
                            ${dayHeaders}
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
            ${attPagerHtml}
        `;
        const scrollWrap = document.getElementById('admin-att-matrix-scroll-wrap');
        if (scrollWrap) {
            if (!scrollWrap.dataset.hWheelBound) {
                scrollWrap.dataset.hWheelBound = '1';
                scrollWrap.addEventListener('wheel', (ev) => {
                    if (ev.shiftKey || (Math.abs(ev.deltaY) > 0 && scrollWrap.scrollHeight <= scrollWrap.clientHeight + 2 && scrollWrap.scrollWidth > scrollWrap.clientWidth)) {
                        ev.preventDefault();
                        scrollWrap.scrollLeft += ev.deltaY;
                    }
                }, { passive: false });
            }
            if (isCurrentMonthView && todayDayNum > 7) {
                requestAnimationFrame(() => {
                    const todayCol = scrollWrap.querySelector('th.rp-att-today-col');
                    if (todayCol) {
                        const targetLeft = Math.max(0, todayCol.offsetLeft - 240);
                        scrollWrap.scrollLeft = targetLeft;
                    }
                });
            }
        }
    };

window.scrollAttendanceContainerHorizontally = function(containerId, deltaPx) {
        const el = document.getElementById(containerId);
        if (!el) return;
        el.scrollBy({ left: Number(deltaPx) || 280, behavior: 'smooth' });
    };

window.exportAdminMonthlyAttendanceMatrixCSV = function() {
        const monthInput = document.getElementById('admin-attendance-month-picker');
        const nowDef = new Date();
        const defaultYM = `${nowDef.getFullYear()}-${String(nowDef.getMonth() + 1).padStart(2, '0')}`;
        const [yearStr, monthStr] = String(monthInput?.value || defaultYM).split('-');
        const year = Number(yearStr) || nowDef.getFullYear();
        const month = Number(monthStr) || (nowDef.getMonth() + 1);
        const daysInMonth = new Date(year, month, 0).getDate();

        const users = (window.adminData && Array.isArray(window.adminData.users)) ? window.adminData.users : [];
        if (users.length === 0) {
            if (typeof showToast === 'function') showToast('No student attendance data loaded yet to export.');
            return;
        }
        const serverAttMap = (window.adminData && window.adminData.attendanceActivityMap && typeof window.adminData.attendanceActivityMap === 'object')
            ? window.adminData.attendanceActivityMap
            : null;
        const history = (window.adminData && Array.isArray(window.adminData.history)) ? window.adminData.history : [];

        const activityMap = new Map();
        if (serverAttMap && Object.keys(serverAttMap).length > 0) {
            Object.keys(serverAttMap).forEach(k => {
                const daysObj = serverAttMap[k];
                if (daysObj && typeof daysObj === 'object') {
                    Object.keys(daysObj).forEach(iso => {
                        if (iso.startsWith(`${year}-${String(month).padStart(2, '0')}-`)) {
                            const dayNum = parseInt(iso.slice(8, 10), 10);
                            if (dayNum >= 1 && dayNum <= daysInMonth) {
                                activityMap.set(`${k.toLowerCase().trim()}_${dayNum}`, daysObj[iso]);
                            }
                        }
                    });
                }
            });
        } else {
            history.forEach(h => {
                const raw = String(h.Timestamp || h.timestamp || h.Date || h.date || h.TypingDate || '').trim();
                const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
                const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(raw);
                if (!isNaN(d.getTime()) && d.getFullYear() === year && (d.getMonth() + 1) === month) {
                    const uNameKey = String(h.UserName || h.userName || h.Username || h.Name || '').toLowerCase().trim();
                    const uIdKey = String(h.UserID || h.userId || '').toLowerCase().trim();
                    if (uNameKey) activityMap.set(`${uNameKey}_${d.getDate()}`, (activityMap.get(`${uNameKey}_${d.getDate()}`) || 0) + 1);
                    if (uIdKey && uIdKey !== uNameKey) activityMap.set(`${uIdKey}_${d.getDate()}`, (activityMap.get(`${uIdKey}_${d.getDate()}`) || 0) + 1);
                }
            });
        }

        const headers = ['Student', 'Batch', 'Present_Days', 'Max_Streak'];
        for (let d = 1; d <= daysInMonth; d++) headers.push(`Day_${d}`);
        const csvRows = [headers.join(',')];

        users.forEach(u => {
            const uname = String(u.Name || u.Username || u.UserID || 'Student').replace(/,/g, ' ');
            const rawBatch = String(u.Batch || u.batch || '').trim();
            const batch = ((!rawBatch || rawBatch === '-' || rawBatch.toLowerCase() === 'general batch' || rawBatch.toLowerCase() === 'free tier') ? 'RP-Trail' : rawBatch).replace(/,/g, ' ');
            const uKey = uname.toLowerCase().trim();
            const uidKey = String(u.UserID || u.userId || '').toLowerCase().trim();
            let present = 0;
            let curS = 0;
            let maxS = 0;
            const dayCols = [];
            for (let d = 1; d <= daysInMonth; d++) {
                const c = activityMap.get(`${uKey}_${d}`) || (uidKey ? activityMap.get(`${uidKey}_${d}`) : 0) || 0;
                if (c > 0) {
                    present++;
                    curS++;
                    if (curS > maxS) maxS = curS;
                    dayCols.push(`P(${c})`);
                } else {
                    curS = 0;
                    dayCols.push('A');
                }
            }
            csvRows.push([`"${uname}"`, `"${batch}"`, present, maxS, ...dayCols].join(','));
        });

        const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `RP_Skill_Attendance_Matrix_${year}_${String(month).padStart(2, '0')}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

onWindowLoad(() => {
        setTimeout(() => {
            const activeTab = String(portalState.activeTab || '').toLowerCase();
            // Only render hidden dedicated-tab widgets when their view is actually active (prevents building 10,000+ hidden DOM nodes during initial boot)
            if (activeTab === 'planner-goals' && typeof window.renderWeeklyStudyPlanner === 'function') {
                window.renderWeeklyStudyPlanner();
            }
            if (activeTab === 'weak-vault' && typeof window.renderDashboardWeakOutlinesVault === 'function') {
                window.renderDashboardWeakOutlinesVault();
            }
            updateCbtRevisionCountsUI();
            if (activeTab === 'admin') {
                window.updateAdminTelemetryKpiStrip();
                const activeAdminSub = document.querySelector('#admin-main-subtab-bar .subtab-btn.active')?.getAttribute('data-admin-subtab');
                const __bootRole = String((window.currentUser && (window.currentUser.role || window.currentUser.Role)) || '').toLowerCase().trim();
                if (activeAdminSub === 'attendance-matrix' && window.currentUser && (__bootRole === 'admin' || __bootRole === 'superadmin')) {
                    window.renderAdminMonthlyAttendanceMatrix();
                }
            }
            if (typeof window.checkAndRenderSubscriptionExpiryAutomation === 'function') {
                window.checkAndRenderSubscriptionExpiryAutomation();
            }
            if (typeof window.renderScheduledLiveMockWindowBanner === 'function') {
                window.renderScheduledLiveMockWindowBanner();
            }
        }, 350);
    });

window.__enterpriseSuiteState = {
    activeCategory: 'A',
    // A. Stenography & Audio Dictation
    parliamentDebateRunning: false,
    parliamentSpeakerIdx: 0,
    rampUpEnabled: false,
    rampUpCurrentWpm: 80,
    acousticHallFilterEnabled: false,
    acousticAudioCtx: null,
    acousticNoiseNode: null,
    loopMarkerA: null,
    loopMarkerB: null,
    loopSpeed: 1.0,
    loopInterval: null,
    readingCountdownSec: 0,
    readingCountdownTimer: null,
    // B. Touch-Typing & Commission Evaluation
    hindiRemapperMode: 'OFF', // OFF, KRUTIDEV_010, MANGAL_REMINGTON, INSCRIPT
    zeroEchoBlindMode: false,
    digraphTimings: {},
    lastKeyInfo: null,
    keystrokeReplayLog: [],
    ergonomicTimerSec: 1500, // 25 mins
    ergonomicInterval: null,
    // C. CBT Mock Exam & Smart Revision
    eliminatedOptionsMap: {}, // { qIndex_optIdx: true }
    stickySplitPaneEnabled: false,
    eloRating: 0,
    eloStreak: 0,
    rapidFireTimer: null,
    rapidFireSec: 600,
    rapidFireScore: 0,
    // D. Student Engagement & Personalization
    doubtWallItems: [],
    editorTheme: 'default', // default, sepia, high_contrast, dyslexia_lexend
    editorFontSize: 16,
    editorLineHeight: 1.7,
    // E. Admin, Security & Cloud Backend
    webcamProctorActive: false,
    webcamStream: null,
    webcamSnapshots: [],
    feeLedgerItems: [],
    auditDiffLogs: []
  };

let _rpWordLookupSig = '';
let _rpWordLookupMap = new Map();

window.findExistingWordInWordsTabData = function(rawWord) {
    const clean = String(rawWord || '').trim().toLowerCase();
    if (!clean) return null;
    const primaryPool = (typeof portalState.materialsData !== 'undefined' && Array.isArray(portalState.materialsData))
      ? portalState.materialsData
      : [];
    const globalPool = (portalState.globalData && Array.isArray(portalState.globalData.materials))
      ? portalState.globalData.materials
      : ((window.globalData && Array.isArray(window.globalData.materials)) ? window.globalData.materials : []);
    const pool = (primaryPool.length > 0 && globalPool.length > 0 && globalPool !== primaryPool)
      ? [...primaryPool, ...globalPool]
      : (primaryPool.length > 0 ? primaryPool : globalPool);
    const firstId = pool[0] ? String(pool[0].ID || pool[0].id || '') : '';
    const midIdx = pool.length > 2 ? Math.floor(pool.length / 2) : -1;
    const midId = midIdx >= 0 && pool[midIdx] ? String(pool[midIdx].ID || pool[midIdx].id || '') : '';
    const lastId = pool.length > 0 && pool[pool.length - 1] ? String(pool[pool.length - 1].ID || pool[pool.length - 1].id || '') : '';
    const sig = `${pool.length}:${firstId}:${midId}:${lastId}`;
    if (_rpWordLookupSig !== sig) {
      const nextMap = new Map();
      const pushWordKey = (k, item) => {
        if (!k) return;
        let arr = nextMap.get(k);
        if (!arr) {
          arr = [item];
          nextMap.set(k, arr);
        } else {
          arr.push(item);
        }
      };
      for (let i = 0; i < pool.length; i++) {
        const item = pool[i];
        if (!item || String(item.Type || '').toLowerCase().trim() !== 'word') continue;
        const t = String(item.Title || item.Word || '').trim().toLowerCase();
        if (!t) continue;
        pushWordKey(t, item);
        if (/[\/|,;()-]/.test(t)) {
          const parts = t.split(/[\/|,;()-]+/);
          for (let j = 0; j < parts.length; j++) {
            const p = parts[j].trim();
            if (p && p !== t) pushWordKey(p, item);
          }
        }
      }
      _rpWordLookupMap = nextMap;
      _rpWordLookupSig = sig;
    }
    const matches = _rpWordLookupMap.get(clean);
    if (!matches || matches.length === 0) return null;
    if (matches.length === 1 || typeof window.checkMaterialAccessPermissions !== 'function') {
      return matches[0];
    }
    const unlockedMatch = matches.find(item => {
      const accessLevel = String(item.AccessLevel || 'public').toLowerCase();
      const perms = window.checkMaterialAccessPermissions(accessLevel, item);
      return Boolean(perms && perms.canView);
    });
    return unlockedMatch || matches[0];
  };

window.checkAndSubmitWordOutlineRequest = async function(optionalWord, sourceContext = 'Words & Outlines Tab') {
    const inp = document.getElementById('words-tab-outline-request-input') || document.getElementById('word-outline-request-input');
    const lockWord = String(optionalWord !== undefined ? optionalWord : (inp ? inp.value : '')).trim().toLowerCase() || 'empty';
    return rpWithActionLock(`outline_req_${lockWord}`, null, async () => {
    const statusBox = document.getElementById('words-tab-outline-request-status') || document.getElementById('word-outline-request-status-msg');
    const wordVal = String(optionalWord !== undefined ? optionalWord : (inp ? inp.value : '')).trim();
    if (!wordVal) {
      if (typeof showToast === 'function') showToast('⚠️ Please enter a word or phrase to check & request an outline.');
      return { exists: false, empty: true };
    }

    const isFromWeakVault = String(sourceContext || '').toLowerCase().includes('weak outlines vault');
    const existingItem = window.findExistingWordInWordsTabData(wordVal);
    if (existingItem) {
      if (!isFromWeakVault) {
        const msg = `⚠️ Word "${wordVal}" is already available in the Words & Outlines tab data (Section: ${existingItem.Subtab || 'General Outlines'})!`;
        if (typeof showToast === 'function') showToast(msg);
        if (statusBox) {
          statusBox.style.display = 'block';
          statusBox.style.background = 'rgba(245, 158, 11, 0.14)';
          statusBox.style.border = '1px solid #f59e0b';
          statusBox.style.color = '#b45309';
          statusBox.innerHTML = `<i class="fa-solid fa-circle-check"></i> <strong>Word is already available!</strong> "${escapeHtml(wordVal)}" already exists in the <strong>Words &amp; Outlines</strong> tab under <em>${escapeHtml(existingItem.Subtab || 'General')}</em>. Filtering to show it now...`;
        }
        const searchBox = document.getElementById('words-search') || document.getElementById('search-words');
        if (searchBox && getActiveViewName() === 'words') {
          searchBox.value = wordVal;
          if (typeof renderWords === 'function') renderWords();
          else if (typeof window.renderWords === 'function') window.renderWords();
        }
      }
      return { exists: true, item: existingItem };
    }

    if (statusBox) {
      statusBox.style.display = 'block';
      statusBox.style.background = 'rgba(14, 165, 233, 0.12)';
      statusBox.style.border = '1px solid #0ea5e9';
      statusBox.style.color = '#0369a1';
      statusBox.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Checking server &amp; submitting outline request for <strong>"${escapeHtml(wordVal)}"</strong>...`;
    }

    const u = window.currentUser || {};
    const res = await apiCall('submitOutlineRequest', {
      word: wordVal,
      sourceTab: sourceContext,
      userId: u.userId || 'STUDENT',
      userName: u.name || u.userId || 'Student',
      userBatch: u.batch || 'General'
    }, true);

    if (res && res.alreadyExists) {
      if (!isFromWeakVault) {
        const dupMsg = res.message || `⚠️ Word "${wordVal}" is already available in the Words & Outlines tab!`;
        if (typeof showToast === 'function') showToast(dupMsg);
        if (statusBox) {
          statusBox.style.display = 'block';
          statusBox.style.background = 'rgba(245, 158, 11, 0.14)';
          statusBox.style.border = '1px solid #f59e0b';
          statusBox.style.color = '#b45309';
          statusBox.innerHTML = `<i class="fa-solid fa-circle-info"></i> ${window.escapeHtml ? window.escapeHtml(dupMsg) : dupMsg}`;
        }
      }
      return { exists: true, item: res.existingItem };
    }

    const okMsg = (res && res.message) ? res.message : `Request for "${wordVal}" sent to Admin Feedback & Batch Monitor Desk.`;
    const routedTo = (res && res.routedTo) ? res.routedTo : 'Admin Panel → Feedback Inbox (Outline Query) & Batch Monitor Queue';
    const answeredBy = (res && res.answeredBy) ? res.answeredBy : 'Admin, Superadmin, or your Batch Monitor';
    if (typeof showToast === 'function') showToast(okMsg);
    if (statusBox) {
      statusBox.style.display = 'block';
      statusBox.style.background = 'rgba(16, 185, 129, 0.12)';
      statusBox.style.border = '1px solid #10b981';
      statusBox.style.color = '#065f46';
      statusBox.innerHTML = `<i class="fa-solid fa-paper-plane"></i> <strong>Request Logged for "${window.escapeHtml(wordVal)}"</strong><br><span style="font-size:11.5px;"><strong>Where it goes:</strong> ${window.escapeHtml(routedTo)} &middot; <strong>Who answers:</strong> ${window.escapeHtml(answeredBy)}</span>`;
    }
    if (inp && optionalWord === undefined) inp.value = '';
    if (typeof window.loadAndRenderOutlineRequestsTracker === 'function') {
      window.loadAndRenderOutlineRequestsTracker(false, true);
    }
    return { exists: false, sentToServer: true };
    });
  };

let _cachedOutlineRequestsItems = null;
let _cachedOutlineRequestsCanAnswer = false;
let _lastOutlineRequestsFetchedAtMs = 0;
let _inFlightOutlineRequestsTracker = null;

window.loadAndRenderOutlineRequestsTracker = async function(toggleVisibility = false, forceOpen = false) {
    const box = document.getElementById('words-outline-requests-tracker-box');
    const listEl = document.getElementById('words-outline-requests-list');
    const countBadge = document.getElementById('words-outline-req-count-badge') || document.getElementById('words-outline-requests-count-badge');
    if (box) {
      if (forceOpen) {
        box.style.display = 'block';
      } else if (toggleVisibility) {
        box.style.display = box.style.display === 'none' ? 'block' : 'none';
        if (box.style.display === 'none') return;
      }
    }
    const isTrackerFresh = !forceOpen && Array.isArray(_cachedOutlineRequestsItems) && _lastOutlineRequestsFetchedAtMs > 0 && (Date.now() - _lastOutlineRequestsFetchedAtMs) < 60000;
    let items = Array.isArray(_cachedOutlineRequestsItems) ? _cachedOutlineRequestsItems : [];
    let canAnswer = _cachedOutlineRequestsCanAnswer || (typeof window.canCurrentUserCreateBatchPoll === 'function' && window.canCurrentUserCreateBatchPoll());
    let fetchFailed = false;

    if (!isTrackerFresh) {
      if (listEl && !Array.isArray(_cachedOutlineRequestsItems) && (!box || box.style.display !== 'none')) {
        listEl.innerHTML = `<div style="padding:14px; font-size:12px; color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading word outline requests &amp; faculty replies...</div>`;
      }
      if (!_inFlightOutlineRequestsTracker || forceOpen) {
        const reqPromise = apiCall('getOutlineRequests', {}, true)
          .catch(() => null)
          .finally(() => {
            if (_inFlightOutlineRequestsTracker === reqPromise) _inFlightOutlineRequestsTracker = null;
          });
        _inFlightOutlineRequestsTracker = reqPromise;
      }
      const res = await _inFlightOutlineRequestsTracker;
      if (res && res.success && Array.isArray(res.requests)) {
        items = res.requests;
        canAnswer = Boolean(res.canAnswer) || (typeof window.canCurrentUserCreateBatchPoll === 'function' && window.canCurrentUserCreateBatchPoll());
        _cachedOutlineRequestsItems = items;
        _cachedOutlineRequestsCanAnswer = canAnswer;
        _lastOutlineRequestsFetchedAtMs = Date.now();
      } else if (!Array.isArray(_cachedOutlineRequestsItems)) {
        fetchFailed = true;
      }
    }
    if (countBadge) countBadge.textContent = `(${items.length})`;

    if (!listEl) return;
    if (items.length === 0) {
      listEl.innerHTML = fetchFailed
        ? `<div style="padding:16px; text-align:center; font-size:12px; color:#d97706; border:1px dashed var(--border); border-radius:10px;">Could not load word outline requests right now. Please try again.</div>`
        : `<div style="padding:16px; text-align:center; font-size:12px; color:var(--text-muted); border:1px dashed var(--border); border-radius:10px;">No word outline requests yet. Type a missing word above to send it directly to Admin &amp; your Batch Monitor.</div>`;
      return;
    }

    listEl.innerHTML = items.map(req => {
      const isAnswered = String(req.status || '').toLowerCase().includes('answered') || String(req.status || '').toLowerCase().includes('resolved') || Boolean(req.answerNote);
      const rawReqId = String(req.id || '');
      const safeIdAttr = window.escapeHtml(rawReqId);
      const safeIdJs = window.escapeHtml(rawReqId.replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const safeWord = window.escapeHtml(String(req.word || ''));
      return `
        <div style="background:var(--background); border:1px solid var(--border); border-left:4px solid ${isAnswered ? '#10b981' : '#f59e0b'}; border-radius:10px; padding:12px 14px; display:flex; flex-direction:column; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:14px; color:var(--secondary);">${safeWord}</strong>
              <span style="font-size:11px; font-weight:800; color:${isAnswered ? '#059669' : '#b45309'};">${isAnswered ? '✓ Answered' : '⏳ Pending Review'}</span>
            </div>
            <div style="font-size:11px; color:var(--text-muted);">
              Requested by <strong>${window.escapeHtml(req.requestedBy || 'Student')}</strong> (${window.escapeHtml(req.batch || 'General')})
            </div>
          </div>
          <div style="font-size:11.5px; color:var(--text-muted);">
            <strong>Routed To:</strong> ${window.escapeHtml(req.routedTo || 'Admin Feedback Inbox & Batch Monitor Desk')} &middot; <strong>Answered By:</strong> ${window.escapeHtml(req.answeredBy || 'Admin / Superadmin / Batch Monitor')}
          </div>
          ${req.answerNote ? `
            <div style="padding:9px 12px; border-radius:8px; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.28); font-size:12.5px; color:var(--secondary);">
              <strong style="color:#059669;">Faculty / Monitor Answer:</strong> ${window.escapeHtml(req.answerNote)}
            </div>
          ` : ''}
          ${canAnswer ? `
            <div style="display:flex; flex-direction:column; gap:6px; padding-top:6px; border-top:1px dashed var(--border);">
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                <input type="text" id="outline-reply-note-${safeIdAttr}" class="form-control" value="${window.escapeHtml(req.answerNote || '')}" placeholder="Write Pitman stroke rule, outline tip, or image URL..." style="flex:1; min-width:min(100%, 220px); min-height:34px; font-size:12px;">
                <input type="url" id="outline-reply-img-${safeIdAttr}" class="form-control" placeholder="Optional Outline Image URL..." style="width:min(100%, 210px); min-height:34px; font-size:12px;">
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <label style="font-size:11.5px; font-weight:700; color:var(--secondary); display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
                  <input type="checkbox" id="outline-reply-publish-${safeIdAttr}" checked> Also publish directly into Words &amp; Outlines dictionary
                </label>
                <button type="button" class="btn btn-primary btn-sm" style="padding:5px 12px; font-size:11.5px;" onclick="window.submitInlineOutlineRequestAnswer('${safeIdJs}')">
                  <i class="fa-solid fa-reply"></i> Save Answer
                </button>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  };

window.submitInlineOutlineRequestAnswer = async function(requestId) {
    return rpWithActionLock(`inline_outline_ans_${requestId}`, null, async () => {
    const noteEl = document.getElementById('outline-reply-note-' + requestId);
    const imgEl = document.getElementById('outline-reply-img-' + requestId);
    const pubEl = document.getElementById('outline-reply-publish-' + requestId);
    const answerNote = (noteEl ? noteEl.value : '').trim();
    const outlineImageUrl = (imgEl ? imgEl.value : '').trim();
    const publishToDictionary = Boolean(pubEl && pubEl.checked);
    if (!answerNote && !outlineImageUrl) {
      if (typeof showToast === 'function') showToast('Please enter a stroke explanation or outline image URL before saving.');
      return;
    }
    const res = await apiCall('resolveOutlineRequest', {
      requestId,
      answerNote,
      outlineImageUrl,
      publishToDictionary
    }, true);
    if (res && res.success) {
      if (typeof showToast === 'function') showToast(res.message || 'Word outline request answered!');
      window.loadAndRenderOutlineRequestsTracker(false, true);
      if (publishToDictionary) {
        if (typeof window.syncPortalDataInBackground === 'function') window.syncPortalDataInBackground(true);
        if (typeof window.loadMaterials === 'function') window.loadMaterials('word', true);
      }
    } else if (typeof showToast === 'function') {
      showToast((res && res.message) || 'Could not save answer.');
    }
    });
  };

window._activeImmersiveLocks = new Set();

const MEDIA_VIEWER_LOCK_KEYS = new Set(['pdf-modal', 'image-modal', 'reference-video', 'universal-media', 'reader-modal']);
const EXAM_FULLSCREEN_LOCK_KEYS = new Set(['active-test-modal', 'cbt-exam', 'live-exam', 'dictation-room']);

window.__syncRpTaskbarSafePadding = function() {
    try {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
      const isF11Win = Boolean(window.innerHeight && window.screen && window.innerHeight >= window.screen.height - 2 && window.innerWidth >= window.screen.width - 2);
      const isFs = Boolean(fsEl || isF11Win);
      document.body.classList.toggle('rp-native-fs-active', isFs);
      document.documentElement.style.setProperty('--rp-taskbar-safe-bottom', '0px');
      if (typeof window.__syncRpHeaderBottom === 'function') {
        window.__syncRpHeaderBottom();
      }
      document.querySelectorAll('.rp-exit-fs-btn').forEach((btn) => {
        const icon = btn.querySelector('i');
        const lbl = btn.querySelector('.rp-exit-fs-label');
        if (icon) {
          icon.className = isFs ? 'fa-solid fa-compress' : 'fa-solid fa-expand';
        }
        if (lbl) {
          lbl.textContent = isFs ? 'Exit Fullscreen' : 'Fullscreen';
        }
        btn.title = isFs ? 'Exit Fullscreen (F11)' : 'Enter Fullscreen (F11)';
      });
    } catch (_e) {}
  };

if (!window.__rpFsSyncListenerBound) {
  window.__rpFsSyncListenerBound = true;
  ['fullscreenchange', 'webkitfullscreenchange', 'msfullscreenchange'].forEach((evName) => {
    document.addEventListener(evName, () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
      document.body.classList.toggle('rp-native-fs-active', Boolean(fsEl));
      window.__syncRpTaskbarSafePadding?.();
      requestAnimationFrame(() => window.__syncRpTaskbarSafePadding?.());
      setTimeout(() => window.__syncRpTaskbarSafePadding?.(), 100);
    });
  });
}

function isPortalAlreadyInF11OrDisplayFullscreen() {
    try {
      const isF11Win = Boolean(
        window.innerHeight &&
        window.screen &&
        window.innerHeight >= window.screen.height - 2 &&
        window.innerWidth >= window.screen.width - 2
      );
      const isDisplayFs = Boolean(
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: fullscreen)').matches
      );
      return isF11Win || isDisplayFs;
    } catch (_e) {
      return false;
    }
  }

window.requestExamNativeFullscreen = function(enable = true) {
    try {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
      if (enable === false) {
        window._rpFsReqInFlight = false;
        if (fsEl) {
          if (document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
          } else if (document.webkitExitFullscreen) {
            document.webkitExitFullscreen();
          } else if (document.msExitFullscreen) {
            document.msExitFullscreen();
          }
        }
        document.body.classList.remove('rp-native-fs-active');
        window.__syncRpTaskbarSafePadding?.();
        return;
      }
      // If already in native DOM fullscreen, F11 browser fullscreen, or installed PWA fullscreen,
      // do NOT re-invoke requestFullscreen() — avoids unnecessary browser exit-fullscreen alerts.
      if (fsEl || isPortalAlreadyInF11OrDisplayFullscreen()) {
        document.body.classList.add('rp-native-fs-active');
        window.__syncRpTaskbarSafePadding?.();
        return;
      }
      if (window._rpFsReqInFlight) {
        return;
      }
      const rootEl = document.documentElement;
      const reqFn = rootEl.requestFullscreen || rootEl.webkitRequestFullscreen || rootEl.msRequestFullscreen;
      if (typeof reqFn === 'function') {
        window._rpFsReqInFlight = true;
        let res = null;
        try {
          res = reqFn === rootEl.requestFullscreen
            ? reqFn.call(rootEl, { navigationUI: 'hide' })
            : reqFn.call(rootEl);
        } catch (_optErr) {
          try {
            res = reqFn.call(rootEl);
          } catch (_fallbackErr) {
            window._rpFsReqInFlight = false;
          }
        }
        if (res && typeof res.then === 'function') {
          res.then(() => {
            window._rpFsReqInFlight = false;
            document.body.classList.add('rp-native-fs-active');
            window.__syncRpTaskbarSafePadding?.();
          }).catch(() => {
            window._rpFsReqInFlight = false;
            // Browser may require direct user gesture or iframe policy; fallback CSS immersive mode remains active
            window.__syncRpTaskbarSafePadding?.();
          });
        } else {
          setTimeout(() => {
            window._rpFsReqInFlight = false;
            window.__syncRpTaskbarSafePadding?.();
          }, 120);
        }
      }
    } catch (_e) {
      window._rpFsReqInFlight = false;
    }
  };

window.togglePortalFullscreen = function() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
    const isF11Win = isPortalAlreadyInF11OrDisplayFullscreen();
    if (fsEl || isF11Win) {
      window._rpUserExitedCbtFullscreen = true;
      window.exitExamNativeFullscreen?.();
      return;
    }
    window._rpUserExitedCbtFullscreen = false;
    window.requestExamNativeFullscreen(true);
  };

window.exitExamNativeFullscreen = function() {
    try {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
      if (!fsEl) {
        window.__syncRpTaskbarSafePadding?.();
        return;
      }
      if (document.exitFullscreen) {
        document.exitFullscreen().finally(() => window.__syncRpTaskbarSafePadding?.());
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      } else if (document.msExitFullscreen) {
        document.msExitFullscreen();
      }
    } catch (_e) {}
  };

window.enterImmersiveFullscreenLock = function(sourceKey = 'modal') {
    try {
      window._activeImmersiveLocks.add(sourceKey);
      document.documentElement.classList.add('rp-scroll-locked');
      document.documentElement.style.overflow = 'hidden';
      document.body.classList.add('immersive-fullscreen-lock');
      if (MEDIA_VIEWER_LOCK_KEYS.has(sourceKey)) {
        document.body.classList.add('rp-media-viewer-open');
      }
      if (typeof closeAllDeviceNavMenu === 'function') {
        closeAllDeviceNavMenu(true);
      }
      const toastEl = document.getElementById('center-toast');
      if (toastEl) {
        toastEl.style.display = 'none';
      }
      // Keep immersive CSS viewport lock without triggering browser native fullscreen exit-alert banners (#3)
      window.__syncRpTaskbarSafePadding?.();
      if (typeof window.__syncRpHeaderBottom === 'function') {
        window.__syncRpHeaderBottom();
      }
    } catch (e) {}
  };

window.exitImmersiveFullscreenLock = function(sourceKey = 'modal') {
    try {
      if (sourceKey) window._activeImmersiveLocks.delete(sourceKey);
      const mediaModalIds = ['reader-modal', 'embedded-image-modal', 'reference-video-modal', 'universal-media-modal'];
      const anyMediaOpen = mediaModalIds.some(id => {
        const el = document.getElementById(id);
        return el && (el.style.display === 'flex' || el.style.display === 'block') && el.offsetWidth > 0;
      });
      if (!anyMediaOpen) {
        document.body.classList.remove('rp-media-viewer-open');
      }
      const fullScreenIds = [
        'active-test-modal',
        ...mediaModalIds,
        'cbt-active-interface'
      ];
      const isStudioPracticeOpen = Boolean(
        document.body.classList.contains('rp-learning-practice-active') ||
        document.getElementById('learning-studio-screen-practice')?.classList.contains('rp-practice-fs-on')
      );
      const stillActive = isStudioPracticeOpen || fullScreenIds.some(id => {
        const el = document.getElementById(id);
        return el && (el.style.display === 'flex' || el.style.display === 'block') && el.offsetWidth > 0;
      });
      if (!stillActive && !window._rpTransitioningToActiveExam) {
        window._activeImmersiveLocks.clear();
        document.documentElement.classList.remove('rp-scroll-locked');
        document.documentElement.style.overflow = '';
        document.body.classList.remove('immersive-fullscreen-lock');
        document.body.classList.remove('rp-media-viewer-open');
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        if (typeof window.__syncRpHeaderBottom === 'function') {
          requestAnimationFrame(() => window.__syncRpHeaderBottom());
        }
        if (
          window.innerWidth >= 1024 &&
          portalState.currentUser &&
          !portalState.isLaptopMenuUserHidden &&
          !window.isCbtExamActive &&
          typeof window.openAllDeviceNavMenu === 'function'
        ) {
          requestAnimationFrame(() => window.openAllDeviceNavMenu());
        }
      }
    } catch (e) {}
  };

onDomReady(function() {
    const mediaIds = ['reader-modal', 'embedded-image-modal', 'reference-video-modal', 'universal-media-modal'];
    const watchedIds = [
      'active-test-modal',
      'cbt-active-interface',
      ...mediaIds
    ];
    const isElementVisible = (el) => {
      if (!el || !el.isConnected) return false;
      if (el.classList.contains('hidden')) return false;
      const inlineDisp = el.style ? el.style.display : '';
      if (inlineDisp === 'none') return false;
      if (inlineDisp === 'flex' || inlineDisp === 'block' || inlineDisp === 'grid' || inlineDisp === 'inline-flex') {
        return true;
      }
      // Avoid getComputedStyle forced reflow when element is clearly not rendered
      if (el.offsetParent === null && (!el.style || el.style.position !== 'fixed')) return false;
      try {
        const cs = window.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden';
      } catch (_e) {
        return Boolean(inlineDisp && inlineDisp !== 'none');
      }
    };
    let _savedScrollY = null;
    let _lastAnyModalOpen = false;
    let _lastAnyMediaOpen = false;
    let _lastAnyImmersiveOpen = false;
    const isAnyForegroundOverlayOpen = () => {
      // 1. All standard modal backdrops / dialogs (excluding small inline popovers & floating banners)
      const modalNodes = document.querySelectorAll('.modal-backdrop, .modal-overlay, [role="dialog"], [id$="-modal-overlay"], #rp-admin-material-preview-overlay');
      for (let i = 0; i < modalNodes.length; i++) {
        const m = modalNodes[i];
        if (isNonLockingFloatingOverlayId(m.id)) continue;
        if (isElementVisible(m)) return true;
      }
      // 2. Notification drawer & mobile slide-out nav drawer
      const notifDrawer = document.getElementById('notification-center-drawer');
      if (isElementVisible(notifDrawer)) return true;
      const navDrawer = document.getElementById('main-nav-tabs');
      if (navDrawer && navDrawer.classList.contains('menu-open') && !document.body.classList.contains('laptop-menu-docked')) {
        return true;
      }
      // 3. Any dynamically appended fullscreen fixed overlay directly under body (ignore non-locking floating toasts/banners)
      const bodyKids = document.body ? document.body.children : [];
      for (let j = 0; j < bodyKids.length; j++) {
        const ch = bodyKids[j];
        if (!ch || ch.id === 'app-root' || isNonLockingFloatingOverlayId(ch.id)) continue;
        if (ch.tagName !== 'DIV' && ch.tagName !== 'SECTION') continue;
        const pos = ch.style ? ch.style.position : '';
        if (pos !== 'fixed') continue;
        const zIdx = parseInt((ch.style && ch.style.zIndex) || '0', 10) || 0;
        if (zIdx < 8000) continue;
        // Only treat full-viewport overlays (inset: 0 / covering >= 60% of viewport) as blocking modals
        const rect = ch.getBoundingClientRect ? ch.getBoundingClientRect() : null;
        if (rect && (rect.width < window.innerWidth * 0.6 || rect.height < window.innerHeight * 0.6)) continue;
        if (isElementVisible(ch)) return true;
      }
      return false;
    };

    let _syncRaf = 0;
    const syncImmersiveState = () => {
      const anyMediaOpen = mediaIds.some(id => isElementVisible(document.getElementById(id)));
      const anyImmersiveOpen = watchedIds.some(id => isElementVisible(document.getElementById(id))) ||
        document.body.classList.contains('cbt-exam-fullscreen-lock') ||
        document.body.classList.contains('rp-learning-practice-active');
      const anyModalOpen = anyImmersiveOpen || isAnyForegroundOverlayOpen();

      if (anyMediaOpen !== _lastAnyMediaOpen) {
        _lastAnyMediaOpen = anyMediaOpen;
        document.body.classList.toggle('rp-media-viewer-open', anyMediaOpen);
      }
      if (anyImmersiveOpen !== _lastAnyImmersiveOpen) {
        _lastAnyImmersiveOpen = anyImmersiveOpen;
        document.documentElement.classList.toggle('rp-scroll-locked', anyImmersiveOpen);
        if (anyImmersiveOpen) {
          document.body.classList.add('immersive-fullscreen-lock');
          if (typeof closeAllDeviceNavMenu === 'function') closeAllDeviceNavMenu(true);
        } else {
          document.body.classList.remove('immersive-fullscreen-lock');
        }
      }
      if (anyModalOpen !== _lastAnyModalOpen) {
        _lastAnyModalOpen = anyModalOpen;
        document.documentElement.classList.toggle('rp-modal-scroll-locked', anyModalOpen);
        document.body.classList.toggle('rp-modal-scroll-locked', anyModalOpen);
        if (anyModalOpen) {
          if (_savedScrollY === null) {
            _savedScrollY = window.scrollY || document.documentElement.scrollTop || 0;
          }
          const active = document.activeElement;
          if (active && active !== document.body && active !== document.documentElement && typeof active.focus === 'function') {
            window._rpLastModalTriggerEl = active;
          }
          document.documentElement.style.overflow = 'hidden';
          document.body.style.overflow = 'hidden';
        } else {
          document.documentElement.style.overflow = '';
          document.body.style.overflow = '';
          _savedScrollY = null;
          const prevTrigger = window._rpLastModalTriggerEl;
          window._rpLastModalTriggerEl = null;
          if (prevTrigger && prevTrigger.isConnected && typeof prevTrigger.focus === 'function' && !document.body.classList.contains('cbt-exam-fullscreen-lock')) {
            requestAnimationFrame(() => {
              try {
                if (prevTrigger.isConnected && (prevTrigger.offsetParent !== null || prevTrigger.getClientRects().length > 0)) {
                  prevTrigger.focus({ preventScroll: true });
                }
              } catch (_e) {}
            });
          }
        }
      }
    };

    let _syncTimer = 0;
    const scheduleSync = () => {
      if (_syncRaf || _syncTimer) return;
      _syncTimer = setTimeout(() => {
        _syncTimer = 0;
        if (_syncRaf) return;
        _syncRaf = requestAnimationFrame(() => {
          _syncRaf = 0;
          syncImmersiveState();
        });
      }, 60);
    };

    window.syncPortalModalScrollLock = syncImmersiveState;

    const NON_MODAL_CHROME_IDS = {
      'announcement-banner': true,
      'banner-text-content': true,
      'dashboard-custom-promo-banner': true,
      'dashboard-community-invites-banner': true,
      'dashboard-telegram-channel-banner': true,
      'help-telegram-channel-banner': true,
      'footer-active-users': true,
      'footer-total-users': true,
      'footer-total-visits': true,
      'bg-sync-indicator': true,
      'rp-download-progress-hud': true,
      'toast-container': true
    };
    const isOverlayRelevantNode = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (el === document.body) return true;
      const id = el.id || '';
      if (NON_MODAL_CHROME_IDS[id]) return false;
      if (id === 'notification-center-drawer' || id === 'main-nav-tabs' || id === 'active-test-modal' || id === 'cbt-active-interface' || id === 'reader-modal' || id === 'embedded-image-modal' || id === 'reference-video-modal' || id === 'universal-media-modal' || id === 'rp-admin-material-preview-overlay' || id.endsWith('-modal') || id.endsWith('-modal-overlay')) {
        return true;
      }
      const cls = typeof el.className === 'string' ? el.className : '';
      if (cls.includes('modal-backdrop') || cls.includes('modal-overlay') || cls.includes('rp-pro-modal-backdrop')) return true;
      if (el.getAttribute && el.getAttribute('role') === 'dialog' && !isNonLockingFloatingOverlayId(id)) return true;
      if (el.parentNode === document.body && el.style && el.style.position === 'fixed' && !isNonLockingFloatingOverlayId(id)) return true;
      return false;
    };

    if (typeof MutationObserver !== 'undefined' && document.body) {
      const appViewportEl = document.getElementById('app-viewport');
      const LEAF_SKIP_TAGS = new Set(['SPAN', 'I', 'STRONG', 'B', 'EM', 'SMALL', 'SVG', 'PATH', 'TD', 'TH', 'TR', 'LI', 'OPTION', 'INPUT', 'TEXTAREA', 'IMG', 'BR', 'HR', 'LABEL', 'P', 'A']);
      new MutationObserver((mutations) => {
        for (let i = 0; i < mutations.length; i++) {
          const m = mutations[i];
          const tgt = m.target;
          if (m.type === 'attributes') {
            if (tgt && tgt.nodeType === 1 && LEAF_SKIP_TAGS.has(tgt.tagName)) continue;
            if (tgt && tgt.id && NON_MODAL_CHROME_IDS[tgt.id]) continue;
            if (appViewportEl && appViewportEl.contains(tgt) && !isOverlayRelevantNode(tgt)) continue;
            if (isOverlayRelevantNode(tgt)) {
              scheduleSync();
              return;
            }
          } else if (m.type === 'childList') {
            if (tgt === document.body) {
              scheduleSync();
              return;
            }
            // Fast-path: bulk card/table/banner renders inside #app-viewport or non-modal chrome are never top-level modals
            if (tgt && tgt.id && NON_MODAL_CHROME_IDS[tgt.id]) {
              continue;
            }
            if (appViewportEl && appViewportEl.contains(tgt) && !isOverlayRelevantNode(tgt)) {
              continue;
            }
            for (let j = 0; j < m.addedNodes.length; j++) {
              if (isOverlayRelevantNode(m.addedNodes[j])) {
                scheduleSync();
                return;
              }
            }
            for (let j = 0; j < m.removedNodes.length; j++) {
              if (isOverlayRelevantNode(m.removedNodes[j])) {
                scheduleSync();
                return;
              }
            }
          }
        }
      }).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class']
      });
    }

    // Escape key cleanly closes non-exam dismissible overlays/modals/drawers without interrupting active exams
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      if (window.isCbtExamActive || document.body.classList.contains('cbt-exam-fullscreen-lock') || isElementVisible(document.getElementById('active-test-modal'))) {
        return;
      }
      const previewOv = document.getElementById('rp-admin-material-preview-overlay');
      if (isElementVisible(previewOv)) { previewOv.remove(); scheduleSync(); return; }
      const notifDrawer = document.getElementById('notification-center-drawer');
      if (isElementVisible(notifDrawer)) { notifDrawer.style.display = 'none'; scheduleSync(); return; }
      const dismissibleIds = [
        'book-checkout-modal',
        'book-reviews-modal',
        'book-refund-modal',
        'rp-fee-receipt-modal',
        'transcribe-exam-select-modal',
        'today-full-leaderboard-modal',
        'official-certificate-modal',
        'learning-ephemeral-rule-modal',
        'shorthand-pad-lightbox-modal',
        'embedded-image-modal'
      ];
      for (let i = 0; i < dismissibleIds.length; i++) {
        const m = document.getElementById(dismissibleIds[i]);
        if (isElementVisible(m)) {
          m.style.display = 'none';
          scheduleSync();
          return;
        }
      }
    });

    syncImmersiveState();
  });

window.syncTelegramConfigInputsFromState = function(cfgObj) {
    const cfg = cfgObj || window._rpTelegramChannelConfig || null;
    const tokEl = document.getElementById('suite-telegram-bot-token');
    const autoEl = document.getElementById('suite-telegram-auto-send-toggle');
    // Never auto-refill typed link/chat inputs unless explicitly editing (#1)
    if (!window._isEditingTelegramConfig) {
      const linkEl = document.getElementById('suite-telegram-channel-link');
      const chatEl = document.getElementById('suite-telegram-chat-id');
      if (linkEl && document.activeElement !== linkEl) linkEl.value = '';
      if (chatEl && document.activeElement !== chatEl) chatEl.value = '';
    }
    if (tokEl && document.activeElement !== tokEl) {
      tokEl.value = '';
      tokEl.placeholder = (cfg && cfg.hasBotToken)
        ? '🔒 Bot Token Saved on Server (paste new token only to replace)'
        : '🤖 Telegram Bot Token (123456:ABC-DEF...)';
    }
    if (autoEl && cfg && typeof cfg.autoSendEnabled === 'boolean') {
      autoEl.checked = cfg.autoSendEnabled;
    }
  };

window.populateTelegramBatchDropdowns = function() {
    const cfg = window._rpTelegramChannelConfig || {};
    const batchChannels = Array.isArray(cfg.batchChannels) ? cfg.batchChannels : [];
    const batches = typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : ['RP-Trail'];

    const batchSel = document.getElementById('suite-telegram-batch-select');
    const waBatchSel = document.getElementById('suite-whatsapp-batch-select');
    const waCfg = typeof window.getWhatsAppGroupConfig === 'function' ? window.getWhatsAppGroupConfig() : { batchGroups: [] };
    const waGroups = Array.isArray(waCfg.batchGroups) ? waCfg.batchGroups : [];
    const allBatchNames = Array.from(new Set([
      ...batches,
      ...batchChannels.map(c => c.batchName).filter(Boolean),
      ...waGroups.map(g => g.batchName).filter(Boolean)
    ]));
    if (batchSel) {
      const prev = batchSel.value || '';
      batchSel.innerHTML = `<option value="">-- Select Batch --</option>` +
        allBatchNames.map(b => `<option value="${escapeHtml(b)}">👥 ${escapeHtml(b)}</option>`).join('');
      if ([...batchSel.options].some(o => o.value === prev)) batchSel.value = prev;
    }
    if (waBatchSel) {
      const prevWa = waBatchSel.value || '';
      waBatchSel.innerHTML = `<option value="">-- Select Batch --</option>` +
        allBatchNames.map(b => `<option value="${escapeHtml(b)}">👥 ${escapeHtml(b)}</option>`).join('');
      if ([...waBatchSel.options].some(o => o.value === prevWa)) waBatchSel.value = prevWa;
    }

    const targetSel = document.getElementById('suite-telegram-broadcast-target');
    if (targetSel) {
      const prevT = targetSel.value || 'COMMON';
      const batchOpts = batchChannels
        .filter(c => c && c.batchName && (c.chatId || c.channelLink))
        .map(c => `<option value="BATCH:${escapeHtml(c.batchName)}">🎯 Batch: ${escapeHtml(c.batchName)}</option>`)
        .join('');
      targetSel.innerHTML =
        `<option value="COMMON">🌐 Common Channel</option>` +
        `<option value="ALL_CHANNELS">📡 All Channels (Common + Batches)</option>` +
        batchOpts;
      if ([...targetSel.options].some(o => o.value === prevT)) targetSel.value = prevT;
    }
  };

window.renderSavedTelegramConfigSummary = function() {
    const box = document.getElementById('suite-telegram-saved-config-box');
    const batchListBox = document.getElementById('suite-telegram-batch-channels-list');
    const badgeEl = document.getElementById('suite-telegram-auto-badge');
    const autoEl = document.getElementById('suite-telegram-auto-send-toggle');
    let cfg = window._rpTelegramChannelConfig || null;
    const srv = (portalState.adminData && portalState.adminData.telegramConfig)
      || (portalState.globalData && portalState.globalData.telegramConfig)
      || null;
    if (srv && (srv.channelLink || srv.chatId || srv.hasBotToken || srv.botTokenConfigured || (Array.isArray(srv.batchChannels) && srv.batchChannels.length > 0))) {
      cfg = {
        channelLink: String(srv.channelLink ?? (cfg && cfg.channelLink) ?? '').trim(),
        chatId: String(srv.chatId ?? (cfg && cfg.chatId) ?? '').trim(),
        hasBotToken: Boolean(srv.hasBotToken || srv.botTokenConfigured || (cfg && cfg.hasBotToken)),
        autoSendEnabled: srv.autoSendEnabled !== undefined ? Boolean(srv.autoSendEnabled) : (cfg ? cfg.autoSendEnabled !== false : true),
        telegramAutoTime: String(srv.telegramAutoTime ?? (cfg && cfg.telegramAutoTime) ?? '').trim(),
        emailAutoSendEnabled: srv.emailAutoSendEnabled !== undefined ? Boolean(srv.emailAutoSendEnabled) : (cfg ? cfg.emailAutoSendEnabled !== false : true),
        emailAutoTime: String(srv.emailAutoTime ?? (cfg && cfg.emailAutoTime) ?? '').trim(),
        batchChannels: Array.isArray(srv.batchChannels) ? srv.batchChannels : (cfg && Array.isArray(cfg.batchChannels) ? cfg.batchChannels : []),
        updatedAt: srv.updatedAt || (cfg && cfg.updatedAt) || ''
      };
      window._rpTelegramChannelConfig = cfg;
      try { localStorage.setItem('rp_telegram_channel_config_v1', JSON.stringify(cfg)); } catch (e) {}
    } else if (!cfg) {
      try {
        cfg = JSON.parse(localStorage.getItem('rp_telegram_channel_config_v1') || 'null');
      } catch (e) {}
    }

    const autoEnabled = cfg ? (cfg.autoSendEnabled !== false) : true;
    const emailAutoEnabled = cfg ? (cfg.emailAutoSendEnabled !== false) : true;
    if (autoEl) autoEl.checked = autoEnabled;
    const emailAutoEl = document.getElementById('suite-email-auto-send-toggle');
    if (emailAutoEl) emailAutoEl.checked = emailAutoEnabled;
    const tgStopBtn = document.getElementById('suite-telegram-auto-stop-btn');
    if (tgStopBtn) tgStopBtn.textContent = autoEnabled ? 'Active' : 'Paused';
    const emStopBtn = document.getElementById('suite-email-auto-stop-btn');
    if (emStopBtn) emStopBtn.textContent = emailAutoEnabled ? 'Active' : 'Paused';
    if (badgeEl) {
      badgeEl.innerText = autoEnabled ? '⚡ Telegram Auto-Dispatch On' : '⏸️ Telegram Auto-Dispatch Paused';
      badgeEl.style.background = autoEnabled ? 'rgba(16,185,129,0.15)' : 'rgba(148,163,184,0.2)';
      badgeEl.style.color = autoEnabled ? '#059669' : 'var(--text-muted)';
    }

    window.syncTelegramConfigInputsFromState(cfg);
    window.populateTelegramBatchDropdowns();

    if (box) {
      if (!cfg || (!cfg.channelLink && !cfg.chatId && !cfg.hasBotToken)) {
        box.innerHTML = `<div style="padding:10px 12px; border-radius:10px; border:1px dashed var(--border); font-size:11.5px; color:var(--text-muted); background:var(--bg);">No Common Telegram Channel saved yet. Enter Channel Link, Chat ID, and Bot Token above, then click <strong>Save Common &amp; Bot</strong>.</div>`;
      } else {
        const safeLinkUrl = rpSanitizeUrl(cfg.channelLink || '');
        const safeLink = safeLinkUrl ? escapeHtml(safeLinkUrl) : '';
        const safeChat = cfg.chatId ? escapeHtml(cfg.chatId) : '-';
        const tokenBadge = cfg.hasBotToken
          ? `<span style="color:#059669; font-weight:800; background:rgba(16,185,129,0.12); padding:2px 7px; border-radius:999px; font-size:10.5px;">🔒 Bot Active</span>`
          : `<span style="color:#d97706; font-weight:800; background:rgba(245,158,11,0.14); padding:2px 7px; border-radius:999px; font-size:10.5px;">⚠️ Bot Token Missing</span>`;

        box.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding:10px 12px; border-radius:10px; border:1px solid rgba(2,132,199,0.35); background:linear-gradient(135deg, rgba(2,132,199,0.08), rgba(15,118,110,0.06)); font-size:11.5px;">
            <div style="min-width:min(100%, 200px); flex:1; line-height:1.55;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:2px;">
                <span style="font-weight:900; color:#0284c7;"><i class="fa-solid fa-globe"></i> Common Channel</span>
                ${tokenBadge}
              </div>
              <div style="word-break:break-all;"><strong>Link:</strong> ${safeLink ? `<a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="color:#0284c7; font-weight:700; text-decoration:underline;">${safeLink}</a>` : '<span style="color:var(--text-muted);">Not set</span>'}</div>
              <div><strong>Chat ID:</strong> <code class="mono-num" style="background:var(--surface); padding:1px 6px; border-radius:5px; border:1px solid var(--border);">${safeChat}</code></div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
              <button type="button" class="btn rp-outline-action-btn btn-sm" style="padding:5px 11px; font-size:11px;" onclick="window.editAdminTelegramChannelConfig()">
                <i class="fa-solid fa-pen-to-square"></i> Edit
              </button>
              <button type="button" class="btn rp-soft-danger-btn btn-sm" style="padding:5px 11px; font-size:11px;" onclick="window.clearAdminTelegramChannelConfig()">
                <i class="fa-solid fa-trash-can"></i> Delete
              </button>
            </div>
          </div>
        `;
      }
    }

    if (batchListBox) {
      const batchChannels = (cfg && Array.isArray(cfg.batchChannels)) ? cfg.batchChannels : [];
      const commonChatNorm = String((cfg && cfg.chatId) || '').trim();
      if (batchChannels.length === 0) {
        batchListBox.innerHTML = `<div style="padding:9px 12px; border-radius:10px; border:1px dashed var(--border); font-size:11px; color:var(--text-muted); background:var(--bg);">No batch-specific Telegram channels configured yet. Select a batch above to link its dedicated Telegram channel or group.</div>`;
      } else {
        batchListBox.innerHTML = batchChannels.map(ch => {
          const safeIdJs = escapeHtml(String(ch.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
          const bName = escapeHtml(String(ch.batchName || 'Batch'));
          const link = rpSanitizeUrl(String(ch.channelLink || '').trim());
          const safeLink = link ? escapeHtml(link) : '';
          const rawChatId = String(ch.chatId || '').trim();
          const chatId = escapeHtml(rawChatId || '-');
          const isDuplicateCommon = Boolean(commonChatNorm && rawChatId && rawChatId === commonChatNorm);
          return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding:9px 12px; border-radius:10px; border:1px solid ${isDuplicateCommon ? 'rgba(217,119,6,0.45)' : 'rgba(79,70,229,0.28)'}; background:${isDuplicateCommon ? 'rgba(245,158,11,0.06)' : 'linear-gradient(135deg, rgba(79,70,229,0.06), rgba(13,148,136,0.05))'}; font-size:11.5px;">
              <div style="min-width:min(100%, 190px); flex:1; line-height:1.5;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-weight:900; color:#4f46e5;">
                  <span><i class="fa-solid fa-layer-group"></i> ${bName}</span>
                  ${isDuplicateCommon ? `<span class="rp-warn-chip" title="Same Chat ID as Common Channel may cause duplicate alerts"><i class="fa-solid fa-triangle-exclamation"></i> Same Chat ID as Common Channel</span>` : ''}
                </div>
                <div style="word-break:break-all;"><strong>Link:</strong> ${safeLink ? `<a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="color:#0284c7; font-weight:700; text-decoration:underline;">${safeLink}</a>` : '<span style="color:var(--text-muted);">-</span>'}</div>
                <div><strong>Chat ID:</strong> <code class="mono-num" style="background:var(--surface); padding:1px 6px; border-radius:5px; border:1px solid var(--border);">${chatId}</code></div>
              </div>
              <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <button type="button" class="btn rp-outline-action-btn btn-sm" style="padding:4px 10px; font-size:11px;" onclick="window.editAdminBatchTelegramChannel('${safeIdJs}')">
                  <i class="fa-solid fa-pen-to-square"></i> Edit
                </button>
                <button type="button" class="btn rp-soft-danger-btn btn-sm" style="padding:4px 10px; font-size:11px;" onclick="window.deleteAdminBatchTelegramChannel('${safeIdJs}')">
                  <i class="fa-solid fa-trash-can"></i> Delete
                </button>
              </div>
            </div>
          `;
        }).join('');
      }
    }
  };

window.testAdminTelegramBotConnection = async function() {
    const stEl = document.getElementById('suite-telegram-status');
    const chatId = (document.getElementById('suite-telegram-chat-id')?.value || '').trim() || (window._rpTelegramChannelConfig?.chatId || '');
    if (!chatId && !window._rpTelegramChannelConfig?.hasBotToken) {
      if (typeof showToast === 'function') showToast('Enter a Chat ID and save your Bot Token first.', 'warning');
      return;
    }
    if (stEl) { stEl.style.color = 'var(--primary)'; stEl.textContent = 'Sending test ping to Telegram bot…'; }
    try {
      const res = await apiCall('sendTelegramAlert', {
        targetScope: 'COMMON',
        chatId,
        message: '✅ Test ping from RP Skill Admin Control Center — Telegram bot connection is active.'
      }, false);
      if (res && res.success) {
        if (stEl) { stEl.style.color = '#059669'; stEl.textContent = 'Bot test succeeded — message delivered to Common Channel.'; }
        if (typeof showToast === 'function') showToast('Telegram bot test message delivered.');
      } else {
        if (stEl) { stEl.style.color = '#dc2626'; stEl.textContent = (res && res.message) || 'Telegram test failed. Check Bot Token and Chat ID.'; }
        if (typeof showToast === 'function') showToast((res && res.message) || 'Telegram bot test failed.', true);
      }
    } catch (_e) {
      if (stEl) { stEl.style.color = '#dc2626'; stEl.textContent = 'Unable to reach Telegram test endpoint.'; }
    }
  };

window.testAdminWebhookConnection = async function() {
    if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
      if (typeof showToast === 'function') showToast('Only Superadmin can test alert webhooks.', true);
      return;
    }
    const urlEl = document.getElementById('suite-whatsapp-webhook-url') || document.getElementById('suite-whatsapp-common-link');
    const stEl = document.getElementById('suite-whatsapp-group-status');
    const urlVal = (urlEl?.value || '').trim();
    if (!urlVal) {
      if (typeof showToast === 'function') showToast('Enter a WhatsApp / Webhook link first before testing.', 'warning');
      return;
    }
    if (!/^https?:\/\//i.test(urlVal)) {
      if (typeof showToast === 'function') showToast('Webhook / Link URL must start with https:// or http://', true);
      return;
    }
    if (stEl) { stEl.style.color = 'var(--primary)'; stEl.textContent = 'Checking webhook URL reachability…'; }
    try {
      const res = await apiCall('testAlertWebhook', { webhookUrl: urlVal }, true);
      if (res && res.success) {
        if (stEl) { stEl.style.color = '#059669'; stEl.textContent = res.message || 'Webhook test responded successfully.'; }
        if (typeof showToast === 'function') showToast('Webhook test succeeded.');
      } else {
        if (stEl) { stEl.style.color = '#d97706'; stEl.textContent = (res && res.message) || 'Link format is valid. Server webhook test returned no confirmation.'; }
      }
    } catch (_e) {
      if (stEl) { stEl.style.color = '#d97706'; stEl.textContent = 'Link format is valid. Configure server webhook handler to verify delivery.'; }
    }
  };

window.editAdminTelegramChannelConfig = function() {
    window._isEditingTelegramConfig = true;
    if (typeof window.switchAdminTab === 'function') {
      window.switchAdminTab('scheduled-alerts');
    }
    let cfg = window._rpTelegramChannelConfig || null;
    if (!cfg) {
      try { cfg = JSON.parse(localStorage.getItem('rp_telegram_channel_config_v1') || '{}'); } catch (e) { cfg = {}; }
    }
    const linkEl = document.getElementById('suite-telegram-channel-link');
    const chatEl = document.getElementById('suite-telegram-chat-id');
    const tokEl = document.getElementById('suite-telegram-bot-token');
    const autoEl = document.getElementById('suite-telegram-auto-send-toggle');
    const saveBtn = document.getElementById('suite-telegram-save-btn');
    const cancelBtn = document.getElementById('suite-telegram-cancel-edit-btn');

    if (linkEl) linkEl.value = cfg.channelLink || '';
    if (chatEl) chatEl.value = cfg.chatId || '';
    if (tokEl) {
      tokEl.value = '';
      tokEl.placeholder = cfg.hasBotToken
        ? '🔒 Keep existing token (or paste new token to update)'
        : '🤖 Telegram Bot Token (123456:ABC-DEF...)';
    }
    if (autoEl && typeof cfg.autoSendEnabled === 'boolean') autoEl.checked = cfg.autoSendEnabled;
    if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-check"></i> Update Common &amp; Bot';
    if (cancelBtn) cancelBtn.style.display = 'inline-flex';
    if (linkEl) {
      linkEl.focus();
      linkEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (typeof showToast === 'function') showToast('✏️ Loaded Common Telegram config into fields. Update and click Save.');
  };

window.cancelEditAdminTelegramChannelConfig = function() {
    window._isEditingTelegramConfig = false;
    const linkEl = document.getElementById('suite-telegram-channel-link');
    const chatEl = document.getElementById('suite-telegram-chat-id');
    const tokEl = document.getElementById('suite-telegram-bot-token');
    const saveBtn = document.getElementById('suite-telegram-save-btn');
    const cancelBtn = document.getElementById('suite-telegram-cancel-edit-btn');
    if (linkEl) linkEl.value = '';
    if (chatEl) chatEl.value = '';
    if (tokEl) tokEl.value = '';
    window.syncTelegramConfigInputsFromState(window._rpTelegramChannelConfig || null);
    if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Common &amp; Bot';
    if (cancelBtn) cancelBtn.style.display = 'none';
  };

window.clearAdminTelegramChannelConfig = function(skipConfirm = false) {
    if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
      if (typeof showToast === 'function') showToast('Only Superadmin can remove the common Telegram channel.', true);
      return;
    }
    if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
      window.rpConfirmDelete('Delete Common Telegram Channel?', 'Remove the saved Common Telegram Channel Link and Chat ID? (Batch channels remain preserved unless deleted separately.)', () => window.clearAdminTelegramChannelConfig(true));
      return;
    }
    window._isEditingTelegramConfig = false;
    const prev = window._rpTelegramChannelConfig || {};
    const nextCfg = {
      channelLink: '',
      chatId: '',
      hasBotToken: Boolean(prev.hasBotToken),
      autoSendEnabled: prev.autoSendEnabled !== false,
      batchChannels: Array.isArray(prev.batchChannels) ? prev.batchChannels : [],
      updatedAt: new Date().toISOString()
    };
    window._rpTelegramChannelConfig = nextCfg;
    if (portalState.adminData) portalState.adminData.telegramConfig = { ...nextCfg };
    if (portalState.globalData) portalState.globalData.telegramConfig = { ...nextCfg };
    try { localStorage.setItem('rp_telegram_channel_config_v1', JSON.stringify(nextCfg)); } catch (e) {}
    if (typeof apiCall === 'function') {
      apiCall('saveTelegramWebhookConfig', {
        deleteCommonChannel: true,
        channelLink: '',
        chatId: '',
        autoSendEnabled: nextCfg.autoSendEnabled
      }, true).then((res) => {
        if (res && res.telegramConfig) window.hydrateTelegramConfigFromServer(res.telegramConfig);
      });
    }
    window.cancelEditAdminTelegramChannelConfig();
    window.renderSavedTelegramConfigSummary();
    if (typeof window.renderWebsiteTelegramChannelBanner === 'function') {
      window.renderWebsiteTelegramChannelBanner();
    }
    const stEl = document.getElementById('suite-telegram-status');
    if (stEl) stEl.innerHTML = '🗑️ Common Telegram channel removed.';
    if (typeof showToast === 'function') showToast('🗑️ Common Telegram channel deleted.');
  };

window.checkAdminBatchTelegramDupWarning = function(_el) {
  try {
    const warnEl = document.getElementById('suite-telegram-batch-dup-warn');
    if (!warnEl) return;
    const normLink = (v) => String(v || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
    const commonId = String(document.getElementById('suite-telegram-chat-id')?.value || '').trim().toLowerCase();
    const commonLink = normLink(document.getElementById('suite-telegram-channel-link')?.value || '');
    const batchId = String(document.getElementById('suite-telegram-batch-chat-id')?.value || '').trim().toLowerCase();
    const batchLink = normLink(document.getElementById('suite-telegram-batch-link')?.value || '');
    const dupId = Boolean(batchId && commonId && batchId === commonId);
    const dupLink = Boolean(batchLink && commonLink && batchLink === commonLink);
    warnEl.style.display = (dupId || dupLink) ? 'block' : 'none';
  } catch (_e) {}
};

window.saveAdminBatchTelegramChannel = async function() {
    if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
      if (typeof showToast === 'function') showToast('Only Superadmin can update batch Telegram channels.', true);
      return;
    }
    return rpWithActionLock('adm_save_batch_tg', null, async () => {
    const editIdEl = document.getElementById('suite-telegram-batch-edit-id');
    const batchSel = document.getElementById('suite-telegram-batch-select');
    const linkEl = document.getElementById('suite-telegram-batch-link');
    const chatEl = document.getElementById('suite-telegram-batch-chat-id');
    const stEl = document.getElementById('suite-telegram-status');

    const editId = ((editIdEl || {}).value || '').trim();
    const batchName = ((batchSel || {}).value || '').trim();
    const channelLink = ((linkEl || {}).value || '').trim();
    const chatId = ((chatEl || {}).value || '').trim();

    if (!batchName) {
      if (typeof showToast === 'function') showToast('⚠️ Please select a batch first.');
      return;
    }
    if (!channelLink && !chatId) {
      if (typeof showToast === 'function') showToast('⚠️ Enter the Batch Telegram Channel Link or Chat ID.');
      return;
    }

    if (stEl) stEl.innerHTML = '<span class="mini-spin"></span> Saving batch Telegram channel...';
    let res = null;
    try {
      if (typeof apiCall === 'function') {
        res = await apiCall('saveTelegramWebhookConfig', {
          upsertBatchChannel: {
            id: editId || ('TGCH-' + Date.now()),
            batchName,
            label: batchName,
            channelLink,
            chatId,
            enabled: true
          }
        }, true);
      }
      if (res && res.telegramConfig) {
        window.hydrateTelegramConfigFromServer(res.telegramConfig);
      } else {
        const cur = window._rpTelegramChannelConfig || { channelLink: '', chatId: '', hasBotToken: false, autoSendEnabled: true, batchChannels: [] };
        const list = Array.isArray(cur.batchChannels) ? cur.batchChannels.slice() : [];
        const entry = { id: editId || ('TGCH-' + Date.now()), batchName, label: batchName, channelLink, chatId, enabled: true };
        const idx = list.findIndex(c => (editId && String(c.id) === String(editId)) || String(c.batchName || '').toLowerCase() === batchName.toLowerCase());
        if (idx >= 0) list[idx] = entry;
        else list.push(entry);
        cur.batchChannels = list;
        window.hydrateTelegramConfigFromServer(cur);
      }
      if (res && res.success === false) {
        const err = res.message || 'Could not save batch Telegram channel.';
        if (stEl) stEl.innerHTML = `❌ <span style="color:#dc2626; font-weight:700;">${escapeHtml(err)}</span>`;
        if (typeof showToast === 'function') showToast('❌ ' + err);
      } else {
        if (stEl) stEl.innerHTML = `✅ Saved Telegram channel for batch <strong>${escapeHtml(batchName)}</strong>.`;
        if (typeof showToast === 'function') showToast(`✅ Saved Telegram channel for ${batchName}!`);
      }
    } catch (_err) {
      if (stEl) stEl.innerHTML = '❌ <span style="color:#dc2626; font-weight:700;">Network error saving batch Telegram channel.</span>';
      if (typeof showToast === 'function') showToast('❌ Could not save batch channel.');
    } finally {
      // Requirement #1: Always clear form inputs after save/post (success or failure)
      window.cancelEditAdminBatchTelegramChannel();
    }
    });
  };

window.editAdminBatchTelegramChannel = function(channelId) {
    const cfg = window._rpTelegramChannelConfig || {};
    const list = Array.isArray(cfg.batchChannels) ? cfg.batchChannels : [];
    const target = list.find(c => String(c.id) === String(channelId));
    if (!target) return;
    if (typeof window.switchAdminTab === 'function') {
      window.switchAdminTab('scheduled-alerts');
    }
    window.populateTelegramBatchDropdowns();
    const editIdEl = document.getElementById('suite-telegram-batch-edit-id');
    const batchSel = document.getElementById('suite-telegram-batch-select');
    const linkEl = document.getElementById('suite-telegram-batch-link');
    const chatEl = document.getElementById('suite-telegram-batch-chat-id');
    const saveBtn = document.getElementById('suite-telegram-batch-save-btn');
    const cancelBtn = document.getElementById('suite-telegram-batch-cancel-btn');
    if (editIdEl) editIdEl.value = String(target.id || '');
    if (batchSel) {
      const targetBatch = String(target.batchName || '').trim();
      if (targetBatch && !Array.from(batchSel.options).some(o => o.value === targetBatch)) {
        const opt = document.createElement('option');
        opt.value = targetBatch;
        opt.textContent = targetBatch;
        batchSel.appendChild(opt);
      }
      batchSel.value = targetBatch;
    }
    if (linkEl) linkEl.value = String(target.channelLink || '');
    if (chatEl) chatEl.value = String(target.chatId || '');
    if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-check"></i> Update Batch Channel';
    if (cancelBtn) cancelBtn.style.display = 'inline-flex';
    if (linkEl) {
      linkEl.focus();
      linkEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (typeof showToast === 'function') showToast(`✏️ Editing Telegram channel for ${target.batchName}.`);
  };

window.cancelEditAdminBatchTelegramChannel = function() {
    const editIdEl = document.getElementById('suite-telegram-batch-edit-id');
    const batchSel = document.getElementById('suite-telegram-batch-select');
    const linkEl = document.getElementById('suite-telegram-batch-link');
    const chatEl = document.getElementById('suite-telegram-batch-chat-id');
    const saveBtn = document.getElementById('suite-telegram-batch-save-btn');
    const cancelBtn = document.getElementById('suite-telegram-batch-cancel-btn');
    if (editIdEl) editIdEl.value = '';
    if (batchSel) batchSel.value = '';
    if (linkEl) linkEl.value = '';
    if (chatEl) chatEl.value = '';
    if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Save Batch Channel';
    if (cancelBtn) cancelBtn.style.display = 'none';
  };

window.deleteAdminBatchTelegramChannel = async function(channelId, skipConfirm = false) {
    if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
      if (typeof showToast === 'function') showToast('Only Superadmin can delete batch Telegram channels.', true);
      return;
    }
    if (!channelId) return;
    if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
      window.rpConfirmDelete('Delete Batch Telegram Channel?', 'Remove this batch Telegram channel mapping?', () => window.deleteAdminBatchTelegramChannel(channelId, true));
      return;
    }
    const cur = window._rpTelegramChannelConfig || {};
    const remaining = (Array.isArray(cur.batchChannels) ? cur.batchChannels : []).filter(c => String(c.id) !== String(channelId));
    cur.batchChannels = remaining;
    window._rpTelegramChannelConfig = cur;
    try { localStorage.setItem('rp_telegram_channel_config_v1', JSON.stringify(cur)); } catch (e) {}
    if (typeof apiCall === 'function') {
      const res = await apiCall('saveTelegramWebhookConfig', { deleteBatchChannelId: channelId }, true);
      if (res && res.telegramConfig) {
        window.hydrateTelegramConfigFromServer(res.telegramConfig);
      }
    }
    window.cancelEditAdminBatchTelegramChannel();
    window.renderSavedTelegramConfigSummary();
    if (typeof window.renderWebsiteTelegramChannelBanner === 'function') {
      window.renderWebsiteTelegramChannelBanner();
    }
    if (typeof showToast === 'function') showToast('🗑️ Batch Telegram channel deleted.');
  };

window.hydrateTelegramConfigFromServer = function(serverCfg) {
    try {
      if (!serverCfg || typeof serverCfg !== 'object') return;
      let prev = {};
      try {
        prev = JSON.parse(localStorage.getItem('rp_telegram_channel_config_v1') || '{}') || {};
      } catch (e) { prev = {}; }
      const merged = {
        channelLink: String(serverCfg.channelLink ?? prev.channelLink ?? '').trim(),
        chatId: String(serverCfg.chatId ?? prev.chatId ?? '').trim(),
        hasBotToken: Boolean(serverCfg.hasBotToken ?? serverCfg.botTokenConfigured ?? prev.hasBotToken),
        autoSendEnabled: serverCfg.autoSendEnabled !== undefined
          ? Boolean(serverCfg.autoSendEnabled)
          : (prev.autoSendEnabled !== undefined ? Boolean(prev.autoSendEnabled) : true),
        telegramAutoTime: String(serverCfg.telegramAutoTime ?? prev.telegramAutoTime ?? '').trim(),
        emailAutoSendEnabled: serverCfg.emailAutoSendEnabled !== undefined
          ? Boolean(serverCfg.emailAutoSendEnabled)
          : (prev.emailAutoSendEnabled !== undefined ? Boolean(prev.emailAutoSendEnabled) : true),
        emailAutoTime: String(serverCfg.emailAutoTime ?? prev.emailAutoTime ?? '').trim(),
        enabled: Boolean(serverCfg.enabled ?? (serverCfg.channelLink || serverCfg.chatId)),
        batchChannels: Array.isArray(serverCfg.batchChannels)
          ? serverCfg.batchChannels
          : (Array.isArray(prev.batchChannels) ? prev.batchChannels : []),
        updatedAt: serverCfg.updatedAt || prev.updatedAt || new Date().toISOString()
      };
      window._rpTelegramChannelConfig = merged;
      try { localStorage.setItem('rp_telegram_channel_config_v1', JSON.stringify(merged)); } catch (e) {}
      try {
        const tgToggle = document.getElementById('suite-telegram-auto-send-toggle');
        const emToggle = document.getElementById('suite-email-auto-send-toggle');
        const tgTimeEl = document.getElementById('suite-telegram-auto-time-input');
        const emTimeEl = document.getElementById('suite-email-auto-time-input');
        const tgStopBtn = document.getElementById('suite-telegram-auto-stop-btn');
        const emStopBtn = document.getElementById('suite-email-auto-stop-btn');
        if (tgToggle) tgToggle.checked = Boolean(merged.autoSendEnabled);
        if (emToggle) emToggle.checked = Boolean(merged.emailAutoSendEnabled);
        if (tgTimeEl) tgTimeEl.value = /^\d{2}:\d{2}$/.test(merged.telegramAutoTime) ? merged.telegramAutoTime : '';
        if (emTimeEl) emTimeEl.value = /^\d{2}:\d{2}$/.test(merged.emailAutoTime) ? merged.emailAutoTime : '';
        if (tgStopBtn) tgStopBtn.textContent = merged.autoSendEnabled ? 'Pause' : 'Restart';
        if (emStopBtn) emStopBtn.textContent = merged.emailAutoSendEnabled ? 'Pause' : 'Restart';
      } catch (_syncErr) {}
      if (portalState.adminData) {
        portalState.adminData.telegramConfig = { ...merged };
      }
      if (portalState.globalData) {
        portalState.globalData.telegramConfig = { ...merged };
      }
      if (serverCfg.whatsappCommonLink !== undefined || Array.isArray(serverCfg.whatsappBatchGroups)) {
        const prevWa = typeof window.getWhatsAppGroupConfig === 'function' ? window.getWhatsAppGroupConfig() : {};
        const nextWa = {
          commonLink: String(serverCfg.whatsappCommonLink ?? prevWa.commonLink ?? '').trim(),
          batchGroups: Array.isArray(serverCfg.whatsappBatchGroups) ? serverCfg.whatsappBatchGroups : (Array.isArray(prevWa.batchGroups) ? prevWa.batchGroups : []),
          autoInviteNewUsers: serverCfg.autoInviteNewUsers !== undefined ? Boolean(serverCfg.autoInviteNewUsers) : (prevWa.autoInviteNewUsers !== false),
          autoInviteBatchJoin: serverCfg.autoInviteBatchJoin !== undefined ? Boolean(serverCfg.autoInviteBatchJoin) : (prevWa.autoInviteBatchJoin !== false),
          updatedAt: serverCfg.updatedAt || new Date().toISOString()
        };
        window._rpWhatsAppGroupConfig = nextWa;
        try { localStorage.setItem('rp_whatsapp_group_config_v1', JSON.stringify(nextWa)); } catch (_e) {}
        if (typeof window.renderSavedWhatsAppGroupConfigSummary === 'function') window.renderSavedWhatsAppGroupConfigSummary();
      }
      if (typeof window.renderSavedTelegramConfigSummary === 'function') {
        window.renderSavedTelegramConfigSummary();
      }
      if (typeof window.renderWebsiteTelegramChannelBanner === 'function') {
        window.renderWebsiteTelegramChannelBanner();
      }
    } catch (e) {}
  };

window.toggleSuiteChannelAutoSend = async function(channel, forceVal) {
    if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
      if (typeof showToast === 'function') showToast('Only Superadmin can change auto-alert schedules.', true);
      return;
    }
    const isTg = channel === 'telegram';
    const chk = document.getElementById(isTg ? 'suite-telegram-auto-send-toggle' : 'suite-email-auto-send-toggle');
    const nextVal = typeof forceVal === 'boolean' ? forceVal : !(chk ? chk.checked : true);
    if (chk) chk.checked = nextVal;
    await window.saveAdminTelegramChannelConfig(true);
    if (typeof showToast === 'function') {
      showToast(`${isTg ? 'Telegram' : 'Email'} Auto-Alert ${nextVal ? 'restarted (ON)' : 'paused (OFF)'}.`);
    }
  };

window.saveAdminTelegramChannelConfig = async function(silentToggle = false) {
    if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
      if (!silentToggle && typeof showToast === 'function') showToast('Only Superadmin can save Telegram channel settings.', true);
      return;
    }
    return rpWithActionLock('adm_save_common_tg', null, async () => {
    const linkEl = document.getElementById('suite-telegram-channel-link');
    const chatEl = document.getElementById('suite-telegram-chat-id');
    const botTokenEl = document.getElementById('suite-telegram-bot-token');
    const autoSendEl = document.getElementById('suite-telegram-auto-send-toggle');
    const emailAutoEl = document.getElementById('suite-email-auto-send-toggle');
    const tgAutoTimeEl = document.getElementById('suite-telegram-auto-time-input');
    const emailAutoTimeEl = document.getElementById('suite-email-auto-time-input');
    const stEl = document.getElementById('suite-telegram-status');

    let prev = window._rpTelegramChannelConfig || {};
    if (!prev || (!prev.channelLink && !prev.chatId && !Array.isArray(prev.batchChannels))) {
      try {
        prev = JSON.parse(localStorage.getItem('rp_telegram_channel_config_v1') || '{}') || {};
      } catch (e) { prev = {}; }
    }

    const typedLink = ((linkEl || {}).value || '').trim();
    const typedChatId = ((chatEl || {}).value || '').trim();
    const botToken = ((botTokenEl || {}).value || '').trim();
    const autoSendEnabled = autoSendEl ? Boolean(autoSendEl.checked) : true;
    const emailAutoSendEnabled = emailAutoEl ? Boolean(emailAutoEl.checked) : true;
    const telegramAutoTime = tgAutoTimeEl
      ? (/^\d{2}:\d{2}$/.test(String(tgAutoTimeEl.value || '').trim()) ? String(tgAutoTimeEl.value).trim() : '')
      : String(prev.telegramAutoTime || '');
    const emailAutoTime = emailAutoTimeEl
      ? (/^\d{2}:\d{2}$/.test(String(emailAutoTimeEl.value || '').trim()) ? String(emailAutoTimeEl.value).trim() : '')
      : String(prev.emailAutoTime || '');

    const isExplicitEdit = Boolean(window._isEditingTelegramConfig);
    const channelLink = silentToggle ? (prev.channelLink || '') : (isExplicitEdit ? typedLink : (typedLink || prev.channelLink || ''));
    const chatId = silentToggle ? (prev.chatId || '') : (isExplicitEdit ? typedChatId : (typedChatId || prev.chatId || ''));

    if (!silentToggle && !isExplicitEdit && !typedLink && !typedChatId && !botToken) {
      if (typeof showToast === 'function') showToast('⚠️ Enter a Telegram Channel Link, Chat ID, or Bot Token to save.');
      return;
    }
    if (!silentToggle && isExplicitEdit && !typedLink && !typedChatId && !botToken && !prev.hasBotToken) {
      if (typeof showToast === 'function') showToast('⚠️ Enter a Telegram Channel Link, Chat ID, or Bot Token to save (or click Delete to remove).');
      return;
    }

    const prevHasToken = Boolean(prev.hasBotToken);

    const safeCfg = {
      channelLink,
      chatId,
      hasBotToken: Boolean(botToken || prevHasToken),
      autoSendEnabled,
      telegramAutoTime,
      emailAutoSendEnabled,
      emailAutoTime,
      batchChannels: Array.isArray(prev.batchChannels) ? prev.batchChannels : [],
      updatedAt: new Date().toISOString()
    };
    try {
      const tgStopBtn = document.getElementById('suite-telegram-auto-stop-btn');
      const emStopBtn = document.getElementById('suite-email-auto-stop-btn');
      if (tgStopBtn) tgStopBtn.textContent = autoSendEnabled ? 'Pause' : 'Restart';
      if (emStopBtn) emStopBtn.textContent = emailAutoSendEnabled ? 'Pause' : 'Restart';
    } catch (_btnErr) {}

    if (stEl && !silentToggle) {
      stEl.innerHTML = '<span class="mini-spin"></span> Saving Telegram &amp; Email config to server...';
    }

    let saveRes = null;
    try {
      if (typeof apiCall === 'function') {
        saveRes = await apiCall('saveTelegramWebhookConfig', {
          batchName: 'COMMON',
          botToken,
          chatId,
          channelLink,
          autoSendEnabled,
          telegramAutoTime,
          emailAutoSendEnabled,
          emailAutoTime
        }, true);
      }

      if (saveRes && saveRes.telegramConfig) {
        window.hydrateTelegramConfigFromServer(saveRes.telegramConfig);
      } else if (!saveRes || saveRes.success !== false) {
        try { localStorage.setItem('rp_telegram_channel_config_v1', JSON.stringify(safeCfg)); } catch (e) {}
        window._rpTelegramChannelConfig = safeCfg;
        if (portalState.adminData) portalState.adminData.telegramConfig = { ...safeCfg };
        if (portalState.globalData) portalState.globalData.telegramConfig = { ...safeCfg };
      }

      const finalCfg = window._rpTelegramChannelConfig || safeCfg;
      if (saveRes && saveRes.success === false) {
        const errText = saveRes.message || 'Could not save Telegram config to server.';
        if (stEl) stEl.innerHTML = `❌ <span style="color:#dc2626; font-weight:700;">${escapeHtml(errText)}</span>`;
        if (!silentToggle && typeof showToast === 'function') showToast('❌ ' + errText);
      } else {
        if (stEl) {
          const safeChannelHref = finalCfg.channelLink ? rpSanitizeUrl(finalCfg.channelLink) : '';
          stEl.innerHTML = `✅ Common Channel &amp; Bot Saved (${safeChannelHref && safeChannelHref !== '#' ? '<a href="' + escapeHtml(safeChannelHref) + '" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:underline;">Open Link</a>' : 'Bot Webhook Ready'}) • Chat: <strong>${escapeHtml(finalCfg.chatId || 'Not Set')}</strong> • Token: <strong>${finalCfg.hasBotToken ? 'Saved on Server' : 'Not Set'}</strong> • Auto-Send: <strong>${finalCfg.autoSendEnabled ? 'ON' : 'OFF'}</strong>`;
        }
        if (!silentToggle && typeof showToast === 'function') {
          showToast('✈️ Telegram Common Channel & Bot Saved!');
        }
      }
    } catch (_err) {
      if (stEl) stEl.innerHTML = '❌ <span style="color:#dc2626; font-weight:700;">Network error saving Telegram config.</span>';
      if (!silentToggle && typeof showToast === 'function') showToast('❌ Network error saving Telegram config.');
    } finally {
      // Requirement #1: Always clear inputs after save (success OR failure)
      window._isEditingTelegramConfig = false;
      if (linkEl) linkEl.value = '';
      if (chatEl) chatEl.value = '';
      if (botTokenEl) botTokenEl.value = '';
      const saveBtn = document.getElementById('suite-telegram-save-btn');
      const cancelBtn = document.getElementById('suite-telegram-cancel-edit-btn');
      if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Common &amp; Bot';
      if (cancelBtn) cancelBtn.style.display = 'none';
      window.renderSavedTelegramConfigSummary();
      if (typeof window.renderWebsiteTelegramChannelBanner === 'function') {
        window.renderWebsiteTelegramChannelBanner();
      }
    }
    });
  };

window.loadAdminTelegramChannelConfig = function() {
    try {
      const srv = (portalState.adminData && portalState.adminData.telegramConfig)
        || (portalState.globalData && portalState.globalData.telegramConfig)
        || null;
      if (srv && (srv.channelLink || srv.chatId || srv.hasBotToken || srv.botTokenConfigured || (Array.isArray(srv.batchChannels) && srv.batchChannels.length > 0))) {
        window.hydrateTelegramConfigFromServer(srv);
        return;
      }
      const raw = localStorage.getItem('rp_telegram_channel_config_v1');
      if (raw) {
        const cfg = JSON.parse(raw);
        if (cfg && cfg.botToken) {
          cfg.hasBotToken = true;
          delete cfg.botToken;
          localStorage.setItem('rp_telegram_channel_config_v1', JSON.stringify(cfg));
        }
        window._rpTelegramChannelConfig = cfg;
      }
      window.renderSavedTelegramConfigSummary();
      if (typeof window.renderWebsiteTelegramChannelBanner === 'function') {
        window.renderWebsiteTelegramChannelBanner();
      }
    } catch (e) {}
  };

window.autoDispatchTelegramPortalData = async function(eventCategory, messageText, targetBatch = '') {
    try {
      const cfg = window._rpTelegramChannelConfig || JSON.parse(localStorage.getItem('rp_telegram_channel_config_v1') || '{}');
      if (cfg.autoSendEnabled === false) return;
      const cleanBatch = String(targetBatch || '').trim();
      const useBatchScope = cleanBatch && cleanBatch.toUpperCase() !== 'ALL' && cleanBatch.toUpperCase() !== 'COMMON';
      const formatted = `🏛️ [RP SKILL | ${eventCategory}] ${messageText}`;
      let res = null;
      if (typeof apiCall === 'function') {
        res = await apiCall('sendTelegramBatchWebhookAlert', {
          targetScope: useBatchScope ? 'BATCH' : 'COMMON',
          batchName: useBatchScope ? cleanBatch : 'COMMON',
          messageText: formatted,
          channelLink: cfg.channelLink || '',
          chatId: cfg.chatId || ''
        }, true);
      }
      const stEl = document.getElementById('suite-telegram-status');
      if (stEl) {
        if (res && res.success) {
          stEl.innerHTML = `⚡ Auto-Dispatched to Telegram (${escapeHtml(new Date().toLocaleTimeString())}): <em>"${escapeHtml(formatted)}"</em>`;
        } else {
          const errMsg = (res && res.message) ? res.message : 'Auto-dispatch failed (verify Bot Token & Chat ID / make Bot Admin in channel).';
          stEl.innerHTML = `⚠️ <span style="color:#dc2626; font-weight:700;">${escapeHtml(errMsg)}</span>`;
        }
      }
    } catch (e) {}
  };

  const WA_GROUP_CONFIG_KEY = 'rp_whatsapp_group_config_v1';
  const COMMUNITY_INVITE_QUEUE_KEY = 'rp_community_invite_queue_v1';

  window.getWhatsAppGroupConfig = function() {
    let cfg = window._rpWhatsAppGroupConfig || null;
    const srv = (portalState.adminData && (portalState.adminData.whatsappGroupConfig || portalState.adminData.telegramConfig))
      || (portalState.globalData && (portalState.globalData.whatsappGroupConfig || portalState.globalData.telegramConfig))
      || null;
    if (!cfg) {
      try { cfg = JSON.parse(localStorage.getItem(WA_GROUP_CONFIG_KEY) || 'null'); } catch (_e) { cfg = null; }
    }
    const base = {
      commonLink: String((cfg && cfg.commonLink) || (srv && srv.whatsappCommonLink) || '').trim(),
      batchGroups: Array.isArray(cfg && cfg.batchGroups) ? cfg.batchGroups
        : (Array.isArray(srv && srv.whatsappBatchGroups) ? srv.whatsappBatchGroups : []),
      autoInviteNewUsers: (cfg && cfg.autoInviteNewUsers !== undefined) ? Boolean(cfg.autoInviteNewUsers)
        : ((srv && srv.autoInviteNewUsers !== undefined) ? Boolean(srv.autoInviteNewUsers) : true),
      autoInviteBatchJoin: (cfg && cfg.autoInviteBatchJoin !== undefined) ? Boolean(cfg.autoInviteBatchJoin)
        : ((srv && srv.autoInviteBatchJoin !== undefined) ? Boolean(srv.autoInviteBatchJoin) : true),
      updatedAt: (cfg && cfg.updatedAt) || ''
    };
    window._rpWhatsAppGroupConfig = base;
    return base;
  };

  function _persistWhatsAppGroupConfig(nextCfg, syncServer = true) {
    const isSuper = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() === 'superadmin';
    if (syncServer && !isSuper) {
      if (typeof showToast === 'function') showToast('Only Superadmin can update WhatsApp community group settings.', true);
      return;
    }
    window._rpWhatsAppGroupConfig = nextCfg;
    try { localStorage.setItem(WA_GROUP_CONFIG_KEY, JSON.stringify(nextCfg)); } catch (_e) {}
    if (portalState.adminData) portalState.adminData.whatsappGroupConfig = { ...nextCfg };
    if (portalState.globalData) portalState.globalData.whatsappGroupConfig = { ...nextCfg };
    if (syncServer && typeof apiCall === 'function') {
      apiCall('saveTelegramWebhookConfig', {
        whatsappCommonLink: nextCfg.commonLink,
        whatsappBatchGroups: nextCfg.batchGroups,
        autoInviteNewUsers: nextCfg.autoInviteNewUsers,
        autoInviteBatchJoin: nextCfg.autoInviteBatchJoin
      }, true).catch(() => {});
    }
    window.renderSavedWhatsAppGroupConfigSummary();
    if (typeof window.renderStudentCommunityInviteBanner === 'function') {
      window.renderStudentCommunityInviteBanner();
    }
  }

  window.renderSavedWhatsAppGroupConfigSummary = function() {
    const cfg = window.getWhatsAppGroupConfig();
    const newUserChk = document.getElementById('suite-auto-invite-new-user-chk');
    const batchJoinChk = document.getElementById('suite-auto-invite-batch-join-chk');
    if (newUserChk) newUserChk.checked = cfg.autoInviteNewUsers !== false;
    if (batchJoinChk) batchJoinChk.checked = cfg.autoInviteBatchJoin !== false;

    const savedBox = document.getElementById('suite-whatsapp-saved-config-box');
    if (savedBox) {
      if (!cfg.commonLink) {
        savedBox.innerHTML = `<div style="padding:8px 10px; border-radius:8px; border:1px dashed var(--border); font-size:11px; color:var(--text-muted); background:var(--bg);">No Common WhatsApp Group Link saved yet. Paste your official WhatsApp invite link above so new students receive it automatically.</div>`;
      } else {
        const sanitizedCommon = rpSanitizeUrl(String(cfg.commonLink || '').trim());
        const safeLink = sanitizedCommon ? escapeHtml(sanitizedCommon) : '';
        savedBox.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; padding:8px 10px; border-radius:9px; border:1px solid rgba(16,185,129,0.35); background:rgba(16,185,129,0.08); font-size:11.5px;">
            <div style="flex:1; min-width:180px; word-break:break-all;">
              <strong style="color:#059669;"><i class="fa-brands fa-whatsapp"></i> Common WhatsApp Group:</strong>
              ${safeLink
                ? `<a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="color:#047857; font-weight:700; text-decoration:underline; margin-left:4px;">${safeLink}</a>`
                : `<span style="color:#b45309; font-weight:700; margin-left:4px;">Invalid link blocked</span>`}
            </div>
            <button type="button" class="btn btn-danger btn-sm" style="padding:3px 9px; font-size:10.5px;" onclick="window.clearAdminWhatsAppCommonLink()">
              <i class="fa-solid fa-trash-can"></i> Remove
            </button>
          </div>
        `;
      }
    }

    const batchListBox = document.getElementById('suite-whatsapp-batch-groups-list');
    if (batchListBox) {
      const groups = Array.isArray(cfg.batchGroups) ? cfg.batchGroups : [];
      if (groups.length === 0) {
        batchListBox.innerHTML = `<div style="padding:8px 10px; border-radius:8px; border:1px dashed var(--border); font-size:11px; color:var(--text-muted); background:var(--bg);">No batch-specific WhatsApp group links configured yet.</div>`;
      } else {
        batchListBox.innerHTML = groups.map((g) => {
          const safeIdJs = String(g.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const safeBatch = escapeHtml(String(g.batchName || 'Batch'));
          const sanitizedGroupUrl = rpSanitizeUrl(String(g.groupLink || '').trim());
          const safeUrl = sanitizedGroupUrl ? escapeHtml(sanitizedGroupUrl) : '';
          return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; padding:8px 10px; border-radius:9px; border:1px solid rgba(16,185,129,0.28); background:rgba(16,185,129,0.05); font-size:11.5px;">
              <div style="flex:1; min-width:170px; line-height:1.45; word-break:break-all;">
                <div style="font-weight:900; color:#047857;"><i class="fa-solid fa-layer-group"></i> ${safeBatch}</div>
                ${safeUrl
                  ? `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#059669; font-weight:700; text-decoration:underline;">${safeUrl}</a>`
                  : `<span style="color:#b45309; font-weight:700;">Invalid link blocked</span>`}
              </div>
              <div style="display:flex; gap:5px; align-items:center;">
                <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 9px; font-size:10.5px;" onclick="window.editAdminBatchWhatsAppGroup('${safeIdJs}')">
                  <i class="fa-solid fa-pen-to-square"></i> Edit
                </button>
                <button type="button" class="btn btn-danger btn-sm" style="padding:3px 9px; font-size:10.5px;" onclick="window.deleteAdminBatchWhatsAppGroup('${safeIdJs}')">
                  <i class="fa-solid fa-trash-can"></i> Delete
                </button>
              </div>
            </div>
          `;
        }).join('');
      }
    }
  };

  window.saveAdminWhatsAppGroupConfig = function(toggleOnly = false) {
    const prev = window.getWhatsAppGroupConfig();
    const linkEl = document.getElementById('suite-whatsapp-common-link');
    const newUserChk = document.getElementById('suite-auto-invite-new-user-chk');
    const batchJoinChk = document.getElementById('suite-auto-invite-batch-join-chk');
    const stEl = document.getElementById('suite-whatsapp-group-status');

    const typedLink = String(linkEl?.value || '').trim();
    if (!toggleOnly && !typedLink) {
      if (typeof showToast === 'function') showToast('⚠️ Please Enter A Valid WhatsApp Group Invite Link First.');
      return;
    }
    if (!toggleOnly && typedLink && !/^https?:\/\//i.test(typedLink)) {
      if (typeof showToast === 'function') showToast('⚠️ WhatsApp Invite Link Must Start With https://');
      return;
    }
    const nextCfg = {
      commonLink: toggleOnly ? prev.commonLink : typedLink,
      batchGroups: Array.isArray(prev.batchGroups) ? prev.batchGroups : [],
      autoInviteNewUsers: newUserChk ? Boolean(newUserChk.checked) : prev.autoInviteNewUsers !== false,
      autoInviteBatchJoin: batchJoinChk ? Boolean(batchJoinChk.checked) : prev.autoInviteBatchJoin !== false,
      updatedAt: new Date().toISOString()
    };
    _persistWhatsAppGroupConfig(nextCfg, true);
    if (!toggleOnly && linkEl) linkEl.value = '';
    if (stEl) {
      stEl.innerHTML = toggleOnly
        ? '✅ Auto-Invite Preferences Updated.'
        : '✅ Common WhatsApp Group Invite Link Saved &amp; Ready For Auto-Dispatch.';
    }
    if (!toggleOnly && typeof showToast === 'function') {
      showToast('💬 Common WhatsApp Group Invite Link Saved!');
    }
  };

  window.clearAdminWhatsAppCommonLink = function() {
    const prev = window.getWhatsAppGroupConfig();
    _persistWhatsAppGroupConfig({ ...prev, commonLink: '', updatedAt: new Date().toISOString() }, true);
    if (typeof showToast === 'function') showToast('🗑️ Common WhatsApp Group Link Removed.');
  };

  window.saveAdminBatchWhatsAppGroup = function() {
    const editIdEl = document.getElementById('suite-whatsapp-batch-edit-id');
    const batchSel = document.getElementById('suite-whatsapp-batch-select');
    const linkEl = document.getElementById('suite-whatsapp-batch-link');
    const stEl = document.getElementById('suite-whatsapp-group-status');

    const editId = String(editIdEl?.value || '').trim();
    const batchName = String(batchSel?.value || '').trim();
    const groupLink = String(linkEl?.value || '').trim();

    if (!batchName) {
      if (typeof showToast === 'function') showToast('⚠️ Please Select A Batch First.');
      return;
    }
    if (!groupLink || !/^https?:\/\//i.test(groupLink)) {
      if (typeof showToast === 'function') showToast('⚠️ Please Enter A Valid Batch WhatsApp Group Link (https://chat.whatsapp.com/...).');
      return;
    }

    const prev = window.getWhatsAppGroupConfig();
    const list = Array.isArray(prev.batchGroups) ? prev.batchGroups.slice() : [];
    const entry = {
      id: editId || ('WAGRP-' + Date.now()),
      batchName,
      groupLink,
      updatedAt: new Date().toISOString()
    };
    const idx = list.findIndex(g => (editId && String(g.id) === editId) || String(g.batchName || '').toLowerCase() === batchName.toLowerCase());
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);

    _persistWhatsAppGroupConfig({ ...prev, batchGroups: list, updatedAt: new Date().toISOString() }, true);
    window.cancelEditAdminBatchWhatsAppGroup();
    if (stEl) stEl.innerHTML = `✅ Saved WhatsApp Group Link For Batch <strong>${escapeHtml(batchName)}</strong>.`;
    if (typeof showToast === 'function') showToast(`💬 Saved WhatsApp Group Link For ${batchName}!`);
  };

  window.editAdminBatchWhatsAppGroup = function(groupId) {
    if (typeof window.switchAdminTab === 'function') {
      window.switchAdminTab('scheduled-alerts');
    }
    const cfg = window.getWhatsAppGroupConfig();
    const target = (cfg.batchGroups || []).find(g => String(g.id) === String(groupId));
    if (!target) return;
    window.populateTelegramBatchDropdowns();
    const editIdEl = document.getElementById('suite-whatsapp-batch-edit-id');
    const batchSel = document.getElementById('suite-whatsapp-batch-select');
    const linkEl = document.getElementById('suite-whatsapp-batch-link');
    const saveBtn = document.getElementById('suite-whatsapp-batch-save-btn');
    const cancelBtn = document.getElementById('suite-whatsapp-batch-cancel-btn');
    if (editIdEl) editIdEl.value = String(target.id || '');
    if (batchSel) {
      const bVal = String(target.batchName || '').trim();
      if (bVal && !Array.from(batchSel.options).some(o => String(o.value).toLowerCase() === bVal.toLowerCase())) {
        const opt = document.createElement('option');
        opt.value = bVal;
        opt.textContent = bVal;
        batchSel.appendChild(opt);
      }
      const matched = Array.from(batchSel.options).find(o => String(o.value).toLowerCase() === bVal.toLowerCase());
      batchSel.value = matched ? matched.value : bVal;
    }
    if (linkEl) {
      linkEl.value = String(target.groupLink || '');
      linkEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      linkEl.focus();
    }
    if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-check"></i> Update Batch WhatsApp';
    if (cancelBtn) cancelBtn.style.display = 'inline-flex';
  };

  window.cancelEditAdminBatchWhatsAppGroup = function() {
    const editIdEl = document.getElementById('suite-whatsapp-batch-edit-id');
    const batchSel = document.getElementById('suite-whatsapp-batch-select');
    const linkEl = document.getElementById('suite-whatsapp-batch-link');
    const saveBtn = document.getElementById('suite-whatsapp-batch-save-btn');
    const cancelBtn = document.getElementById('suite-whatsapp-batch-cancel-btn');
    if (editIdEl) editIdEl.value = '';
    if (batchSel) batchSel.value = '';
    if (linkEl) linkEl.value = '';
    if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Save Batch WhatsApp';
    if (cancelBtn) cancelBtn.style.display = 'none';
  };

  window.deleteAdminBatchWhatsAppGroup = function(groupId) {
    const prev = window.getWhatsAppGroupConfig();
    const remaining = (prev.batchGroups || []).filter(g => String(g.id) !== String(groupId));
    _persistWhatsAppGroupConfig({ ...prev, batchGroups: remaining, updatedAt: new Date().toISOString() }, true);
    window.cancelEditAdminBatchWhatsAppGroup();
    if (typeof showToast === 'function') showToast('🗑️ Batch WhatsApp Group Link Deleted.');
  };

  function _readCommunityInviteQueue() {
    try {
      const parsed = JSON.parse(localStorage.getItem(COMMUNITY_INVITE_QUEUE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) { return []; }
  }

  function _saveCommunityInviteQueue(list) {
    try { localStorage.setItem(COMMUNITY_INVITE_QUEUE_KEY, JSON.stringify((list || []).slice(-120))); } catch (_e) {}
  }

  function _getDismissedInvitesKey() {
    const uid = String(portalState.currentUser?.userId || portalState.currentUser?.email || 'guest').trim().toLowerCase();
    return `rp_dismissed_community_invites_v1::${uid}`;
  }

  window.dispatchAutoCommunityJoinInvites = async function(opts = {}) {
    try {
      const reason = String(opts.reason || 'new_user');
      const userId = String(opts.userId || '').trim();
      const userName = String(opts.userName || 'Student').trim();
      const email = String(opts.email || '').trim();
      const mobile = String(opts.mobile || '').trim();
      const batches = (Array.isArray(opts.batches) ? opts.batches : [opts.batch])
        .map(b => String(b || '').trim())
        .filter(b => b && b.toLowerCase() !== 'rp-trail' && b.toLowerCase() !== 'free tier' && b.toLowerCase() !== 'all');

      let tgCfg = window._rpTelegramChannelConfig || null;
      if (!tgCfg || typeof tgCfg !== 'object') {
        try {
          tgCfg = JSON.parse(localStorage.getItem('rp_telegram_channel_config_v1') || '{}') || {};
        } catch (_tgParseErr) {
          tgCfg = {};
        }
      }
      const waCfg = window.getWhatsAppGroupConfig();

      if (reason === 'new_user' && waCfg.autoInviteNewUsers === false) return { dispatched: 0 };
      if (reason === 'batch_added' && waCfg.autoInviteBatchJoin === false) return { dispatched: 0 };

      const invites = [];
      const nowIso = new Date().toISOString();

      // 1. Common Welcome Invites for New Users
      if (reason === 'new_user') {
        if (tgCfg.channelLink) {
          invites.push({
            key: `TG:COMMON`,
            platform: 'telegram',
            scope: 'Common Official Channel',
            batchName: '',
            link: String(tgCfg.channelLink).trim(),
            reason: 'new_user',
            createdAt: nowIso
          });
        }
        if (waCfg.commonLink) {
          invites.push({
            key: `WA:COMMON`,
            platform: 'whatsapp',
            scope: 'Common Official WhatsApp Group',
            batchName: '',
            link: String(waCfg.commonLink).trim(),
            reason: 'new_user',
            createdAt: nowIso
          });
        }
      }

      // 2. Batch-Specific Invites (for batch_added OR new_user enrolled into a batch)
      const tgBatches = Array.isArray(tgCfg.batchChannels) ? tgCfg.batchChannels : [];
      const waBatches = Array.isArray(waCfg.batchGroups) ? waCfg.batchGroups : [];
      batches.forEach((bName) => {
        const bLc = bName.toLowerCase();
        const tgMatch = tgBatches.find(c => String(c.batchName || '').trim().toLowerCase() === bLc && String(c.channelLink || '').trim());
        if (tgMatch) {
          invites.push({
            key: `TG:BATCH:${bLc}`,
            platform: 'telegram',
            scope: `${bName} Batch Telegram`,
            batchName: bName,
            link: String(tgMatch.channelLink).trim(),
            reason: 'batch_added',
            createdAt: nowIso
          });
        }
        const waMatch = waBatches.find(g => String(g.batchName || '').trim().toLowerCase() === bLc && String(g.groupLink || '').trim());
        if (waMatch) {
          invites.push({
            key: `WA:BATCH:${bLc}`,
            platform: 'whatsapp',
            scope: `${bName} Batch WhatsApp Group`,
            batchName: bName,
            link: String(waMatch.groupLink).trim(),
            reason: 'batch_added',
            createdAt: nowIso
          });
        }
      });

      if (invites.length === 0) return { dispatched: 0 };

      // Persist in local invite delivery queue so the student immediately gets the join request banner
      const queue = _readCommunityInviteQueue();
      invites.forEach((inv) => {
        const existsIdx = queue.findIndex(q =>
          q.key === inv.key &&
          ((userId && String(q.userId || '').toLowerCase() === userId.toLowerCase()) ||
           (email && String(q.email || '').toLowerCase() === email.toLowerCase()))
        );
        const record = { ...inv, userId, userName, email, mobile };
        if (existsIdx >= 0) queue[existsIdx] = record;
        else queue.push(record);
      });
      _saveCommunityInviteQueue(queue);

      // Best-effort backend dispatch (email / WhatsApp gateway / Telegram invite delivery)
      if (typeof apiCall === 'function') {
        apiCall('sendCommunityJoinInvites', {
          reason,
          userId,
          userName,
          email,
          mobile,
          batches,
          invites: invites.map(i => ({ platform: i.platform, scope: i.scope, batchName: i.batchName, link: i.link }))
        }, true).catch(() => {});
      }

      // If this dispatch is for the currently logged-in student, refresh their invite banner immediately
      const cu = portalState.currentUser;
      if (cu && (
        (userId && String(cu.userId || '').toLowerCase() === userId.toLowerCase()) ||
        (email && String(cu.email || '').toLowerCase() === email.toLowerCase())
      )) {
        window.renderStudentCommunityInviteBanner();
      }
      return { dispatched: invites.length, invites };
    } catch (_e) {
      return { dispatched: 0 };
    }
  };

  function _normCommunityInviteKey(k) {
    return String(k || '').trim().toLowerCase();
  }

  function _normCommunityInviteUrl(url) {
    return String(url || '').trim().toLowerCase().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '');
  }

  function _readDismissedCommunityInviteSet() {
    const set = new Set();
    const addList = (arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach((v) => {
        const clean = String(v || '').trim();
        if (!clean) return;
        set.add(clean);
        set.add(_normCommunityInviteKey(clean));
        const strippedUrl = _normCommunityInviteUrl(clean);
        if (strippedUrl) set.add(strippedUrl);
      });
    };
    const cu = portalState.currentUser || {};
    const emailKey = cu.email ? `rp_dismissed_community_invites_v1::${String(cu.email).trim().toLowerCase()}` : '';
    const keysToCheck = [
      _getDismissedInvitesKey(),
      emailKey,
      'rp_dismissed_community_invites_v1::all',
      'rp_dismissed_community_invites_v1::guest'
    ].filter(Boolean);
    keysToCheck.forEach((k) => {
      try { addList(JSON.parse(localStorage.getItem(k) || '[]')); } catch (_e) {}
    });
    try {
      if (Array.isArray(cu.dismissedCommunityInvites)) {
        addList(cu.dismissedCommunityInvites);
      }
      const cuPrefs = cu.preferences;
      if (cuPrefs && Array.isArray(cuPrefs.dismissedCommunityInvites)) {
        addList(cuPrefs.dismissedCommunityInvites);
      }
    } catch (_e) {}
    try {
      const storedPrefs = JSON.parse(localStorage.getItem('steno_user_custom_prefs') || '{}');
      if (storedPrefs && Array.isArray(storedPrefs.dismissedCommunityInvites)) {
        addList(storedPrefs.dismissedCommunityInvites);
      }
    } catch (_e) {}
    return set;
  }

  window.dismissStudentCommunityInvite = function(inviteKey, inviteLink = '', inviteScope = '') {
    const cleanKey = String(inviteKey || '').trim();
    const normKey = _normCommunityInviteKey(cleanKey);
    const normUrl = _normCommunityInviteUrl(inviteLink);
    const normScope = _normCommunityInviteKey(inviteScope);
    if (!cleanKey && !normUrl && !normScope) return;
    try {
      const cu = portalState.currentUser || {};
      const storageKey = _getDismissedInvitesKey();
      const emailKey = cu.email ? `rp_dismissed_community_invites_v1::${String(cu.email).trim().toLowerCase()}` : '';
      const targetKeys = [storageKey, emailKey, 'rp_dismissed_community_invites_v1::all'].filter(Boolean);
      const toAdd = [cleanKey, normKey, normUrl, normScope ? `scope:${normScope}` : ''].filter(Boolean);

      let latestMerged = [];
      targetKeys.forEach((k) => {
        try {
          const prev = JSON.parse(localStorage.getItem(k) || '[]');
          const set = new Set([...(Array.isArray(prev) ? prev.map(String) : []), ...toAdd]);
          const nextArr = Array.from(set).slice(-180);
          localStorage.setItem(k, JSON.stringify(nextArr));
          latestMerged = Array.from(new Set([...latestMerged, ...nextArr])).slice(-180);
        } catch (_ke) {}
      });

      // Also prune matching items from queued invites so they never resurface
      const queue = _readCommunityInviteQueue();
      const filteredQueue = queue.filter((q) => {
        const qKey = _normCommunityInviteKey(q && q.key);
        const qUrl = _normCommunityInviteUrl(q && q.link);
        const qScope = _normCommunityInviteKey(q && q.scope);
        if (normKey && qKey === normKey) return false;
        if (normUrl && qUrl && qUrl === normUrl) return false;
        if (normScope && qScope && qScope === normScope) return false;
        return true;
      });
      if (filteredQueue.length !== queue.length) {
        _saveCommunityInviteQueue(filteredQueue);
      }

      // Persist to user customPrefs + cloud state so reloading / re-login / switching devices never shows it again
      let prefsObj = {};
      try {
        prefsObj = JSON.parse(localStorage.getItem('steno_user_custom_prefs') || '{}') || {};
      } catch (_pe) { prefsObj = {}; }
      const existingCloudDismissed = Array.isArray(prefsObj.dismissedCommunityInvites) ? prefsObj.dismissedCommunityInvites : [];
      const mergedDismissed = Array.from(new Set([...existingCloudDismissed.map(String), ...latestMerged])).slice(-180);
      prefsObj.dismissedCommunityInvites = mergedDismissed;
      localStorage.setItem('steno_user_custom_prefs', JSON.stringify(prefsObj));
      if (portalState.currentUser) {
        if (!portalState.currentUser.preferences || typeof portalState.currentUser.preferences !== 'object') {
          portalState.currentUser.preferences = {};
        }
        portalState.currentUser.preferences.dismissedCommunityInvites = mergedDismissed;
        portalState.currentUser.dismissedCommunityInvites = mergedDismissed;
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
      }
      if (typeof syncUserCloudStateToBackend === 'function') {
        syncUserCloudStateToBackend({ customPrefs: prefsObj, dismissedCommunityInvites: mergedDismissed }, true);
      } else if (typeof window.syncUserCloudStateToBackend === 'function') {
        window.syncUserCloudStateToBackend({ customPrefs: prefsObj, dismissedCommunityInvites: mergedDismissed }, true);
      }
    } catch (_e) {}
    if (typeof showToast === 'function') {
      showToast('Marked as joined — invitation permanently hidden.');
    }
    window.renderStudentCommunityInviteBanner();
  };

  window.renderStudentCommunityInviteBanner = function() {
    const container = document.getElementById('dashboard-community-invites-banner');
    if (!container) return;
    const cu = portalState.currentUser;
    if (!cu) {
      container.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    const dismissed = _readDismissedCommunityInviteSet();

    const uidLc = String(cu.userId || '').trim().toLowerCase();
    const emailLc = String(cu.email || '').trim().toLowerCase();
    let tgCfg = window._rpTelegramChannelConfig || null;
    if (!tgCfg) {
      try {
        tgCfg = JSON.parse(localStorage.getItem('rp_telegram_channel_config_v1') || '{}') || {};
      } catch (_tgParseErr) {
        tgCfg = {};
      }
    }
    const waCfg = window.getWhatsAppGroupConfig();

    const activeMap = new Map();
    const seenUrls = new Set();
    const pushInvite = (inv) => {
      if (!inv || !inv.key || !inv.link) return;
      const normKey = _normCommunityInviteKey(inv.key);
      const normUrl = _normCommunityInviteUrl(inv.link);
      const normScope = _normCommunityInviteKey(inv.scope);
      if (!normUrl) return;
      if (
        dismissed.has(String(inv.key)) ||
        dismissed.has(normKey) ||
        dismissed.has(normUrl) ||
        (normScope && dismissed.has(`scope:${normScope}`))
      ) return;
      if (activeMap.has(normKey) || seenUrls.has(normUrl)) return;
      seenUrls.add(normUrl);
      activeMap.set(normKey, inv);
    };

    // 1. Queued explicit auto-invites for this user
    _readCommunityInviteQueue().forEach((q) => {
      const matchUser = (uidLc && String(q.userId || '').trim().toLowerCase() === uidLc)
        || (emailLc && String(q.email || '').trim().toLowerCase() === emailLc);
      if (matchUser) pushInvite(q);
    });

    // 2. Auto-reconcile Common links (if auto-invite enabled) + Student's active batch links
    if (waCfg.autoInviteNewUsers !== false) {
      if (tgCfg.channelLink) {
        pushInvite({ key: 'TG:COMMON', platform: 'telegram', scope: 'Official Telegram Channel', batchName: '', link: String(tgCfg.channelLink).trim(), reason: 'new_user' });
      }
      if (waCfg.commonLink) {
        pushInvite({ key: 'WA:COMMON', platform: 'whatsapp', scope: 'Official WhatsApp Group', batchName: '', link: String(waCfg.commonLink).trim(), reason: 'new_user' });
      }
    }
    if (waCfg.autoInviteBatchJoin !== false) {
      const myBatches = String(cu.batch || cu.Batch || '').split(',').map(b => b.trim()).filter(Boolean);
      const tgBatches = Array.isArray(tgCfg.batchChannels) ? tgCfg.batchChannels : [];
      const waBatches = Array.isArray(waCfg.batchGroups) ? waCfg.batchGroups : [];
      myBatches.forEach((bName) => {
        const bLc = bName.toLowerCase();
        if (bLc === 'rp-trail' || bLc === 'free tier') return;
        const tgMatch = tgBatches.find(c => String(c.batchName || '').trim().toLowerCase() === bLc && String(c.channelLink || '').trim());
        if (tgMatch) {
          pushInvite({ key: `TG:BATCH:${bLc}`, platform: 'telegram', scope: `${bName} · Batch Telegram`, batchName: bName, link: String(tgMatch.channelLink).trim(), reason: 'batch_added' });
        }
        const waMatch = waBatches.find(g => String(g.batchName || '').trim().toLowerCase() === bLc && String(g.groupLink || '').trim());
        if (waMatch) {
          pushInvite({ key: `WA:BATCH:${bLc}`, platform: 'whatsapp', scope: `${bName} · Batch WhatsApp`, batchName: bName, link: String(waMatch.groupLink).trim(), reason: 'batch_added' });
        }
      });
    }

    const invites = Array.from(activeMap.values());
    if (invites.length === 0) {
      if (container.style.display !== 'none' || container.innerHTML !== '') {
        container.style.display = 'none';
        container.innerHTML = '';
        container.dataset.rpLastSig = '';
      }
      return;
    }

    const nextSig = invites.map(inv => `${inv.key}|${inv.platform}|${inv.scope}|${inv.link}`).join(';;');
    if (container.dataset.rpLastSig === nextSig && container.style.display === 'block') {
      return;
    }
    container.dataset.rpLastSig = nextSig;
    container.style.display = 'block';
    container.innerHTML = `
      <div class="rp-community-invite-card rp-community-invite-strip">
        <div class="rp-community-invite-head">
          <span class="rp-community-invite-ico"><i class="fa-solid fa-paper-plane"></i></span>
          <span class="rp-community-invite-label">Join Official Channels:</span>
        </div>
        <div class="rp-community-invite-items">
          ${invites.map((inv) => {
            const isTg = inv.platform === 'telegram';
            const safeUrl = typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(inv.link) : escapeHtml(inv.link);
            const _escInvJs = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const safeKeyJs = _escInvJs(inv.key);
            const safeLinkJs = _escInvJs(inv.link || '');
            const safeScopeJs = _escInvJs(inv.scope || '');
            const accent = isTg ? '#0284c7' : '#059669';
            const icon = isTg ? 'fa-brands fa-telegram' : 'fa-brands fa-whatsapp';
            const btnLabel = isTg ? 'Join' : 'Join';
            return `
              <div class="rp-community-invite-pill">
                <span class="rp-community-invite-scope" title="${escapeHtml(inv.scope)}">
                  <i class="${icon}" style="color:${accent};"></i> ${escapeHtml(inv.scope)}
                </span>
                <div class="rp-community-invite-btns">
                  <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="background:${accent}; border-color:${accent}; padding:3px 8px; font-size:10.5px; min-height:24px; font-weight:800; text-decoration:none; white-space:nowrap;">
                    <i class="${icon}"></i> ${btnLabel}
                  </a>
                  <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 7px; font-size:10.5px; min-height:24px; font-weight:700;" title="Mark as Joined / Hide" onclick="window.dismissStudentCommunityInvite('${safeKeyJs}', '${safeLinkJs}', '${safeScopeJs}')">
                    <i class="fa-solid fa-check"></i> I Joined
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  };

onDomReady(function() {
    window.loadAdminTelegramChannelConfig();
    if (typeof window.renderSavedWhatsAppGroupConfigSummary === 'function') {
      window.renderSavedWhatsAppGroupConfigSummary();
    }
  });

(function initComprehensiveAntiScreenshotShield() {
    function ensureCurtainElement() {
      let curtain = document.getElementById('rp-anti-screenshot-curtain');
      if (!curtain) {
        curtain = document.createElement('div');
        curtain.id = 'rp-anti-screenshot-curtain';
        curtain.innerHTML = `
          <div style="max-width: 460px; background: rgba(30,41,59,0.95); border: 2px solid #ef4444; border-radius: 16px; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.6);">
            <div style="font-size: 38px; margin-bottom: 10px;">🛡️🔒</div>
            <h3 style="margin: 0 0 8px 0; color: #f87171; font-size: 18px; font-weight: 900;">SCREENSHOT &amp; SCREEN CAPTURE BLOCKED</h3>
            <p style="margin: 0 0 14px 0; font-size: 13px; color: #e2e8f0; line-height: 1.55;">
              RP Skill | Ranjan Pathshala content is strictly protected by Digital Rights Management (DRM). Screenshots, screen recording, and 3-finger mobile captures are disabled across all devices.
            </p>
            <button type="button" class="btn btn-primary btn-sm" onclick="dismissAntiScreenshotCurtain()" style="background: #2563eb; border: none; padding: 8px 18px; border-radius: 8px; font-weight: 800; color: #fff; cursor: pointer;">
              Resume Protected Session
            </button>
          </div>
        `;
        document.body.appendChild(curtain);
      }
      return curtain;
    }

    let shieldTimeout = null;
    window.triggerAntiScreenshotCurtain = function(reason = 'Screen capture attempt detected', durationMs = 2800) {
      ensureCurtainElement();
      document.body.classList.add('rp-screenshot-shield-active');
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText('Protected Content — RP Skill | Ranjan Pathshala (Screenshots Disabled)').catch(() => {});
        }
      } catch (e) {}
      if (typeof showToast === 'function') {
        showToast('🛡️ Security Shield: ' + reason);
      }
      if (shieldTimeout) clearTimeout(shieldTimeout);
      shieldTimeout = setTimeout(() => {
        if (!document.hidden) {
          document.body.classList.remove('rp-screenshot-shield-active');
        }
      }, durationMs);
    };

    window.dismissAntiScreenshotCurtain = function() {
      document.body.classList.remove('rp-screenshot-shield-active');
    };

    // 1. Block Desktop & Mobile Hardware Screenshot Keys (scoped so Admin / normal inputs aren't accidentally blurred on Ctrl+S)
    window.addEventListener('keydown', function(e) {
      const lowKey = String(e.key || '').toLowerCase();
      const mayBeBlockedShortcut =
        lowKey === 'printscreen' ||
        e.keyCode === 44 ||
        ((e.ctrlKey || e.metaKey) && (lowKey === 'p' || lowKey === 's' || (e.shiftKey && (lowKey === '3' || lowKey === '4' || lowKey === '5'))));
      if (!mayBeBlockedShortcut) return;
      const targetEl = e.target && e.target.nodeType === 1 ? e.target : null;
      const isEditableTarget = Boolean(targetEl && targetEl.closest('input, textarea, select, [contenteditable="true"]'));
      const activeModalIds = ['reader-modal', 'embedded-image-modal', 'reference-video-modal', 'universal-media-modal', 'active-test-modal', 'cbt-active-interface'];
      const inProtectedModal = activeModalIds.some((id) => {
        const el = document.getElementById(id);
        return Boolean(el && window.getComputedStyle(el).display !== 'none');
      });
      const activeView = getActiveViewName();
      const decision = shouldTriggerAntiScreenshotCurtain({
        key: e.key,
        keyCode: e.keyCode,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        userRole: portalState.currentUser?.role || portalState.currentUser?.Role || '',
        activeView,
        inProtectedModal,
        isEditableTarget,
      });
      if (decision.block) {
        e.preventDefault();
        e.stopPropagation();
        if (decision.triggerCurtain) {
          window.triggerAntiScreenshotCurtain(decision.reason || 'Screenshot shortcut blocked by DRM Shield', 3200);
        }
        return false;
      }
    }, true);

    window.addEventListener('keyup', function(e) {
      if (e.key === 'PrintScreen' || e.keyCode === 44) {
        e.preventDefault();
        window.triggerAntiScreenshotCurtain('PrintScreen capture blocked', 3200);
      }
    }, true);

    // 2. Block Mobile 3-Finger / Multi-Finger Swipe Screenshot Gesture
    window.addEventListener('touchstart', function(e) {
      if (e.touches && e.touches.length >= 3) {
        e.preventDefault();
        window.triggerAntiScreenshotCurtain('Mobile 3-finger screenshot gesture blocked', 3000);
      }
    }, { passive: false, capture: true });

    // 3. Do NOT trigger screenshot curtain on normal browser/portal tab switching (visibilitychange).
    // Only dismiss any active shield cleanly when returning to the tab.
    document.addEventListener('visibilitychange', function() {
      if (!document.hidden) {
        document.body.classList.remove('rp-screenshot-shield-active');
      }
    });

    // 4. Block Browser Screen Recording API (getDisplayMedia)
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
      navigator.mediaDevices.getDisplayMedia = async function() {
        window.triggerAntiScreenshotCurtain('Screen recording API is disabled on this portal', 3500);
        throw new Error('Screen recording is disabled by RP Skill DRM policy.');
      };
    }
  })();

onDomReady(function() {
    setTimeout(() => {
      if (!portalState.currentUser || !portalState.currentUser.userId) return;
      window.renderBatchShorthandDoubtWall();
      if (typeof renderDashboardBatchMonitoringHub === 'function') {
        renderDashboardBatchMonitoringHub();
      }
    }, 500);
  });

let _weakVaultFilterDebounceTimer = null;
window.filterWeakOutlinesVaultUI = function() {
    clearTimeout(_weakVaultFilterDebounceTimer);
    _weakVaultFilterDebounceTimer = setTimeout(() => {
      if (typeof window.renderDashboardWeakOutlinesVault === 'function') {
        window.renderDashboardWeakOutlinesVault(true);
      }
    }, 110);
  };

window.refreshPlannerAndGoalsTab = function() {
    if (typeof window.renderWeeklyStudyPlanner === 'function') window.renderWeeklyStudyPlanner();
    if (typeof renderDailyPracticeGoalUI === 'function') renderDailyPracticeGoalUI();
    else if (typeof window.renderDailyPracticeGoalUI === 'function') window.renderDailyPracticeGoalUI();
    if (typeof window.renderStudentAttendanceMatrixView === 'function') window.renderStudentAttendanceMatrixView();
    if (typeof renderD3WeeklyProgressHeatmap === 'function') renderD3WeeklyProgressHeatmap();
    if (typeof renderUserPerformanceChart === 'function') renderUserPerformanceChart();
    if (typeof renderDashboardUI === 'function') renderDashboardUI();
  };

window.renderDashboardPinnedDirectivesOnly = function() {
    const mount = document.getElementById('dashboard-pinned-batch-messages-mount');
    if (!mount) return;
    const myBatch = (portalState.currentUser && portalState.currentUser.batch && portalState.currentUser.batch !== '-') ? String(portalState.currentUser.batch).split(',')[0].trim() : 'RP-Trail';
    let rawMsgs = [];
    if (typeof getBatchGroupMessagesMap === 'function') {
      const msgMap = getBatchGroupMessagesMap() || {};
      Object.keys(msgMap).forEach(bKey => {
        const arr = msgMap[bKey];
        if (Array.isArray(arr)) {
          arr.forEach(item => rawMsgs.push(Object.assign({ batchName: item.batchName || bKey }, item)));
        }
      });
    } else if (portalState.globalData && Array.isArray(portalState.globalData.batchGroupMessages)) {
      rawMsgs = portalState.globalData.batchGroupMessages;
    }
    const pinnedOrDirectives = rawMsgs.filter(m => {
      if (!m) return false;
      const ch = String(m.channelType || m.tag || m.msgType || '').toLowerCase();
      const isPin = Boolean(m.isPinned || m.pinned || ch === 'directive' || String(m.message || '').includes('📌') || String(m.message || '').includes('[OFFICIAL'));
      if (!isPin) return false;
      const b = String(m.batchName || 'ALL_BATCHES').trim().toLowerCase();
      return b === 'all_batches' || b === 'all' || b === myBatch.toLowerCase();
    });

    // Show ONLY pinned notices/directives from the Batch Monitor & Faculty (do not duplicate Official Notice Board & Announcements here)
    const combined = pinnedOrDirectives.slice(0, 4).map(m => ({
      title: `${m.senderName || m.authorName || 'Batch Monitor'} (${m.batchName || myBatch})`,
      body: String(m.message || m.messageText || '').replace(/^📌\s*/, ''),
      time: m.timestamp ? new Date(m.timestamp).toLocaleDateString('en-IN') : 'Pinned Directive',
      badge: '📌 Pinned Batch Directive'
    }));

    if (combined.length === 0) {
      mount.innerHTML = `
        <div style="grid-column: 1 / -1; padding: 12px 14px; border-radius: 10px; background: var(--background); border: 1px dashed var(--border); font-size: 12px; color: var(--text-muted); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
          <span>📌 No pinned notices from your Batch Monitor or Faculty for <strong>${window.escapeHtml(myBatch)}</strong> right now.</span>
          <button type="button" class="btn btn-sm btn-secondary" onclick="navigateTo('batchhub')">Open Batch Hub &amp; Polls &rarr;</button>
        </div>
      `;
      return;
    }

    mount.innerHTML = combined.slice(0, 4).map(item => `
      <div style="background: var(--background); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; justify-content: space-between; gap: 6px;">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 11px;">
          <span style="font-weight: 700; color: var(--primary);"><i class="fa-solid fa-thumbtack" style="margin-right: 4px;"></i>Pinned Directive</span>
          <span style="color: var(--text-muted); font-variant-numeric: tabular-nums;">${window.escapeHtml(item.time)}</span>
        </div>
        <div style="font-size: 13px; font-weight: 800; color: var(--secondary);">${window.escapeHtml(item.title)}</div>
        <div style="font-size: 12px; color: var(--text-muted); line-height: 1.45;">${window.escapeHtml(item.body)}</div>
      </div>
    `).join('');
  };

window.canCurrentUserCreateBatchPoll = function(batchName) {
    if (!portalState.currentUser) return false;
    const roleLower = String(portalState.currentUser.role || '').toLowerCase().trim();
    if (roleLower === 'admin' || roleLower === 'superadmin' || roleLower === 'instructor') {
      return true;
    }
    const uid = String(portalState.currentUser.userId || '').trim();
    if (!uid) return false;
    if (batchName) {
      return Boolean(typeof isUserMonitorForBatch === 'function' && isUserMonitorForBatch(uid, batchName));
    }
    if (roleLower === 'monitor') {
      return true;
    }
    if (typeof getUserMonitorBatchesList === 'function') {
      const mBatches = getUserMonitorBatchesList(uid) || [];
      if (mBatches.length > 0) return true;
    }
    return false;
  };

export const BATCH_POLLS_STORAGE_KEY = 'rp_batch_polls_v1';

window.getBatchPollsList = function() {
    const mapById = new Map();
    const normalizeVoterIds = (rawArr) => {
      if (!Array.isArray(rawArr)) return [];
      const seen = new Set();
      const out = [];
      rawArr.forEach(v => {
        const idStr = typeof v === 'string'
          ? v.trim()
          : (v && typeof v === 'object' ? String(v.userId || v.voterId || v.id || '').trim() : '');
        if (idStr && !seen.has(idStr)) {
          seen.add(idStr);
          out.push(idStr);
        }
      });
      return out;
    };
    const hydrateFromMsgArray = (arr, fallbackBatch = '') => {
      if (!Array.isArray(arr)) return;
      arr.forEach(m => {
        if (!m || !m.id) return;
        const isPoll = String(m.channelType || m.msgType || '').toLowerCase() === 'poll' || Array.isArray(m.pollOptions) || Array.isArray(m.options);
        if (!isPoll || m.id === 'POLL-DEFAULT-1') return;
        const rawOpts = Array.isArray(m.pollOptions) ? m.pollOptions : (Array.isArray(m.options) ? m.options : []);
        if (rawOpts.length === 0) return;
        const normOpts = rawOpts.map((o, idx) => {
          const voters = normalizeVoterIds(Array.isArray(o.voters) ? o.voters : (Array.isArray(o.votes) ? o.votes : []));
          const count = voters.length > 0 ? voters.length : (typeof o.votes === 'number' ? o.votes : 0);
          return {
            id: String(o.id || ('OPT-' + (idx + 1))),
            text: String(o.text || o.label || ''),
            voters: voters,
            votes: count
          };
        });
        mapById.set(String(m.id), {
          id: String(m.id),
          batchName: m.batchName || m.batch || fallbackBatch || 'RP-Trail',
          question: String(m.question || m.message || '').replace(/^📊\s*POLL:\s*/i, ''),
          createdBy: m.createdBy || m.senderName || 'Batch Monitor',
          createdAt: m.createdAt || m.timestamp || '',
          pollStartTime: m.pollStartTime || '',
          pollEndTime: m.pollEndTime || '',
          isPinned: Boolean(m.isPinned || m.pinned),
          options: normOpts
        });
      });
    };
    try {
      const msgMap = (typeof getBatchGroupMessagesMap === 'function') ? getBatchGroupMessagesMap() : null;
      if (msgMap && typeof msgMap === 'object') {
        Object.keys(msgMap).forEach(bName => hydrateFromMsgArray(msgMap[bName], bName));
      }
      if (typeof portalState.globalData !== 'undefined' && portalState.globalData && Array.isArray(portalState.globalData.batchGroupMessages)) {
        hydrateFromMsgArray(portalState.globalData.batchGroupMessages);
      }
      if (typeof portalState.adminData !== 'undefined' && portalState.adminData && Array.isArray(portalState.adminData.batchGroupMessages)) {
        hydrateFromMsgArray(portalState.adminData.batchGroupMessages);
      }
      // Always merge locally cached polls & fresh votes so newly submitted polls/votes never vanish before next server sync
      const localPolls = JSON.parse(localStorage.getItem(BATCH_POLLS_STORAGE_KEY) || '[]');
      if (Array.isArray(localPolls)) {
        hydrateFromMsgArray(localPolls);
      }
    } catch (e) {}
    return Array.from(mapById.values());
  };

function _syncPollIntoBatchStores(pollObj) {
    if (!pollObj || !pollObj.id) return;
    const pollMsg = {
      id: pollObj.id,
      batchName: pollObj.batchName || 'RP-Trail',
      senderId: portalState.currentUser ? portalState.currentUser.userId : 'USER',
      senderName: pollObj.createdBy || (portalState.currentUser ? portalState.currentUser.name : 'Monitor'),
      senderRole: portalState.currentUser ? portalState.currentUser.role : 'monitor',
      channelType: 'poll',
      msgType: 'poll',
      isPinned: Boolean(pollObj.isPinned),
      pollStartTime: pollObj.pollStartTime || '',
      pollEndTime: pollObj.pollEndTime || '',
      question: pollObj.question || '',
      message: `📊 POLL: ${pollObj.question || ''}`,
      timestamp: pollObj.createdAt || new Date().toISOString(),
      pollOptions: (pollObj.options || []).map((o, idx) => ({
        id: o.id || ('OPT-' + (idx + 1)),
        text: o.text || '',
        voters: Array.isArray(o.voters) ? [...o.voters] : [],
        votes: Array.isArray(o.voters) ? [...o.voters] : []
      }))
    };

    try {
      if (typeof getBatchGroupMessagesMap === 'function' && typeof saveBatchGroupMessagesMap === 'function') {
        const msgMap = getBatchGroupMessagesMap() || {};
        const bKey = pollMsg.batchName || 'RP-Trail';
        if (!Array.isArray(msgMap[bKey])) msgMap[bKey] = [];
        const existingIdx = msgMap[bKey].findIndex(m => m && String(m.id) === String(pollMsg.id));
        if (existingIdx !== -1) msgMap[bKey][existingIdx] = { ...msgMap[bKey][existingIdx], ...pollMsg };
        else msgMap[bKey].unshift(pollMsg);
        saveBatchGroupMessagesMap(msgMap);
      }
    } catch (_e1) {}

    [portalState.globalData, portalState.adminData].forEach(store => {
      if (!store) return;
      if (!Array.isArray(store.batchGroupMessages)) store.batchGroupMessages = [];
      const idx = store.batchGroupMessages.findIndex(m => m && String(m.id) === String(pollMsg.id));
      if (idx !== -1) store.batchGroupMessages[idx] = { ...store.batchGroupMessages[idx], ...pollMsg };
      else store.batchGroupMessages.unshift(pollMsg);
    });
  }

window.createNewBatchPoll = async function() {
    return rpWithActionLock('batch_poll_create', null, async () => {
    const activeBatch =
      document.getElementById('dashboard-batch-monitor-select')?.value ||
      document.getElementById('batch-hub-active-batch-select')?.value ||
      (portalState.currentUser && portalState.currentUser.batch && portalState.currentUser.batch !== '-' ? String(portalState.currentUser.batch).split(',')[0].trim() : 'RP-Trail');
    if (!window.canCurrentUserCreateBatchPoll(activeBatch)) {
      showToast('Permission Denied: Only Batch Monitors, Admins, and Superadmins can create polls.');
      return;
    }

    const q = (document.getElementById('poll-question-input')?.value || '').trim();
    const o1 = (document.getElementById('poll-opt-1')?.value || '').trim();
    const o2 = (document.getElementById('poll-opt-2')?.value || '').trim();
    const o3 = (document.getElementById('poll-opt-3')?.value || '').trim();
    const o4 = (document.getElementById('poll-opt-4')?.value || '').trim();
    const pollStartTime = (document.getElementById('poll-start-time')?.value || '').trim();
    const pollEndTime = (document.getElementById('poll-end-time')?.value || '').trim();
    const pinToDash = Boolean(document.getElementById('poll-pin-to-dashboard')?.checked);

    if (!q || !o1 || !o2) {
      showToast('Please enter a poll question and at least Option 1 and Option 2.');
      return;
    }
    if (pollStartTime && pollEndTime && new Date(pollEndTime).getTime() <= new Date(pollStartTime).getTime()) {
      showToast('Poll End Time must be later than Poll Start Time.');
      return;
    }

    const opts = [o1, o2, o3, o4].filter(Boolean).map((t, i) => ({ id: 'OPT-' + (i + 1), text: t, votes: 0, voters: [] }));
    const newPoll = {
      id: 'POLL-' + Date.now(),
      batchName: activeBatch,
      question: q,
      createdBy: (portalState.currentUser && portalState.currentUser.name) ? portalState.currentUser.name : 'Batch Monitor',
      createdAt: new Date().toLocaleString('en-IN'),
      pollStartTime: pollStartTime || '',
      pollEndTime: pollEndTime || '',
      isPinned: pinToDash,
      options: opts
    };

    const formEl = document.getElementById('new-batch-poll-form');
    const submitBtn = formEl ? formEl.querySelector('button.btn-primary') : null;
    const prevBtnHtml = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Publishing...';
    }

    try {
      const serverRes = await apiCall('saveBatchGroupMessage', {
        id: newPoll.id,
        batchName: activeBatch,
        senderId: portalState.currentUser ? portalState.currentUser.userId : 'USER',
        senderName: portalState.currentUser ? portalState.currentUser.name : 'Monitor',
        senderRole: portalState.currentUser ? portalState.currentUser.role : 'monitor',
        channelType: 'poll',
        msgType: 'poll',
        isPinned: pinToDash,
        pollStartTime: pollStartTime,
        pollEndTime: pollEndTime,
        message: `📊 POLL: ${q}`,
        pollOptions: opts.map((o, i) => ({ id: 'OPT-' + (i + 1), text: o.text, votes: [] }))
      }, true);

      if (serverRes && serverRes.success === false && String(serverRes.message || '').toLowerCase().includes('only')) {
        showToast(serverRes.message);
        return;
      }
      if (serverRes && serverRes.savedMessage && serverRes.savedMessage.id) {
        newPoll.id = String(serverRes.savedMessage.id);
      }

      const polls = window.getBatchPollsList().filter(p => String(p.id) !== String(newPoll.id));
      polls.unshift(newPoll);
      try { localStorage.setItem(BATCH_POLLS_STORAGE_KEY, JSON.stringify(polls)); } catch (e) {}
      _syncPollIntoBatchStores(newPoll);

      if (pinToDash && typeof getBatchGroupMessagesMap === 'function' && typeof saveBatchGroupMessagesMap === 'function') {
        const msgMap = getBatchGroupMessagesMap() || {};
        if (!Array.isArray(msgMap[activeBatch])) msgMap[activeBatch] = [];
        msgMap[activeBatch].unshift({
          id: 'BGM-POLL-' + Date.now(),
          batchName: activeBatch,
          senderId: portalState.currentUser ? portalState.currentUser.userId : 'USER',
          senderName: portalState.currentUser ? portalState.currentUser.name : 'Batch Coordinator',
          senderRole: portalState.currentUser ? portalState.currentUser.role : 'monitor',
          channelType: 'directive',
          isPinned: true,
          pinned: true,
          message: `📌 [LIVE BATCH POLL] ${q} — Cast your vote in the Batch Monitor & Communication tab!`,
          timestamp: new Date().toISOString(),
          replies: []
        });
        saveBatchGroupMessagesMap(msgMap);
        window.renderDashboardPinnedDirectivesOnly();
      }

      if (formEl) formEl.style.display = 'none';
      window.renderBatchPollsWidget();
      showToast('✅ Batch Poll published successfully!');
    } catch (_err) {
      showToast('⚠️ Could not publish poll right now. Please try again.');
    } finally {
      // Requirement #1: Always clear poll inputs on success or failure
      ['poll-question-input', 'poll-opt-1', 'poll-opt-2', 'poll-opt-3', 'poll-opt-4', 'poll-start-time', 'poll-end-time'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = prevBtnHtml || '<i class="fa-solid fa-paper-plane"></i> Publish Live Poll';
      }
    }
    });
  };

window.getBatchPollTimeStatus = function(poll) {
    const now = Date.now();
    const startMs = poll && poll.pollStartTime ? new Date(poll.pollStartTime).getTime() : 0;
    const endMs = poll && poll.pollEndTime ? new Date(poll.pollEndTime).getTime() : 0;
    if (startMs && !isNaN(startMs) && now < startMs) {
      return { state: 'scheduled', label: `Scheduled · Opens ${new Date(startMs).toLocaleString('en-IN')}`, canVote: false, color: '#d97706' };
    }
    if (endMs && !isNaN(endMs) && now > endMs) {
      return { state: 'closed', label: `Closed · Ended ${new Date(endMs).toLocaleString('en-IN')}`, canVote: false, color: '#dc2626' };
    }
    if (endMs && !isNaN(endMs)) {
      return { state: 'live', label: `Live · Closes ${new Date(endMs).toLocaleString('en-IN')}`, canVote: true, color: '#059669' };
    }
    return { state: 'live', label: 'Live · Open for Voting', canVote: true, color: '#059669' };
  };

window.voteInBatchPoll = async function(pollId, optIdx) {
    return rpWithActionLock(`vote_poll_${pollId}`, null, async () => {
    const uid = (portalState.currentUser && portalState.currentUser.userId) ? String(portalState.currentUser.userId) : 'GUEST-USER';
    const uName = (portalState.currentUser && portalState.currentUser.name) ? String(portalState.currentUser.name) : 'Student';
    const polls = window.getBatchPollsList();
    const poll = polls.find(p => String(p.id) === String(pollId));
    if (!poll || !Array.isArray(poll.options)) {
      showToast('Poll not found. Please refresh and try again.');
      return;
    }

    const status = window.getBatchPollTimeStatus(poll);
    if (!status.canVote) {
      showToast(status.state === 'scheduled' ? 'This poll has not opened for voting yet.' : 'This poll is closed — voting window has ended.');
      return;
    }

    let chosenOptionId = 'OPT-' + (Number(optIdx) + 1);
    poll.options.forEach((opt, idx) => {
      if (!Array.isArray(opt.voters)) opt.voters = [];
      const existingPos = opt.voters.indexOf(uid);
      if (existingPos !== -1) {
        opt.voters.splice(existingPos, 1);
      }
      if (idx === Number(optIdx)) {
        opt.voters.push(uid);
        chosenOptionId = opt.id || ('OPT-' + (idx + 1));
      }
      opt.votes = opt.voters.length;
    });

    try { localStorage.setItem(BATCH_POLLS_STORAGE_KEY, JSON.stringify(polls)); } catch (e) {}
    _syncPollIntoBatchStores(poll);
    window.renderBatchPollsWidget();
    showToast('✅ Your vote has been submitted!');

    try {
      const voteRes = await apiCall('voteBatchPoll', {
        pollId: poll.id,
        optionId: chosenOptionId,
        optionIndex: Number(optIdx),
        userId: uid,
        voterId: uid,
        voterName: uName
      }, true);
      if (voteRes && voteRes.success === false && voteRes.message) {
        showToast(voteRes.message);
      } else if (voteRes && Array.isArray(voteRes.batchGroupMessages)) {
        try {
          localStorage.setItem('rp_batch_group_messages_v1', JSON.stringify(voteRes.batchGroupMessages));
        } catch (_lsErr) {}
      }
    } catch (_voteErr) {}
    });
  };

window.renderBatchPollsWidget = function() {
    const container = document.getElementById('batch-polls-list-container');
    const createBtn = document.getElementById('btn-toggle-new-batch-poll');
    const createForm = document.getElementById('new-batch-poll-form');
    const roleNote = document.getElementById('batch-poll-role-note');
    const activeBatch =
      document.getElementById('dashboard-batch-monitor-select')?.value ||
      document.getElementById('batch-hub-active-batch-select')?.value ||
      (portalState.currentUser && portalState.currentUser.batch ? String(portalState.currentUser.batch).split(',')[0].trim() : '');
    const canCreate = window.canCurrentUserCreateBatchPoll(activeBatch);

    if (createBtn) createBtn.style.display = canCreate ? 'inline-flex' : 'none';
    if (createForm && !canCreate) createForm.style.display = 'none';
    if (roleNote) {
      roleNote.textContent = canCreate
        ? 'You have Monitor / Admin access — you can publish new scheduled polls for this batch.'
        : 'Only Batch Monitors, Admins & Superadmins can create polls. You can vote on active polls below.';
    }

    if (!container) return;
    const allPolls = window.getBatchPollsList();
    const uid = (portalState.currentUser && portalState.currentUser.userId) ? String(portalState.currentUser.userId) : 'GUEST-USER';
    const roleLower = String((portalState.currentUser && portalState.currentUser.role) || 'user').toLowerCase();
    const isAdminOrSuper = ['admin', 'superadmin', 'instructor'].includes(roleLower);
    const myBatchesLower = getCurrentUserAssignedBatchesList().map(b => String(b || '').toLowerCase().trim());

    // Regular users only see polls for their own assigned batch(es)
    const polls = isAdminOrSuper
      ? allPolls
      : (allPolls || []).filter(p => {
          const pb = String(p.batchName || '').toLowerCase().trim();
          if (!pb || pb === 'all' || pb === 'all batches') return true;
          return myBatchesLower.includes(pb);
        });

    if (!polls || polls.length === 0) {
      container.innerHTML = `<div style="grid-column:1/-1; padding:18px; text-align:center; color:var(--text-muted); border:1px dashed var(--border); border-radius:10px; font-size:12.5px;">${canCreate ? 'No batch polls created yet. Click <strong>+ Create New Batch Poll</strong> above to start one.' : 'No active polls for your batch yet. When your Batch Monitor or Admin publishes a poll, it will appear here for voting.'}</div>`;
      return;
    }

    container.innerHTML = polls.map(poll => {
      const totalVotes = (poll.options || []).reduce((acc, o) => acc + (Number(o.votes) || 0), 0);
      const timeStatus = window.getBatchPollTimeStatus(poll);
      const canSeeBatchTotals = canCreate || window.canCurrentUserCreateBatchPoll(poll.batchName || activeBatch);
      const userVotedAny = (poll.options || []).some(o => Array.isArray(o.voters) && o.voters.includes(uid));
      const scheduleLine = (poll.pollStartTime || poll.pollEndTime)
        ? `<div style="font-size:11px; color:var(--text-muted); display:flex; flex-wrap:wrap; gap:8px;">
             ${poll.pollStartTime ? `<span>Start: <strong>${window.escapeHtml(new Date(poll.pollStartTime).toLocaleString('en-IN'))}</strong></span>` : ''}
             ${poll.pollEndTime ? `<span>End: <strong>${window.escapeHtml(new Date(poll.pollEndTime).toLocaleString('en-IN'))}</strong></span>` : ''}
           </div>`
        : '';
      return `
        <div style="background:var(--background); border:1px solid var(--border); border-radius:12px; padding:14px; display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
            <span style="font-size:11px; font-weight:800; color:#0284c7;">${window.escapeHtml(poll.batchName || 'Batch Poll')}</span>
            <span style="font-size:10.5px; font-weight:800; color:${timeStatus.color};">${window.escapeHtml(timeStatus.label)}</span>
          </div>
          <div style="font-size:13.5px; font-weight:800; color:var(--secondary); line-height:1.4;">${window.escapeHtml(poll.question)}</div>
          ${scheduleLine}
          <div style="font-size:10.5px; color:var(--text-muted);">By <strong>${window.escapeHtml(poll.createdBy || 'Monitor')}</strong> &middot; ${canSeeBatchTotals ? `<span class="mono-num">${totalVotes}</span> Vote(s)` : (userVotedAny ? '<span style="color:#059669; font-weight:700;">Your vote recorded</span>' : 'Tap an option to vote')}</div>
          <div style="display:flex; flex-direction:column; gap:7px;">
            ${(poll.options || []).map((opt, idx) => {
              const v = Number(opt.votes) || 0;
              const pct = totalVotes > 0 ? Math.round((v / totalVotes) * 100) : 0;
              const votedByMe = Array.isArray(opt.voters) && opt.voters.includes(uid);
              const barWidth = canSeeBatchTotals ? pct : (votedByMe ? 100 : 0);
              return `
                <button type="button" ${timeStatus.canVote ? '' : 'disabled'} onclick="window.voteInBatchPoll('${window.escapeHtml(String(poll.id)).replace(/'/g, "\\'")}', ${idx})" style="position:relative; overflow:hidden; text-align:left; padding:8px 12px; border-radius:8px; border:1.5px solid ${votedByMe ? '#0284c7' : 'var(--border)'}; background:var(--surface); cursor:${timeStatus.canVote ? 'pointer' : 'not-allowed'}; opacity:${timeStatus.canVote ? '1' : '0.72'};">
                  <div style="position:absolute; left:0; top:0; bottom:0; width:${barWidth}%; background:${votedByMe ? 'rgba(14,165,233,0.22)' : 'rgba(14,165,233,0.1)'}; transition:width 0.3s ease;"></div>
                  <div style="position:relative; z-index:1; display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:12px; font-weight:700; color:var(--secondary);">
                    <span>${votedByMe ? '✓ ' : ''}${window.escapeHtml(opt.text)}</span>
                    ${canSeeBatchTotals
                      ? `<span class="mono-num" style="font-weight:800; color:#0284c7;">${pct}% (${v})</span>`
                      : (votedByMe ? `<span style="font-size:11px; font-weight:800; color:#0284c7;">Your Choice</span>` : '')}
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');
  };

function readGlobalDeviceLocksSafe() {
    try {
      const parsed = JSON.parse(localStorage.getItem('rp_global_device_locks_v1') || '{}');
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

window.lockUserAcrossAllDevices = async function(targetUserId, lockMode = 'LOCK_ALL') {
    const uid = String(targetUserId || '').trim();
    if (!uid) return;
    const modeUpper = String(lockMode || 'LOCK_ALL').toUpperCase().trim();
    const isUnlock = modeUpper === 'UNLOCK';
    const isForceLogoutOnly = modeUpper === 'FORCE_LOGOUT';
    const res = await apiCall('lockUserDevices', {
      targetUserId: uid,
      lockMode: isUnlock ? 'UNLOCK' : (isForceLogoutOnly ? 'FORCE_LOGOUT' : 'LOCK_ALL'),
      lockAllDevices: !isUnlock && !isForceLogoutOnly,
      forceLogoutAllDevices: !isUnlock
    }, true);
    if (!res || !res.success) {
      showToast(res?.message || 'Unable to update session lock state.');
      return;
    }
    if (!isForceLogoutOnly) {
      const locks = readGlobalDeviceLocksSafe();
      if (isUnlock) {
        delete locks[uid];
      } else {
        locks[uid] = {
          locked: true,
          mode: 'ALL_DEVICES',
          lockedAt: new Date().toISOString(),
          reason: '🔒 Security Lock: Your account has been locked across all devices by the Administrator.'
        };
      }
      try { localStorage.setItem('rp_global_device_locks_v1', JSON.stringify(locks)); } catch (_e) {}
      if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
        const target = portalState.adminData.users.find(u => String(u.UserID || u.userId || '') === uid);
        if (target) {
          target.AllDevicesLocked = !isUnlock;
          target.allDevicesLocked = !isUnlock;
          if (!isUnlock) {
            target.Status = 'locked';
          } else if (String(target.Status || '').toLowerCase() === 'locked') {
            target.Status = 'active';
          }
        }
      }
    }
    showToast(res.message || (isUnlock
      ? `🔓 Unlocked account access for User ID: ${uid}`
      : (isForceLogoutOnly
        ? `⚡ Terminated active session for User ID: ${uid} immediately!`
        : `🔒 User ${uid} is now locked across ALL sessions and logged out immediately!`)));
    if (typeof renderAdminUsers === 'function') renderAdminUsers();
    if (typeof window.renderAdminSharingAlertsPanel === 'function') window.renderAdminSharingAlertsPanel();
  };

window.syncFooterActiveAndTotalUsers = function() {
    const activeEl = document.getElementById('footer-active-users');
    const totalEl = document.getElementById('footer-total-users');
    const visitsEl = document.getElementById('footer-total-visits');
    if (!activeEl && !totalEl && !visitsEl) return;

    const hasAuthoritative = Boolean(portalState.globalData?._authoritativeServerStats);
    const statsObj = (portalState.globalData && portalState.globalData.stats && typeof portalState.globalData.stats === 'object')
      ? portalState.globalData.stats
      : null;

    // Fast path: skip scanning the full user directory when authoritative server stats are already loaded
    if (hasAuthoritative && statsObj) {
      const aTxt = Number(statsObj.activeUsers ?? portalState.globalData.activeUsers ?? 0).toLocaleString('en-US');
      const tTxt = Number(statsObj.totalUsers ?? portalState.globalData.totalUsers ?? 0).toLocaleString('en-US');
      const vTxt = Number(statsObj.totalVisits ?? portalState.globalData.totalVisits ?? 0).toLocaleString('en-US');
      if (activeEl && activeEl.textContent !== aTxt) activeEl.textContent = aTxt;
      if (totalEl && totalEl.textContent !== tTxt) totalEl.textContent = tTxt;
      if (visitsEl && visitsEl.textContent !== vTxt) visitsEl.textContent = vTxt;
      return;
    }

    const allUsers = (portalState.adminData && Array.isArray(portalState.adminData.users) && portalState.adminData.users.length > 0)
      ? portalState.adminData.users
      : ((portalState.globalData && Array.isArray(portalState.globalData.users)) ? portalState.globalData.users : []);
    let cachedStats = window._rpFooterStatsMemCache || null;
    if (!cachedStats) {
      try {
        cachedStats = JSON.parse(localStorage.getItem('rp_public_footer_stats_cache_v1') || '{}') || {};
        window._rpFooterStatsMemCache = cachedStats;
      } catch (e) { cachedStats = {}; }
    }

    let eligibleUsersCount = 0;
    let recentlyActiveFromList = 0;
    const recentCutoffMs = Date.now() - (30 * 60 * 1000);
    for (let i = 0; i < allUsers.length; i++) {
      const u = allUsers[i];
      if (!u || typeof u !== 'object') continue;
      const st = String(u.Status || u.status || '').toLowerCase().trim();
      if (st === 'blocked' || st === 'disabled' || st === 'deleted') continue;
      if (u.Blocked === true || String(u.Blocked || u.blocked || '').toLowerCase().trim() === 'true') continue;
      const uidLow = String(u.UserID || u.userId || '').toLowerCase().trim();
      if (uidLow === 'guest' || uidLow === 'system' || uidLow === 'system_trigger') continue;
      eligibleUsersCount++;
      const sessTok = String(u.SessionToken || u.sessionToken || '').trim();
      if (sessTok === '-') continue;
      const lastRaw = u.LastActiveAt || u.lastActiveAt || u.LastSeenAt || u.lastSeenAt || u.LastLoginAt || u.lastLoginAt || '';
      if (!lastRaw) continue;
      const ms = new Date(lastRaw).getTime();
      if (!isNaN(ms) && ms >= recentCutoffMs) recentlyActiveFromList++;
    }

    const hasCachedStats = Boolean(
      cachedStats && typeof cachedStats === 'object' && (
        cachedStats.totalUsers !== undefined ||
        cachedStats.totalVisits !== undefined ||
        cachedStats.activeUsers !== undefined
      )
    );
    const hasTopLevelStats = Boolean(
      portalState.globalData && (
        portalState.globalData.totalUsers !== undefined ||
        portalState.globalData.totalVisits !== undefined ||
        (statsObj && (statsObj.totalUsers !== undefined || statsObj.totalVisits !== undefined))
      )
    );
    if (!hasAuthoritative && !hasCachedStats && !hasTopLevelStats && eligibleUsersCount === 0) {
      return;
    }

    const resolved = resolveAuthoritativeFooterStats({
      serverStats: statsObj,
      topLevelState: portalState.globalData,
      cachedStats,
      loadedUsersCount: eligibleUsersCount,
      recentlyActiveFromList,
      hasAuthoritativeServerStats: hasAuthoritative
    });
    if (activeEl) activeEl.textContent = Number(resolved.activeUsers || 0).toLocaleString('en-US');
    if (totalEl) totalEl.textContent = Number(resolved.totalUsers || 0).toLocaleString('en-US');
    if (visitsEl) visitsEl.textContent = Number(resolved.totalVisits || 0).toLocaleString('en-US');
  };



window.adjustMobileActiveTestFontSize = function(delta) {
    const root = document.documentElement;
    const current = parseFloat(getComputedStyle(root).getPropertyValue('--mobile-test-font-size') || '17') || 17;
    const next = delta === 0 ? 17 : Math.min(26, Math.max(13, current + delta));
    root.style.setProperty('--mobile-test-font-size', next + 'px');
    const uInput = document.getElementById('test-user-input');
    if (uInput) uInput.style.fontSize = next + 'px';
    const refDisp = document.getElementById('test-reference-display');
    if (refDisp) refDisp.style.fontSize = next + 'px';
    const matDisp = document.getElementById('test-material-passage-text');
    if (matDisp) matDisp.style.fontSize = next + 'px';
    const cbtQ = document.getElementById('cbt-question-text');
    if (cbtQ) cbtQ.style.setProperty('font-size', next + 'px', 'important');
    const cbtOpts = document.getElementById('cbt-options-list');
    if (cbtOpts) {
      cbtOpts.style.setProperty('font-size', next + 'px', 'important');
      cbtOpts.querySelectorAll('.cbt-option-label, .cbt-option-text, label, span').forEach((optEl) => {
        if (!optEl.classList.contains('cbt-option-badge') && !optEl.classList.contains('cbt-option-key')) {
          optEl.style.setProperty('font-size', next + 'px', 'important');
        }
      });
    }
    document.querySelectorAll('.rp-mobile-test-font-badge').forEach(el => {
      el.textContent = next + 'px';
    });
  };

export function injectMobileActiveTestComfortToolbars() {
    // Remove legacy duplicate comfort bars — both Active Test Modal and CBT now expose unified A-/A+ and Palette controls in their single slim top header
    const legacyBar = document.getElementById('rp-mobile-test-comfort-bar');
    if (legacyBar) legacyBar.remove();
    const legacyCbtBar = document.getElementById('rp-mobile-cbt-comfort-bar');
    if (legacyCbtBar) legacyCbtBar.remove();
  }

window._activeAttendanceHeatmapMode = 'all';

window.switchAttendanceHeatmapMode = function() {
    const attendanceCard = document.getElementById('student-attendance-matrix-card');
    const heatmapCard = document.getElementById('d3-weekly-heatmap-card') || document.getElementById('dashboard-heatmap-card');
    if (attendanceCard) attendanceCard.style.display = 'block';
    if (heatmapCard) heatmapCard.style.display = 'none';
    if (typeof window.renderStudentAttendanceMatrixView === 'function') {
      window.renderStudentAttendanceMatrixView();
    }
  };

window.switchBatchHubSubtab = function() {
    window._activeBatchHubSubtab = 'all';
    const oldBar = document.getElementById('rp-batchhub-subtab-bar');
    if (oldBar) oldBar.remove();

    const pollsCard = document.getElementById('batch-poll-creator-box') || document.getElementById('batch-hub-polls-card');
    const feedMount = document.getElementById('batchhub-dedicated-mount') || document.getElementById('batch-hub-Full-mount');
    const feedCard = document.getElementById('dashboard-batch-monitoring-card');
    const progPane = document.getElementById('batch-monitoring-pane-progress');
    const commsPane = document.getElementById('batch-monitoring-pane-comms');
    const padsMount = document.getElementById('batchhub-pads-mount');
    const padsCard = document.getElementById('batchhub-shorthand-pads-card');
    const doubtMount = document.getElementById('batchhub-doubt-wall-mount');
    const doubtCard = document.getElementById('batch-shorthand-doubt-wall-container') || document.getElementById('dashboard-shorthand-doubt-wall-bar') || document.getElementById('dashboard-doubt-wall-card');
    if (doubtCard && doubtMount && !doubtMount.contains(doubtCard)) {
      doubtCard.style.marginTop = '0';
      doubtMount.appendChild(doubtCard);
    }

    // Show ALL sections together directly without subtab hiding
    if (feedMount) feedMount.style.display = 'flex';
    if (feedCard) feedCard.style.display = 'block';
    if (commsPane) commsPane.style.display = 'block';
    if (progPane) progPane.style.display = 'block';
    if (pollsCard) pollsCard.style.display = 'block';
    if (padsMount) padsMount.style.display = 'flex';
    if (padsCard) padsCard.style.display = 'block';
    if (doubtMount) doubtMount.style.display = 'flex';
    if (doubtCard) doubtCard.style.display = 'block';

    if (typeof window.renderDashboardBatchMonitoringHub === 'function') {
      window.renderDashboardBatchMonitoringHub();
    }
    if (typeof window.renderBatchPollsWidget === 'function') {
      window.renderBatchPollsWidget();
    }
    if (typeof window.loadShorthandPadsFromServer === 'function' && portalState.currentUser && portalState.currentUser.userId && portalState.activeTab === 'batchhub') {
      window.loadShorthandPadsFromServer('batchhub', false);
    }
    if (typeof window.renderBatchShorthandDoubtWall === 'function') {
      window.renderBatchShorthandDoubtWall();
    }
  };

export function injectSubtabBarsIntoDedicatedViews() {
    // Planner & Analytics subtabs removed, Batch Monitor & Communication subtabs removed (all sections shown together), Weak Vault subtabs removed
    ['rp-planner-subtab-bar', 'rp-batchhub-subtab-bar', 'rp-weakvault-subtab-bar'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
    if (document.getElementById('view-batchhub')) {
      window.switchBatchHubSubtab('all');
    }
  }

export const AUTOSAVE_TYPING_KEY = 'rp_active_test_autosave_v1';

export const AUTOSAVE_CBT_KEY = 'rp_active_cbt_autosave_v1';

export const AUTOSAVE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function _parseTimerTextToSeconds(txt) {
    const m = String(txt || '').match(/(\d+):(\d{2})/);
    if (!m) return 0;
    return (parseInt(m[1], 10) || 0) * 60 + (parseInt(m[2], 10) || 0);
  }

window.isAnyActiveExamRunning = function() {
    try {
      if (!portalState.currentUser) return false;

      const isElActuallyVisible = (el) => {
        if (!el || !el.isConnected || el.classList.contains('hidden')) return false;
        if (el.style.display === 'none') return false;
        const cs = window.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
      };

      const cbtScreen = document.getElementById('cbt-active-interface');
      const cbtOpen = Boolean(window.isCbtExamActive && isElActuallyVisible(cbtScreen));
      if (cbtOpen) return true;

      const activeModalEl = document.getElementById('active-test-modal');
      const modalOpen = Boolean(isElActuallyVisible(activeModalEl));
      if (modalOpen) return true;

      const learnPractice = document.getElementById('learning-studio-screen-practice');
      if (isElActuallyVisible(learnPractice) && (learnPractice.classList.contains('rp-practice-fs-on') || document.body.classList.contains('rp-learning-practice-active'))) {
        return true;
      }
    } catch (_e) {}
    return false;
  };

window.pushActiveExamHistoryGuard = function(forcePush = false) {
    try {
      if (window.history && typeof window.history.pushState === 'function') {
        const curState = window.history.state || {};
        if (forcePush || !curState.rpExamGuard) {
          const safeHash = window.location.hash || `#${portalState.activeTab || 'dashboard'}`;
          window.history.pushState({ ...curState, rpExamGuard: true, guardTs: Date.now(), tab: portalState.activeTab || 'dashboard' }, '', safeHash);
        }
      }
    } catch (_e) {}
  };
window.pushActiveExamBackGuard = function() {
    window.pushActiveExamHistoryGuard(true);
  };

window.promptSaveOrStayBeforeExamExit = function(onConfirmSaveAndExit, customSubtitle = '', onExitWithoutSubmitting = null) {
    try {
      captureActiveExamAutosave(false);
      const existing = document.getElementById('rp-exam-exit-guard-modal');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'rp-exam-exit-guard-modal';
      overlay.style.cssText = 'position:fixed; inset:0; z-index:2147483600; background:rgba(15,23,42,0.72); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; padding:18px;';

      const cbtOpen = Boolean(window.isCbtExamActive);
      const typingInputEl = document.getElementById('test-user-input');
      const canSubmitDirectly = cbtOpen || Boolean(typingInputEl && !typingInputEl.disabled);

      let attemptSummaryHtml = '';
      if (cbtOpen && portalState.activeCbtTest && Array.isArray(portalState.activeCbtTest.questions)) {
        const totalCbtQ = portalState.activeCbtTest.questions.length;
        const respMap = window.cbtUserResponses || {};
        const ansCbtQ = Object.keys(respMap).filter(k => respMap[k] !== undefined && respMap[k] !== null && respMap[k] !== '').length;
        attemptSummaryHtml = `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; border-radius:10px; background:var(--background,#f8fafc); border:1px solid var(--border,#e2e8f0); margin-bottom:14px; font-size:12.5px; font-weight:700;">
            <span style="color:var(--text-muted);"><i class="fa-solid fa-clipboard-check" style="color:var(--primary); margin-right:5px;"></i> Current Progress</span>
            <span class="mono-num" style="color:var(--secondary); font-weight:900;">${ansCbtQ} of ${totalCbtQ} answered</span>
          </div>
        `;
      } else if (typingInputEl && !typingInputEl.disabled) {
        const rawTypedVal = String(typingInputEl.value || '').replace(/\r\n/g, '\n');
        const typedWords = rawTypedVal.trim() ? rawTypedVal.trim().split(/\s+/).filter(Boolean).length : 0;
        const typedChars = rawTypedVal.length;
        attemptSummaryHtml = `
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px 10px; padding:8px 12px; border-radius:10px; background:var(--background,#f8fafc); border:1px solid var(--border,#e2e8f0); margin-bottom:14px; font-size:12.5px; font-weight:700;">
            <span style="color:var(--text-muted);"><i class="fa-solid fa-keyboard" style="color:var(--primary); margin-right:5px;"></i> Current Progress</span>
            <span class="mono-num" style="color:var(--secondary); font-weight:900;">${typedWords.toLocaleString()} word${typedWords === 1 ? '' : 's'} · ${typedChars.toLocaleString()} character${typedChars === 1 ? '' : 's'} typed</span>
          </div>
        `;
      }

      const subText = customSubtitle || 'Resume where you left off or pause your progress to continue later.';
      overlay.innerHTML = `
        <div style="width:100%; max-width:440px; background:var(--surface,#fff); color:var(--text,#0f172a); border:1px solid var(--border,#e2e8f0); border-radius:20px; padding:22px; box-shadow:0 24px 56px rgba(15,23,42,0.38); position:relative; overflow:hidden;">
          <div style="position:absolute; top:0; left:0; right:0; height:4px; background:linear-gradient(90deg,#f59e0b,#ef4444,#4f46e5,#10b981);"></div>
          <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px;">
            <div style="width:42px; height:42px; border-radius:12px; background:rgba(245,158,11,0.14); color:#d97706; display:flex; align-items:center; justify-content:center; font-size:18px; flex-shrink:0;">
              <i class="fa-solid fa-shield-halved"></i>
            </div>
            <div>
              <h3 style="margin:0; font-size:17px; font-weight:900; color:var(--secondary);">Active Exam Options</h3>
              <div style="font-size:12px; font-weight:600; color:var(--text-muted); margin-top:2px;">${window.escapeHtml(subText)}</div>
            </div>
          </div>
          ${attemptSummaryHtml}
          <div style="display:flex; flex-direction:column; gap:10px;">
            <button type="button" id="rp-exit-guard-stay-btn" class="btn btn-primary" style="width:100%; justify-content:center; padding:11px 16px; font-size:14px; font-weight:800;">
              <i class="fa-solid fa-play"></i> Stay in Test
            </button>
            <button type="button" id="rp-exit-guard-save-btn" class="btn btn-secondary" style="width:100%; justify-content:center; padding:9px 14px; font-size:13px; font-weight:700; border-color:#10b981; color:#059669;">
              <i class="fa-solid fa-cloud-arrow-up"></i> Pause &amp; Save Draft
            </button>
            <div style="border-top:1px solid var(--border,#e2e8f0); margin-top:4px; padding-top:10px; display:flex; flex-direction:column; gap:7px;">
              ${canSubmitDirectly ? `<button type="button" id="rp-exit-guard-submit-btn" class="btn btn-secondary" style="width:100%; justify-content:center; padding:7px 12px; font-size:12px; font-weight:700; border-color:rgba(16,185,129,0.45); color:#059669; background:rgba(16,185,129,0.06);"><i class="fa-solid fa-paper-plane"></i> Submit Test Now</button>` : ''}
              <button type="button" id="rp-exit-guard-discard-btn" class="btn btn-secondary" style="width:100%; justify-content:center; padding:7px 12px; font-size:12px; font-weight:700; border-color:rgba(220,38,38,0.35); color:#dc2626; background:transparent;">
                <i class="fa-solid fa-right-from-bracket"></i> Exit Without Submitting (Discard)
              </button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      const closeOverlay = () => {
        const el = document.getElementById('rp-exam-exit-guard-modal');
        if (el) el.remove();
      };
      const stayBtn = document.getElementById('rp-exit-guard-stay-btn');
      const saveBtn = document.getElementById('rp-exit-guard-save-btn');
      const submitBtn = document.getElementById('rp-exit-guard-submit-btn');
      const discardBtn = document.getElementById('rp-exit-guard-discard-btn');
      if (stayBtn) {
        stayBtn.onclick = () => {
          closeOverlay();
          window.pushActiveExamHistoryGuard(true);
        };
      }
      if (saveBtn) {
        saveBtn.onclick = () => {
          captureActiveExamAutosave(true);
          closeOverlay();
          if (typeof onConfirmSaveAndExit === 'function') {
            onConfirmSaveAndExit();
          }
          setTimeout(renderExamCrashRecoveryBannerIfPresent, 350);
        };
      }
      if (submitBtn) {
        submitBtn.onclick = () => {
          closeOverlay();
          if (window.isCbtExamActive && typeof window.submitCbtExam === 'function') {
            window.submitCbtExam();
          } else if (typeof window.submitStenoTest === 'function') {
            window.submitStenoTest();
          }
        };
      }
      if (discardBtn) {
        discardBtn.onclick = () => {
          closeOverlay();
          if (typeof onExitWithoutSubmitting === 'function') {
            onExitWithoutSubmitting();
          } else if (window.isCbtExamActive && typeof window.exitCbtExam === 'function') {
            if (typeof window.clearActiveCbtExamDraft === 'function') window.clearActiveCbtExamDraft();
            window.exitCbtExam(false);
            if (typeof showToast === 'function') showToast('Exited CBT Exam without submitting.');
          } else if (typeof window.cancelStenoTest === 'function') {
            if (typeof window.clearActiveTypingExamDraft === 'function') window.clearActiveTypingExamDraft();
            window.cancelStenoTest(true);
            if (typeof showToast === 'function') showToast('Exited exam without submitting.');
          } else if (typeof onConfirmSaveAndExit === 'function') {
            window.clearExamCrashRecoveryDraft('all');
            onConfirmSaveAndExit();
          }
        };
      }
    } catch (_e) {
      if (typeof onConfirmSaveAndExit === 'function') onConfirmSaveAndExit();
    }
  };

window.promptResumeOrStartFreshDraft = function(draftTitle, detailLine, onResume, onStartFresh) {
    try {
      const existing = document.getElementById('rp-exam-resume-fresh-modal');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'rp-exam-resume-fresh-modal';
      overlay.style.cssText = 'position:fixed; inset:0; z-index:2147483602; background:rgba(15,23,42,0.72); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; padding:18px;';
      overlay.innerHTML = `
        <div style="width:100%; max-width:440px; background:var(--surface,#fff); color:var(--text,#0f172a); border:1px solid var(--border,#e2e8f0); border-radius:20px; padding:24px; box-shadow:0 24px 56px rgba(15,23,42,0.38); position:relative; overflow:hidden;">
          <div style="position:absolute; top:0; left:0; right:0; height:4px; background:linear-gradient(90deg,#10b981,#4f46e5);"></div>
          <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px;">
            <div style="width:44px; height:44px; border-radius:14px; background:rgba(16,185,129,0.14); color:#059669; display:flex; align-items:center; justify-content:center; font-size:20px; flex-shrink:0;">
              <i class="fa-solid fa-clock-rotate-left"></i>
            </div>
            <div>
              <h3 style="margin:0; font-size:17px; font-weight:900; color:var(--secondary);">Paused Exam Found</h3>
              <div style="font-size:12px; font-weight:700; color:var(--text-muted);">${window.escapeHtml(draftTitle || 'Saved Progress')}</div>
            </div>
          </div>
          <p style="margin:0 0 18px; font-size:13.5px; line-height:1.55; color:var(--text-muted);">${window.escapeHtml(detailLine || 'You have saved progress for this test (synced across your devices). Would you like to resume from where you left off or start a fresh attempt?')}</p>
          <div style="display:flex; flex-direction:column; gap:9px;">
            <button type="button" id="rp-resume-draft-btn" class="btn btn-success" style="width:100%; justify-content:center; font-weight:800;">
              <i class="fa-solid fa-play"></i> Resume Where Left Off
            </button>
            <button type="button" id="rp-start-fresh-draft-btn" class="btn btn-secondary" style="width:100%; justify-content:center; font-weight:800; border-color:#4f46e5; color:#4f46e5;">
              <i class="fa-solid fa-rotate-right"></i> Start Fresh (New Attempt)
            </button>
            <button type="button" id="rp-cancel-draft-prompt-btn" class="btn btn-secondary" style="width:100%; justify-content:center; font-weight:700; opacity:0.85;">
              Cancel
            </button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      const closeOverlay = () => {
        const el = document.getElementById('rp-exam-resume-fresh-modal');
        if (el) el.remove();
      };
      document.getElementById('rp-resume-draft-btn').onclick = () => {
        closeOverlay();
        if (typeof onResume === 'function') onResume();
      };
      document.getElementById('rp-start-fresh-draft-btn').onclick = () => {
        closeOverlay();
        if (typeof onStartFresh === 'function') onStartFresh();
      };
      document.getElementById('rp-cancel-draft-prompt-btn').onclick = () => {
        closeOverlay();
      };
    } catch (_e) {
      if (typeof onStartFresh === 'function') onStartFresh();
    }
  };

let _lastCloudExamDraftSyncMs = 0;

function syncExamDraftToCloudNow(draftType, examKey, title, draftObj, forceNow = false) {
    try {
      if (typeof apiCall !== 'function' || !portalState.currentUser || !examKey) return;
      const now = Date.now();
      if (!forceNow && (now - _lastCloudExamDraftSyncMs) < 45000) return;
      _lastCloudExamDraftSyncMs = now;
      // Keep local cloudExamDrafts mirror fresh immediately
      if (!Array.isArray(portalState.cloudExamDrafts)) portalState.cloudExamDrafts = [];
      const cleanRecord = {
        examKey: String(examKey),
        draftType: String(draftType || 'typing'),
        title: String(title || ''),
        draftData: draftObj,
        updatedAt: new Date(now).toISOString()
      };
      const idx = portalState.cloudExamDrafts.findIndex(d => String(d.examKey || d.ExamKey || '') === String(examKey));
      if (idx >= 0) portalState.cloudExamDrafts[idx] = cleanRecord;
      else portalState.cloudExamDrafts.unshift(cleanRecord);

      apiCall('saveExamDraft', {
        examKey: String(examKey),
        draftType: String(draftType || 'typing'),
        title: String(title || ''),
        draftData: draftObj
      }, true).catch(() => {});
    } catch (_e) {}
  }

export function captureActiveExamAutosave(syncCloud = false) {
    try {
      const uid = (portalState.currentUser && portalState.currentUser.userId)
        ? String(portalState.currentUser.userId)
        : ((window.currentUser && window.currentUser.userId) ? String(window.currentUser.userId) : '');
      const typingInput = document.getElementById('test-user-input');
      const audioTransBox = document.getElementById('transcribe-input') || document.getElementById('audio-transcription-box');
      const activeModalEl = document.getElementById('active-test-modal');
      const modalOpen = Boolean(activeModalEl && !activeModalEl.classList.contains('hidden') && activeModalEl.style.display !== 'none');
      const timerStr = (document.getElementById('test-timer') && document.getElementById('test-timer').textContent) || '';
      const remainingSec = _parseTimerTextToSeconds(timerStr);

      if (modalOpen && typingInput && (typingInput.value.trim().length > 0 || portalState.isTypingTimerStarted)) {
        const origin = String(window.lastOriginTabBeforeTest || '').toLowerCase();
        const isPitman = origin === 'pitman' || Boolean(document.getElementById('test-pitman-img'));
        const isAudio = origin === 'audio' || (!isPitman && Boolean(portalState.pendingAudioDictationItem) && !document.getElementById('test-material-passage-text'));
        const isLearning = origin === 'learningtyping' || Boolean(portalState.pendingEphemeralLearningItem);
        const launchKind = isPitman ? 'pitman' : (isAudio ? 'audio' : (isLearning ? 'learning' : 'typing'));
        const matItem = portalState.pendingAudioDictationItem || portalState.pendingEphemeralLearningItem || null;
        const matId = matItem ? String(matItem.ID || matItem.id || '') : '';
        const titleStr = (document.getElementById('test-modal-title') && document.getElementById('test-modal-title').textContent) || window.currentActivePassageTitle || 'Typing / Steno Test';
        const passageTitleStr = window.currentActivePassageTitle || (matItem && matItem.Title) || '';
        const examKey = `typing:${matId || passageTitleStr || titleStr}`;
        const draftObj = {
          examKey,
          mode: 'typing_modal',
          launchKind,
          userId: uid,
          materialId: matId,
          title: titleStr,
          passageTitle: passageTitleStr,
          ruleTitle: window.currentActiveExamRuleTitle || '',
          ruleKey: portalState.activeTestSubtabKey || '',
          rules: window.currentExamRules ? { ...window.currentExamRules } : null,
          referenceText: String(window.fullMasterPassageText || portalState.currentReferenceText || ''),
          typedText: typingInput.value,
          wordCount: typingInput.value.trim().split(/\s+/).filter(Boolean).length,
          timerText: timerStr,
          remainingSec,
          isCountUp: Boolean(window.isCountUpTimerMode),
          backspaces: Number(portalState.testBackspaces || 0),
          originTab: window.lastOriginTabBeforeTest || portalState.activeTab || 'dashboard',
          updatedAt: Date.now()
        };
        const writeDraft = (k, val) => {
          if (typeof window.safeStorageSet === 'function') window.safeStorageSet(k, val);
          else { try { localStorage.setItem(k, val); } catch (_e) {} }
        };
        writeDraft(AUTOSAVE_TYPING_KEY, JSON.stringify(draftObj));
        syncExamDraftToCloudNow('typing', examKey, passageTitleStr || titleStr, draftObj, Boolean(syncCloud));
      } else if (audioTransBox && audioTransBox.offsetParent !== null && audioTransBox.value && audioTransBox.value.trim().length > 0) {
        const matId = (portalState.pendingAudioDictationItem && (portalState.pendingAudioDictationItem.ID || portalState.pendingAudioDictationItem.id)) || '';
        const titleStr = (window.activeAudioObj && window.activeAudioObj.Title) || window.currentActivePassageTitle || 'Audio Dictation Transcription';
        const examKey = `typing:${matId || titleStr}`;
        const draftObj = {
          examKey,
          mode: 'audio_transcription',
          launchKind: 'audio',
          userId: uid,
          materialId: matId,
          title: titleStr,
          passageTitle: window.currentActivePassageTitle || '',
          ruleKey: portalState.activeTestSubtabKey || '',
          rules: window.currentExamRules ? { ...window.currentExamRules } : null,
          referenceText: String(window.fullMasterPassageText || portalState.currentReferenceText || ''),
          typedText: audioTransBox.value,
          wordCount: audioTransBox.value.trim().split(/\s+/).filter(Boolean).length,
          timerText: timerStr,
          remainingSec,
          updatedAt: Date.now()
        };
        if (typeof window.safeStorageSet === 'function') window.safeStorageSet(AUTOSAVE_TYPING_KEY, JSON.stringify(draftObj));
        else { try { localStorage.setItem(AUTOSAVE_TYPING_KEY, JSON.stringify(draftObj)); } catch (_e) {} }
        syncExamDraftToCloudNow('typing', examKey, titleStr, draftObj, Boolean(syncCloud));
      }

      const cbtSt = window.cbtState;
      const cbtScreen = document.getElementById('cbt-active-interface');
      const cbtOpen = Boolean(cbtScreen && !cbtScreen.classList.contains('hidden') && cbtScreen.style.display !== 'none');
      if (cbtSt && cbtSt.activeTest && cbtOpen) {
        const answers = cbtSt.responses || cbtSt.answers || {};
        const answeredCount = Object.keys(answers).filter((k) => answers[k] !== undefined && answers[k] !== null && answers[k] !== '').length;
        const cbtTimerEl = document.getElementById('cbt-timer-display') || document.getElementById('cbt-exam-timer');
        const cbtTimerSec = Number(cbtSt.timeLeftSec || 0) || _parseTimerTextToSeconds(cbtTimerEl ? cbtTimerEl.textContent : '');
        const testIdStr = String(cbtSt.activeTest.ID || cbtSt.activeTest.id || '');
        const titleStr = cbtSt.activeTest.Title || cbtSt.activeTest.title || 'CBT Mock Exam';
        const examKey = `cbt:${testIdStr || titleStr}`;
        const draftObj = {
          examKey,
          userId: uid,
          testId: testIdStr,
          title: titleStr,
          answers: { ...answers },
          questionStatus: cbtSt.questionStatus ? { ...cbtSt.questionStatus } : undefined,
          answeredCount: answeredCount,
          currentIdx: Number(cbtSt.currentIndex ?? cbtSt.currentIdx ?? 0),
          timeLeftSec: cbtTimerSec,
          timerMode: cbtSt.timerMode || cbtSt.activeTest.cbtTimerMode || 'full',
          activeSectionName: cbtSt.activeSectionName || '',
          sectionTimers: cbtSt.sectionTimers ? { ...cbtSt.sectionTimers } : undefined,
          submittedSections: Array.isArray(cbtSt.submittedSections) ? cbtSt.submittedSections.slice() : undefined,
          updatedAt: Date.now()
        };
        if (typeof window.safeStorageSet === 'function') window.safeStorageSet(AUTOSAVE_CBT_KEY, JSON.stringify(draftObj));
        else { try { localStorage.setItem(AUTOSAVE_CBT_KEY, JSON.stringify(draftObj)); } catch (_e) {} }
        syncExamDraftToCloudNow('cbt', examKey, titleStr, draftObj, Boolean(syncCloud));
      }
    } catch (e) {}
  }

window.captureActiveExamAutosave = captureActiveExamAutosave;

window.hydrateCloudExamDraftsToLocal = function(drafts) {
    try {
      if (!Array.isArray(drafts) || !drafts.length) return;
      const curUid = portalState.currentUser ? String(portalState.currentUser.userId || '') : '';
      let mergedAny = false;
      drafts.forEach((entry) => {
        if (!entry || typeof entry !== 'object') return;
        const dType = String(entry.draftType || entry.DraftType || '').toLowerCase();
        const rawData = entry.draftData || entry.DraftData || entry.DraftJson || null;
        let parsed = null;
        if (rawData && typeof rawData === 'object') parsed = { ...rawData };
        else if (typeof rawData === 'string' && rawData.trim().startsWith('{')) {
          try { parsed = JSON.parse(rawData); } catch (_e) {}
        }
        if (!parsed) return;
        if (curUid && parsed.userId && String(parsed.userId) !== curUid) return;
        const cloudTs = Number(parsed.updatedAt || (entry.updatedAt ? new Date(entry.updatedAt).getTime() : 0) || Date.now());
        if ((Date.now() - cloudTs) >= AUTOSAVE_MAX_AGE_MS) return;
        parsed.updatedAt = cloudTs;
        parsed.examKey = String(entry.examKey || entry.ExamKey || parsed.examKey || '');

        const storageKey = dType === 'cbt' ? AUTOSAVE_CBT_KEY : AUTOSAVE_TYPING_KEY;
        let localTs = 0;
        try {
          const locRaw = localStorage.getItem(storageKey);
          if (locRaw) localTs = Number(JSON.parse(locRaw)?.updatedAt || 0);
        } catch (_e) {}
        if (cloudTs > localTs) {
          localStorage.setItem(storageKey, JSON.stringify(parsed));
          mergedAny = true;
        }
      });
      if (mergedAny) {
        setTimeout(() => {
          if (typeof renderExamCrashRecoveryBannerIfPresent === 'function') renderExamCrashRecoveryBannerIfPresent();
        }, 400);
      }
    } catch (_e) {}
  };

window.clearActiveTypingExamDraft = function(explicitExamKey = '') {
    try {
      let examKey = String(explicitExamKey || '').trim();
      if (!examKey) {
        try {
          const raw = localStorage.getItem(AUTOSAVE_TYPING_KEY);
          if (raw) examKey = String(JSON.parse(raw)?.examKey || '');
        } catch (_e) {}
      }
      localStorage.removeItem(AUTOSAVE_TYPING_KEY);
      if (Array.isArray(portalState.cloudExamDrafts)) {
        portalState.cloudExamDrafts = portalState.cloudExamDrafts.filter(d => {
          const dt = String(d.draftType || d.DraftType || '').toLowerCase();
          const ek = String(d.examKey || d.ExamKey || '');
          return !(dt === 'typing' && (!examKey || ek === examKey));
        });
      }
      const banner = document.getElementById('rp-exam-crash-recovery-banner');
      if (banner) banner.remove();
      if (examKey && typeof apiCall === 'function' && portalState.currentUser) {
        apiCall('clearExamDraft', { examKey }, true).catch(() => {});
      }
    } catch (_e) {}
  };

window.clearActiveCbtExamDraft = function(testIdOrKey = '') {
    try {
      let examKey = '';
      const rawArg = String(testIdOrKey || '').trim();
      if (rawArg) examKey = rawArg.startsWith('cbt:') ? rawArg : `cbt:${rawArg}`;
      if (!examKey) {
        try {
          const raw = localStorage.getItem(AUTOSAVE_CBT_KEY);
          if (raw) examKey = String(JSON.parse(raw)?.examKey || '');
        } catch (_e) {}
      }
      localStorage.removeItem(AUTOSAVE_CBT_KEY);
      if (Array.isArray(portalState.cloudExamDrafts)) {
        portalState.cloudExamDrafts = portalState.cloudExamDrafts.filter(d => {
          const dt = String(d.draftType || d.DraftType || '').toLowerCase();
          const ek = String(d.examKey || d.ExamKey || '');
          return !(dt === 'cbt' && (!examKey || ek === examKey));
        });
      }
      const banner = document.getElementById('rp-exam-crash-recovery-banner');
      if (banner) banner.remove();
      if (examKey && typeof apiCall === 'function' && portalState.currentUser) {
        apiCall('clearExamDraft', { examKey }, true).catch(() => {});
      }
    } catch (_e) {}
  };

window.clearExamCrashRecoveryDraft = function(kind = 'all') {
    try {
      if (kind === 'all' || kind === 'typing') window.clearActiveTypingExamDraft();
      if (kind === 'all' || kind === 'cbt') window.clearActiveCbtExamDraft();
      const banner = document.getElementById('rp-exam-crash-recovery-banner');
      if (banner) banner.remove();
    } catch (e) {}
  };

window.restoreExamCrashRecoveryDraft = function(kind) {
    try {
      if (kind === 'typing') {
        const raw = localStorage.getItem(AUTOSAVE_TYPING_KEY);
        if (!raw) return;
        let draft = null;
        try {
          draft = JSON.parse(raw);
        } catch (_parseErr) {
          localStorage.removeItem(AUTOSAVE_TYPING_KEY);
          return;
        }
        if (!draft || typeof draft !== 'object') {
          localStorage.removeItem(AUTOSAVE_TYPING_KEY);
          return;
        }

        const applyDraftIntoActiveInput = () => {
          const typingInput = document.getElementById('test-user-input');
          const audioTransBox = document.getElementById('transcribe-input') || document.getElementById('audio-transcription-box');
          const targetEl = (draft.mode === 'audio_transcription' && audioTransBox) ? audioTransBox : typingInput;
          if (!targetEl) return false;
          targetEl.disabled = false;
          targetEl.value = draft.typedText || '';
          if (typeof draft.backspaces === 'number') portalState.testBackspaces = draft.backspaces;
          if (draft.remainingSec > 10 && !draft.isCountUp && typeof window.startTestTimer === 'function') {
            portalState.isTypingTimerStarted = true;
            portalState.testStartTime = Date.now();
            window.startTestTimer(draft.remainingSec);
          }
          targetEl.dispatchEvent(new Event('input', { bubbles: true }));
          targetEl.focus();
          if (typeof showToast === 'function') {
            showToast(`✅ Resumed "${draft.passageTitle || draft.title}" with ${draft.wordCount || 0} saved word(s)!`);
          }
          window.clearExamCrashRecoveryDraft('typing');
          return true;
        };

        // If the test modal is already open, inject directly
        const activeModalEl = document.getElementById('active-test-modal');
        const isAlreadyOpen = Boolean(activeModalEl && activeModalEl.style.display !== 'none' && !activeModalEl.classList.contains('hidden'));
        if (isAlreadyOpen && applyDraftIntoActiveInput()) return;

        // Otherwise DIRECTLY re-launch the exact saved test so the user resumes seamlessly!
        const allMats = Array.isArray(portalState.materialsData) ? portalState.materialsData : [];
        const matchedItem = draft.materialId
          ? allMats.find((m) => String(m.ID || m.id) === String(draft.materialId))
          : allMats.find((m) => draft.passageTitle && String(m.Title || '').trim() === String(draft.passageTitle).trim());

        const fallbackItem = matchedItem || {
          ID: draft.materialId || ('resume_' + Date.now()),
          Title: draft.passageTitle || draft.title || 'Resumed Test',
          ContentOrUrl: draft.referenceText || '',
          ThumbnailUrl: draft.referenceText || '',
          AccessLevel: 'public'
        };

        if (draft.launchKind === 'pitman' && typeof window.startPitmanTest === 'function') {
          window.startPitmanTest(fallbackItem, draft.ruleKey || '');
          setTimeout(applyDraftIntoActiveInput, 180);
          return;
        }
        if (draft.launchKind === 'audio') {
          // Open Audio transcription desk directly with saved rule & reference
          const rules = draft.rules || (draft.ruleKey && typeof window.getEvaluationRulesForTab === 'function' ? window.getEvaluationRulesForTab(draft.ruleKey) : null) || { examDisplayName: draft.ruleTitle || 'Audio Transcription', timeLimit: 40, backspaceMode: 'on' };
          portalState.pendingAudioDictationItem = fallbackItem;
          portalState.currentReferenceText = draft.referenceText || fallbackItem.ContentOrUrl || '';
          window.fullMasterPassageText = portalState.currentReferenceText;
          window.currentExamRules = rules;
          window.currentActivePassageTitle = draft.passageTitle || fallbackItem.Title || 'Audio Transcription';
          window.currentActiveExamRuleTitle = draft.ruleTitle || rules.examDisplayName || 'Audio Transcription';
          portalState.currentExamName = draft.title || window.currentActivePassageTitle;
          portalState.activeTestSubtabKey = draft.ruleKey || '';
          portalState.testDurationMinutes = draft.remainingSec > 30 ? Math.max(1, Number((draft.remainingSec / 60).toFixed(2))) : (parseFloat(rules.timeLimit) || 40);
          const testModal = document.getElementById('active-test-modal');
          const titleEl = document.getElementById('test-modal-title');
          if (titleEl) titleEl.innerText = portalState.currentExamName;
          const mainBody = document.getElementById('test-main-body-container');
          if (mainBody) {
            mainBody.innerHTML = `
              <div style="display:flex; flex-direction:column; gap:8px; width:100%; max-width:1280px; margin:0 auto; flex:1; min-height:0;">
                <textarea id="test-user-input" class="form-control rp-exam-no-assist" spellcheck="false" autocorrect="off" autocapitalize="none" autocomplete="off" writingsuggestions="false" translate="no" data-gramm="false" data-enable-grammarly="false" style="width:100%; flex:1 1 0%; min-height:220px; resize:none; font-family:'Segoe UI', monospace; padding:16px; border-radius:12px; font-size:${rules.defaultTextSize || 16}px; line-height:1.7; background:var(--surface);" placeholder="Continue typing your transcription..." oninput="handleTestInput()" onkeydown="handleTestKeyDown(event)" onpaste="handleTestPaste(event)" oncopy="handleTestCopy(event)" oncut="handleTestCut(event)"></textarea>
              </div>
            `;
          }
          if (typeof window.configureActiveTestModalChrome === 'function') window.configureActiveTestModalChrome('audio_transcription');
          if (testModal) testModal.style.display = 'flex';
          if (typeof window.enterImmersiveFullscreenLock === 'function') window.enterImmersiveFullscreenLock('active-test-modal');
          window.pushActiveExamHistoryGuard();
          setTimeout(applyDraftIntoActiveInput, 120);
          return;
        }
        if (typeof window.startTypingExam === 'function') {
          const resumeRules = draft.rules || { examDisplayName: draft.ruleTitle || 'Resumed Test', timeLimit: draft.remainingSec > 30 ? Math.ceil(draft.remainingSec / 60) : 10, backspaceMode: 'on' };
          Promise.resolve(window.startTypingExam(fallbackItem, draft.ruleKey || '', resumeRules, true)).then(() => {
            let tries = 0;
            const waitTypingReady = () => {
              const box = document.getElementById('test-user-input') || document.getElementById('audio-transcription-box') || document.getElementById('transcribe-input');
              if (box || tries >= 25) {
                applyDraftIntoActiveInput();
              } else {
                tries++;
                setTimeout(waitTypingReady, 100);
              }
            };
            waitTypingReady();
          });
          return;
        }
      } else if (kind === 'cbt') {
        const raw = localStorage.getItem(AUTOSAVE_CBT_KEY);
        if (!raw) return;
        let draft = null;
        try {
          draft = JSON.parse(raw);
        } catch (_parseErr) {
          localStorage.removeItem(AUTOSAVE_CBT_KEY);
          return;
        }
        if (!draft || typeof draft !== 'object') {
          localStorage.removeItem(AUTOSAVE_CBT_KEY);
          return;
        }

        const applyCbtNow = () => {
          if (typeof window.applyCbtCrashRecoveryDraft === 'function') {
            window.applyCbtCrashRecoveryDraft(draft.answers || {}, draft.currentIdx, draft.timeLeftSec, draft);
          } else if (window.cbtState && window.cbtState.activeTest) {
            window.cbtState.responses = { ...(window.cbtState.responses || {}), ...(draft.answers || {}) };
            if (typeof draft.currentIdx === 'number') window.cbtState.currentIndex = draft.currentIdx;
            if (typeof renderCbtQuestion === 'function') renderCbtQuestion();
            if (typeof window.renderCbtPalette === 'function') window.renderCbtPalette();
          }
          if (typeof showToast === 'function') showToast(`✅ Resumed "${draft.title || 'CBT Exam'}" with ${draft.answeredCount || 0} saved answer(s)!`);
          window.clearExamCrashRecoveryDraft('cbt');
        };

        if (window.cbtState && window.cbtState.activeTest && window.isCbtExamActive) {
          applyCbtNow();
          return;
        }
        // Directly re-open the CBT test bypassing instructions modal and wait for questions to mount before restoring!
        if (draft.testId && typeof window.startCbtMockTest === 'function') {
          const isSectionalDraft = draft.timerMode === 'sectional' || Boolean(draft.sectionTimers);
          const overrideMins = (!isSectionalDraft && draft.timeLeftSec > 30) ? Number((draft.timeLeftSec / 60).toFixed(2)) : null;
          Promise.resolve(window.startCbtMockTest(draft.testId, overrideMins, true, true)).then(() => {
            let tries = 0;
            const waitCbtReady = () => {
              const ready = Boolean(window.cbtState && window.cbtState.activeTest && Array.isArray(window.cbtState.activeTest.questions) && window.cbtState.activeTest.questions.length > 0);
              if (ready) {
                applyCbtNow();
              } else if (tries < 30) {
                tries++;
                setTimeout(waitCbtReady, 120);
              }
            };
            waitCbtReady();
          });
          return;
        }
        if (typeof showToast === 'function') showToast(`ℹ️ Open "${draft.title || 'your CBT Exam'}" to restore your ${draft.answeredCount || 0} saved answers.`);
      }
    } catch (e) {}
  };

export function renderExamCrashRecoveryBannerIfPresent() {
    try {
      if (window.isAnyActiveExamRunning && window.isAnyActiveExamRunning()) return;
      let typingDraft = null;
      let cbtDraft = null;
      const rawT = localStorage.getItem(AUTOSAVE_TYPING_KEY);
      if (rawT) {
        try {
          const parsed = JSON.parse(rawT);
          if (parsed && typeof parsed === 'object' && (parsed.typedText || parsed.referenceText) && (Date.now() - Number(parsed.updatedAt || 0)) < AUTOSAVE_MAX_AGE_MS) {
            typingDraft = parsed;
          } else {
            localStorage.removeItem(AUTOSAVE_TYPING_KEY);
          }
        } catch (_tErr) {
          localStorage.removeItem(AUTOSAVE_TYPING_KEY);
        }
      }
      const rawC = localStorage.getItem(AUTOSAVE_CBT_KEY);
      if (rawC) {
        try {
          const parsed = JSON.parse(rawC);
          if (parsed && typeof parsed === 'object' && parsed.testId && (Date.now() - Number(parsed.updatedAt || 0)) < AUTOSAVE_MAX_AGE_MS) {
            cbtDraft = parsed;
          } else {
            localStorage.removeItem(AUTOSAVE_CBT_KEY);
          }
        } catch (_cErr) {
          localStorage.removeItem(AUTOSAVE_CBT_KEY);
        }
      }

      const activeDraft = typingDraft || cbtDraft;
      const draftKind = typingDraft ? 'typing' : (cbtDraft ? 'cbt' : '');
      if (!activeDraft || !draftKind) return;

      let banner = document.getElementById('rp-exam-crash-recovery-banner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'rp-exam-crash-recovery-banner';
        banner.style.cssText = 'position:fixed; bottom:20px; right:20px; z-index:99998; background:linear-gradient(135deg,#0f172a,#1e1b4b); color:#f8fafc; border:1px solid rgba(16,185,129,0.55); border-left:5px solid #10b981; border-radius:16px; padding:14px 16px; box-shadow:0 18px 42px rgba(15,23,42,0.45); max-width:400px; font-size:12.5px;';
        document.body.appendChild(banner);
      }
      const summary = draftKind === 'typing'
        ? `${activeDraft.wordCount || 0} typed word(s) saved at ${new Date(activeDraft.updatedAt).toLocaleTimeString()}`
        : `${activeDraft.answeredCount || 0} CBT answer(s) saved at ${new Date(activeDraft.updatedAt).toLocaleTimeString()}`;

      banner.innerHTML = `
        <div style="display:flex; align-items:flex-start; gap:11px;">
          <i class="fa-solid fa-life-ring" style="color:#34d399; font-size:18px; margin-top:2px;"></i>
          <div style="flex:1; min-width:0;">
            <div style="font-weight:900; color:#d1fae5; margin-bottom:2px;">Unsaved Test Ready to Resume</div>
            <div style="font-size:11.5px; color:#cbd5e1; margin-bottom:10px;"><strong>${window.escapeHtml(activeDraft.passageTitle || activeDraft.title || 'Active Exam')}</strong> — ${window.escapeHtml(summary)}</div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" onclick="window.restoreExamCrashRecoveryDraft('${draftKind}')" style="background:linear-gradient(135deg,#10b981,#059669); color:#ffffff; border:none; border-radius:9px; padding:6px 12px; font-size:11.5px; font-weight:900; cursor:pointer;"><i class="fa-solid fa-play"></i> Resume Test Now</button>
              <button type="button" onclick="window.clearExamCrashRecoveryDraft('${draftKind}')" style="background:rgba(148,163,184,0.22); color:#e2e8f0; border:none; border-radius:9px; padding:6px 11px; font-size:11.5px; font-weight:700; cursor:pointer;">Discard</button>
            </div>
          </div>
        </div>
      `;
    } catch (e) {}
  }

window.hardenExamInputAgainstMobileAssist = function(el) {
    if (!el || el.dataset.rpMobileAssistHardened === '1') return;
    el.dataset.rpMobileAssistHardened = '1';
    try {
      el.setAttribute('spellcheck', 'false');
      el.setAttribute('autocorrect', 'off');
      el.setAttribute('autocapitalize', 'none');
      el.setAttribute('autocomplete', 'off');
      el.setAttribute('writingsuggestions', 'false');
      el.setAttribute('translate', 'no');
      el.setAttribute('data-gramm', 'false');
      el.setAttribute('data-gramm_editor', 'false');
      el.setAttribute('data-enable-grammarly', 'false');
      el.setAttribute('inputmode', 'text');
      el.spellcheck = false;
      el.classList.add('rp-exam-no-assist');
      // Block silent mobile keyboard autocorrect replacements
      el.addEventListener('beforeinput', (ev) => {
        if (ev && ev.inputType === 'insertReplacementText') {
          ev.preventDefault();
        }
      });
    } catch (_e) {}
  };

window.enhanceAllDateInputsForMobile = function(rootNode = document) {
    try {
      if (typeof window.refreshAllDateInputStates === 'function') {
        window.refreshAllDateInputStates(rootNode);
      }
    } catch (_e) {}
  };

export function initExamCrashRecoveryHooks() {
    if (window.__rpExamCrashRecoveryInitialized) return;
    window.__rpExamCrashRecoveryInitialized = true;
    window._rpExamAutosaveIntervalId = setInterval(() => {
      if (document.hidden) return;
      if (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning()) {
        captureActiveExamAutosave();
      }
    }, 4000);
    let _inputAutosaveTimer = 0;
    document.addEventListener('input', (ev) => {
      if (ev.target && (ev.target.id === 'test-user-input' || ev.target.id === 'audio-transcription-box' || ev.target.id === 'transcribe-input')) {
        if (_inputAutosaveTimer) clearTimeout(_inputAutosaveTimer);
        _inputAutosaveTimer = setTimeout(() => {
          _inputAutosaveTimer = 0;
          captureActiveExamAutosave();
        }, 1500);
      }
    });

    // Harden real exam typing inputs once at boot and disconnect the observer immediately once mounted inputs are bound
    const EXAM_INPUT_IDS = ['test-user-input', 'learning-user-input'];
    const hardenExamInputs = () => {
      let allBound = true;
      for (let i = 0; i < EXAM_INPUT_IDS.length; i++) {
        const el = document.getElementById(EXAM_INPUT_IDS[i]);
        if (!el) {
          allBound = false;
          continue;
        }
        if (!el.dataset.rpHardened) {
          el.dataset.rpHardened = '1';
          window.hardenExamInputAgainstMobileAssist(el);
        }
      }
      return allBound;
    };
    const alreadyAllHardened = hardenExamInputs();
    if (!alreadyAllHardened) {
      try {
        const mo = new MutationObserver((mutations) => {
          if (
            document.hidden ||
            document.body.classList.contains('immersive-fullscreen-lock') ||
            document.body.classList.contains('cbt-exam-fullscreen-lock') ||
            document.body.classList.contains('rp-learning-practice-active')
          ) {
            return;
          }
          let sawNode = false;
          for (const m of mutations) {
            if (!m.addedNodes || m.addedNodes.length === 0) continue;
            const tgt = m.target;
            if (tgt && tgt.nodeType === 1) {
              const hostView = tgt.closest ? tgt.closest('.app-view') : null;
              if (hostView && !hostView.classList.contains('active') && !hostView.classList.contains('active-view')) continue;
            }
            for (let j = 0; j < m.addedNodes.length; j++) {
              const n = m.addedNodes[j];
              if (n && n.nodeType === 1) {
                const tag = n.tagName;
                if (tag === 'SPAN' || tag === 'I' || tag === 'IMG' || tag === 'STRONG' || tag === 'OPTION' || tag === 'TD' || tag === 'TR' || tag === 'SVG' || tag === 'PATH') continue;
                sawNode = true;
                break;
              }
            }
            if (sawNode) break;
          }
          if (!sawNode) return;
          if (window.__rpDomHardenTimer) clearTimeout(window.__rpDomHardenTimer);
          window.__rpDomHardenTimer = setTimeout(() => {
            window.__rpDomHardenTimer = 0;
            if (hardenExamInputs()) {
              mo.disconnect();
            }
          }, 400);
        });
        mo.observe(document.body, { childList: true, subtree: true });
      } catch (_e) {}
    }

    setTimeout(renderExamCrashRecoveryBannerIfPresent, 1200);
  }

export function initAllPortalFixes() {
    purgeFakeInjectedRules();
    removeUselessPreTranscribeToolbars();
    setupDedicatedTabsAndMoveSections();
    injectSubtabBarsIntoDedicatedViews();
    injectMobileActiveTestComfortToolbars();
    makeCommandDeckShowAllData();
    syncAuthHeaderAndMenuVisibility();
    window.renderDashboardPinnedDirectivesOnly();
    window.renderBatchPollsWidget();
    window.syncFooterActiveAndTotalUsers();
    window.renderKeystrokeRhythmHeatmap();
    initExamCrashRecoveryHooks();
    if (typeof window.enhanceAllDateInputsForMobile === 'function') {
      window.enhanceAllDateInputsForMobile(document);
    }
    if (window._rpFooterSyncIntervalId) clearInterval(window._rpFooterSyncIntervalId);
    window._rpFooterSyncIntervalId = setInterval(() => {
      if (
        !document.hidden &&
        !document.body.classList.contains('cbt-exam-fullscreen-lock') &&
        !document.body.classList.contains('immersive-fullscreen-lock') &&
        portalState.activeTab !== 'auth' &&
        document.getElementById('footer-active-users') &&
        typeof window.syncFooterActiveAndTotalUsers === 'function'
      ) {
        window.syncFooterActiveAndTotalUsers();
      }
    }, 60000);
  }

if (document.readyState === 'loading') {
    onDomReady(() => setTimeout(initAllPortalFixes, 40));
  } else {
    setTimeout(initAllPortalFixes, 40);
  }

export let cachedLeaderboardRows = [];

export let cachedLeaderboardBatches = [];

export let lastLeaderboardFetchKey = '';

export function getCurrentUserBatchValidityStatus(cuArg) {
    const cu = cuArg || window.currentUser || (typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null);
    if (!cu) return { expired: false, validUntil: '' };
    const roleLow = String(cu.role || cu.Role || '').toLowerCase().trim();
    const todayIso = (typeof getLocalDateString === 'function') ? getLocalDateString() : new Date().toISOString().slice(0, 10);

    const checkDateExpired = (rawStr) => {
      const s = String(rawStr || '').trim();
      if (!s || s === '-') return { expired: false, iso: '' };
      const iso = formatLocalDate(s);
      if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        return { expired: iso < todayIso, iso };
      }
      return { expired: false, iso: '' };
    };

    const enrollCandidate = cu.enrollmentValidUntil || cu.EnrollmentValidUntil || cu.BatchValidUntil || (cu.preferences && (cu.preferences.enrollmentValidUntil || cu.preferences.validityUntil)) || '';
    const enrollChk = checkDateExpired(enrollCandidate);

    if (roleLow === 'member') {
      const memChk = checkDateExpired(cu.membershipValidUntil || cu.MembershipValidUntil || (cu.preferences && cu.preferences.membershipValidUntil) || '');
      if (memChk.iso && !memChk.expired) {
        return { expired: false, validUntil: memChk.iso };
      }
      if (memChk.expired && (!enrollChk.iso || enrollChk.expired)) {
        return { expired: true, validUntil: memChk.iso };
      }
    }

    if (enrollChk.expired) return { expired: true, validUntil: enrollChk.iso };

    if (cu.autoSwitchedToFreeTier || cu.AutoSwitchedToFreeTier) {
      return { expired: true, validUntil: enrollChk.iso || '' };
    }

    const uid = String(cu.userId || cu.UserID || '').trim();
    if (uid) {
      try {
        const adminValMap = JSON.parse(localStorage.getItem('rp_admin_user_validity_map_v1') || '{}');
        const label = String(adminValMap[uid] || '');
        if (/expired/i.test(label)) {
          const m = label.match(/(\d{4}-\d{2}-\d{2})/);
          return { expired: true, validUntil: m ? m[1] : '' };
        }
      } catch (e) {}
    }

    return { expired: false, validUntil: enrollChk.iso || '' };
  }

export function getCurrentUserAssignedBatchesList(includeExpiredPaidBatches = false) {
    const cu = window.currentUser || (typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null);
    if (!cu) return ['RP-Trail'];
    const uid = String(cu.userId || '').trim();
    const raw = String(cu.batch || cu.Batch || '').trim();
    const roleLow = String(cu.role || cu.Role || '').toLowerCase().trim();
    const isSuperAdmin = roleLow === 'superadmin';
    let list = [];
    if (typeof getUserAssignedBatchesList === 'function') {
      list = getUserAssignedBatchesList(uid, raw) || [];
    } else {
      list = raw.split(',').map((s) => s.trim()).filter((s) => s && s !== '-');
    }
    const normalized = Array.from(new Set(
      list
        .map((b) => (!b || b === '-' || b.toLowerCase() === 'general batch' || b.toLowerCase() === 'free tier') ? 'RP-Trail' : b)
        .filter(Boolean)
    ));
    if (!includeExpiredPaidBatches) {
      const valStatus = getCurrentUserBatchValidityStatus(cu);
      if (valStatus.expired) {
        // Paid batch validity has ended — strip all expired paid batches so expired batch details are never shown
        return ['RP-Trail'];
      }
    }
    return normalized.length > 0 ? normalized : ['RP-Trail'];
  }

export function computeLocalBatchLeaderboard(targetBatch, daysWindow) {
    const cutoffMs = Date.now() - (Math.max(1, Number(daysWindow) || 30) * 86400000);
    const historyPool = [];
    const seenKeys = new Set();
    const fallbackUid = String((portalState.currentUser && portalState.currentUser.userId) || '').trim();

    const parseDateMs = (raw) => {
      if (!raw) return 0;
      if (typeof raw === 'number') return raw;
      const s = String(raw).trim();
      const direct = new Date(s).getTime();
      if (!isNaN(direct)) return direct;
      const dm = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
      if (dm) {
        const yr = dm[3].length === 2 ? Number('20' + dm[3]) : Number(dm[3]);
        const d = new Date(yr, Number(dm[2]) - 1, Number(dm[1])).getTime();
        if (!isNaN(d)) return d;
      }
      return 0;
    };

    const parseNumericMetric = (val) => {
      if (val === undefined || val === null || val === '') return NaN;
      const n = parseFloat(String(val).replace(/[%a-zA-Z,\s]+/g, ''));
      return Number.isFinite(n) ? n : NaN;
    };

    const pushRow = (r, allowFallbackCurrentUser = false) => {
      if (!r || typeof r !== 'object') return;
      const explicitUid = String(r.UserID || r.userId || '').trim();
      const uid = explicitUid || (allowFallbackCurrentUser ? fallbackUid : '');
      if (!uid) return;
      const uidKey = uid.toLowerCase();
      const histId = String(r.HistoryID || r.historyId || r.id || '').trim();
      const dt = String(r.Timestamp || r.timestamp || r.Date || r.date || r.TypingDate || '').trim();
      const wpmKey = String(r.NetWPM ?? r.netWpm ?? r.NetSpeed ?? r.netSpeed ?? r.WPM ?? r.wpm ?? '');
      const accKey = String(r.AccuracyPercentage ?? r.accuracyPercentage ?? r.Accuracy ?? r.accuracy ?? '');
      const examKey = String(r.ExamName || r.examName || r.TestTitle || r.Title || '').trim().toLowerCase();
      const key = histId
        ? `id:${uidKey}|${histId}`
        : `sig:${uidKey}|${dt}|${examKey}|${wpmKey}|${accKey}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      historyPool.push({ ...r, _resolvedUid: uid, _uidKey: uidKey });
    };

    if (portalState.adminData) {
      (portalState.adminData.history || []).forEach(r => pushRow(r, false));
      (portalState.adminData.results || []).forEach(r => pushRow(r, false));
    }
    if (portalState.globalData) {
      (portalState.globalData.history || []).forEach(r => pushRow(r, false));
      (portalState.globalData.results || []).forEach(r => pushRow(r, false));
      (portalState.globalData.userHistory || []).forEach(r => pushRow(r, true));
    }
    if (Array.isArray(portalState.allTestHistoryList)) {
      portalState.allTestHistoryList.forEach(r => pushRow(r, true));
    }
    if (Array.isArray(portalState.cachedTestHistory)) {
      portalState.cachedTestHistory.forEach(r => pushRow(r, true));
    }

    const normBatch = (val) => {
      const s = String(val || '').trim();
      if (!s || s === '-' || s.toLowerCase() === 'general batch' || s.toLowerCase() === 'free tier') return 'RP-Trail';
      return s;
    };

    const userBatchMap = {};
    const userNameMap = {};
    const userExpiredPaidMap = {};
    const registerUser = (u) => {
      if (!u || typeof u !== 'object') return;
      const uid = String(u.UserID || u.userId || '').trim();
      if (!uid) return;
      const uidKey = uid.toLowerCase();
      const nm = String(u.Name || u.name || '').trim();
      if (nm && (!userNameMap[uidKey] || userNameMap[uidKey].toLowerCase() === uidKey)) {
        userNameMap[uidKey] = nm;
      }
      const valStatus = getCurrentUserBatchValidityStatus(u);
      userExpiredPaidMap[uidKey] = Boolean(valStatus.expired);

      const rawBatch = String(u.Batch || u.batch || '').trim();
      const assigned = typeof getUserAssignedBatchesList === 'function'
        ? (getUserAssignedBatchesList(uid, rawBatch) || [])
        : [];
      const mergedList = Array.from(new Set(
        [...assigned, ...rawBatch.split(/[,;|]/).map(s => s.trim()).filter(Boolean)]
          .map(normBatch)
          .filter(Boolean)
      ));
      if (valStatus.expired) {
        userBatchMap[uidKey] = ['RP-Trail'];
      } else if (mergedList.length > 0) {
        userBatchMap[uidKey] = mergedList;
      }
    };
    if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
      portalState.adminData.users.forEach(registerUser);
    }
    if (portalState.globalData && Array.isArray(portalState.globalData.users)) {
      portalState.globalData.users.forEach(registerUser);
    }
    if (portalState.globalData && Array.isArray(portalState.globalData.batchStudentRoster)) {
      portalState.globalData.batchStudentRoster.forEach(registerUser);
    }
    if (portalState.currentUser && portalState.currentUser.userId) {
      registerUser(portalState.currentUser);
    }

    const agg = {};
    const batchesSet = new Set();
    if (typeof getInstituteBatchesList === 'function') {
      (getInstituteBatchesList() || []).forEach((b) => { if (b) batchesSet.add(String(b).trim()); });
    }

    historyPool.forEach((r) => {
      const uid = String(r._resolvedUid || r.UserID || r.userId || '').trim();
      const uidKey = uid.toLowerCase();
      if (!uidKey) return;
      const examName = String(r.ExamName || r.examName || r.TestType || r.type || '').toLowerCase();
      if (examName.includes('cbt') || examName.includes('mcq')) return;

      const rawDate = r.Timestamp || r.timestamp || r.Date || r.date || r.TypingDate || '';
      const ts = parseDateMs(rawDate);
      if (ts > 0 && ts < cutoffMs) return;

      // Prefer user's active assigned batches over stale row batch so expired/moved students appear accurately
      let userBatches = Array.isArray(userBatchMap[uidKey]) && userBatchMap[uidKey].length > 0
        ? userBatchMap[uidKey]
        : String(r.Batch || r.batch || 'RP-Trail').split(/[,;|]/).map(normBatch).filter(Boolean);
      if (userBatches.length === 0) userBatches = ['RP-Trail'];

      if (targetBatch && targetBatch !== 'ALL') {
        const match = userBatches.some((b) => b.toLowerCase() === targetBatch.toLowerCase());
        if (!match) return;
        // Never include expired paid-batch students on a paid batch leaderboard
        if (targetBatch.toLowerCase() !== 'rp-trail' && userExpiredPaidMap[uidKey]) return;
      }

      const parsedNet = parseNumericMetric(
        r.NetWPM ?? r.netWpm ?? r.NetSpeed ?? r.netSpeed ?? r.WPM ?? r.wpm ?? r.GrossWPM ?? r.grossWpm ?? r.GrossSpeed ?? r.grossSpeed ?? r.speed
      );
      const parsedAcc = parseNumericMetric(
        r.AccuracyPercentage ?? r.accuracyPercentage ?? r.Accuracy ?? r.accuracy
      );
      const netWpm = Number.isFinite(parsedNet) ? Math.max(0, Math.min(250, parsedNet)) : 0;
      const acc = Number.isFinite(parsedAcc) ? Math.max(0, Math.min(100, parsedAcc)) : 0;
      if (netWpm <= 0 && acc <= 0) return;

      const dual = computeLeaderboardDualSpeeds(r);
      const exerciseName = dual.exerciseName;
      const ruleName = dual.ruleName;
      const allottedWpm = dual.allottedSpeed || netWpm;
      const submittedWpm = dual.submittedSpeed || allottedWpm;

      if (!agg[uidKey]) {
        agg[uidKey] = {
          userId: uid,
          name: String(userNameMap[uidKey] || r.UserName || r.userName || r.Name || r.name || uid).trim(),
          batch: (targetBatch && targetBatch !== 'ALL') ? targetBatch : (userBatches[0] || 'RP-Trail'),
          testsCount: 0,
          wpmSum: 0,
          submittedWpmSum: 0,
          accSum: 0,
          bestWpm: 0,
          bestSubmittedWpm: 0,
          lastTestDate: '',
          lastTestTs: 0,
          tests: []
        };
      }
      const entry = agg[uidKey];
      entry.testsCount += 1;
      entry.wpmSum += allottedWpm;
      entry.submittedWpmSum += submittedWpm;
      entry.accSum += acc;
      if (allottedWpm > entry.bestWpm) entry.bestWpm = allottedWpm;
      if (submittedWpm > entry.bestSubmittedWpm) entry.bestSubmittedWpm = submittedWpm;
      if (ts > entry.lastTestTs || (!entry.lastTestDate && rawDate)) {
        entry.lastTestTs = ts;
        entry.lastTestDate = String(rawDate);
      }
      const isFlaggedAttempt = Boolean(
        submittedWpm >= 245 || (dual.timeUsedSeconds > 0 && dual.timeUsedSeconds <= 30 && allottedWpm >= 20)
      );
      entry.tests.push({
        exerciseName,
        ruleName,
        netWpm: Number(allottedWpm.toFixed(1)),
        allottedWpm: Number(allottedWpm.toFixed(1)),
        submittedWpm: Number(submittedWpm.toFixed(1)),
        timeUsedSeconds: dual.timeUsedSeconds,
        timeUsedLabel: dual.timeUsedLabel,
        timeAllottedLabel: dual.timeAllottedLabel,
        isFlaggedAttempt,
        accuracy: Number(acc.toFixed(1)),
        dateStr: rawDate ? String(rawDate).split('T')[0] : '',
        ts
      });
    });

    const rows = Object.values(agg).map((e) => {
      const safeTestsCount = Math.max(1, Number(e.testsCount || 0));
      const avgWpm = Number((e.wpmSum / safeTestsCount).toFixed(1));
      const avgSubmittedWpm = Number((e.submittedWpmSum / safeTestsCount).toFixed(1));
      const avgAcc = Number((e.accSum / safeTestsCount).toFixed(1));
      const bestWpm = Number(Math.max(e.bestWpm, avgWpm).toFixed(1));
      const bestSubmittedWpm = Number(Math.max(e.bestSubmittedWpm, avgSubmittedWpm).toFixed(1));
      const sortedTests = (e.tests || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
      return {
        userId: e.userId,
        name: e.name,
        batch: e.batch,
        testsCount: e.testsCount,
        avgWpm,
        avgAllottedWpm: avgWpm,
        avgSubmittedWpm,
        avgAcc,
        bestWpm,
        bestSubmittedWpm,
        tests: sortedTests,
        lastTestDate: e.lastTestDate
      };
    });

    rows.sort((a, b) => (b.avgWpm - a.avgWpm) || (b.avgAcc - a.avgAcc) || (b.testsCount - a.testsCount));
    rows.forEach((r, idx) => { r.rank = idx + 1; });
    return { rows, batches: Array.from(batchesSet).filter(Boolean) };
  }

window.renderBatchLeaderboardTab = async function (forceServerFetch = false) {
    const batchSel = document.getElementById('batch-lb-batch-select');
    const winSel = document.getElementById('batch-lb-window-select');
    const searchIn = document.getElementById('batch-lb-search-input');
    const kpiStrip = document.getElementById('batch-lb-kpi-strip');
    const tableMount = document.getElementById('batch-lb-table-mount');
    const headingEl = document.getElementById('batch-lb-table-heading');
    const metaEl = document.getElementById('batch-lb-meta-summary');
    if (!tableMount) return;

    const cuRole = (typeof portalState.currentUser !== 'undefined' && portalState.currentUser) ? String(portalState.currentUser.role || '').toLowerCase() : 'user';
    const adminBatchScope = getRestrictedAdminBatchScope(portalState.currentUser);
    const isRestrictedAdmin = cuRole === 'admin' && adminBatchScope.isRestricted;
    const isUnrestrictedAdmin = cuRole === 'admin' && !adminBatchScope.isRestricted;
    const validityStatus = getCurrentUserBatchValidityStatus(portalState.currentUser);
    const allAssignedIncludingExpired = getCurrentUserAssignedBatchesList(true);
    const hadPaidBatch = allAssignedIncludingExpired.some(b => b.toLowerCase() !== 'rp-trail');

    // Keep Free Batch (RP-Trail) + entitled Admin batches accessible even if a paid batch expired; only hide expired paid batches themselves
    const myBatches = getCurrentUserAssignedBatchesList(false);
    const myBatch = myBatches[0] || 'RP-Trail';

    const instituteBatchesRaw = typeof getInstituteBatchesList === 'function' ? (getInstituteBatchesList() || []) : [];
    const restrictedAdminBatches = isRestrictedAdmin
      ? (() => {
          const blockedLow = new Set((adminBatchScope.blockedBatches || []).map((b) => b.toLowerCase()));
          const adminScopeList = !adminBatchScope.isBlockedOnly
            ? adminBatchScope.allowedBatches
            : Array.from(new Set(['RP-Trail', ...instituteBatchesRaw].filter(Boolean)))
                .filter((b) => !blockedLow.has(b.toLowerCase()));
          const merged = [];
          const seenCi = new Set();
          [...myBatches, ...adminScopeList].forEach((b) => {
            const clean = String(b || '').trim();
            const low = clean.toLowerCase();
            if (!clean || seenCi.has(low)) return;
            seenCi.add(low);
            merged.push(clean);
          });
          return merged.length > 0 ? merged : myBatches;
        })()
      : [];

    const daysWindow = Number(winSel ? winSel.value : 30) || 30;
    let selectedBatch = batchSel ? batchSel.value : (isUnrestrictedAdmin ? 'MY_BATCH' : (isRestrictedAdmin ? restrictedAdminBatches[0] : 'MY_BATCH'));
    let effectiveBatch = selectedBatch === 'MY_BATCH' ? (isRestrictedAdmin ? (restrictedAdminBatches[0] || myBatch) : myBatch) : selectedBatch;

    // Strict Batch Isolation: Restricted Admins & Students can ONLY view their allowed batch(es)
    if (isRestrictedAdmin) {
      const allowedLower = restrictedAdminBatches.map((b) => b.toLowerCase());
      if (!effectiveBatch || effectiveBatch === 'ALL' || !allowedLower.includes(effectiveBatch.toLowerCase())) {
        effectiveBatch = restrictedAdminBatches[0] || myBatch;
      }
    } else if (!isUnrestrictedAdmin) {
      const allowedLower = myBatches.map((b) => b.toLowerCase());
      if (!effectiveBatch || effectiveBatch === 'ALL' || !allowedLower.includes(effectiveBatch.toLowerCase())) {
        effectiveBatch = myBatch;
      }
    }

    if (validityStatus.expired && hadPaidBatch && metaEl && !isRestrictedAdmin && !isUnrestrictedAdmin) {
      metaEl.textContent = `Paid batch expired (${validityStatus.validUntil || 'renew in Buy Plans'}) · Free Batch (RP-Trial) active`;
    }

    const fetchKey = `${effectiveBatch}|${daysWindow}|${isUnrestrictedAdmin ? 'adm_all' : (isRestrictedAdmin ? 'adm_scoped' : 'usr')}`;
    const parseNum = (v) => {
      if (v === undefined || v === null || v === '') return 0;
      const n = parseFloat(String(v).replace(/[%a-zA-Z,\s]+/g, ''));
      return Number.isFinite(n) ? n : 0;
    };
    const normalizeServerRow = (r, idx) => {
      const avgWpm = Number(Math.max(0, Math.min(250, parseNum(r.avgAllottedWpm ?? r.avgWpm ?? r.AvgWPM ?? r.avgNetWpm ?? r.netWpm ?? r.NetWPM ?? r.wpm ?? r.WPM))).toFixed(1));
      const avgSubmittedWpmRaw = parseNum(r.avgSubmittedWpm ?? r.AvgSubmittedWPM ?? r.avgUserTimeWpm);
      const avgSubmittedWpm = Number(Math.max(0, Math.min(250, avgSubmittedWpmRaw > 0 ? avgSubmittedWpmRaw : avgWpm)).toFixed(1));
      const avgAcc = Number(Math.max(0, Math.min(100, parseNum(r.avgAcc ?? r.AvgAcc ?? r.avgAccuracy ?? r.accuracy ?? r.Accuracy))).toFixed(1));
      const bestWpm = Number(Math.max(avgWpm, Math.min(250, parseNum(r.bestWpm ?? r.BestWPM ?? r.peakWpm ?? avgWpm))).toFixed(1));
      const testsCount = Math.max(1, parseInt(r.testsCount ?? r.TestsCount ?? r.tests ?? r.count ?? 1, 10) || 1);
      const normTests = Array.isArray(r.tests)
        ? r.tests.map((t) => {
            const d = computeLeaderboardDualSpeeds(t);
            const tAllot = Number((t.allottedWpm ?? t.netWpm ?? d.allottedSpeed ?? 0));
            const tSub = Number((t.submittedWpm ?? d.submittedSpeed ?? t.netWpm ?? 0));
            const tUsedSec = Number(t.timeUsedSeconds ?? d.timeUsedSeconds ?? 0);
            return {
              ...t,
              exerciseName: t.exerciseName || d.exerciseName,
              ruleName: t.ruleName || d.ruleName,
              allottedWpm: tAllot,
              submittedWpm: tSub,
              timeUsedSeconds: tUsedSec,
              isFlaggedAttempt: Boolean(t.isFlaggedAttempt || tSub >= 245 || (tUsedSec > 0 && tUsedSec <= 30 && tAllot >= 20)),
              timeUsedLabel: t.timeUsedLabel || d.timeUsedLabel,
              timeAllottedLabel: t.timeAllottedLabel || d.timeAllottedLabel,
              accuracy: Number(t.accuracy ?? 0)
            };
          })
        : [];
      return {
        rank: Number(r.rank ?? r.Rank ?? (idx + 1)) || (idx + 1),
        userId: String(r.userId ?? r.UserID ?? r.id ?? '').trim(),
        name: String(r.name ?? r.Name ?? r.userName ?? r.UserName ?? r.userId ?? r.UserID ?? 'Student').trim(),
        batch: String(r.batch ?? r.Batch ?? (effectiveBatch !== 'ALL' ? effectiveBatch : 'RP-Trail')).trim() || 'RP-Trail',
        testsCount,
        avgWpm,
        avgAllottedWpm: avgWpm,
        avgSubmittedWpm,
        avgAcc,
        bestWpm,
        tests: normTests,
        lastTestDate: String(r.lastTestDate ?? r.LastTestDate ?? '').trim()
      };
    };

    const isEmptyLbCooldown = lastLeaderboardFetchKey === fetchKey && (Date.now() - Number(window._lastLeaderboardFetchAtMs || 0)) < 45000;
    const shouldFetch = forceServerFetch || lastLeaderboardFetchKey !== fetchKey || (!isEmptyLbCooldown && (!Array.isArray(cachedLeaderboardRows) || cachedLeaderboardRows.length === 0));
    if (shouldFetch) {
      tableMount.innerHTML = `<div style="padding: 28px; text-align: center; color: var(--text-muted); font-size: 13px;"><i class="fa-solid fa-spinner fa-spin"></i> Loading ${daysWindow}-day batch leaderboard...</div>`;
      let fetchedRows = [];
      let fetchedBatches = [];
      if (typeof apiCall === 'function') {
        try {
          const res = await apiCall('getBatchLeaderboard', {
            batch: effectiveBatch,
            daysWindow: daysWindow
          }, true);
          const rawArr = res && res.success
            ? (Array.isArray(res.leaderboard) ? res.leaderboard : (Array.isArray(res.rows) ? res.rows : (Array.isArray(res.data) ? res.data : null)))
            : null;
          if (Array.isArray(rawArr)) {
            fetchedRows = rawArr
              .map(normalizeServerRow)
              .filter(r => (r.userId || r.name) && (r.avgWpm > 0 || r.avgAcc > 0));
            fetchedBatches = Array.isArray(res.batches) ? res.batches : [];
          }
        } catch (e) {}
      }

      // Compute accurate local aggregation (with full per-test Exercise + Rule list) and reconcile with server rows
      const local = computeLocalBatchLeaderboard(effectiveBatch, daysWindow);
      const localByUid = new Map(local.rows.map((r) => [String(r.userId || '').toLowerCase(), r]));
      const dedupMap = new Map();

      const sourceRows = fetchedRows.length > 0 ? fetchedRows : local.rows;
      sourceRows.forEach((r) => {
        const uidKey = String(r.userId || r.name || '').toLowerCase();
        if (!uidKey) return;
        const localMatch = localByUid.get(uidKey);
        const mergedRow = {
          ...r,
          tests: (Array.isArray(r.tests) && r.tests.length > 0) ? r.tests : (localMatch && Array.isArray(localMatch.tests) ? localMatch.tests : [])
        };
        const existing = dedupMap.get(uidKey);
        if (!existing || mergedRow.testsCount > existing.testsCount || mergedRow.avgWpm > existing.avgWpm) {
          dedupMap.set(uidKey, mergedRow);
        }
      });

      const cuKey = String((portalState.currentUser && portalState.currentUser.userId) || '').trim().toLowerCase();
      if (cuKey && localByUid.has(cuKey)) {
        const localMe = localByUid.get(cuKey);
        const existingMe = dedupMap.get(cuKey);
        if (!existingMe || localMe.testsCount >= existingMe.testsCount) {
          dedupMap.set(cuKey, { ...localMe });
        }
      }

      let finalRows = Array.from(dedupMap.values());

      if (effectiveBatch && effectiveBatch !== 'ALL') {
        const targetLower = effectiveBatch.toLowerCase();
        finalRows = finalRows.filter((r) => {
          const rb = String(r.batch || '').split(/[,;|]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
          return rb.length === 0 || rb.includes(targetLower);
        });
      }

      // Rank by Avg Net WPM, Avg Accuracy, and Tests Completed (no Score column)
      finalRows.sort((a, b) => (b.avgWpm - a.avgWpm) || (b.avgAcc - a.avgAcc) || (b.testsCount - a.testsCount));
      finalRows.forEach((r, idx) => { r.rank = idx + 1; });

      cachedLeaderboardRows = finalRows;
      cachedLeaderboardBatches = Array.from(new Set([...fetchedBatches, ...local.batches]));
      lastLeaderboardFetchKey = fetchKey;
      window._lastLeaderboardFetchAtMs = Date.now();
    }

    if (batchSel) {
      const prevVal = batchSel.value || (isUnrestrictedAdmin ? 'MY_BATCH' : effectiveBatch);
      if (isUnrestrictedAdmin) {
        const mergedBatches = Array.from(new Set(['RP-Trail', ...instituteBatchesRaw].filter(Boolean))).sort();
        const optsHtml = [
          `<option value="MY_BATCH">My Batch: ${escapeHtml(myBatch)}</option>`,
          '<option value="ALL">All Batches Combined</option>',
          ...mergedBatches.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`)
        ].join('');
        batchSel.innerHTML = optsHtml;
        if ([...batchSel.options].some((o) => o.value === prevVal)) batchSel.value = prevVal;
      } else if (isRestrictedAdmin) {
        batchSel.innerHTML = restrictedAdminBatches.map((b) => `<option value="${escapeHtml(b)}">Allowed Batch: ${escapeHtml(b)}</option>`).join('');
        batchSel.value = effectiveBatch;
      } else {
        batchSel.innerHTML = myBatches.map((b) => `<option value="${escapeHtml(b)}">My Batch: ${escapeHtml(b)}</option>`).join('');
        batchSel.value = effectiveBatch;
      }
    }

    const query = (searchIn ? searchIn.value : '').trim().toLowerCase();
    const visibleRows = cachedLeaderboardRows.filter((r) => {
      if (!query) return true;
      const testSearchText = (Array.isArray(r.tests) ? r.tests : []).map(t => `${t.exerciseName || ''} ${t.ruleName || ''}`).join(' ');
      return `${r.name} ${r.userId} ${r.batch} ${testSearchText}`.toLowerCase().includes(query);
    });

    const cuId = (typeof portalState.currentUser !== 'undefined' && portalState.currentUser && portalState.currentUser.userId) ? String(portalState.currentUser.userId) : '';
    const myRow = cachedLeaderboardRows.find((r) => String(r.userId) === cuId) || null;
    const batchAvgWpm = cachedLeaderboardRows.length
      ? (cachedLeaderboardRows.reduce((s, r) => s + (Number(r.avgWpm) || 0), 0) / cachedLeaderboardRows.length).toFixed(1)
      : '0.0';
    const batchAvgAcc = cachedLeaderboardRows.length
      ? (cachedLeaderboardRows.reduce((s, r) => s + (Number(r.avgAcc) || 0), 0) / cachedLeaderboardRows.length).toFixed(1)
      : '0.0';
    const topWpm = cachedLeaderboardRows.length
      ? Math.max(...cachedLeaderboardRows.map((r) => Number(r.avgWpm) || 0)).toFixed(1)
      : '0.0';

    if (kpiStrip) {
      kpiStrip.innerHTML = `
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700;">Ranked Students</div>
          <div style="font-size: 22px; font-weight: 800; color: var(--secondary); font-variant-numeric: tabular-nums; margin-top: 2px;">${cachedLeaderboardRows.length}</div>
        </div>
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700;">Batch Avg Net WPM</div>
          <div style="font-size: 22px; font-weight: 800; color: var(--primary); font-variant-numeric: tabular-nums; margin-top: 2px;">${batchAvgWpm} <span style="font-size: 12.5px; font-weight: 700;">WPM</span></div>
        </div>
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700;">Batch Avg Accuracy</div>
          <div style="font-size: 22px; font-weight: 800; color: #059669; font-variant-numeric: tabular-nums; margin-top: 2px;">${batchAvgAcc}%</div>
        </div>
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700;">Your Rank (${daysWindow}d)</div>
          <div style="font-size: 22px; font-weight: 800; color: ${myRow ? '#d97706' : 'var(--text-muted)'}; font-variant-numeric: tabular-nums; margin-top: 2px;">${myRow ? '#' + myRow.rank : '—'}</div>
          <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">${myRow ? `${myRow.avgWpm} WPM · ${myRow.avgAcc}%` : `Top Speed: ${topWpm} WPM`}</div>
        </div>
      `;
    }

    if (headingEl) {
      headingEl.textContent = effectiveBatch === 'ALL'
        ? `All Batches Standings · Last ${daysWindow} Days`
        : `${effectiveBatch} Standings · Last ${daysWindow} Days`;
    }
    if (metaEl) {
      metaEl.textContent = `${visibleRows.length} student${visibleRows.length === 1 ? '' : 's'} shown · Ranked by Avg Net WPM & Accuracy (All tests listed with Exercise & Rule)`;
    }

    if (visibleRows.length === 0) {
      tableMount.innerHTML = `
        <div style="padding: 36px 20px; text-align: center; border: 1.5px dashed var(--border); border-radius: 12px; background: var(--background);">
          <div style="font-size: 15px; font-weight: 800; color: var(--secondary); margin-bottom: 4px;">No Batch Leaderboard Records Yet</div>
          <div style="font-size: 12.5px; color: var(--text-muted); max-width: 480px; margin: 0 auto 14px auto;">
            Complete any Audio Dictation, Pitman Shorthand, or Skill Typing test within the last ${daysWindow} days to appear on the standings for your batch.
          </div>
          <button type="button" class="btn btn-primary btn-sm" onclick="if(typeof navigateTo==='function') navigateTo('audio')">
            <i class="fa-solid fa-headphones"></i> Practice Dictation Now
          </button>
        </div>
      `;
      return;
    }

    // Standings Table — Allotted-Time Net WPM as primary metric with expandable test history
    const showBatchCol = effectiveBatch === 'ALL';
    const renderLeaderboardTestCard = (t, ti) => {
      const tSub = Number(t.submittedWpm ?? t.netWpm ?? 0).toFixed(1);
      const tAllot = Number(t.allottedWpm ?? t.netWpm ?? 0).toFixed(1);
      const usedLbl = t.timeUsedLabel && t.timeUsedLabel !== '—' ? t.timeUsedLabel : '';
      const allotLbl = t.timeAllottedLabel && t.timeAllottedLabel !== '—' ? t.timeAllottedLabel : '';
      return `
        <div style="display:flex; flex-direction:column; gap:3px; background:var(--background); border:1px solid ${t.isFlaggedAttempt ? 'rgba(217,119,6,0.4)' : 'var(--border)'}; border-radius:8px; padding:6px 9px; font-size:11.5px;">
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px;">
            <div style="min-width:0; flex:1;">
              <span style="font-weight:800; color:var(--secondary);">${ti + 1}. ${escapeHtml(t.exerciseName || 'Practice Exercise')}</span>
              <span style="display:inline-block; margin-left:5px; font-size:10px; font-weight:700; color:#4f46e5; background:rgba(79,70,229,0.1); padding:1px 6px; border-radius:5px;">${escapeHtml(t.ruleName || 'Standard Rule')}</span>
              ${t.isFlaggedAttempt ? `<span style="display:inline-block; margin-left:5px; background:rgba(217,119,6,0.14); color:#b45309; border:1px solid rgba(217,119,6,0.35); font-size:9.5px; font-weight:800; padding:1px 6px; border-radius:999px;" title="Ultra-short or speed-capped attempt">&#9888;&#65039; Short / Capped</span>` : ''}
            </div>
            <span class="mono-num" style="font-size:11px; font-weight:800; color:#059669; white-space:nowrap;">${t.accuracy ?? 0}% Acc</span>
          </div>
          <div class="mono-num" style="display:flex; flex-wrap:wrap; gap:10px; font-size:10.8px; color:var(--text-muted);">
            <span style="color:#4f46e5; font-weight:700;">Allotted Net: <strong>${tAllot} WPM</strong>${allotLbl ? ` (${escapeHtml(allotLbl)})` : ''}</span>
            <span style="color:#0284c7; font-weight:700;">Submitted Speed: <strong>${tSub} WPM</strong>${usedLbl ? ` (${escapeHtml(usedLbl)})` : ''}</span>
          </div>
        </div>
      `;
    };

    tableMount.innerHTML = `
      <div class="table-container">
      <table class="data-table rp-leaderboard-table" style="width: 100%; min-width: ${showBatchCol ? '820px' : '740px'}; border-collapse: collapse; font-size: 12.5px;">
        <thead>
          <tr>
            <th style="text-align: left; padding: 10px 12px;">Rank</th>
            <th style="text-align: left; padding: 10px 12px;">Student</th>
            ${showBatchCol ? '<th style="text-align: left; padding: 10px 12px;">Batch</th>' : ''}
            <th style="text-align: right; padding: 10px 12px;">Tests (${daysWindow}d)</th>
            <th style="text-align: right; padding: 10px 12px;" title="Primary ranking speed calculated over allotted duration">Allotted-Time Net WPM &#9662;</th>
            <th style="text-align: right; padding: 10px 12px;">Avg Accuracy</th>
            <th style="text-align: left; padding: 10px 12px; min-width: 300px;">Exercise Name &amp; Test Breakdown</th>
          </tr>
        </thead>
        <tbody>
          ${visibleRows.map((r, rowIdx) => {
            const isMe = cuId && String(r.userId) === cuId;
            const testsArr = Array.isArray(r.tests) ? r.tests : [];
            const avgAllotSpd = Number(r.avgAllottedWpm ?? r.avgWpm ?? 0).toFixed(1);
            const avgSubSpd = Number(r.avgSubmittedWpm ?? r.avgWpm ?? 0).toFixed(1);
            const hasAnyFlagged = testsArr.some(t => Boolean(t.isFlaggedAttempt));
            const medalStr = r.rank === 1 ? '&#129351; #1' : (r.rank === 2 ? '&#129352; #2' : (r.rank === 3 ? '&#129353; #3' : `#${r.rank}`));
            const previewTests = testsArr.slice(0, 2);
            const extraTests = testsArr.slice(2);
            const testsListHtml = testsArr.length > 0
              ? `<div style="display:flex; flex-direction:column; gap:6px;">
                  ${previewTests.map((t, ti) => renderLeaderboardTestCard(t, ti)).join('')}
                  ${extraTests.length > 0 ? `
                    <div id="lb-extra-tests-${rowIdx}" style="display:none; flex-direction:column; gap:6px;">
                      ${extraTests.map((t, ti) => renderLeaderboardTestCard(t, ti + 2)).join('')}
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" style="align-self:flex-start; font-size:11px; padding:3px 10px; margin-top:2px; font-weight:700;" onclick="const el=document.getElementById('lb-extra-tests-${rowIdx}'); if(!el) return; const isOpen=el.style.display!=='none'; el.style.display=isOpen?'none':'flex'; this.textContent=isOpen?'View all ${testsArr.length} tests \\u25BE':'Show fewer \\u25B4';">View all ${testsArr.length} tests &#9662;</button>
                  ` : ''}
                </div>`
              : `<span style="font-size:11.5px; color:var(--text-muted);">${r.testsCount} test${r.testsCount === 1 ? '' : 's'} recorded</span>`;
            return `
              <tr style="${isMe ? 'background: rgba(37, 99, 235, 0.08); font-weight: 700;' : ''}">
                <td style="padding: 10px 12px; font-variant-numeric: tabular-nums; font-weight: 800; color: ${r.rank <= 3 ? '#d97706' : 'var(--secondary)'}; vertical-align:top; white-space:nowrap;">${medalStr}</td>
                <td style="padding: 10px 12px; vertical-align:top; min-width: 150px;">
                  <div style="font-weight: 700; color: var(--secondary); white-space: nowrap;">${escapeHtml(r.name)}${isMe ? ' <span style="color: var(--primary); font-size: 11px;">(You)</span>' : ''}</div>
                  <div style="font-size: 11px; color: var(--text-muted); white-space: nowrap;">${escapeHtml(r.userId)}</div>
                </td>
                ${showBatchCol ? `<td style="padding: 10px 12px; color: var(--text-muted); vertical-align:top; white-space: nowrap;">${escapeHtml(r.batch)}</td>` : ''}
                <td style="padding: 10px 12px; text-align: right; font-variant-numeric: tabular-nums; vertical-align:top;">${r.testsCount}</td>
                <td style="padding: 10px 12px; text-align: right; font-variant-numeric: tabular-nums; vertical-align:top; white-space: nowrap;">
                  <div style="font-weight: 800; color: var(--primary);">${avgAllotSpd} WPM</div>
                  <div style="font-size: 10.5px; color: var(--text-muted);">Best: ${r.bestWpm} · Sub: ${avgSubSpd}</div>
                  ${hasAnyFlagged ? `<div style="margin-top:2px;"><span style="background:rgba(217,119,6,0.14); color:#b45309; border:1px solid rgba(217,119,6,0.35); font-size:9px; font-weight:800; padding:1px 5px; border-radius:999px;">&#9888;&#65039; Short / Capped</span></div>` : ''}
                </td>
                <td style="padding: 10px 12px; text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; color: #059669; vertical-align:top;">${r.avgAcc}%</td>
                <td style="padding: 10px 12px; vertical-align:top;">${testsListHtml}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
      </div>
    `;
  };

window.shiftStudentAttendanceMonth = function (deltaMonths) {
    const picker = document.getElementById('student-attendance-month-picker');
    const now = new Date();
    const curVal = (picker && picker.value) ? picker.value : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [y, m] = curVal.split('-').map(Number);
    const d = new Date(y || now.getFullYear(), ((m || (now.getMonth() + 1)) - 1) + Number(deltaMonths || 0), 1);
    const nextYM = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (picker) picker.value = nextYM;
    if (typeof window.renderStudentAttendanceMatrixView === 'function') {
      window.renderStudentAttendanceMatrixView();
    }
  };

window.resetStudentAttendanceMonthToToday = function () {
    const picker = document.getElementById('student-attendance-month-picker');
    const now = new Date();
    if (picker) picker.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (typeof window.renderStudentAttendanceMatrixView === 'function') {
      window.renderStudentAttendanceMatrixView();
    }
  };

window.renderStudentAttendanceMatrixView = function () {
    const card = document.getElementById('student-attendance-matrix-card');
    const picker = document.getElementById('student-attendance-month-picker');
    const kpiEl = document.getElementById('student-attendance-kpi-strip');
    const calEl = document.getElementById('student-attendance-calendar-grid');
    if (!calEl) return;

    // Hide legacy duplicate heatmap card whenever unified calendar renders
    const legacyHeatmap = document.getElementById('d3-weekly-heatmap-card');
    if (legacyHeatmap) legacyHeatmap.style.display = 'none';

    const now = new Date();
    const defaultYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (picker && !picker.value) picker.value = defaultYM;
    const ym = (picker && picker.value) ? picker.value : defaultYM;
    const [yearNum, monthNum] = ym.split('-').map(Number);
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    const firstWeekday = (new Date(yearNum, monthNum - 1, 1).getDay() + 6) % 7; // Mon=0
    const monthLabel = new Date(yearNum, monthNum - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });

    const cuId = (typeof portalState.currentUser !== 'undefined' && portalState.currentUser && portalState.currentUser.userId) ? String(portalState.currentUser.userId).trim() : '';
    const pool = (typeof portalState.globalData !== 'undefined' && portalState.globalData && Array.isArray(portalState.globalData.userHistory) && portalState.globalData.userHistory.length > 0)
      ? portalState.globalData.userHistory
      : ((typeof portalState.allTestHistoryList !== 'undefined' && Array.isArray(portalState.allTestHistoryList) && portalState.allTestHistoryList.length > 0)
        ? portalState.allTestHistoryList
        : ((typeof portalState.cachedTestHistory !== 'undefined' && Array.isArray(portalState.cachedTestHistory)) ? portalState.cachedTestHistory : []));

    const historyRows = pool.filter((h) => !cuId || !h.UserID || String(h.UserID).trim() === cuId);

    const dayStatsMap = {};
    const allActiveDatesSet = new Set();
    historyRows.forEach((h) => {
      const rawD = String(h.Date || h.date || h.TypingDate || h.Timestamp || '').trim();
      if (!rawD) return;
      const m = rawD.match(/^(\d{4}-\d{2}-\d{2})/);
      let iso = m ? m[1] : '';
      if (!iso) {
        const d = new Date(rawD);
        if (isNaN(d.getTime())) return;
        iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      allActiveDatesSet.add(iso);
      if (iso.startsWith(ym + '-')) {
        if (!dayStatsMap[iso]) dayStatsMap[iso] = { count: 0, words: 0, accSum: 0, accCount: 0 };
        dayStatsMap[iso].count += 1;
        dayStatsMap[iso].words += Number(h.TotalTypedWords || h.totalTypedWords || h.TotalWords || h.WordsTyped || h.TypedWords || h.TotalWord || h.totalWord || 0) || 0;
        const acc = parseFloat(h.AccuracyPercentage || h.accuracyPercentage || h.Accuracy || 0);
        if (!isNaN(acc) && acc > 0) {
          dayStatsMap[iso].accSum += acc;
          dayStatsMap[iso].accCount += 1;
        }
      }
    });

    let activeDays = 0;
    let totalTestsMonth = 0;
    let totalWordsMonth = 0;
    let longestStreak = 0;
    let running = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${ym}-${String(day).padStart(2, '0')}`;
      const st = dayStatsMap[iso];
      if (st && st.count > 0) {
        activeDays += 1;
        totalTestsMonth += st.count;
        totalWordsMonth += st.words;
        running += 1;
        if (running > longestStreak) longestStreak = running;
      } else {
        running = 0;
      }
    }

    let currentStreak = 0;
    const probe = new Date();
    for (let i = 0; i < 365; i++) {
      const iso = `${probe.getFullYear()}-${String(probe.getMonth() + 1).padStart(2, '0')}-${String(probe.getDate()).padStart(2, '0')}`;
      if (allActiveDatesSet.has(iso)) {
        currentStreak += 1;
        probe.setDate(probe.getDate() - 1);
      } else if (i === 0) {
        probe.setDate(probe.getDate() - 1);
      } else {
        break;
      }
    }

    const isCurrentMonth = ym === defaultYM;
    const isFutureMonth = ym > defaultYM;
    const elapsedDaysInMonth = isCurrentMonth
      ? Math.min(daysInMonth, Math.max(1, now.getDate()))
      : (isFutureMonth ? 0 : daysInMonth);
    const coverageDenominator = elapsedDaysInMonth > 0 ? elapsedDaysInMonth : daysInMonth;
    const coveragePct = isFutureMonth ? 0 : Math.min(100, Math.round((activeDays / Math.max(1, coverageDenominator)) * 100));
    const coverageDisplay = isCurrentMonth
      ? `${activeDays}/${elapsedDaysInMonth} <span style="font-size: 12.5px; opacity: 0.85;">(${coveragePct}% elapsed)</span>`
      : (isFutureMonth
          ? `0/${daysInMonth} <span style="font-size: 12.5px; opacity: 0.75;">(upcoming)</span>`
          : `${activeDays}/${daysInMonth} <span style="font-size: 12.5px; opacity: 0.85;">(${coveragePct}% of full month)</span>`);

    const titleEl = card ? card.querySelector('h3') : null;
    if (titleEl) titleEl.textContent = 'Daily Online Practice & Streak Calendar';
    const descEl = card ? card.querySelector('p') : null;
    if (descEl) descEl.textContent = 'Monthly online practice tracker, active streak counter, and daily study heatmap.';

    if (kpiEl) {
      kpiEl.innerHTML = `
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">Active Streak</div>
          <div style="font-size: 22px; font-weight: 800; color: #ea580c; font-variant-numeric: tabular-nums; margin-top: 3px;">🔥 ${currentStreak} day${currentStreak === 1 ? '' : 's'}</div>
        </div>
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">Best Month Streak</div>
          <div style="font-size: 22px; font-weight: 800; color: #059669; font-variant-numeric: tabular-nums; margin-top: 3px;">${longestStreak} day${longestStreak === 1 ? '' : 's'}</div>
        </div>
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">Monthly Online Practice Days</div>
          <div style="font-size: 22px; font-weight: 800; color: var(--primary); font-variant-numeric: tabular-nums; margin-top: 3px;">${coverageDisplay}</div>
        </div>
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">Tests Completed</div>
          <div style="font-size: 22px; font-weight: 800; color: var(--secondary); font-variant-numeric: tabular-nums; margin-top: 3px;">${totalTestsMonth}${totalWordsMonth > 0 ? ` <span style="font-size: 12px; color: var(--text-muted); font-weight: 700;">· ${totalWordsMonth.toLocaleString()}w</span>` : ''}</div>
        </div>
      `;
    }

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const heatBg = (cnt) => {
      if (cnt >= 4) return isDark ? 'rgba(16, 185, 129, 0.48)' : 'rgba(5, 150, 105, 0.34)';
      if (cnt >= 2) return isDark ? 'rgba(16, 185, 129, 0.32)' : 'rgba(16, 185, 129, 0.22)';
      if (cnt >= 1) return isDark ? 'rgba(16, 185, 129, 0.18)' : 'rgba(16, 185, 129, 0.12)';
      return 'var(--background)';
    };
    const heatText = (cnt) => {
      if (cnt >= 1) return isDark ? '#6ee7b7' : '#047857';
      return 'var(--text-muted)';
    };

    const dayHeaders = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    let cellsHtml = dayHeaders.map((d) => `<div role="columnheader" style="text-align: center; font-size: 11px; font-weight: 800; color: var(--text-muted); padding-bottom: 6px; text-transform: uppercase; letter-spacing: 0.04em;">${d}</div>`).join('');
    for (let blank = 0; blank < firstWeekday; blank++) {
      cellsHtml += `<div aria-hidden="true" style="min-height: 58px; border-radius: 10px; opacity: 0.25;"></div>`;
    }

    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const todayInThisMonth = todayIso.startsWith(ym + '-') ? now.getDate() : 1;
    const focusedDay = Math.min(daysInMonth, Math.max(1, Number(window._unifiedAttendanceFocusedDay) || todayInThisMonth));
    window._unifiedAttendanceFocusedDay = focusedDay;

    const formatReadableDayHeading = (dayVal) => {
      const dObj = new Date(yearNum, monthNum - 1, dayVal);
      const wd = dObj.toLocaleDateString('en-US', { weekday: 'short' });
      const mon = dObj.toLocaleDateString('en-US', { month: 'short' });
      return `${wd}, ${dayVal} ${mon}`;
    };

    let initialDetailText = '';
    let initialDetailHasTests = false;

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${ym}-${String(day).padStart(2, '0')}`;
      const st = dayStatsMap[iso] || { count: 0, words: 0, accSum: 0, accCount: 0 };
      const cnt = st.count;
      const avgAcc = st.accCount > 0 ? (st.accSum / st.accCount).toFixed(1) + '%' : '';
      const isToday = iso === todayIso;
      const isFuture = iso > todayIso;
      const isRovingFocus = day === focusedDay;
      const dayTitle = formatReadableDayHeading(day);
      const detailText = cnt > 0
        ? `${dayTitle} — Present · ${cnt} test${cnt === 1 ? '' : 's'}${avgAcc ? ` · ${avgAcc} Avg Acc` : ''}${st.words > 0 ? ` · ${st.words.toLocaleString()} words` : ''}`
        : (isFuture ? `${dayTitle} — Upcoming date` : `${dayTitle} — No tests recorded yet`);
      if (isRovingFocus) {
        initialDetailText = detailText;
        initialDetailHasTests = cnt > 0;
      }
      const borderCol = isToday
        ? '2px solid var(--primary)'
        : (cnt > 0 ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid var(--border)');
      const cellOpacity = isFuture ? 'opacity: 0.48;' : '';
      const cellSelectionShadow = isRovingFocus ? 'box-shadow: 0 0 0 2px var(--primary);' : '';
      const statusSlotHtml = cnt > 0
        ? `<span style="font-size: 11px; font-weight: 800; color: ${heatText(cnt)}; font-variant-numeric: tabular-nums;">${cnt} test${cnt === 1 ? '' : 's'}</span>`
        : (!isFuture ? `<span aria-hidden="true" style="font-size: 14px; line-height: 1; color: var(--text-muted); opacity: 0.35;">·</span>` : `<span aria-hidden="true" style="height: 14px;"></span>`);
      const safeDetailAttr = detailText.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
      cellsHtml += `
        <button type="button" role="gridcell" data-att-iso="${iso}" data-att-day="${day}" data-att-has-tests="${cnt > 0 ? '1' : '0'}" tabindex="${isRovingFocus ? '0' : '-1'}" aria-selected="${isRovingFocus ? 'true' : 'false'}" aria-label="${safeDetailAttr}" onclick="window.selectUnifiedAttendanceDay('${iso}', '${safeDetailAttr}', ${day}, ${cnt > 0 ? 'true' : 'false'})" onkeydown="window.handleUnifiedAttendanceCalendarKeydown(event, ${day}, ${daysInMonth})" style="text-align: left; cursor: pointer; min-height: 62px; padding: 8px 9px; border-radius: 10px; border: ${borderCol}; background: ${heatBg(cnt)}; display: flex; flex-direction: column; justify-content: space-between; transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease; ${cellOpacity} ${cellSelectionShadow}">
          <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
            <span style="font-size: 12px; font-weight: 800; color: ${isToday ? 'var(--primary)' : (isFuture ? 'var(--text-muted)' : 'var(--secondary)')}; font-variant-numeric: tabular-nums;">${day}</span>
            ${cnt > 0 ? `<span style="width: 7px; height: 7px; border-radius: 999px; background: #10b981;"></span>` : ''}
          </div>
          ${statusSlotHtml}
        </button>
      `;
    }

    const escAtt = typeof window.escapeHtml === 'function' ? window.escapeHtml : (v) => String(v ?? '');

    calEl.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; padding: 8px 12px; border-radius: 10px; background: var(--background); border: 1px solid var(--border);">
        <div style="display: inline-flex; align-items: center; gap: 6px;">
          <button type="button" class="btn btn-secondary btn-sm" style="padding: 4px 10px; min-height: 30px;" onclick="window.shiftStudentAttendanceMonth(-1)" title="Previous Month" aria-label="Previous Month"><i class="fa-solid fa-chevron-left"></i></button>
          <strong style="font-size: 13.5px; color: var(--secondary); min-width: 132px; text-align: center;">${monthLabel}</strong>
          <button type="button" class="btn btn-secondary btn-sm" style="padding: 4px 10px; min-height: 30px;" onclick="window.shiftStudentAttendanceMonth(1)" title="Next Month" aria-label="Next Month"><i class="fa-solid fa-chevron-right"></i></button>
          <button type="button" class="btn btn-secondary btn-sm" style="padding: 4px 10px; min-height: 30px; font-size: 11px;" onclick="window.resetStudentAttendanceMonthToToday()">Today</button>
        </div>
        <div style="display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; color: var(--text-muted);">
          <span>Less</span>
          <span style="width: 13px; height: 13px; border-radius: 4px; border: 1px solid var(--border); background: ${heatBg(0)}; display: inline-block;" title="0 tests"></span>
          <span style="width: 13px; height: 13px; border-radius: 4px; border: 1px solid rgba(16,185,129,0.4); background: ${heatBg(1)}; display: inline-block;" title="1 test"></span>
          <span style="width: 13px; height: 13px; border-radius: 4px; border: 1px solid rgba(16,185,129,0.5); background: ${heatBg(2)}; display: inline-block;" title="2-3 tests"></span>
          <span style="width: 13px; height: 13px; border-radius: 4px; border: 1px solid rgba(16,185,129,0.7); background: ${heatBg(4)}; display: inline-block;" title="4+ tests"></span>
          <span>More</span>
        </div>
      </div>
      <div id="student-att-calendar-scroll-wrap" class="rp-att-scroll-wrap rp-visible-scrollbar" style="overflow-x: auto; width: 100%; padding-bottom: 8px; -webkit-overflow-scrolling: touch;">
        <div role="grid" aria-label="Attendance and consistency calendar for ${monthLabel}. Use Arrow keys, Home, End, PageUp, and PageDown to navigate dates." style="display: grid; grid-template-columns: repeat(7, minmax(92px, 1fr)); min-width: 680px; gap: 6px;">
          ${cellsHtml}
        </div>
      </div>
      <div id="student-attendance-day-detail" aria-live="polite" style="margin-top: 12px; padding: 10px 14px; border-radius: 10px; background: var(--background); border: 1px solid var(--border); font-size: 12.5px; font-weight: 700; color: var(--secondary); display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
        <span style="display: inline-flex; align-items: center; gap: 8px;">
          <i class="fa-solid ${initialDetailHasTests ? 'fa-calendar-check' : 'fa-calendar-day'}" style="color: ${initialDetailHasTests ? '#059669' : 'var(--primary)'};"></i>
          <span>${escAtt(initialDetailText || 'Select any date to inspect daily tests and practice volume.')}</span>
        </span>
      </div>
    `;
  };

window.selectUnifiedAttendanceDay = function (iso, detailText, dayNum, hasTests = false) {
    if (dayNum) window._unifiedAttendanceFocusedDay = Number(dayNum);
    const calEl = document.getElementById('student-attendance-calendar-grid');
    let cellHasTests = Boolean(hasTests);
    if (calEl) {
      calEl.querySelectorAll('button[data-att-day]').forEach((btn) => {
        const isSelected = btn.getAttribute('data-att-iso') === iso;
        if (isSelected && btn.getAttribute('data-att-has-tests') === '1') {
          cellHasTests = true;
        }
        btn.setAttribute('tabindex', isSelected ? '0' : '-1');
        btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        btn.style.boxShadow = isSelected ? '0 0 0 2px var(--primary)' : '';
      });
    }
    const detailEl = document.getElementById('student-attendance-day-detail');
    if (detailEl) {
      const safeDetail = typeof window.escapeHtml === 'function' ? window.escapeHtml(detailText) : detailText;
      detailEl.innerHTML = `
        <span style="display: inline-flex; align-items: center; gap: 8px;">
          <i class="fa-solid ${cellHasTests ? 'fa-calendar-check' : 'fa-calendar-day'}" style="color: ${cellHasTests ? '#059669' : 'var(--primary)'};"></i>
          <span style="color: var(--secondary); font-weight: 700;">${safeDetail}</span>
        </span>
      `;
    }
  };

window.handleUnifiedAttendanceCalendarKeydown = function (ev, currentDay, daysInMonth) {
    const key = ev && ev.key ? ev.key : '';
    let nextDay = null;
    let monthShift = 0;

    if (key === 'ArrowRight') nextDay = currentDay + 1;
    else if (key === 'ArrowLeft') nextDay = currentDay - 1;
    else if (key === 'ArrowDown') nextDay = currentDay + 7;
    else if (key === 'ArrowUp') nextDay = currentDay - 7;
    else if (key === 'Home') nextDay = 1;
    else if (key === 'End') nextDay = daysInMonth;
    else if (key === 'PageUp') { monthShift = -1; nextDay = currentDay; }
    else if (key === 'PageDown') { monthShift = 1; nextDay = currentDay; }
    else if (key === 'Enter' || key === ' ') {
      ev.preventDefault();
      if (ev.currentTarget && typeof ev.currentTarget.click === 'function') ev.currentTarget.click();
      return;
    } else {
      return;
    }

    ev.preventDefault();
    if (monthShift !== 0) {
      window._unifiedAttendanceFocusedDay = Math.max(1, nextDay);
      window.shiftStudentAttendanceMonth(monthShift);
      setTimeout(() => {
        const target = document.querySelector(`#student-attendance-calendar-grid button[data-att-day="${window._unifiedAttendanceFocusedDay}"]`) ||
          document.querySelector('#student-attendance-calendar-grid button[data-att-day]');
        if (target) { target.focus(); target.click(); }
      }, 25);
      return;
    }

    if (nextDay < 1) {
      window._unifiedAttendanceFocusedDay = 28;
      window.shiftStudentAttendanceMonth(-1);
      setTimeout(() => {
        const btns = document.querySelectorAll('#student-attendance-calendar-grid button[data-att-day]');
        const lastBtn = btns[btns.length - 1];
        if (lastBtn) { lastBtn.focus(); lastBtn.click(); }
      }, 25);
      return;
    }

    if (nextDay > daysInMonth) {
      window._unifiedAttendanceFocusedDay = 1;
      window.shiftStudentAttendanceMonth(1);
      setTimeout(() => {
        const firstBtn = document.querySelector('#student-attendance-calendar-grid button[data-att-day="1"]');
        if (firstBtn) { firstBtn.focus(); firstBtn.click(); }
      }, 25);
      return;
    }

    window._unifiedAttendanceFocusedDay = nextDay;
    const targetBtn = document.querySelector(`#student-attendance-calendar-grid button[data-att-day="${nextDay}"]`);
    if (targetBtn) {
      targetBtn.focus();
      targetBtn.click();
    }
  };

  /* ═══════════════════════════════════════════════════════════════════════════
     BROWSER & DEVICE PERMISSIONS AUDIT & ONE-CLICK REQUEST HELPER (ITEM #24)
     ═══════════════════════════════════════════════════════════════════════════ */
  window.refreshPortalDevicePermissionsStatus = async function() {
    const btnMap = {
      'rp-perm-status-notif': 'rp-perm-btn-notif',
      'rp-perm-status-mic': 'rp-perm-btn-mic',
      'rp-perm-status-cam': 'rp-perm-btn-cam',
      'rp-perm-status-clip': 'rp-perm-btn-clip'
    };
    const paintBadge = (id, state) => {
      const el = document.getElementById(id);
      const btn = btnMap[id] ? document.getElementById(btnMap[id]) : null;
      const s = String(state || 'prompt').toLowerCase();
      if (el) {
        if (s === 'granted') {
          el.textContent = 'Allowed';
          el.className = 'rp-perm-status-chip is-granted';
        } else if (s === 'denied') {
          el.textContent = 'Blocked';
          el.className = 'rp-perm-status-chip is-denied';
        } else if (s === 'unsupported') {
          el.textContent = 'Unsupported';
          el.className = 'rp-perm-status-chip is-muted';
        } else {
          el.textContent = 'Ask / Pending';
          el.className = 'rp-perm-status-chip is-prompt';
        }
      }
      if (btn) {
        if (s === 'granted') {
          btn.disabled = true;
          btn.classList.add('is-enabled');
          btn.innerHTML = 'Enabled <i class="fa-solid fa-check"></i>';
          btn.setAttribute('aria-label', 'Permission already enabled');
        } else if (s === 'unsupported') {
          btn.disabled = true;
          btn.classList.remove('is-enabled');
          btn.textContent = 'Unavailable';
        } else {
          btn.disabled = false;
          btn.classList.remove('is-enabled');
          btn.textContent = 'Enable';
          btn.removeAttribute('aria-label');
        }
      }
    };

    try {
      if (typeof Notification === 'undefined') {
        paintBadge('rp-perm-status-notif', 'unsupported');
      } else {
        paintBadge('rp-perm-status-notif', Notification.permission === 'default' ? 'prompt' : Notification.permission);
      }
    } catch (_e) {
      paintBadge('rp-perm-status-notif', 'prompt');
    }

    const queryPerm = async (name, badgeId) => {
      try {
        if (navigator.permissions && typeof navigator.permissions.query === 'function') {
          const st = await navigator.permissions.query({ name });
          paintBadge(badgeId, st?.state || 'prompt');
          return;
        }
      } catch (_e) {}
      paintBadge(badgeId, 'prompt');
    };

    await Promise.all([
      queryPerm('microphone', 'rp-perm-status-mic'),
      queryPerm('camera', 'rp-perm-status-cam'),
      queryPerm('clipboard-write', 'rp-perm-status-clip')
    ]);
  };

  window.requestPortalDevicePermissions = async function(kind = 'all') {
    const mode = String(kind || 'all').toLowerCase();
    const results = [];

    const requestNotif = async () => {
      if (typeof Notification === 'undefined') {
        results.push('Notifications: Unsupported');
        return;
      }
      try {
        const res = await Notification.requestPermission();
        results.push(`Notifications: ${res === 'granted' ? 'Allowed' : res}`);
      } catch (_e) {
        results.push('Notifications: Blocked');
      }
    };

    const requestMedia = async (type) => {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        results.push(`${type === 'audio' ? 'Microphone' : 'Camera'}: Unsupported`);
        return;
      }
      try {
        const constraints = type === 'audio' ? { audio: true } : { video: true };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        stream.getTracks().forEach((t) => {
          try { t.stop(); } catch (_e) {}
        });
        results.push(`${type === 'audio' ? 'Microphone' : 'Camera'}: Allowed`);
      } catch (_e) {
        results.push(`${type === 'audio' ? 'Microphone' : 'Camera'}: Denied/Unavailable`);
      }
    };

    const requestClipboard = async () => {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText('');
          results.push('Clipboard: Allowed');
          return;
        }
      } catch (_e) {}
      results.push('Clipboard: Prompt');
    };

    if (mode === 'notifications' || mode === 'all') await requestNotif();
    if (mode === 'microphone' || mode === 'all') await requestMedia('audio');
    if (mode === 'camera' || mode === 'all') await requestMedia('video');
    if (mode === 'clipboard' || mode === 'all') await requestClipboard();

    await window.refreshPortalDevicePermissionsStatus();
    if (typeof window.showToast === 'function' && results.length > 0) {
      window.showToast(`Device Permissions: ${results.join(' · ')}`, 'info');
    }
  };

  onDomReady(() => {
    setTimeout(() => {
      if (typeof window.refreshPortalDevicePermissionsStatus === 'function') {
        window.refreshPortalDevicePermissionsStatus();
      }
    }, 600);
  });

