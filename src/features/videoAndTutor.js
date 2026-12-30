// @ts-nocheck
/**
 * RP Skill Portal — Video Course Hub, Touch-Typing Tutor, Latency Heatmap & Hindi Keymap
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { DEFAULT_LOGO_URL, acquireMaterialOpenLock, getEvaluationRulesForTab, isMaterialPayloadHydrated, isMaterialPublishedAndVisible, isMaterialTypeMatch, releaseMaterialOpenLock, resolveOrHydrateMaterialRecord, showToast, syncUserCloudStateToBackend } from './apiAndCore.js';
import { sortMaterialsLatestFirst } from './authAndNavigation.js';
import { countMasterPassageStrokes, countMasterPassageWords, createInlineDataLoadStatusEl, enhanceScrollableSubtabStrip, getThumbnailUrl, streamRenderCardsToContainer } from './dashboardAndProfile.js';
import { configureActiveTestModalChrome, extractYouTubeVideoId, openLearningStudioSetupScreen, triggerExamHallKeyClick } from './mediaAndDictation.js';
import { probeYouTubeVideoDuration } from '../utils/youtubeProbe.ts';
import { applyCatalogEnrollmentFilter, checkMaterialAccessPermissions, getAttemptSummaryForItem, getBatchEnrollPreviewHint, getEnrollmentFilterBucket, preparePassageForInitialWordsRule, renderCatalogEmptyState, startTestTimer, updateLiveTypingStatusBar, updateTestSubmitMinTimeLockUI } from './typingAndEvaluation.js';
import { buildProtectedMediaProxyUrl, isGoogleDriveOrDocsUrl } from '../utils/mediaProxy.ts';
import { escapeHtml, formatHumanReadableDate, rpSanitizeUrl } from '../utils/formatting.ts';
import { escapeJsSingleQuoteArg } from '../utils/htmlSafe.ts';
import { parseBooleanFlag, resolveAttachedPdfDownloadPermission } from '../utils/permissions.ts';
import { formatTimestampMmSs, readVideoWatchProgress } from '../utils/featurePack2026.ts';
import { VIDEO_AUTOPLAY_NEXT_KEY } from '../utils/featurePack2026B.ts';

const populateEphemeralPresetRulesDropdown = (...args) => (typeof window.populateEphemeralPresetRulesDropdown === 'function' ? window.populateEphemeralPresetRulesDropdown(...args) : undefined);
const enterImmersiveFullscreenLock = (...args) => (typeof window.enterImmersiveFullscreenLock === 'function' ? window.enterImmersiveFullscreenLock(...args) : undefined);

export function renderVideoCourseView() {
      const subtabContainer = document.getElementById('videocourse-subtabs');
      if (subtabContainer) {
        const allVids = (portalState.materialsData || []).filter(m => {
          if (!m || !isMaterialPublishedAndVisible(m)) return false;
          const rawT = String(m.Type || m.type || '').toLowerCase().replace(/[-_\s]/g, '');
          return rawT === 'videocourse' || rawT === 'videocourses';
        });
        const sourceSubtabs = (portalState.subtabsData && portalState.subtabsData.length > 0) ? portalState.subtabsData : (portalState.globalData.subtabs || []);
        const subtabs = sourceSubtabs.filter(s => isMaterialTypeMatch(s.Type || s.type, 'videocourse'));
        subtabContainer.innerHTML = '';
        const allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = `subtab-btn ${portalState.currentSubtabFilter.videocourse === 'ALL' ? 'active' : ''}`;
        allBtn.textContent = `All Courses (${allVids.length})`;
        allBtn.onclick = () => filterVideoCourseBySubtab('ALL', allBtn);
        subtabContainer.appendChild(allBtn);

        subtabs.forEach(s => {
          const sName = String(s.SubtabName ?? '').trim();
          if (!sName || sName === '-') return;
          const active = String(portalState.currentSubtabFilter.videocourse) === sName ? 'active' : '';
          const subCount = allVids.filter(v => String(v.Subtab || v.subtab || '').trim().toLowerCase() === sName.toLowerCase()).length;
          if (subCount === 0 && !active) return;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `subtab-btn ${active}`;
          btn.textContent = `${sName} (${subCount})`;
          btn.onclick = () => filterVideoCourseBySubtab(sName, btn);
          subtabContainer.appendChild(btn);
        });
        enhanceScrollableSubtabStrip(subtabContainer);
      }
      renderVideoCourseList(portalState.currentSubtabFilter.videocourse || 'ALL');
    }

export function filterVideoCourseBySubtab(subtab, btn) {
      portalState.currentSubtabFilter.videocourse = subtab;
      if (btn && btn.parentElement) {
        btn.parentElement.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      }
      renderVideoCourseList(subtab);
    }

export function formatStudentCourseAccessLabel(accessLevel, perms) {
      const acc = String(accessLevel || 'public').toLowerCase().trim();
      if (acc === 'public' || acc === 'free') return 'Free';
      if (acc === 'admin' || acc === 'superadmin') return 'Faculty Only';
      if (perms && perms.canView) return 'Enrolled';
      return 'Not Enrolled';
    }

export function renderVideoCourseList(subtab = 'ALL') {
      const container = document.getElementById('videocourse-grid') || document.getElementById('videocourse-list');
      if (!container) return;

      const searchInput = document.getElementById('videocourse-search-input') || document.getElementById('search-videocourse');
      const query = searchInput ? searchInput.value.toLowerCase().trim() : '';

      // Include both videocourse and legacy video/videos items in the single Video Course tab
      let list = sortMaterialsLatestFirst(
        (portalState.materialsData || []).filter(m => {
          if (!m || !isMaterialPublishedAndVisible(m)) return false;
          const rawT = String(m.Type || m.type || '').toLowerCase().replace(/[-_\s]/g, '');
          return rawT === 'videocourse' || rawT === 'videocourses' || rawT === 'video' || rawT === 'videos';
        })
      );
      if (subtab !== 'ALL' && !query) {
        const normSub = String(subtab).trim().toLowerCase();
        list = list.filter(m => String(m.Subtab ?? m.subtab ?? '').trim().toLowerCase() === normSub);
      }
      if (query) {
        list = list.filter(m =>
          String(m.Title ?? '').toLowerCase().includes(query) ||
          String(m.Subtab ?? '').toLowerCase().includes(query) ||
          String(m.Category ?? '').toLowerCase().includes(query)
        );
      }

      list = applyCatalogEnrollmentFilter('videocourse', list, (m) => {
        const acc = String(m.AccessLevel || 'user').toLowerCase();
        return getEnrollmentFilterBucket(acc, checkMaterialAccessPermissions(acc, m));
      });
      if (typeof window.applyCatalogExtraFiltersAndSort === 'function') {
        list = window.applyCatalogExtraFiltersAndSort('videocourse', list, { sortSelectId: 'videocourse-sort-select' });
      }
      if (typeof window.syncVideoAudioOnlyDefaultUI === 'function') {
        window.syncVideoAudioOnlyDefaultUI();
      }
      const autoNextChk = document.getElementById('videocourse-autoplay-next-chk');
      if (autoNextChk) {
        try { autoNextChk.checked = localStorage.getItem(VIDEO_AUTOPLAY_NEXT_KEY) !== '0'; } catch (_e) {}
      }

      container.classList.toggle('is-few-items', list.length > 0 && list.length < 3);

      if (list.length === 0) {
        container.innerHTML = '';
        const isVcLoading = (typeof window.isMaterialTypeLoading === 'function')
          ? window.isMaterialTypeLoading('videocourse', { itemCount: 0, hasActiveFilter: Boolean(query || subtab !== 'ALL') })
          : Boolean(window.isPortalDataLoading);
        if (isVcLoading) {
          container.appendChild(createInlineDataLoadStatusEl(true, true, container.id));
        } else {
          const vcOffline = (typeof navigator !== 'undefined' && navigator.onLine === false) || Boolean(window._rpMaterialsLoadFailed);
          const hasAnyMats = Array.isArray(portalState.materialsData) && portalState.materialsData.length > 0;
          if (vcOffline && !hasAnyMats && typeof window.renderCatalogRetryState === 'function') {
            container.innerHTML = window.renderCatalogRetryState('videocourse');
          } else {
            container.innerHTML = renderCatalogEmptyState('videocourse', 'No matching video courses found', 'Try adjusting your search, category, or access filter.');
          }
        }
        return;
      }

      const saveCachedVideoDuration = (urlKey, mins) => {
        if (!urlKey || !mins || mins <= 0) return;
        try {
          const cache = JSON.parse(localStorage.getItem('rp_video_durations_cache_v1') || '{}');
          cache[urlKey] = mins;
          localStorage.setItem('rp_video_durations_cache_v1', JSON.stringify(cache));
        } catch (e) {}
      };

      const getCachedVideoDuration = (urlKey) => {
        if (!urlKey) return 0;
        try {
          const cache = JSON.parse(localStorage.getItem('rp_video_durations_cache_v1') || '{}');
          return Number(cache[urlKey] || 0);
        } catch (e) { return 0; }
      };

      const updateCardDurationBadge = (item, mins) => {
        if (!mins || mins <= 0) return;
        item.TimeLimit = String(mins);
        saveCachedVideoDuration(String(item.ContentOrUrl ?? '').trim(), mins);
        const badge = document.getElementById(`vc-dur-badge-${item.ID}`);
        if (badge) {
          badge.innerHTML = `<i class="fa-regular fa-clock"></i> ${mins} Mins`;
        }
      };

      const probeVideoDurationForCard = (item) => {
        const rawUrl = String(item.ContentOrUrl ?? '').trim();
        if (!rawUrl || !rawUrl.startsWith('http')) return;

        // 1. Check local duration cache first
        const cachedMins = getCachedVideoDuration(rawUrl);
        if (cachedMins > 0) {
          updateCardDurationBadge(item, cachedMins);
          return;
        }

        // 2. Check if URL contains explicit duration param (e.g., ?dur=25 or &duration=1500)
        const durParamMatch = rawUrl.match(/[?&](?:dur|duration|mins)=([0-9]+)/i);
        if (durParamMatch && durParamMatch[1]) {
          const val = parseInt(durParamMatch[1], 10);
          if (val > 0) {
            const mins = val > 180 ? Math.max(1, Math.round(val / 60)) : val;
            updateCardDurationBadge(item, mins);
            return;
          }
        }

        // 3. Probe YouTube URLs via YouTube IFrame Player API
        if (rawUrl.includes('youtube.com') || rawUrl.includes('youtu.be')) {
          const videoId = typeof extractYouTubeVideoId === 'function' ? extractYouTubeVideoId(rawUrl) : '';
          if (videoId && typeof probeYouTubeVideoDuration === 'function') {
            probeYouTubeVideoDuration(videoId, (durSec) => {
              if (durSec && durSec > 0) {
                const mins = Math.max(1, Math.round(durSec / 60));
                updateCardDurationBadge(item, mins);
              }
            });
          }
          return;
        }

        // 4. Skip heavy off-screen <video> preload decoding on mobile viewports to avoid decoder crashes; probe sequentially on desktop only
        if (typeof window !== 'undefined' && window.innerWidth <= 768) return;
        let probeSrc = rawUrl;
        if (probeSrc.includes('github.com') && probeSrc.includes('/blob/')) {
          probeSrc = probeSrc.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
        } else if (isGoogleDriveOrDocsUrl(probeSrc)) {
          probeSrc = buildProtectedMediaProxyUrl(probeSrc, 'video');
        }

        const v = document.createElement('video');
        v.preload = 'metadata';
        v.muted = true;
        v.onloadedmetadata = () => {
          if (v.duration && isFinite(v.duration) && v.duration > 0) {
            const mins = Math.max(1, Math.round(v.duration / 60));
            updateCardDurationBadge(item, mins);
          }
          v.remove();
        };
        v.onerror = () => v.remove();
        v.src = probeSrc;
      };

      // 👉 REQUIREMENT #2 & #7: Progressive Card-by-Card Rendering for Video Course tab (Safe against numeric Title/Subtab)
      streamRenderCardsToContainer(container, list, (item, idx) => {
        if (idx < 6) {
          setTimeout(() => probeVideoDurationForCard(item), 120 + (idx * 220));
        }
        const displayTitle = String(item.Title ?? item.Name ?? '-');
        const subtabLabel = (item.Subtab !== undefined && item.Subtab !== null && String(item.Subtab).trim() !== '' && String(item.Subtab).trim() !== '-')
          ? String(item.Subtab)
          : 'Course Module';
        const thumbUrl = getThumbnailUrl(item);
        const rawUrl = String(item.ContentOrUrl ?? '').trim();
        const cachedMins = getCachedVideoDuration(rawUrl);
        const rawTimeLimit = String(item.TimeLimit ?? '').trim();
        // Do not display stale default '5' unless verified; show auto-detected duration or 'Auto-Detecting...'
        const effectiveDurationLabel = cachedMins > 0
          ? `${cachedMins} Mins`
          : (rawTimeLimit && rawTimeLimit !== '5' && rawTimeLimit !== '-' && rawTimeLimit !== '0'
              ? `${rawTimeLimit} Mins`
              : 'Auto-Detecting Duration...');

        const vcAccess = String(item.AccessLevel || 'user').toLowerCase();
        const vcPerms = checkMaterialAccessPermissions(vcAccess, item);
        const escJsAttr = (v) => escapeHtml(
          String(v ?? '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/\r/g, '\\r')
            .replace(/\n/g, '\\n')
            .replace(/\u2028/g, '\\u2028')
            .replace(/\u2029/g, '\\u2029')
        );
        const vcBatchLabel = vcPerms.targetBatch ? ` • ${escapeHtml(vcPerms.targetBatch)}` : '';
        const vcBatchSafe = escJsAttr(vcPerms.targetBatch || '');
        const safeSubtabHtml = escapeHtml(subtabLabel);
        const safeTitleHtml = escapeHtml(displayTitle);
        const safeDurationHtml = escapeHtml(effectiveDurationLabel);
        const safeMediumHtml = escapeHtml(item.Medium || 'Bilingual');
        const safeAccessHtml = escapeHtml(formatStudentCourseAccessLabel(vcAccess, vcPerms));
        const safeRoleLabelHtml = escapeHtml(vcPerms.requiredRoleLabel || '');
        const safeRoleLabelJs = escJsAttr(vcPerms.requiredRoleLabel || '');
        const safeTitleOnClick = escJsAttr(displayTitle);
        const safeUrlOnClick = escJsAttr(item.ContentOrUrl ?? '');
        let parsedVcMeta = {};
        try {
          if (item.ExtraMetaJson && item.ExtraMetaJson !== '-') {
            parsedVcMeta = typeof item.ExtraMetaJson === 'object' ? item.ExtraMetaJson : JSON.parse(String(item.ExtraMetaJson));
          }
        } catch (_e) {}
        const rawAttachedPdf = String(
          item.AttachedPdfUrl ||
          item.attachedPdfUrl ||
          parsedVcMeta?.AttachedPdfUrl ||
          parsedVcMeta?.attachedPdfUrl ||
          ''
        ).trim();
        const hasValidPdf = Boolean(rawAttachedPdf && rawAttachedPdf !== '-');
        const hasAnyPdfBadge = hasValidPdf || Boolean(item.HasAttachedPdf);
        const rawPdfDlSetting = item.PdfDownloadable ?? item.pdfDownloadable ?? parsedVcMeta?.PdfDownloadable ?? parsedVcMeta?.pdfDownloadable ?? '';
        const hasExplicitPdfDl = String(rawPdfDlSetting ?? '').trim() !== '' && String(rawPdfDlSetting ?? '').trim() !== '-';
        const currentUserRole = String(portalState.currentUser?.role || '').toLowerCase().trim();
        const isSuperadminUser = currentUserRole === 'superadmin';
        const canDownloadAttachedPdf = hasAnyPdfBadge && resolveAttachedPdfDownloadPermission({
          canView: vcPerms.canView,
          role: currentUserRole,
          isSuperadmin: isSuperadminUser,
          pdfDownloadable: hasExplicitPdfDl ? rawPdfDlSetting : undefined,
          fallbackCanDownload: vcPerms.canDownload
        });
        const safePdfOnClick = escJsAttr(hasValidPdf ? rawAttachedPdf : '');
        const safeMatIdOnClick = escJsAttr(item.ID || item.id || '');
        const pdfOptsExpr = hasExplicitPdfDl
          ? `{ allowDownloadOverride: ${canDownloadAttachedPdf ? 'true' : 'false'}, materialId: '${safeMatIdOnClick}', preferAttachedPdf: true }`
          : `{ materialId: '${safeMatIdOnClick}', preferAttachedPdf: true }`;
        const isVcSyncing = Boolean(window.isPortalDataLoading) && !isMaterialPayloadHydrated(item, 'videocourse');

        return `
          <div class="card" style="display: flex; flex-direction: column; justify-content: space-between; gap: 6px; border-top: 3px solid var(--primary); min-width: 0;">
            <div class="rp-mat-card-body">
              <div class="rp-thumb-frame" style="${vcPerms.canView ? '' : 'cursor:pointer; position:relative;'}" ${vcPerms.canView ? '' : `onclick="showToast('Access Denied: Restricted to ${safeRoleLabelJs}')"`}>
                <img src="${escapeHtml(thumbUrl)}" loading="lazy" class="card-thumb" style="${vcPerms.canView ? '' : 'filter:blur(6px); opacity:0.65;'}" onerror="this.onerror=null;this.src='${DEFAULT_LOGO_URL}'">
                ${vcPerms.canView ? '' : `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:rgba(15,23,42,0.38);"><span style="color:#fff; font-weight:700; font-size:10.5px; background:rgba(220,38,38,0.92); padding:3px 8px; border-radius:6px;"><i class="fa-solid fa-lock"></i> ${safeRoleLabelHtml}</span></div>`}
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 4px; flex-wrap: wrap; margin-bottom: 4px;">
                <span style="background: rgba(79,70,229,0.12); color: var(--primary); padding: 2px 7px; border-radius: 6px; font-size: 10px; font-weight: 800; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                  ${safeSubtabHtml}
                </span>
                <span id="vc-dur-badge-${escapeHtml(item.ID)}" class="tabular-nums" style="font-size: 10px; color: var(--primary); background: rgba(37,99,235,0.08); padding: 2px 6px; border-radius: 6px; font-weight: 700;">
                  <i class="fa-regular fa-clock"></i> ${safeDurationHtml}
                </span>
                ${(() => {
                  const vp = readVideoWatchProgress(String(item.ID || item.id || item.ContentOrUrl || ''));
                  if (!vp) return '';
                  if (vp.done) return `<span style="font-size:10px; font-weight:800; color:#047857; background:rgba(16,185,129,0.14); padding:2px 6px; border-radius:6px;"><i class="fa-solid fa-circle-check"></i> Watched</span>`;
                  if (vp.t >= 8) return `<span class="mono-num" style="font-size:10px; font-weight:800; color:#b45309; background:rgba(245,158,11,0.14); padding:2px 6px; border-radius:6px;"><i class="fa-solid fa-play"></i> ${formatTimestampMmSs(vp.t)}</span>`;
                  return '';
                })()}
              </div>
              <h4 class="rp-mat-card-title">
                #${idx + 1}: ${safeTitleHtml}
              </h4>
              <p class="rp-mat-card-meta">
                <span>${safeMediumHtml}</span>
                <span>•</span>
                <span class="rp-enroll-badge ${safeAccessHtml === 'Free' ? 'is-free' : (safeAccessHtml === 'Enrolled' ? 'is-enrolled' : (safeAccessHtml === 'Faculty Only' ? 'is-faculty' : 'is-not-enrolled'))}"><i class="fa-solid ${safeAccessHtml === 'Free' ? 'fa-circle-check' : (safeAccessHtml === 'Enrolled' ? 'fa-user-check' : 'fa-lock')}"></i> ${safeAccessHtml}</span>
                <span>${vcBatchLabel}</span>
              </p>
            </div>
            <div class="rp-vc-actions-row" ${!vcPerms.canView && safeAccessHtml !== 'Faculty Only' ? 'style="flex-direction:column;"' : ''}>
              ${vcPerms.canView
                ? `${(() => {
                    const preferAudioOnly = typeof window.isVideoAudioOnlyDefault === 'function' && window.isVideoAudioOnlyDefault();
                    const primaryOnClick = preferAudioOnly
                      ? `window.openUniversalMediaViewer('${safeUrlOnClick}', '${safeTitleOnClick}', true, '${safeMatIdOnClick}')`
                      : `openReferenceVideoModal('${safeUrlOnClick}', '${safeTitleOnClick}', '${safePdfOnClick}', '${safeMatIdOnClick}')`;
                    const primaryIcon = preferAudioOnly ? 'fa-headphones' : 'fa-circle-play';
                    const primaryLabel = preferAudioOnly ? 'Play Audio' : 'Video';
                    const primaryTitle = preferAudioOnly ? 'Low-bandwidth Audio-Only default is enabled' : 'Watch Video Lecture';
                    return `<button type="button" class="btn btn-primary btn-sm rp-vc-btn-play" ${isVcSyncing ? 'data-rp-syncing="1"' : ''} style="flex: 1; font-size: 11px; padding: 5px 7px;" title="${primaryTitle}" onclick="${primaryOnClick}">
                      ${isVcSyncing ? '<i class="fa-solid fa-spinner fa-spin"></i> Syncing…' : `<i class="fa-solid ${primaryIcon}"></i> ${primaryLabel}`}
                    </button>`;
                  })()}
                  <button type="button" class="btn btn-secondary btn-sm rp-vc-btn-audio" style="font-size: 11px; padding: 5px 7px;" title="Audio-Only Mode with Interactive Timeline Seek Bar" onclick="window.openUniversalMediaViewer('${safeUrlOnClick}', '${safeTitleOnClick}', true, '${safeMatIdOnClick}')">
                    <i class="fa-solid fa-headphones"></i> Audio
                  </button>
                  ${hasAnyPdfBadge ? `<button type="button" class="btn btn-secondary btn-sm rp-vc-btn-pdf" style="font-size: 11px; padding: 5px 8px; color: #b91c1c; background: rgba(220,38,38,0.08); border-color: rgba(220,38,38,0.4); font-weight: 800;" title="Open Attached Lecture PDF" onclick="openPdfModal('${safePdfOnClick}', '${safeTitleOnClick} — Lecture PDF', '${escJsAttr(vcAccess)}', '${vcBatchSafe}', ${pdfOptsExpr})"><i class="fa-solid fa-file-pdf"></i> PDF</button>` : ''}
                  ${vcPerms.canDownload ? `<button type="button" class="btn btn-secondary btn-sm rp-vc-btn-dl" style="font-size: 11px; padding: 5px 7px;" title="Download Video" aria-label="Download Video" onclick="downloadItem('${safeUrlOnClick}', '${safeTitleOnClick}', '${escJsAttr(vcAccess)}', '${vcBatchSafe}', 'video', { materialId: '${safeMatIdOnClick}' })"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block; vertical-align:-2px; flex-shrink:0;"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg></button>` : ''}`
                : (safeAccessHtml === 'Faculty Only'
                  ? `<button type="button" class="btn btn-secondary btn-sm" style="flex:1; width:100%; font-size:11px; padding:5px 7px; background:var(--border); color:var(--text-muted);" onclick="showToast('Access Denied: Restricted to ${safeRoleLabelJs}')"><i class="fa-solid fa-lock"></i> Faculty Only</button>`
                  : `${getBatchEnrollPreviewHint(vcPerms.targetBatch, vcPerms.requiredRoleLabel)}<button type="button" class="btn btn-primary btn-sm" style="flex:1; width:100%; font-size:11px; padding:5px 8px; font-weight:700;" onclick="openEnrollForBatch('${vcBatchSafe}', '${safeRoleLabelJs}')"><i class="fa-solid fa-graduation-cap"></i> Enroll${hasAnyPdfBadge ? ' (Video + PDF)' : ''}</button>`)}
            </div>
          </div>
        `;
      });

      // Add a balanced placeholder card when only 1 course is shown so desktop rows feel intentional
      if (list.length === 1) {
        const existingPlaceholder = container.querySelector('.rp-vc-coming-soon-card');
        if (!existingPlaceholder) {
          const placeholder = document.createElement('div');
          placeholder.className = 'card rp-vc-coming-soon-card';
          placeholder.innerHTML = `
            <div style="width: 42px; height: 42px; border-radius: 12px; background: rgba(37,99,235,0.1); color: var(--primary); display: inline-flex; align-items: center; justify-content: center; font-size: 18px; margin-bottom: 8px;">
              <i class="fa-solid fa-chalkboard-user"></i>
            </div>
            <strong style="font-size: 13.5px; color: var(--secondary);">More classes coming soon</strong>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: var(--text-muted); max-width: 240px;">New recorded lectures and live dictation sessions will appear here as they are published.</p>
          `;
          const statusNode = container.querySelector('.inline-data-load-status');
          if (statusNode) container.insertBefore(placeholder, statusNode);
          else container.appendChild(placeholder);
        }
      }
    }

export let activeLearningLessonIdx = 0;

portalState.learningStartTime = null;

portalState.learningBackspaces = 0;

portalState.learningTimerInterval = null;

export const FINGER_MAP = {
      'Q': 'Left Pinky', 'A': 'Left Pinky', 'Z': 'Left Pinky', '1': 'Left Pinky', '!': 'Left Pinky', '`': 'Left Pinky', '~': 'Left Pinky',
      'W': 'Left Ring', 'S': 'Left Ring', 'X': 'Left Ring', '2': 'Left Ring', '@': 'Left Ring',
      'E': 'Left Middle', 'D': 'Left Middle', 'C': 'Left Middle', '3': 'Left Middle', '#': 'Left Middle',
      'R': 'Left Index', 'F': 'Left Index', 'V': 'Left Index', 'T': 'Left Index', 'G': 'Left Index', 'B': 'Left Index', '4': 'Left Index', '$': 'Left Index', '5': 'Left Index', '%': 'Left Index',
      'Y': 'Right Index', 'H': 'Right Index', 'N': 'Right Index', 'U': 'Right Index', 'J': 'Right Index', 'M': 'Right Index', '6': 'Right Index', '^': 'Right Index', '7': 'Right Index', '&': 'Right Index',
      'I': 'Right Middle', 'K': 'Right Middle', ',': 'Right Middle', '<': 'Right Middle', '8': 'Right Middle', '*': 'Right Middle',
      'O': 'Right Ring', 'L': 'Right Ring', '.': 'Right Ring', '>': 'Right Ring', '9': 'Right Ring', '(': 'Right Ring',
      'P': 'Right Pinky', ';': 'Right Pinky', ':': 'Right Pinky', '/': 'Right Pinky', '?': 'Right Pinky', '0': 'Right Pinky', ')': 'Right Pinky', '-': 'Right Pinky', '_': 'Right Pinky', '=': 'Right Pinky', '+': 'Right Pinky', '[': 'Right Pinky', '{': 'Right Pinky', ']': 'Right Pinky', '}': 'Right Pinky', "'": 'Right Pinky', '"': 'Right Pinky', '\\': 'Right Pinky', '|': 'Right Pinky',
      ' ': 'Thumbs (Spacebar)'
    };

export const ERGONOMIC_STUDIO_DRILLS = {};

function _isTenFingerOrStudioLabel(text) {
      const s = String(text || '').trim().toLowerCase();
      if (!s) return false;
      return /touch[\s-]*typing\s*studio|10[\s-]*finger|ten[\s-]*finger|finger(?:s)?[\s_-]*(guide|placement|chart|map|drill|practice|lesson|material|row|zone)|typing\s*for\s*beginners/i.test(s);
    }

function isTouchTypingStudioMaterial(m) {
      if (!m) return false;
      const cat = String(m.Category || '').toLowerCase();
      const sub = String(m.Subtab || m.subtab || '').trim();
      const title = String(m.Title || '').trim();
      if (cat.includes('studio_only')) return true;
      if (_isTenFingerOrStudioLabel(sub)) return true;
      if (_isTenFingerOrStudioLabel(title)) return true;
      if (cat.includes('passages_only')) return false;
      if (/(?:home[\s_-]*row|top[\s_-]*row|bottom[\s_-]*row|numbers\s*&\s*symbols|custom\s*studio\s*drill|finger(?:s)?[\s_-]*(guide|row|zone))/i.test(cat)) {
        return true;
      }
      if (cat.includes('studio_and_passages')) return false;
      return false;
    }

portalState.pendingEphemeralLearningItem = null;

window._activeLearningSectionMode = 'none';

export function switchLearningTypingSection(mode, btn) {
      const bar = document.getElementById('learning-view-section-tabs');
      let effectiveMode = mode || 'none';

      // Only toggle off when user explicitly clicks the already-active tab button (not programmatic navigation)
      if (effectiveMode !== 'none' && btn && btn.classList.contains('active')) {
        effectiveMode = 'none';
      }
      window._activeLearningSectionMode = effectiveMode;

      // Always exit fullscreen lock cleanly when switching sections
      if (effectiveMode !== 'studio' && typeof openLearningStudioSetupScreen === 'function') {
        openLearningStudioSetupScreen();
      }

      if (bar) {
        bar.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
        if (effectiveMode !== 'none') {
          const targetBtn = btn || document.getElementById(effectiveMode === 'studio' ? 'learning-tab-btn-studio' : 'learning-tab-btn-passages');
          if (targetBtn) targetBtn.classList.add('active');
        }
      }
      const promptEl = document.getElementById('learning-no-tab-selected-prompt');
      const studioCard = document.getElementById('learning-section-studio-card');
      const passagesCard = document.getElementById('learning-section-passages-card');
      if (!studioCard || !passagesCard) return;

      if (effectiveMode === 'none') {
        if (promptEl) promptEl.style.display = 'block';
        studioCard.style.display = 'none';
        passagesCard.style.display = 'none';
        return;
      }

      if (promptEl) promptEl.style.display = 'none';
      if (effectiveMode === 'studio') {
        studioCard.style.display = 'flex';
        passagesCard.style.display = 'none';
        initLearningTypingTutor();
      } else if (effectiveMode === 'passages') {
        studioCard.style.display = 'none';
        passagesCard.style.display = 'flex';
        renderLearningUploadedExercisesGrid();
      }
    }

export function initLearningTypingTutor() {
      const customLessons = sortMaterialsLatestFirst(
        (portalState.materialsData || []).filter(m => m && isMaterialPublishedAndVisible(m) && isMaterialTypeMatch(m?.Type || m?.type || '', 'learningtyping'))
      );
      const studioCustomDrills = customLessons.filter(c => {
        const cat = String(c.Category || '').toLowerCase();
        return !cat.includes('passages_only');
      });
      const passageCustomLessons = customLessons.filter(c => !isTouchTypingStudioMaterial(c));
      const countBadge = document.getElementById('learning-passages-count-badge') || document.getElementById('learning-uploaded-count-badge');
      if (countBadge) {
        countBadge.innerText = `${passageCustomLessons.length} Passage${passageCustomLessons.length === 1 ? '' : 's'}`;
      }
      const select = document.getElementById('learning-drill-select') || document.getElementById('learning-lesson-select');
      if (select) {
        const prevVal = select.value;
        const uploadedOpts = studioCustomDrills.map(c => {
          const wCount = countMasterPassageWords(c.ContentOrUrl);
          const sCount = countMasterPassageStrokes(c.ContentOrUrl);
          return `<option value="custom_${escapeHtml(String(c.ID || c.id || ''))}">${escapeHtml(c.Title || 'Lesson')} (${wCount} Words • ${sCount} Chars (Strokes))</option>`;
        }).join('');
        select.innerHTML = uploadedOpts
          ? `<optgroup label="Uploaded Portal Drills (${studioCustomDrills.length})">${uploadedOpts}</optgroup>`
          : `<option value="">-- No Touch-Typing Studio Lessons Uploaded Yet --</option>`;
        if (prevVal && Array.from(select.options).some(o => o.value === prevVal && o.value !== '')) {
          select.value = prevVal;
        } else if (studioCustomDrills.length > 0) {
          select.value = `custom_${studioCustomDrills[0].ID || studioCustomDrills[0].id || ''}`;
        } else {
          select.value = '';
        }
      }
      renderLearningUploadedExercisesGrid();
      renderLearningKeyboard();
      const selectedVal = select ? select.value : '';
      if (selectedVal) {
        if (!window.currentLearningTargetText || !window.currentLearningTargetText.trim()) {
          loadLearningLesson(selectedVal);
        } else {
          updateLearningDisplayAndKeyHighlight();
        }
      } else {
        const customInp = document.getElementById('learning-custom-text-input');
        if (!customInp || !customInp.value.trim()) {
          window.currentLearningTargetText = '';
        }
        updateLearningDisplayAndKeyHighlight();
      }
    }

export function renderLearningUploadedExercisesGrid() {
      const grid = document.getElementById('learning-uploaded-exercises-grid');
      if (!grid) return;

      const searchEl = document.getElementById('learning-passages-search-input') || document.getElementById('learning-uploaded-search-input');
      const q = searchEl ? searchEl.value.toLowerCase().trim() : '';
      const sortOrder = document.getElementById('learning-passages-sort-select')?.value || 'asc';
      const langSelect = document.getElementById('learning-passages-category-select');

      if (!window.isPortalDataLoading) {
        const syncToast = document.getElementById('bg-sync-status-pill');
        if (syncToast) syncToast.style.display = 'none';
      }

      // Strictly exclude Touch-Typing Studio drills so Section 2 only shows Uploaded Learning Passages
      const rawExercises = (portalState.materialsData || []).filter(m => {
        if (!m || !isMaterialPublishedAndVisible(m)) return false;
        if (!isMaterialTypeMatch(m?.Type || m?.type || '', 'learningtyping')) return false;
        return !isTouchTypingStudioMaterial(m);
      });
      const latestSorted = sortMaterialsLatestFirst(rawExercises);
      const allExercises = sortOrder === 'latest'
        ? latestSorted
        : [...latestSorted].sort((a, b) => {
            const titleA = String(a?.Title || '').trim();
            const titleB = String(b?.Title || '').trim();
            return titleA.localeCompare(titleB, undefined, { numeric: true, sensitivity: 'base' });
          });

      // Build subtabs from Admin-created learningtyping subtabs and actual uploaded passage Subtab fields
      const subtabBar = document.getElementById('learning-passages-subtabs');
      const rawAdminSubtabs = [
        ...(Array.isArray(portalState.subtabsData) ? portalState.subtabsData : []),
        ...(portalState.adminData && Array.isArray(portalState.adminData.subtabs) ? portalState.adminData.subtabs : []),
        ...(portalState.globalData && Array.isArray(portalState.globalData.subtabs) ? portalState.globalData.subtabs : [])
      ];
      const normalizeLtSub = (s) => String(s || '').replace(/\s+/g, ' ').trim();
      const countBySubLower = new Map();
      const labelBySubLower = new Map();
      allExercises.forEach(ex => {
        const rawSt = normalizeLtSub(ex.Subtab || ex.subtab || '');
        const rawStLower = rawSt.toLowerCase();
        if (rawSt && rawSt !== '-' && (rawStLower === 'all' || rawStLower === 'uploaded learning passages' || _isTenFingerOrStudioLabel(rawSt))) {
          return;
        }
        const stName = (!rawSt || rawSt === '-') ? 'General' : rawSt;
        const stLower = stName.toLowerCase();
        countBySubLower.set(stLower, (countBySubLower.get(stLower) || 0) + 1);
        if (!labelBySubLower.has(stLower)) labelBySubLower.set(stLower, stName);
      });

      const subtabMap = new Map();
      rawAdminSubtabs.forEach(stb => {
        if (!stb) return;
        const stbType = String(stb.Type || stb.type || '').trim();
        if (stbType && !isMaterialTypeMatch(stbType, 'learningtyping')) return;
        const cleanName = normalizeLtSub(stb.SubtabName || '');
        const low = cleanName.toLowerCase();
        if (!cleanName || cleanName === '-' || low === 'all' || low === 'uploaded learning passages' || _isTenFingerOrStudioLabel(cleanName)) return;
        if ((countBySubLower.get(low) || 0) > 0 && !subtabMap.has(low)) {
          subtabMap.set(low, cleanName);
        }
      });
      countBySubLower.forEach((cnt, low) => {
        if (cnt > 0 && !subtabMap.has(low)) {
          subtabMap.set(low, labelBySubLower.get(low) || low);
        }
      });

      const subtabList = ['ALL', ...Array.from(subtabMap.values())];
      const curActiveLow = normalizeLtSub(window.__activeLearningPassagesSubtab || 'ALL').toLowerCase();
      const matchedActive = curActiveLow === 'all'
        ? 'ALL'
        : (subtabList.find(s => s.toLowerCase() === curActiveLow) || 'ALL');
      window.__activeLearningPassagesSubtab = matchedActive;
      const activeSt = matchedActive;

      if (langSelect) {
        langSelect.innerHTML = `<option value="ALL">All Categories (${allExercises.length})</option>` +
          subtabList.slice(1).map(stName => {
            const cCount = countBySubLower.get(stName.toLowerCase()) || 0;
            return `<option value="${escapeHtml(stName)}" ${activeSt === stName ? 'selected' : ''}>${escapeHtml(stName)} (${cCount})</option>`;
          }).join('');
        langSelect.value = activeSt;
      }

      if (subtabBar) {
        if (subtabBar.hasAttribute('hidden')) {
          subtabBar.style.display = 'none';
          const hiddenShell = subtabBar.parentElement && subtabBar.parentElement.classList.contains('rp-subtabs-scroll-shell')
            ? subtabBar.parentElement
            : null;
          if (hiddenShell) hiddenShell.style.display = 'none';
        } else {
          const prevScrollLeft = subtabBar.scrollLeft || 0;
          const subtabShell = subtabBar.parentElement && subtabBar.parentElement.classList.contains('rp-subtabs-scroll-shell')
            ? subtabBar.parentElement
            : null;
          subtabBar.innerHTML = '';
          if (subtabList.length > 1 || allExercises.length > 0) {
            if (subtabShell) subtabShell.style.display = 'flex';
            subtabBar.style.display = 'flex';
            subtabList.forEach(stName => {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = `subtab-btn ${activeSt.toLowerCase() === stName.toLowerCase() ? 'active' : ''}`;
              const countInSt = stName === 'ALL'
                ? allExercises.length
                : (countBySubLower.get(stName.toLowerCase()) || 0);
              btn.innerHTML = `${stName === 'ALL' ? 'All Passages' : escapeHtml(stName)} <span style="opacity:0.75; font-size:10px; margin-left:3px;">(${countInSt})</span>`;
              btn.onclick = () => {
                window.__activeLearningPassagesSubtab = stName;
                const gEl = document.getElementById('learning-uploaded-exercises-grid');
                if (gEl) {
                  delete gEl.dataset.renderedSig;
                  delete gEl.dataset.renderedCount;
                  gEl.dataset.activeSubtab = stName;
                }
                renderLearningUploadedExercisesGrid();
              };
              subtabBar.appendChild(btn);
            });
            subtabBar.scrollLeft = prevScrollLeft;
            enhanceScrollableSubtabStrip(subtabBar);
          } else {
            subtabBar.style.display = 'none';
            if (subtabShell) subtabShell.style.display = 'none';
          }
        }
      }

      const activeStFilter = normalizeLtSub(window.__activeLearningPassagesSubtab || 'ALL');
      let exercises = allExercises;
      if (activeStFilter.toUpperCase() !== 'ALL') {
        const activeFilterLow = activeStFilter.toLowerCase();
        exercises = exercises.filter(ex => {
          const rawExSub = normalizeLtSub(ex.Subtab || ex.subtab || '');
          const effExSub = (!rawExSub || rawExSub === '-') ? 'general' : rawExSub.toLowerCase();
          return effExSub === activeFilterLow;
        });
      }

      const countBadge = document.getElementById('learning-passages-count-badge') || document.getElementById('learning-uploaded-count-badge');
      if (countBadge) {
        countBadge.innerText = `${exercises.length} Passage${exercises.length === 1 ? '' : 's'}`;
      }

      if (q) {
        exercises = exercises.filter(ex =>
          String(ex.Title || '').toLowerCase().includes(q) ||
          String(ex.Subtab || '').toLowerCase().includes(q) ||
          String(ex.Medium || '').toLowerCase().includes(q) ||
          String(ex.ContentOrUrl || '').toLowerCase().includes(q)
        );
      }

      if (typeof window.applyCatalogExtraFiltersAndSort === 'function') {
        exercises = window.applyCatalogExtraFiltersAndSort('learningtyping', exercises, {
          sortSelectId: 'learning-passages-sort-select',
          getLengthFn: (ex) => Number(ex.WordCount || 0) || String(ex.ContentOrUrl || '').split(/\s+/).filter(Boolean).length
        });
      }

      if (exercises.length === 0) {
        grid.innerHTML = '';
        if (window.isPortalDataLoading) {
          grid.appendChild(createInlineDataLoadStatusEl(true));
        } else {
          const ltOffline = (typeof navigator !== 'undefined' && navigator.onLine === false) || Boolean(window._rpMaterialsLoadFailed);
          const hasAnyLt = Array.isArray(allExercises) && allExercises.length > 0;
          if (ltOffline && !hasAnyLt && typeof window.renderCatalogRetryState === 'function') {
            grid.innerHTML = window.renderCatalogRetryState('learningtyping');
          } else {
            grid.innerHTML = renderCatalogEmptyState('learningtyping', 'No matching learning passages found', 'Try adjusting your search, category, or access filter.');
          }
        }
        return;
      }

      const studioEntries = exercises.map((ex) => {
        const accessLevel = String(ex.AccessLevel || ex.accessLevel || 'public').toLowerCase();
        const perms = checkMaterialAccessPermissions(accessLevel, ex);
        return { ex, accessLevel, perms };
      });
      studioEntries.sort((a, b) => (b.perms.canView ? 1 : 0) - (a.perms.canView ? 1 : 0));
      const filteredStudioEntries = applyCatalogEnrollmentFilter('learningtyping', studioEntries, (entry) => getEnrollmentFilterBucket(entry.accessLevel, entry.perms));
      if (filteredStudioEntries.length === 0 && !window.isPortalDataLoading) {
        grid.innerHTML = renderCatalogEmptyState('learningtyping', 'No matching learning passages found', 'Try adjusting your search, category, or access filter.');
        return;
      }

      streamRenderCardsToContainer(grid, filteredStudioEntries, (entry, idx) => {
        const { ex, accessLevel, perms } = entry;
        const canView = perms.canView;
        const text = String(ex.ContentOrUrl || '').trim();
        const wordsCount = countMasterPassageWords(text) || Number(ex.WordCount ?? ex.wordCount ?? 0) || 0;
        const strokesCount = countMasterPassageStrokes(text) || Number(ex.StrokeCount ?? ex.strokeCount ?? 0) || 0;
        const subtabLabel = String(ex.Subtab || ex.subtab || 'General').trim() || 'General';
        const mediumStr = String(ex.Medium || '').trim();
        const subAlreadyIncludesMedium = mediumStr && subtabLabel.toLowerCase().includes(mediumStr.toLowerCase());
        const categoryMeta = subAlreadyIncludesMedium || !mediumStr
          ? subtabLabel
          : `${subtabLabel} · ${mediumStr}`;
        const rawThumb = getThumbnailUrl(ex);
        const safeRawThumb = rpSanitizeUrl(rawThumb);
        const thumbUrl = (safeRawThumb && (safeRawThumb.startsWith('http') || safeRawThumb.startsWith('/') || safeRawThumb.startsWith('data:'))) ? safeRawThumb : DEFAULT_LOGO_URL;
        const rawExId = String(ex.ID || ex.id || '');
        const safeExIdJs = rawExId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const safeExIdAttr = escapeHtml(safeExIdJs);
        const safeRoleHtml = escapeHtml(perms.requiredRoleLabel || '');
        const safeRoleJs = escapeHtml(String(perms.requiredRoleLabel || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const ltEnrollLabel = formatStudentCourseAccessLabel(accessLevel, perms);
        const ltEnrollClass = ltEnrollLabel === 'Free' ? 'is-free' : (ltEnrollLabel === 'Enrolled' ? 'is-enrolled' : (ltEnrollLabel === 'Faculty Only' ? 'is-faculty' : 'is-not-enrolled'));
        const ltEnrollIcon = ltEnrollLabel === 'Free' ? 'fa-circle-check' : (ltEnrollLabel === 'Enrolled' ? 'fa-user-check' : 'fa-lock');
        const ltAttempt = getAttemptSummaryForItem(ex);
        return `
          <div class="card" style="display:flex; flex-direction:column; justify-content:space-between; gap:8px; padding:12px 14px; border-left: 3px solid ${canView ? '#10b981' : '#ef4444'};">
            <div style="display:flex; flex-direction:column; gap:6px;">
              <div class="rp-thumb-frame" style="${canView ? 'margin-bottom:0;' : 'margin-bottom:0; cursor:pointer; position:relative;'}" ${canView ? '' : `onclick="showToast('Access Denied: Restricted to ${safeRoleJs}')"`}>
                <img src="${escapeHtml(thumbUrl)}" class="card-thumb" alt="Learning Typing Thumbnail" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="${canView ? '' : 'filter:blur(6px); opacity:0.65;'}" onerror="window.rpHandleImageError && window.rpHandleImageError(this)">
                ${canView ? '' : `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:rgba(15,23,42,0.38);"><span style="color:#fff; font-weight:700; font-size:10.5px; background:rgba(220,38,38,0.92); padding:3px 8px; border-radius:6px;"><i class="fa-solid fa-lock"></i> ${safeRoleHtml}</span></div>`}
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:4px;">
                <span class="subtab-badge" style="font-size:10px; padding:2px 7px; margin:0; display:inline-flex; align-items:center; gap:4px;">#${idx + 1} · ${escapeHtml(categoryMeta)}</span>
                <span class="rp-enroll-badge ${ltEnrollClass}"><i class="fa-solid ${ltEnrollIcon}"></i> ${escapeHtml(ltEnrollLabel)}</span>
              </div>
              <div style="display:flex; align-items:center; flex-wrap:wrap; gap:5px;">
                <span style="background:rgba(16,185,129,0.14); color:#059669; border:1px solid rgba(16,185,129,0.35); padding:2px 7px; border-radius:999px; font-size:10px; font-weight:800;">
                  ${wordsCount.toLocaleString()} W · ${strokesCount.toLocaleString()} Chars
                </span>
                ${ltAttempt ? ltAttempt.html : ''}
                ${perms.targetBatch ? `<span style="font-size:10px; color:var(--text-muted); font-weight:700;"><i class="fa-solid fa-layer-group" style="margin-right:3px;"></i>${escapeHtml(perms.targetBatch)}</span>` : ''}
              </div>
              <h4 style="margin:0; font-size:13.5px; line-height:1.34; font-weight:800; color:var(--secondary); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${escapeHtml(ex.Title || 'Practice Exercise')}</h4>
              ${text ? `<p style="margin:0; font-size:11px; color:var(--text-muted); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; line-height:1.4;">${escapeHtml(text)}</p>` : ''}
            </div>
            <div class="rp-studio-actions-row" style="display:flex; gap:6px; margin-top:4px; flex-wrap:wrap; align-items:stretch;">
              ${canView
                ? `<button type="button" class="btn btn-secondary btn-sm" style="flex:1 1 92px; min-width:0; font-size:11px; padding:6px 8px; white-space:normal; line-height:1.25; text-align:center; justify-content:center;" onclick="loadLearningLesson('custom_${safeExIdAttr}'); window._activeLearningSectionMode='none'; switchLearningTypingSection('studio', document.getElementById('learning-tab-btn-studio'));">
                    <i class="fa-solid fa-keyboard"></i> Finger Guide
                  </button>
                  <button type="button" class="btn btn-primary btn-sm" style="flex:1 1 92px; min-width:0; font-size:11px; padding:6px 8px; white-space:normal; line-height:1.25; text-align:center; justify-content:center;" onclick="openLearningEphemeralRuleModal('${safeExIdAttr}')">
                    <i class="fa-solid fa-stopwatch"></i> Timed Test
                  </button>`
                : (ltEnrollLabel === 'Faculty Only'
                  ? `<button type="button" class="btn btn-secondary btn-sm" style="flex:1; width:100%; font-size:11px; padding:6px 8px; background:var(--border); color:var(--text-muted); justify-content:center;" onclick="showToast('Access Denied: Restricted to ${safeRoleJs}')">
                      <i class="fa-solid fa-lock"></i> Faculty Only
                    </button>`
                  : `${getBatchEnrollPreviewHint(perms.targetBatch, perms.requiredRoleLabel)}<button type="button" class="btn btn-primary btn-sm" style="flex:1; width:100%; font-size:11px; padding:6px 8px; font-weight:700; justify-content:center;" onclick="openEnrollForBatch('${escapeJsSingleQuoteArg(perms.targetBatch || '')}', '${safeRoleJs}')">
                      <i class="fa-solid fa-graduation-cap"></i> Enroll
                    </button>`)}
            </div>
          </div>
        `;
      });
    }

export function resetEphemeralRuleModalDefaults() {
      const setVal = (ids, val) => {
        (Array.isArray(ids) ? ids : [ids]).forEach(id => {
          const el = document.getElementById(id);
          if (el) el.value = String(val);
        });
      };
      setVal('ephemeral-preset-rule-loader', '');
      setVal('ephemeral-timer-mode', 'countup');
      setVal('ephemeral-time-limit', '');
      setVal('ephemeral-min-submit-sec', '');
      setVal('ephemeral-word-count-rule', '1word');
      setVal('ephemeral-bs-mode', 'on');
      setVal('ephemeral-bs-limit', '');
      setVal('ephemeral-highlight-mode', 'on');
      setVal('ephemeral-autoscroll-mode', 'on');
      setVal('ephemeral-layout-pos', 'top');
      setVal('ephemeral-font-size', '');
      setVal('ephemeral-total-marks', '');
      setVal('ephemeral-passing-marks', '');
      setVal(['ephemeral-passing-accuracy', 'ephemeral-passing-acc'], '');
      setVal(['ephemeral-ignored-error-pct', 'ephemeral-ignore-error-pct'], '');
      setVal(['ephemeral-penalty-multiplier', 'ephemeral-penalty-mult'], '');
      setVal('ephemeral-min-gross-pct', '');
      setVal(['ephemeral-min-initial-shown', 'ephemeral-initial-words'], '');
      setVal('ephemeral-copypaste-lock', 'true');
      setVal('ephemeral-deduct-wrong', '');
      setVal('ephemeral-deduct-omission', '');
      setVal('ephemeral-deduct-extra', '');
      setVal('ephemeral-deduct-verb', '');
      setVal('ephemeral-deduct-singular-plural', '');
      setVal('ephemeral-punct-mode', 'all');
      setVal('ephemeral-deduct-punct', '');
      setVal('ephemeral-deduct-capital', '');
      setVal('ephemeral-deduct-para', '');
      ['ephemeral-min-initial-shown', 'ephemeral-initial-words'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.dataset.adminMinLimit = '0';
          el.removeAttribute('min');
        }
      });
    }

export function applySavedRuleToEphemeralModal(ruleKey) {
      if (!ruleKey) {
        resetEphemeralRuleModalDefaults();
        return;
      }
      const r = getEvaluationRulesForTab(ruleKey) || {};
      const setVal = (ids, val) => {
        (Array.isArray(ids) ? ids : [ids]).forEach(id => {
          const el = document.getElementById(id);
          if (el && val !== undefined && val !== null) el.value = String(val);
        });
      };
      setVal('ephemeral-timer-mode', parseInt(r.timeLimit) > 0 ? 'countdown' : 'countup');
      setVal('ephemeral-time-limit', r.timeLimit ?? '');
      setVal('ephemeral-min-submit-sec', r.minTimeSeconds ?? r.minSubmitTimeSec ?? '');
      setVal('ephemeral-word-count-rule', r.wordCountRule || '1word');
      setVal('ephemeral-bs-mode', r.backspaceMode || 'on');
      setVal('ephemeral-bs-limit', r.backspaceLimit ?? '');
      setVal('ephemeral-highlight-mode', r.highlightMode || 'on');
      setVal('ephemeral-autoscroll-mode', r.autoScrollMode || 'on');
      setVal('ephemeral-layout-pos', r.layoutPosition || 'top');
      setVal('ephemeral-font-size', r.defaultTextSize ?? '');
      setVal('ephemeral-total-marks', r.totalMarks ?? '');
      setVal('ephemeral-passing-marks', r.passingMarks ?? '');
      setVal(['ephemeral-passing-accuracy', 'ephemeral-passing-acc'], r.passingAccuracy ?? '');
      setVal(['ephemeral-ignored-error-pct', 'ephemeral-ignore-error-pct'], r.ignoreErrorPct ?? r.ignoredErrorPct ?? '');
      setVal(['ephemeral-penalty-multiplier', 'ephemeral-penalty-mult'], r.penaltyValue ?? r.penaltyMultiplier ?? '');
      setVal('ephemeral-min-gross-pct', r.minGrossStrokePct ?? '');
      const presetInitMode = String(r.initialWordsMode || '').trim().toLowerCase();
      const presetInitLimit = presetInitMode === 'all' ? 0 : Math.max(0, parseInt(r.initialWords ?? r.minInitialWordsShown ?? 0, 10) || 0);
      setVal(['ephemeral-min-initial-shown', 'ephemeral-initial-words'], presetInitLimit > 0 ? presetInitLimit : '');
      ['ephemeral-min-initial-shown', 'ephemeral-initial-words'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.dataset.adminMinLimit = String(presetInitLimit);
          if (presetInitLimit > 0) el.setAttribute('min', String(presetInitLimit));
          else el.removeAttribute('min');
        }
      });
      const cpLock = (r.copyPasteMode === 'no' || r.copyPasteRestricted === false) ? 'false' : 'true';
      setVal('ephemeral-copypaste-lock', cpLock);
      setVal('ephemeral-deduct-wrong', r.deductWrong ?? '');
      setVal('ephemeral-deduct-omission', r.deductOmission ?? '');
      setVal('ephemeral-deduct-extra', r.deductExtraWord ?? '');
      setVal('ephemeral-deduct-verb', r.deductVerbForm ?? r.deductVerb ?? '');
      setVal('ephemeral-deduct-singular-plural', r.deductSingularPlural ?? '');
      const pMode = (r.punctRuleMode === 'ignore_all' || r.punctRuleMode === 'ignore')
        ? 'ignore'
        : (r.punctRuleMode === 'fullstop_only' ? 'fullstop_only' : 'all');
      setVal('ephemeral-punct-mode', pMode);
      setVal('ephemeral-deduct-punct', r.deductPunctuation ?? '');
      setVal('ephemeral-deduct-capital', r.deductCapital ?? '');
      setVal('ephemeral-deduct-para', r.deductParaNotChanged ?? r.deductParaChange ?? '');
      const minsWrap = document.getElementById('ephemeral-custom-mins-wrap');
      if (minsWrap) minsWrap.style.display = parseInt(r.timeLimit) > 0 ? 'block' : 'none';
      const bsWrap = document.getElementById('ephemeral-bs-limit-wrap');
      if (bsWrap) bsWrap.style.display = (r.backspaceMode || 'on') === 'limited' ? 'block' : 'none';
    }

export function closeLearningEphemeralRuleModal() {
      const modal = document.getElementById('learning-ephemeral-rule-modal');
      if (modal) modal.style.display = 'none';
      if (typeof window.exitImmersiveFullscreenLock === 'function') {
        window.exitImmersiveFullscreenLock('learning-rule-modal');
      }
    }
if (typeof window !== 'undefined') {
      window.closeLearningEphemeralRuleModal = closeLearningEphemeralRuleModal;
    }

export async function openLearningEphemeralRuleModal(exId) {
      const cleanId = String(exId || '').trim();
      const lockKey = `learn:${cleanId || 'generic'}`;
      if (!acquireMaterialOpenLock(lockKey, 10000)) return;
      const startTabEpoch = window._rpTabActionEpoch || 0;
      let item = (portalState.materialsData || []).find(m => String(m.ID || m.id) === cleanId) || null;
      try {
        if (!item || !isMaterialPayloadHydrated(item, 'learningtyping')) {
          if (typeof window.showInstantPortalActionLoader === 'function') {
            window.showInstantPortalActionLoader('Loading Exercise…', item?.Title || 'Preparing practice text', 12000);
          }
          item = await resolveOrHydrateMaterialRecord(item || cleanId, { type: 'learningtyping', materialId: cleanId }) || item;
          if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;
        }
        if (!item || !isMaterialPayloadHydrated(item, 'learningtyping')) {
          showToast(window.isPortalDataLoading ? 'This exercise is still syncing. Please try again in a moment.' : 'Learning exercise not found.');
          return;
        }
        portalState.pendingEphemeralLearningItem = item;
        resetEphemeralRuleModalDefaults();
        populateEphemeralPresetRulesDropdown();

        const titleEl = document.getElementById('learning-ephemeral-exercise-title');
        if (titleEl) {
          const exText = String(item.ContentOrUrl || '').trim();
          const exWords = exText ? exText.split(/\s+/).filter(Boolean).length : (Number(item.WordCount ?? item.wordCount ?? 0) || 0);
          const exChars = exText ? exText.length : (Number(item.StrokeCount ?? item.strokeCount ?? 0) || 0);
          const lenSuffix = (exWords > 0 || exChars > 0)
            ? ` • ${exWords.toLocaleString()} Words • ${exChars.toLocaleString()} Chars`
            : '';
          titleEl.innerText = `Exercise: ${item.Title} (${item.Medium || 'English'}${lenSuffix})`;
        }

        const modal = document.getElementById('learning-ephemeral-rule-modal');
        if (modal) modal.style.display = 'flex';
      } finally {
        releaseMaterialOpenLock(lockKey);
        if (typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
      }
    }

export function launchLearningEphemeralExercise() {
      const item = portalState.pendingEphemeralLearningItem;
      if (!item) return;
      if (typeof window.canUserStartOrReattemptTest === 'function') {
        if (!window.canUserStartOrReattemptTest({ materialId: item.ID || item.id, title: item.Title || item.title, material: item, moduleType: 'learningtyping' })) {
          return;
        }
      }
      if (typeof window.pushActiveExamHistoryGuard === 'function') window.pushActiveExamHistoryGuard();

      const getElVal = (id1, id2) => (document.getElementById(id1) || (id2 ? document.getElementById(id2) : null))?.value;
      const numOrZero = (raw) => {
        if (raw === undefined || raw === null || String(raw).trim() === '') return 0;
        const n = parseFloat(raw);
        return isNaN(n) ? 0 : n;
      };
      const timerMode = getElVal('ephemeral-timer-mode') || 'countup';
      const timeLimitVal = parseInt(getElVal('ephemeral-time-limit'), 10) || 0;
      if (timerMode === 'countdown' && timeLimitVal <= 0) {
        showToast('Please enter a Countdown Time Limit (Minutes) or select a saved Admin Rule template.');
        document.getElementById('ephemeral-time-limit')?.focus();
        return;
      }
      const minSubmitSec = Math.max(0, parseInt(getElVal('ephemeral-min-submit-sec'), 10) || 0);
      const wordCountRule = getElVal('ephemeral-word-count-rule') || '1word';
      const bsMode = getElVal('ephemeral-bs-mode') || 'on';
      const bsLimit = Math.max(0, parseInt(getElVal('ephemeral-bs-limit'), 10) || 0);
      const hlMode = getElVal('ephemeral-highlight-mode') || 'on';
      const asMode = getElVal('ephemeral-autoscroll-mode') || 'on';
      const layoutPresetKey = String(document.getElementById('ephemeral-preset-rule-loader')?.value || '').trim();
      const layoutCustomFieldsEl = document.getElementById('ephemeral-custom-rule-fields-container');
      const isLayoutCustomOpen = Boolean(layoutCustomFieldsEl && layoutCustomFieldsEl.style.display !== 'none');
      const layoutPresetRule = (!isLayoutCustomOpen && layoutPresetKey)
        ? (getEvaluationRulesForTab(layoutPresetKey) || portalState.allEvaluationRules?.[layoutPresetKey] || null)
        : null;
      const rawLayoutVal = (layoutPresetRule && layoutPresetRule.layoutPosition)
        ? layoutPresetRule.layoutPosition
        : (getElVal('ephemeral-layout-pos') || 'top');
      const layoutPos = (typeof window.normalizeTypingSplitLayoutMode === 'function')
        ? window.normalizeTypingSplitLayoutMode(rawLayoutVal)
        : (String(rawLayoutVal).toLowerCase().includes('left') ? 'left' : 'top');
      const rawFont = parseInt(getElVal('ephemeral-font-size'), 10);
      const fontSize = !isNaN(rawFont) ? Math.max(12, Math.min(28, rawFont)) : 16;
      const totalMarks = numOrZero(getElVal('ephemeral-total-marks'));
      const passingMarks = numOrZero(getElVal('ephemeral-passing-marks'));
      const passingAcc = numOrZero(getElVal('ephemeral-passing-accuracy', 'ephemeral-passing-acc'));
      const ignoreErrPct = numOrZero(getElVal('ephemeral-ignored-error-pct', 'ephemeral-ignore-error-pct'));
      const penaltyMult = numOrZero(getElVal('ephemeral-penalty-multiplier', 'ephemeral-penalty-mult'));
      const minGrossPct = numOrZero(getElVal('ephemeral-min-gross-pct'));
      const rawInitialShownStr = String(getElVal('ephemeral-min-initial-shown', 'ephemeral-initial-words') ?? '').trim();
      const initialWordsVal = Math.max(0, parseInt(rawInitialShownStr, 10) || 0);
      const selectedPresetKeyPre = String(document.getElementById('ephemeral-preset-rule-loader')?.value || '').trim();
      const selectedPresetRulePre = selectedPresetKeyPre
        ? (getEvaluationRulesForTab(selectedPresetKeyPre) || portalState.allEvaluationRules?.[selectedPresetKeyPre] || null)
        : null;
      const presetAdminInitMode = String(selectedPresetRulePre?.initialWordsMode || '').trim().toLowerCase();
      const presetAdminFloor = (selectedPresetRulePre && presetAdminInitMode !== 'all')
        ? Math.max(0, parseInt(selectedPresetRulePre.initialWords ?? selectedPresetRulePre.minInitialWordsShown ?? 0, 10) || 0)
        : 0;
      const is5StrokeCheck = wordCountRule === '5stroke';
      const unitLabelCheck = is5StrokeCheck ? 'Strokes' : 'Words';
      if (presetAdminFloor > 0 && initialWordsVal < presetAdminFloor) {
        const initEl = document.getElementById('ephemeral-min-initial-shown') || document.getElementById('ephemeral-initial-words');
        if (initEl) {
          initEl.value = String(presetAdminFloor);
          initEl.focus();
        }
        showToast(`Minimum ${unitLabelCheck} limit cannot be less than the Admin Rule limit (${presetAdminFloor} ${unitLabelCheck}).`);
        return;
      }
      const userModifiedEphemeralLimit = Boolean(presetAdminFloor > 0 && initialWordsVal > presetAdminFloor);
      const rawCpLock = getElVal('ephemeral-copypaste-lock') || 'true';
      const isCpRestricted = rawCpLock === 'true' || rawCpLock === 'yes';
      const copyPasteLock = isCpRestricted ? 'yes' : 'no';
      const deductWrong = numOrZero(getElVal('ephemeral-deduct-wrong'));
      const deductOmission = numOrZero(getElVal('ephemeral-deduct-omission'));
      const deductExtra = numOrZero(getElVal('ephemeral-deduct-extra'));
      const deductVerb = numOrZero(getElVal('ephemeral-deduct-verb'));
      const deductSingularPlural = numOrZero(getElVal('ephemeral-deduct-singular-plural'));
      const rawPunctMode = getElVal('ephemeral-punct-mode') || 'all';
      const punctMode = (rawPunctMode === 'ignore' || rawPunctMode === 'ignore_all')
        ? 'ignore'
        : (rawPunctMode === 'fullstop_only' ? 'fullstop_only' : 'all');
      const deductPunct = numOrZero(getElVal('ephemeral-deduct-punct'));
      const deductCapital = numOrZero(getElVal('ephemeral-deduct-capital'));
      const deductPara = numOrZero(getElVal('ephemeral-deduct-para'));

      if (typeof window.requestExamNativeFullscreen === 'function') {
        window.requestExamNativeFullscreen(true);
      }

      const epRuleModalEl = document.getElementById('learning-ephemeral-rule-modal');
      if (epRuleModalEl) epRuleModalEl.style.display = 'none';
      if (window._activeImmersiveLocks && typeof window._activeImmersiveLocks.delete === 'function') {
        window._activeImmersiveLocks.delete('learning-rule-modal');
      }

      const isCountUp = timerMode === 'countup';
      window.lastOriginTabBeforeTest = 'learningtyping';
      window.isCountUpTimerMode = isCountUp;
      window.showingCompletePassageOverride = false;

      const selectedPresetKey = selectedPresetKeyPre;
      const selectedPresetRule = selectedPresetRulePre;
      const selectionMode = window._ephemeralRuleSelectionMode || (selectedPresetKey ? 'preset' : 'none');
      const ephemeralRuleName = (selectionMode === 'preset' && selectedPresetRule)
        ? (selectedPresetRule.examDisplayName || selectedPresetRule.examTitle || selectedPresetKey.replace(/^typingtest_/, '').replace(/_/g, ' '))
        : (selectionMode === 'custom'
            ? (isCountUp ? 'Custom Rule (Self-Paced User Time)' : `Custom Rule (${timeLimitVal} Mins Countdown)`)
            : 'Quick Practice (Self-Paced)');
      const ephemeralRules = {
        isOneTimeLearningRule: true,
        tabType: 'learningtyping',
        examDisplayName: ephemeralRuleName,
        timeLimit: isCountUp ? 0 : timeLimitVal,
        minTimeSeconds: minSubmitSec,
        minSubmitTimeSec: minSubmitSec,
        wordCountRule: wordCountRule,
        backspaceMode: bsMode,
        backspaceLimit: bsLimit,
        highlightMode: hlMode,
        autoScrollMode: asMode,
        layoutPosition: layoutPos,
        defaultTextSize: fontSize,
        totalMarks: totalMarks,
        passingMarks: passingMarks,
        passingAccuracy: passingAcc,
        ignoreErrorPct: ignoreErrPct,
        ignoredErrorPct: ignoreErrPct,
        penaltyValue: penaltyMult,
        penaltyMultiplier: penaltyMult,
        minGrossStrokePct: minGrossPct,
        initialWordsMode: initialWordsVal > 0 ? 'custom' : 'all',
        initialWords: initialWordsVal,
        minInitialWordsShown: initialWordsVal,
        _adminMinInitialWords: presetAdminFloor > 0 ? presetAdminFloor : initialWordsVal,
        _userModifiedLimit: userModifiedEphemeralLimit,
        _manualUserLimitApplied: userModifiedEphemeralLimit ? initialWordsVal : 0,
        copyPasteMode: copyPasteLock,
        funcKeysMode: copyPasteLock,
        copyPasteRestricted: isCpRestricted,
        deductWrong: isNaN(deductWrong) ? 0 : deductWrong,
        deductOmission: isNaN(deductOmission) ? 0 : deductOmission,
        deductExtraWord: isNaN(deductExtra) ? 0 : deductExtra,
        deductVerbForm: isNaN(deductVerb) ? 0 : deductVerb,
        deductVerb: isNaN(deductVerb) ? 0 : deductVerb,
        deductSingularPlural: isNaN(deductSingularPlural) ? 0 : deductSingularPlural,
        punctRuleMode: punctMode,
        deductPunctuation: punctMode === 'ignore' ? 0 : (isNaN(deductPunct) ? 0 : deductPunct),
        deductCapital: isNaN(deductCapital) ? 0 : deductCapital,
        deductParaNotChanged: isNaN(deductPara) ? 0 : deductPara,
        deductParaChange: isNaN(deductPara) ? 0 : deductPara,
        ignoreParagraphChange: deductPara <= 0 ? 'yes' : 'no'
      };

      portalState.activeTestSubtabKey = 'ephemeral_learning_once';
      window.currentExamRules = ephemeralRules;
      portalState.allEvaluationRules['ephemeral_learning_once'] = ephemeralRules;
      // 👉 REQUIREMENT #5: Store distinct Exam Rule Title and Passage Title
      window.currentActiveExamRuleTitle = ephemeralRuleName;
      window.currentActivePassageTitle = item.Title || 'Custom Rule Practice Passage';
      portalState.currentExamName = `Learning Exercise: ${item.Title} [${ephemeralRuleName}]`;
      portalState.testDurationMinutes = isCountUp ? 0 : timeLimitVal;
      portalState.testBackspaces = 0;
      portalState.testStartTime = Date.now();
      if (typeof window.assignFreshAttemptToken === 'function') {
        window.assignFreshAttemptToken({ materialId: item.ID || item.id, title: item.Title || item.title, moduleType: 'learningtyping' });
      }
      const rawFullPassage = item.ContentOrUrl || '';
      const totalFullWords = countMasterPassageWords(rawFullPassage);
      const totalFullStrokes = countMasterPassageStrokes(rawFullPassage);
      const is5Stroke = wordCountRule === '5stroke';
      portalState.currentReferenceText = preparePassageForInitialWordsRule(rawFullPassage, ephemeralRules);
      const hasInitialWordsSlice = (initialWordsVal > 0 && (is5Stroke ? totalFullStrokes > initialWordsVal : totalFullWords > initialWordsVal));
      portalState.isTestPaused = false;
      portalState.isTypingTimerStarted = false;
      portalState.currentPassageFontSize = fontSize;

      const learningTitleEl = document.getElementById('test-modal-title');
      if (learningTitleEl) learningTitleEl.innerText = portalState.currentExamName;
      const timerEl = document.getElementById('test-timer');
      if (timerEl) {
        timerEl.innerText = isCountUp ? '⏱️ 00:00 (User Time)' : `${String(portalState.testDurationMinutes).padStart(2, '0')}:00`;
      }
      const statusBar = document.getElementById('live-typing-status-bar');
      if (statusBar) statusBar.style.display = 'flex';
      const footerBar = document.getElementById('active-test-footer-bar');
      if (footerBar) footerBar.style.display = 'flex';
      updateTestSubmitMinTimeLockUI(0);

      portalState.pendingAudioDictationItem = null;
      const isSideLayout = layoutPos === 'left';
      const mainBody = document.getElementById('test-main-body-container');
      if (!mainBody) return;
      mainBody.classList.add('rp-typing-exam-body');
      mainBody.innerHTML = `
        <div class="rp-typing-equal-split${isSideLayout ? ' rp-typing-split-side' : ''}">
          <div id="test-reference-display" style="border-top: 3px solid #10b981;">
            <div class="rp-typing-pane-head" style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; border-bottom:1px solid var(--border); padding-bottom:4px; font-size:11.5px; font-weight:800; color:var(--secondary); flex-shrink:0;">
              <span><i class="fa-solid fa-book-open" style="color:#10b981;"></i> Learning Passage <span class="rp-mobile-hide-label" style="font-weight:600; color:var(--text-muted);">(${isCountUp ? 'Count-Up' : timeLimitVal + 'm'} • ${is5Stroke ? '5 Stk=1W' : '1 Spc=1W'} • BS:${bsMode.toUpperCase()})</span></span>
              <div style="display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
                ${hasInitialWordsSlice ? `<button type="button" id="btn-toggle-complete-passage" class="btn btn-sm btn-primary" style="padding: 2px 8px; font-size: 10.5px; min-height:24px;" onclick="toggleCompletePassageInActiveTest()"><i class="fa-solid fa-expand"></i> Full Passage</button>` : ''}
                <div class="rp-pane-font-ctrl" title="Adjust Master / Learning Passage Font Size Only">
                  <span class="rp-pane-font-label">Master</span>
                  <button type="button" class="rp-pane-font-btn" onclick="adjustMasterPassageFontSize(-2)" aria-label="Decrease learning passage text size">A-</button>
                  <span id="test-master-font-size-badge" class="rp-pane-font-badge mono-num">${fontSize}px</span>
                  <button type="button" class="rp-pane-font-btn" onclick="adjustMasterPassageFontSize(2)" aria-label="Increase learning passage text size">A+</button>
                  <button type="button" class="rp-pane-font-btn rp-pane-font-reset" onclick="adjustMasterPassageFontSize(0)" title="Reset Master passage text size" aria-label="Reset learning passage text size">↺</button>
                </div>
              </div>
            </div>
            <div id="test-material-passage-text" style="font-size: ${fontSize}px; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; line-height: 1.68; user-select: none; white-space: pre-wrap;">${escapeHtml(portalState.currentReferenceText)}</div>
          </div>
          <div class="rp-typing-input-pane" style="border-top: 3px solid var(--primary);">
            <div class="rp-typing-pane-head" style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; border-bottom:1px solid var(--border); padding-bottom:4px; font-size:11.5px; font-weight:800; color:var(--secondary); flex-shrink:0;">
              <span><i class="fa-solid fa-keyboard" style="color:var(--primary);"></i> Your Typing Area</span>
              <div style="display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span class="rp-typing-start-hint" style="font-size:10.5px; color:var(--text-muted); font-weight:600;">Timer starts on first keystroke</span>
                <div class="rp-pane-font-ctrl" title="Adjust Your Typing Text Size Only">
                  <span class="rp-pane-font-label">Your Text</span>
                  <button type="button" class="rp-pane-font-btn" onclick="adjustUserInputFontSize(-2)" aria-label="Decrease your typing text size">A-</button>
                  <span id="test-user-font-size-badge" class="rp-pane-font-badge mono-num">${fontSize}px</span>
                  <button type="button" class="rp-pane-font-btn" onclick="adjustUserInputFontSize(2)" aria-label="Increase your typing text size">A+</button>
                  <button type="button" class="rp-pane-font-btn rp-pane-font-reset" onclick="adjustUserInputFontSize(0)" title="Reset your typing text size" aria-label="Reset your typing text size">↺</button>
                </div>
              </div>
            </div>
            <textarea id="test-user-input" class="form-control rp-exam-no-assist" spellcheck="false" autocorrect="off" autocapitalize="none" autocomplete="off" writingsuggestions="false" translate="no" data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false" inputmode="text" style="font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; line-height: 1.68; font-size: ${fontSize}px;" placeholder="Start typing the learning exercise here..." oninput="handleTypingInputProgress()" onkeydown="handleTestKeyDown(event)" onpaste="handleTestPaste(event)" oncopy="handleTestCopy(event)" oncut="handleTestCut(event)"></textarea>
          </div>
        </div>
      `;

      configureActiveTestModalChrome('learning_exercise');
      if (typeof window.applyTypingSplitLayoutMode === 'function') {
        window.applyTypingSplitLayoutMode(layoutPos, false);
      }
      if (typeof window.setActiveExamSplitRatio === 'function') {
        window.setActiveExamSplitRatio();
      }
      if (typeof window.refreshActiveTestAvailableTotals === 'function') {
        window.refreshActiveTestAvailableTotals();
      }
      portalState.currentTestFontSize = fontSize;
      portalState.currentMasterFontSize = fontSize;
      portalState.currentUserFontSize = fontSize;
      document.documentElement.style.setProperty('--test-active-font-size', fontSize + 'px');
      document.documentElement.style.setProperty('--master-passage-font-size', fontSize + 'px');
      document.documentElement.style.setProperty('--user-passage-font-size', fontSize + 'px');
      document.documentElement.style.setProperty('--mobile-test-font-size', fontSize + 'px');
      const learningBadge = document.getElementById('test-header-font-size-badge');
      if (learningBadge) learningBadge.textContent = fontSize + 'px';
      const learningInput = document.getElementById('test-user-input');
      if (learningInput) {
        learningInput.style.setProperty('font-size', fontSize + 'px', 'important');
        if (typeof window.hardenExamInputAgainstMobileAssist === 'function') {
          window.hardenExamInputAgainstMobileAssist(learningInput);
        }
      }
      const learningPassage = document.getElementById('test-material-passage-text');
      if (learningPassage) learningPassage.style.setProperty('font-size', fontSize + 'px', 'important');
      if (typeof window.enableActiveExamScrollbarOnlyMode === 'function') {
        window.enableActiveExamScrollbarOnlyMode([learningPassage, learningInput]);
      }
      const rBanner = document.getElementById('mandatory-reading-phase-banner');
      if (rBanner) { rBanner.classList.add('hidden'); rBanner.style.display = 'none'; }
      const learningModalEl = document.getElementById('active-test-modal');
      if (learningModalEl) learningModalEl.style.display = 'flex';
      if (typeof enterImmersiveFullscreenLock === 'function') enterImmersiveFullscreenLock('active-test-modal');
      updateLiveTypingStatusBar('Ready - Custom Rule Practice Mode');
      if (isCountUp) {
        startTestTimer(0);
      }
    }

export function getVisualKeyDomId(rawKey) {
      if (rawKey === ' ' || rawKey === 'SPACE') return 'vkey-SPACE';
      const k = rawKey === ' ' ? 'SPACE' : String(rawKey || '').toUpperCase();
      const map = {
        '-': 'MINUS', '_': 'MINUS',
        '=': 'EQUAL', '+': 'EQUAL',
        '[': 'LBRACKET', '{': 'LBRACKET',
        ']': 'RBRACKET', '}': 'RBRACKET',
        ';': 'SEMICOLON', ':': 'SEMICOLON',
        "'": 'QUOTE', '"': 'QUOTE',
        ',': 'COMMA', '<': 'COMMA',
        '.': 'PERIOD', '>': 'PERIOD',
        '/': 'SLASH', '?': 'SLASH',
        '!': '1', '@': '2', '#': '3', '$': '4', '%': '5',
        '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
        'SPACE': 'SPACE'
      };
      return 'vkey-' + (map[k] || k.replace(/[^A-Z0-9]/g, 'OTHER'));
    }

export function renderLearningKeyboard() {
      const kb = document.getElementById('learning-visual-keyboard');
      if (!kb) return;
      const rows = [
        { keys: ['1','2','3','4','5','6','7','8','9','0','-','='], stagger: '0px' },
        { keys: ['Q','W','E','R','T','Y','U','I','O','P','[',']'], stagger: 'clamp(10px, 2.2vw, 22px)' },
        { keys: ['A','S','D','F','G','H','J','K','L',';',"'"], stagger: 'clamp(18px, 3.6vw, 34px)' },
        { keys: ['Z','X','C','V','B','N','M',',','.','/'], stagger: 'clamp(28px, 5.4vw, 54px)' },
        { keys: ['SPACE'], stagger: '0px' }
      ];
      const getFingerColor = (k) => {
        if (k === 'SPACE') return '#10b981';
        const f = FINGER_MAP[k] || '';
        if (f.includes('Pinky')) return '#ec4899';
        if (f.includes('Ring')) return '#f59e0b';
        if (f.includes('Middle')) return '#3b82f6';
        return '#8b5cf6';
      };
      kb.innerHTML = rows.map(rowObj => `
        <div class="rp-vkb-row" style="display: flex; gap: clamp(2px, 0.75vw, 5px); justify-content: ${rowObj.keys.length === 1 ? 'center' : 'flex-start'}; padding-left: ${rowObj.stagger}; flex-wrap: nowrap; width: 100%; max-width: 680px; box-sizing: border-box;">
          ${rowObj.keys.map(k => {
            const isSpace = k === 'SPACE';
            const isHomeKey = ['F', 'J'].includes(k);
            const accent = getFingerColor(k);
            const domId = getVisualKeyDomId(k);
            return `<div id="${domId}" class="rp-vkb-key ${isSpace ? 'rp-vkb-space' : ''}${isHomeKey ? ' rp-vkb-home-bump' : ''}" style="${isSpace ? 'flex: 0 1 52%; min-width: clamp(88px, 32vw, 220px); max-width: 240px;' : 'flex: 1 1 0; min-width: 0; max-width: 48px;'} height: clamp(24px, min(5.6vw, 5.4vh), 38px); padding: 0 1px; border-radius: 6px; background: var(--surface); border: ${isHomeKey ? `1.5px solid ${accent}` : '1px solid var(--border)'}; border-bottom: 3px solid ${accent}; display: flex; flex-direction: column; align-items: center; justify-content: center; font-weight: 800; font-size: clamp(9px, 2.5vw, 12px); color: var(--secondary); box-shadow: 0 2px 4px rgba(15,23,42,0.06); transition: transform 0.1s ease, background 0.1s ease; position: relative; box-sizing: border-box; overflow: hidden;">
              <span>${isSpace ? 'SPACEBAR' : escapeHtml(k)}</span>
              ${isHomeKey ? `<span title="Home Row Tactile Bump" style="width:14px; height:3px; background:${accent}; border-radius:999px; position:absolute; bottom:2px; box-shadow:0 1px 2px rgba(0,0,0,0.2);"></span>` : ''}
            </div>`;
          }).join('')}
        </div>
      `).join('');
    }

export function loadLearningLesson(val) {
      let lessonText = '';
      const keyStr = String(val || '').trim();
      if (keyStr.startsWith('custom_')) {
        const id = keyStr.replace('custom_', '');
        const custom = (portalState.materialsData || []).find(m => String(m.ID || m.id) === id);
        lessonText = custom ? (custom.ContentOrUrl || '') : '';
      } else if (keyStr && ERGONOMIC_STUDIO_DRILLS[keyStr]) {
        lessonText = ERGONOMIC_STUDIO_DRILLS[keyStr].text;
      }

      window.currentLearningTargetText = (lessonText || '').replace(/\s+/g, ' ').trim();
      portalState.learningStartTime = null;
      portalState.learningBackspaces = 0;
      if (portalState.learningTimerInterval) {
        clearInterval(portalState.learningTimerInterval);
        portalState.learningTimerInterval = null;
      }
      const elapsedEl = document.getElementById('learn-elapsed-time');
      if (elapsedEl) elapsedEl.innerText = '00:00';

      const input = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
      if (input) input.value = '';

      const statusBadge = document.getElementById('learn-status-badge');
      if (statusBadge) statusBadge.innerText = 'READY';

      const wpmEl = document.getElementById('learn-wpm') || document.getElementById('learning-live-wpm');
      const subWpmEl = document.getElementById('learn-words-strokes-sub');
      const accEl = document.getElementById('learn-accuracy') || document.getElementById('learning-live-acc');
      const strEl = document.getElementById('learn-strokes') || document.getElementById('learning-live-strokes');
      const bsEl = document.getElementById('learn-backspaces') || document.getElementById('learning-live-bs');
      const progBar = document.getElementById('learning-progress-bar-fill');
      const submitBtn = document.getElementById('learn-submit-result-btn');

      const totalW = window.currentLearningTargetText ? window.currentLearningTargetText.split(/\s+/).filter(Boolean).length : 0;
      if (wpmEl) wpmEl.innerText = '0';
      if (subWpmEl) subWpmEl.innerText = '(0 Chars/m)';
      if (accEl) accEl.innerText = '—';
      if (strEl) strEl.innerHTML = `<div>Words: 0 / ${totalW}</div><div>Chars (Strokes): 0 / ${window.currentLearningTargetText.length}</div>`;
      if (bsEl) bsEl.innerText = '0';
      if (progBar) progBar.style.width = '0%';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.style.opacity = '0.5';
        submitBtn.style.cursor = 'not-allowed';
      }

      const targetDisp = document.getElementById('learning-target-display');
      if (targetDisp) targetDisp.scrollTop = 0;
      refreshLearningStudioAvailableTotals();
      updateLearningDisplayAndKeyHighlight();
    }

export function refreshLearningStudioAvailableTotals() {
      const target = String(window.currentLearningTargetText || '');
      const totalWords = target.trim() ? target.trim().split(/\s+/).filter(Boolean).length : 0;
      const totalStrokes = target.length;
      const wEl = document.getElementById('learn-avail-words');
      const sEl = document.getElementById('learn-avail-strokes');
      if (wEl) wEl.innerText = String(totalWords);
      if (sEl) sEl.innerText = String(totalStrokes);
    }
window.refreshLearningStudioAvailableTotals = refreshLearningStudioAvailableTotals;

export function resetLearningLesson() {
      const select = document.getElementById('learning-drill-select') || document.getElementById('learning-lesson-select');
      loadLearningLesson(select ? select.value : activeLearningLessonIdx);
      const input = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
      if (input) input.focus();
    }

export function applyLearningStudioLayoutPosition(pos) {
      const splitWrap = document.getElementById('learning-studio-workspace-split');
      if (!splitWrap) return;
      const isSide = String(pos || '').toLowerCase() === 'left';
      splitWrap.classList.toggle('rp-learning-split-side', isSide);
      splitWrap.style.flexDirection = '';
      splitWrap.style.flexWrap = '';
    }

export function speakStudioTextUtterance(textToSpeak, rate = 1.0) {
      if (!('speechSynthesis' in window) || !textToSpeak) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(String(textToSpeak));
        u.rate = rate;
        window.speechSynthesis.speak(u);
      } catch (e) {}
    }

export function speakStudioCurrentWordNow() {
      const target = window.currentLearningTargetText || '';
      const inputEl = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
      const typed = inputEl ? inputEl.value : '';
      if (!target) {
        showToast('Select or load a drill passage first to hear Word Speech.');
        return;
      }
      const pos = Math.min(typed.length, Math.max(0, target.length - 1));
      const leftPart = target.slice(0, pos);
      const rightPart = target.slice(pos);
      const wordStart = leftPart.lastIndexOf(' ') + 1;
      const nextSpaceOffset = rightPart.indexOf(' ');
      const wordEnd = nextSpaceOffset === -1 ? target.length : pos + nextSpaceOffset;
      const currentWord = target.slice(wordStart, wordEnd).trim() || target.split(/\s+/)[0] || 'Space';
      speakStudioTextUtterance(currentWord, 0.95);
    }

export function speakStudioCurrentStrokeNow() {
      const target = window.currentLearningTargetText || '';
      const inputEl = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
      const typed = inputEl ? inputEl.value : '';
      if (!target) {
        showToast('Select or load a drill passage first to hear Stroke Speech.');
        return;
      }
      const nextChar = target[typed.length] || '';
      if (!nextChar) {
        speakStudioTextUtterance('Lesson Completed', 1.0);
        return;
      }
      const spokenChar = nextChar === ' ' ? 'Spacebar' : (nextChar === '.' ? 'Full Stop' : (nextChar === ',' ? 'Comma' : nextChar));
      speakStudioTextUtterance(spokenChar, 1.08);
    }

export function syncLearningStudioSpeechButtonsAndSummary() {
      const bsVal = document.getElementById('learning-backspace-select')?.value || 'on';
      const hlVal = document.getElementById('learning-studio-highlight-select')?.value || 'on';
      const scrollVal = document.getElementById('learning-studio-autoscroll-select')?.value || 'on';
      const wordRule = document.getElementById('learning-studio-wordrule-select')?.value || '5stroke';
      const speechMode = document.getElementById('learning-studio-speech-mode-select')?.value || 'off';

      const bsLabel = bsVal === 'on' ? 'ON' : (bsVal === 'off' ? 'OFF' : (bsVal === 'until_space' ? 'Current Word' : 'Limited'));
      const voiceLabel = speechMode === 'off' ? 'OFF' : (speechMode === 'words' ? 'Words' : (speechMode === 'strokes' ? 'Strokes' : 'Words + Strokes'));
      const sumEl = document.getElementById('learning-studio-defaults-summary');
      if (sumEl) {
        sumEl.textContent = `Backspace: ${bsLabel} · Highlight: ${hlVal.toUpperCase()} · Scroll: ${scrollVal.toUpperCase()} · ${wordRule === '1word' ? '1-Word' : '5-Stroke'} · Voice: ${voiceLabel}`;
      }

      const wordActive = speechMode === 'words' || speechMode === 'both';
      const btnWord = document.getElementById('learn-btn-speak-word');
      if (btnWord) {
        btnWord.innerHTML = `<i class="fa-solid fa-volume-high"></i> Speak Word: ${wordActive ? 'ON' : 'OFF'}`;
        btnWord.style.background = wordActive ? 'rgba(16,185,129,0.16)' : '';
        btnWord.style.borderColor = wordActive ? '#10b981' : '';
        btnWord.style.color = wordActive ? '#059669' : '';
        btnWord.style.fontWeight = wordActive ? '800' : '';
      }
    }

window.toggleLearningStudioSpeechButton = function(kind) {
      const sel = document.getElementById('learning-studio-speech-mode-select');
      const cur = sel ? sel.value : 'off';
      let wordOn = cur === 'words' || cur === 'both';
      let strokeOn = cur === 'strokes' || cur === 'both';
      if (kind === 'word') wordOn = !wordOn;
      else strokeOn = !strokeOn;
      const nextVal = (wordOn && strokeOn) ? 'both' : (wordOn ? 'words' : (strokeOn ? 'strokes' : 'off'));
      if (sel) sel.value = nextVal;
      syncLearningStudioSpeechButtonsAndSummary();
      if ((kind === 'word' && wordOn) || (kind === 'stroke' && strokeOn)) {
        speakLearningStudioCurrentWordAndStroke(kind);
      }
    };

export function updateLearningStudioCompleteRules() {
      const bsSelect = document.getElementById('learning-backspace-select');
      const customBsInput = document.getElementById('learning-studio-bs-limit-input') || document.getElementById('learning-backspace-custom-limit');
      if (bsSelect && customBsInput) {
        customBsInput.style.display = bsSelect.value === 'limited_custom' ? 'inline-block' : 'none';
      }
      const layoutSelect = document.getElementById('learning-studio-layout-select');
      if (layoutSelect) {
        applyLearningStudioLayoutPosition(layoutSelect.value);
      }
      syncLearningStudioSpeechButtonsAndSummary();
      updateLearningDisplayAndKeyHighlight();
    }

export function speakLearningStudioCurrentWordAndStroke(mode) {
      if (mode === 'stroke') {
        speakStudioCurrentStrokeNow();
      } else {
        speakStudioCurrentWordNow();
      }
    }

let _lastHighlightedVKeyEl = null;
let _learningScrollRafId = 0;

export function handleLearningKeyDown(event) {
      if (!event) return;
      if (event.isComposing || event.keyCode === 229 || event.key === 'Unidentified' || (event.target && event.target.dataset && event.target.dataset.rpComposing === '1')) {
        return;
      }
      try {
        if (event.key === 'Backspace' || event.key === 'Delete') {
          const bsSelect = document.getElementById('learning-backspace-select');
          const bsMode = bsSelect ? bsSelect.value : 'on';
          if (bsMode === 'off') {
            event.preventDefault();
            showToast('🚫 Backspace is disabled in this drill mode!');
            return;
          }
          if (bsMode === 'until_space') {
            const inputEl = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
            const val = inputEl ? String(inputEl.value || '') : '';
            const selStart = inputEl && typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
            const selEnd = inputEl && typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : val.length;
            if (selStart === selEnd && selStart > 0 && val[selStart - 1] && /\s/.test(val[selStart - 1])) {
              event.preventDefault();
              showToast('🚫 Backspace only works for the current word before Spacebar is pressed!');
              return;
            }
          }
          if (bsMode.startsWith('limited_')) {
            const customLimEl = document.getElementById('learning-studio-bs-limit-input') || document.getElementById('learning-backspace-custom-limit');
            const maxBs = bsMode === 'limited_custom'
              ? (Math.max(1, parseInt(customLimEl?.value) || 20))
              : (parseInt(bsMode.replace('limited_', '')) || 15);
            if (portalState.learningBackspaces >= maxBs) {
              event.preventDefault();
              showToast(`🚫 Limited Backspace reached (${maxBs}/${maxBs})!`);
              return;
            }
          }
          portalState.learningBackspaces++;
          const bsEl = document.getElementById('learn-backspaces') || document.getElementById('learning-live-bs');
          if (bsEl) bsEl.innerText = portalState.learningBackspaces;
        }
        if (portalState.isExamHallSoundActive && portalState.examHallAudioCtx) {
          triggerExamHallKeyClick(portalState.examHallAudioCtx, 1.1);
        }
        if (!event.isComposing && event.keyCode !== 229 && event.key !== 'Unidentified' && typeof window.recordKeystrokeLatencyForHeatmap === 'function') {
          window.recordKeystrokeLatencyForHeatmap(event, 'learning');
        }
      } catch (_lkErr) {
        console.warn('Learning studio keydown guard:', _lkErr);
      }
    }

export function updateLearningDisplayAndKeyHighlight() {
      const target = window.currentLearningTargetText || '';
      const inputEl = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
      if (inputEl) {
        if (typeof window.hardenExamInputAgainstMobileAssist === 'function') {
          window.hardenExamInputAgainstMobileAssist(inputEl);
        }
        if (!inputEl.dataset.rpLearnCompBound) {
          inputEl.dataset.rpLearnCompBound = '1';
          inputEl.addEventListener('compositionend', () => {
            if (typeof handleLearningTypingInput === 'function') {
              setTimeout(() => handleLearningTypingInput(), 0);
            }
          });
        }
      }
      const typed = inputEl ? inputEl.value : '';
      const isComposingNow = Boolean(inputEl && inputEl.dataset && inputEl.dataset.rpComposing === '1');
      const display = document.getElementById('learning-target-display');
      const hlMode = (document.getElementById('learning-studio-highlight-select') || document.getElementById('learning-highlight-select'))?.value || 'on';
      const autoScrollMode = (document.getElementById('learning-studio-autoscroll-select') || document.getElementById('learning-autoscroll-select'))?.value || 'on';

      let correctChars = 0;
      const compareLen = Math.min(typed.length, target.length);
      for (let i = 0; i < compareLen; i++) {
        if (typed[i] === target[i]) correctChars++;
      }

      if (!isComposingNow && display) {
        let html = '';
        const escChar = (c) => c === '&' ? '&amp;' : (c === '<' ? '&lt;' : (c === '>' ? '&gt;' : c));
        if (!target) {
          html = `<span style="color:var(--text-muted); font-size:15px;">No uploaded touch-typing lesson selected yet. Wait for admin to upload a lesson or paste your own custom text on the setup screen.</span>`;
        } else {
          for (let i = 0; i < target.length; i++) {
            const ch = target[i];
            const safeCh = escChar(ch);
            if (i < typed.length) {
              if (typed[i] === ch) {
                html += `<span style="color: var(--secondary);">${safeCh}</span>`;
              } else {
                html += `<span style="color: #e11d48; background: rgba(225, 29, 72, 0.14); text-decoration: underline; border-radius: 3px;">${safeCh}</span>`;
              }
            } else if (i === typed.length) {
              const curDisplay = ch === ' ' ? '&nbsp;' : safeCh;
              html += hlMode === 'on'
                ? `<span id="learning-active-char" style="background: var(--primary); color: #fff; padding: 0 2px; border-radius: 3px; box-shadow: 0 1px 4px rgba(79,70,229,0.35);">${curDisplay}</span>`
                : `<span id="learning-active-char" style="border-bottom: 2px solid var(--primary);">${curDisplay}</span>`;
            } else {
              html += `<span style="color: var(--text-muted);">${safeCh}</span>`;
            }
          }
        }
        display.innerHTML = html;
        if (autoScrollMode === 'on') {
          if (_learningScrollRafId && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(_learningScrollRafId);
          }
          const scrollActiveLineIntoView = () => {
            _learningScrollRafId = 0;
            const activeCharEl = document.getElementById('learning-active-char');
            if (!activeCharEl || !display) return;
            const dispRect = display.getBoundingClientRect();
            const charRect = activeCharEl.getBoundingClientRect();
            if (!dispRect.height || !charRect.height) return;
            const relTop = (charRect.top - dispRect.top) + display.scrollTop;
            const lineH = Math.max(charRect.height, 20);
            const viewTop = display.scrollTop;
            const viewBottom = viewTop + display.clientHeight;
            const nextLineBuffer = Math.min(display.clientHeight * 0.42, Math.round(lineH * 1.45));
            if (relTop < viewTop + 6 || (relTop + lineH + nextLineBuffer) > viewBottom) {
              display.scrollTop = Math.max(0, relTop - Math.max(8, Math.round(display.clientHeight * 0.22)));
            }
          };
          if (typeof requestAnimationFrame === 'function') {
            _learningScrollRafId = requestAnimationFrame(scrollActiveLineIntoView);
          } else {
            scrollActiveLineIntoView();
          }
        }
      }

      const progBar = document.getElementById('learning-progress-bar-fill');
      if (progBar) {
        const pct = target.length > 0 ? Math.min(100, Math.round((typed.length / target.length) * 100)) : 0;
        progBar.style.width = `${pct}%`;
      }

      if (_lastHighlightedVKeyEl && _lastHighlightedVKeyEl.isConnected) {
        _lastHighlightedVKeyEl.style.background = 'var(--surface)';
        _lastHighlightedVKeyEl.style.color = 'var(--secondary)';
        _lastHighlightedVKeyEl.style.transform = 'scale(1)';
      } else {
        document.querySelectorAll('[id^="vkey-"]').forEach(el => {
          el.style.background = 'var(--surface)';
          el.style.color = 'var(--secondary)';
          el.style.transform = 'scale(1)';
        });
      }

      const nextChar = target[typed.length] || '';
      const keyElem = nextChar ? document.getElementById(getVisualKeyDomId(nextChar)) : null;
      if (keyElem) {
        keyElem.style.background = 'var(--primary)';
        keyElem.style.color = '#ffffff';
        keyElem.style.transform = 'translateY(-2px) scale(1.06)';
        _lastHighlightedVKeyEl = keyElem;
      } else {
        _lastHighlightedVKeyEl = null;
      }

      const nextKeyLabel = nextChar === ' ' ? 'SPACEBAR' : (nextChar || 'Done!');
      const fingerLabel = FINGER_MAP[nextChar.toUpperCase()] || 'Home Row Ready';

      const fingerHintEl = document.getElementById('learn-finger-hint');
      if (fingerHintEl) {
        fingerHintEl.innerText = nextChar ? `${fingerLabel} → Press '${nextKeyLabel}'` : 'Lesson Completed! 🎉';
      }

      const nextKeyBadge = document.getElementById('learning-next-key-badge');
      const fingerBadge = document.getElementById('learning-finger-badge');
      if (nextKeyBadge) nextKeyBadge.innerText = nextKeyLabel;
      if (fingerBadge) fingerBadge.innerText = fingerLabel;

      const totalWords = target.trim() ? target.trim().split(/\s+/).length : 0;
      const typedWords = typed.trim() ? typed.trim().split(/\s+/).length : 0;
      const strEl = document.getElementById('learn-strokes') || document.getElementById('learning-live-strokes');
      if (strEl) strEl.innerHTML = `<div>Words: ${typedWords} / ${totalWords}</div><div>Chars (Strokes): ${typed.length} / ${target.length}</div>`;

      return { correctChars, typedLen: typed.length, targetLen: target.length, typedWords, totalWords };
    }

window.__shiftActiveExamStartTimers = function(deltaMs) {
      const shift = Number(deltaMs) || 0;
      if (shift <= 0) return;
      if (typeof portalState.testStartTime === 'number' && portalState.testStartTime > 0) portalState.testStartTime += shift;
      if (typeof portalState.learningStartTime === 'number' && portalState.learningStartTime > 0) portalState.learningStartTime += shift;
      if (typeof portalState.cbtCurrentQuestionEnteredAtMs === 'number' && portalState.cbtCurrentQuestionEnteredAtMs > 0) portalState.cbtCurrentQuestionEnteredAtMs += shift;
      if (typeof window.cbtExamStartedAtMs === 'number' && window.cbtExamStartedAtMs > 0) window.cbtExamStartedAtMs += shift;
    };

export function updateLearningElapsedClockUI() {
      if (!portalState.learningStartTime || window.__examOfflinePaused) return;
      const elapsedSec = Math.max(0, Math.floor((Date.now() - portalState.learningStartTime) / 1000));
      const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
      const ss = String(elapsedSec % 60).padStart(2, '0');
      const elapsedEl = document.getElementById('learn-elapsed-time');
      if (elapsedEl) elapsedEl.innerText = `${mm}:${ss}`;
    }

export function handleLearningTypingInput() {
      if (!portalState.learningStartTime) {
        portalState.learningStartTime = Date.now();
        if (portalState.learningTimerInterval) clearInterval(portalState.learningTimerInterval);
        portalState.learningTimerInterval = setInterval(updateLearningElapsedClockUI, 1000);
        // Disable mouse-wheel scrolling once studio typing starts, preserving visible draggable scrollbars
        const lDisp = document.getElementById('learning-target-display');
        const lInp = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
        [lDisp, lInp].forEach((el) => {
          if (!el) return;
          el.style.setProperty('overflow-y', 'scroll', 'important');
          el.style.scrollbarWidth = 'auto';
          el.classList.add('rp-visible-scrollbar');
          if (!el.dataset.rpLearningWheelGuard) {
            el.dataset.rpLearningWheelGuard = '1';
            el.addEventListener('wheel', (ev) => {
              if (portalState.learningStartTime > 0) {
                ev.preventDefault();
                ev.stopPropagation();
              }
            }, { passive: false, capture: true });
          }
        });
      }
      updateLearningElapsedClockUI();
      const statusBadge = document.getElementById('learn-status-badge');
      if (statusBadge) statusBadge.innerText = 'TYPING...';

      const stats = updateLearningDisplayAndKeyHighlight();
      const elapsedMin = Math.max((Date.now() - portalState.learningStartTime) / 60000, 0.05);
      const wcRule = (document.getElementById('learning-studio-wordrule-select') || document.getElementById('learning-wordcount-rule-select'))?.value || '5stroke';
      const wpmByStroke = Math.round((stats.typedLen / 5) / elapsedMin);
      const wpmBySpace = Math.round(stats.typedWords / elapsedMin);
      const wpm = wcRule === '1word' ? wpmBySpace : wpmByStroke;
      const cpm = Math.round(stats.typedLen / elapsedMin);
      const acc = stats.typedLen > 0 ? Math.round((stats.correctChars / stats.typedLen) * 100) : 100;

      const wpmEl = document.getElementById('learn-wpm') || document.getElementById('learning-live-wpm');
      const subWpmEl = document.getElementById('learn-words-strokes-sub');
      const accEl = document.getElementById('learn-accuracy') || document.getElementById('learning-live-acc');
      const strEl = document.getElementById('learn-strokes') || document.getElementById('learning-live-strokes');
      const submitBtn = document.getElementById('learn-submit-result-btn');

      if (wpmEl) wpmEl.innerText = stats.typedLen > 0 ? wpm : 0;
      if (subWpmEl) subWpmEl.innerText = `(${cpm} Chars/m)`;
      if (accEl) accEl.innerText = stats.typedLen > 0 ? `${acc}%` : '—';
      if (strEl) strEl.innerHTML = `<div>Words: ${stats.typedWords} / ${stats.totalWords}</div><div>Chars (Strokes): ${stats.typedLen} / ${stats.targetLen}</div>`;
      if (submitBtn) {
        const hasTyped = stats.typedLen > 0;
        submitBtn.disabled = !hasTyped;
        submitBtn.style.opacity = hasTyped ? '1' : '0.5';
        submitBtn.style.cursor = hasTyped ? 'pointer' : 'not-allowed';
      }

      // 👉 REQUIREMENT #6: Trigger Studio Voice Speech for Words, Strokes, or Both
      const speechMode = (document.getElementById('learning-studio-speech-mode-select') || document.getElementById('learning-speech-mode-select'))?.value || 'off';
      if (speechMode !== 'off') {
        const inputEl = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
        const typed = inputEl ? inputEl.value : '';
        const lastTypedChar = typed[typed.length - 1] || '';
        if (speechMode === 'strokes') {
          speakStudioCurrentStrokeNow();
        } else if (speechMode === 'words') {
          if (typed.length === 1 || lastTypedChar === ' ') {
            speakStudioCurrentWordNow();
          }
        } else if (speechMode === 'both') {
          if (typed.length === 1 || lastTypedChar === ' ') {
            speakStudioCurrentWordNow();
          } else {
            speakStudioCurrentStrokeNow();
          }
        }
      }

      if (stats.typedLen >= stats.targetLen && stats.targetLen > 0) {
        if (portalState.learningTimerInterval) {
          clearInterval(portalState.learningTimerInterval);
          portalState.learningTimerInterval = null;
        }
        if (statusBadge) statusBadge.innerText = 'DONE!';
        showToast(`🎉 Lesson Completed! Speed: ${wpm} WPM (${cpm} Chars/m) | Accuracy: ${acc}%`);
      }
    }

window.isKeystrokeLatencyHeatmapEnabled = localStorage.getItem('steno_latency_heatmap_on') !== 'false';

window.keystrokeLatencyStatsMap = {};

window.lastKeystrokeTimestampMs = 0;

window.recentKeystrokeIntervalsMs = [];

export function toggleKeystrokeLatencyHeatmap(isEnabled, source = 'learning') {
      const nextState = typeof isEnabled === 'boolean' ? isEnabled : !window.isKeystrokeLatencyHeatmapEnabled;
      window.isKeystrokeLatencyHeatmapEnabled = nextState;
      try {
        localStorage.setItem('steno_latency_heatmap_on', nextState ? 'true' : 'false');
      } catch (e) {}

      const learnChk = document.getElementById('learning-latency-heatmap-toggle');
      const testChk = document.getElementById('test-latency-heatmap-toggle');
      if (learnChk) learnChk.checked = nextState;
      if (testChk) testChk.checked = nextState;

      // Support both sets of DOM IDs in Learning Studio and Active Test Modal
      const learnPanel = document.getElementById('learning-rhythm-heatmap-panel') || document.getElementById('learning-latency-heatmap-body');
      const learnStateLabel = document.getElementById('learning-heatmap-state-label') || document.getElementById('learning-heatmap-status-badge');
      const learnToggleBtn = document.getElementById('learning-heatmap-toggle-btn');
      const testWrap = document.getElementById('active-test-rhythm-heatmap-bar') || document.getElementById('test-live-latency-heatmap-bar');
      const testToggleBtn = document.getElementById('active-test-heatmap-toggle-btn');

      if (learnPanel) learnPanel.style.display = nextState ? 'flex' : 'none';
      if (learnStateLabel) {
        learnStateLabel.innerText = nextState ? 'ON' : 'OFF';
      }
      if (learnToggleBtn) {
        learnToggleBtn.style.borderColor = nextState ? '#10b981' : '#94a3b8';
        learnToggleBtn.style.color = nextState ? '#059669' : 'var(--text-muted)';
      }
      // 👉 REQUIREMENT #14: Keep Live Keystroke Rhythm section hidden inside active test modal when test is started
      if (testWrap) testWrap.style.display = 'none';
      if (testToggleBtn) testToggleBtn.style.display = 'none';

      if (nextState) {
        renderKeystrokeLatencyHeatmap();
      } else {
        document.querySelectorAll('[id^="vkey-"]').forEach(el => {
          el.style.boxShadow = '0 2px 4px rgba(15,23,42,0.06)';
          el.style.background = 'var(--surface)';
        });
      }
      if (typeof syncUserCloudStateToBackend === 'function') {
        syncUserCloudStateToBackend(true);
      }
      showToast(nextState ? '🔥 Keystroke Rhythm & Finger-Latency Heatmap: ON' : '⏸️ Keystroke Rhythm & Finger-Latency Heatmap: OFF');
    }

export function resetActiveTestKeystrokeTelemetry() {
      window.keystrokeLatencyStatsMap = {};
      window.lastKeystrokeTimestampMs = 0;
      window.recentKeystrokeIntervalsMs = [];
      window._lastKeydownTelemetryAtMs = 0;
      window._lastInputFallbackLen = 0;
      window.lastSubmittedHeatmapIntervals = null;
    }

window.resetActiveTestKeystrokeTelemetry = resetActiveTestKeystrokeTelemetry;

function _commitMeasuredKeystrokeSample(normKey, deltaMs) {
      if (!normKey || !Number.isFinite(deltaMs) || deltaMs < 20 || deltaMs > 2000) return;
      if (!window.keystrokeLatencyStatsMap || typeof window.keystrokeLatencyStatsMap !== 'object') {
        window.keystrokeLatencyStatsMap = {};
      }
      if (!Array.isArray(window.recentKeystrokeIntervalsMs)) {
        window.recentKeystrokeIntervalsMs = [];
      }
      if (!window.keystrokeLatencyStatsMap[normKey]) {
        window.keystrokeLatencyStatsMap[normKey] = { count: 0, totalMs: 0, minMs: deltaMs, maxMs: deltaMs };
      }
      const st = window.keystrokeLatencyStatsMap[normKey];
      st.count += 1;
      st.totalMs += deltaMs;
      if (deltaMs < st.minMs) st.minMs = deltaMs;
      if (deltaMs > st.maxMs) st.maxMs = deltaMs;

      window.recentKeystrokeIntervalsMs.push(deltaMs);
      if (window.recentKeystrokeIntervalsMs.length > 3000) {
        window.recentKeystrokeIntervalsMs.shift();
      }
    }

export function recordKeystrokeLatencyForHeatmap(event, source = 'learning') {
      if (!event || !event.key) return;
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Backspace' || event.key === 'Delete') {
        // Reset timing baseline after correction so deletion gaps don't distort character latency
        window.lastKeystrokeTimestampMs = 0;
        return;
      }
      // Only record genuine printable single-character keys (ignore Shift, Arrow, Enter, Unidentified, etc.)
      if (event.key.length !== 1) return;

      const now = performance.now ? performance.now() : Date.now();
      window._lastKeydownTelemetryAtMs = now;

      if (window.lastKeystrokeTimestampMs > 0) {
        const deltaMs = Math.round(now - window.lastKeystrokeTimestampMs);
        // Ignore unrealistic micro-bounces (<20ms) and reading/audio pauses (>2000ms) instead of fabricating fake 155ms samples
        if (deltaMs >= 20 && deltaMs <= 2000) {
          const normKey = event.key === ' ' ? 'SPACE' : String(event.key).toUpperCase();
          _commitMeasuredKeystrokeSample(normKey, deltaMs);
        }
      }
      window.lastKeystrokeTimestampMs = now;

      if (window.isKeystrokeLatencyHeatmapEnabled && source === 'learning') {
        renderKeystrokeLatencyHeatmap();
      }
    }

export function recordInputCharLatencyFallback(typedStr) {
      const str = String(typedStr || '');
      const prevLen = Number(window._lastInputFallbackLen || 0);
      window._lastInputFallbackLen = str.length;
      if (str.length <= prevLen) {
        if (str.length < prevLen) window.lastKeystrokeTimestampMs = 0;
        return;
      }
      const now = performance.now ? performance.now() : Date.now();
      // If keydown already recorded this keystroke within the last 45ms, avoid double-counting
      if (window._lastKeydownTelemetryAtMs && (now - window._lastKeydownTelemetryAtMs) < 45) {
        return;
      }
      // Mobile / virtual / IME input fallback when keydown reports "Unidentified"
      const addedChar = str.slice(-1);
      if (addedChar && addedChar.length === 1 && addedChar !== '\n' && addedChar !== '\r') {
        if (window.lastKeystrokeTimestampMs > 0) {
          const deltaMs = Math.round(now - window.lastKeystrokeTimestampMs);
          if (deltaMs >= 20 && deltaMs <= 2000) {
            const normKey = addedChar === ' ' ? 'SPACE' : addedChar.toUpperCase();
            _commitMeasuredKeystrokeSample(normKey, deltaMs);
          }
        }
        window.lastKeystrokeTimestampMs = now;
      }
    }

window.recordInputCharLatencyFallback = recordInputCharLatencyFallback;

export function renderKeystrokeLatencyHeatmap() {
      if (!window.isKeystrokeLatencyHeatmapEnabled) return;
      const entries = Object.entries(window.keystrokeLatencyStatsMap || {}).map(([k, v]) => ({
        key: k,
        count: v.count,
        avgMs: Math.round(v.totalMs / Math.max(1, v.count))
      }));

      let overallAvg = 0;
      if (entries.length > 0) {
        const totalAllMs = Object.values(window.keystrokeLatencyStatsMap).reduce((acc, v) => acc + v.totalMs, 0);
        const totalAllCount = Object.values(window.keystrokeLatencyStatsMap).reduce((acc, v) => acc + v.count, 0);
        overallAvg = Math.round(totalAllMs / Math.max(1, totalAllCount));
      }

      let rhythmPct = null;
      const intervals = Array.isArray(window.recentKeystrokeIntervalsMs) ? window.recentKeystrokeIntervalsMs : [];
      if (intervals.length >= 3) {
        const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
        const variance = intervals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / intervals.length;
        const stdDev = Math.sqrt(variance);
        const cv = mean > 0 ? (stdDev / mean) : 0;
        rhythmPct = Math.max(25, Math.min(100, Math.round((1 - Math.min(0.85, cv * 0.75)) * 100)));
      }

      const sortedBySlowest = [...entries].sort((a, b) => b.avgMs - a.avgMs);
      const sortedByFastest = [...entries].sort((a, b) => a.avgMs - b.avgMs);
      const slowestText = sortedBySlowest.slice(0, 3).map(i => `${i.key} (${i.avgMs}ms)`).join(', ') || 'None yet';
      const fastestText = sortedByFastest.slice(0, 3).map(i => `${i.key} (${i.avgMs}ms)`).join(', ') || 'None yet';
      const rhythmDesc = rhythmPct === null
        ? 'Collecting...'
        : (rhythmPct >= 85 ? `${rhythmPct}% Steady` : (rhythmPct >= 65 ? `${rhythmPct}% Moderate` : `${rhythmPct}% Uneven`));

      // Update Learning Studio Heatmap IDs
      const avgEl = document.getElementById('heatmap-avg-latency') || document.getElementById('heatmap-avg-latency-ms');
      const rhyEl = document.getElementById('heatmap-rhythm-score');
      const slowEl = document.getElementById('heatmap-slow-keys') || document.getElementById('heatmap-slowest-key');
      const fastEl = document.getElementById('heatmap-fast-keys');

      if (avgEl) avgEl.innerText = overallAvg > 0 ? `${overallAvg} ms` : '0 ms';
      if (rhyEl) rhyEl.innerText = rhythmDesc;
      if (slowEl) slowEl.innerText = slowestText;
      if (fastEl) fastEl.innerText = fastestText;

      // Update Active Test Modal Heatmap IDs
      const testAvgEl = document.getElementById('active-test-hm-latency') || document.getElementById('test-heatmap-avg-ms');
      const testRhyEl = document.getElementById('active-test-hm-rhythm') || document.getElementById('test-heatmap-rhythm-pct');
      const testSlowEl = document.getElementById('active-test-hm-slowest');
      if (testAvgEl) testAvgEl.innerText = overallAvg > 0 ? `${overallAvg} ms` : '0 ms';
      if (testRhyEl) testRhyEl.innerText = rhythmPct === null ? '—' : `${rhythmPct}%`;
      if (testSlowEl) testSlowEl.innerText = slowestText;

      const renderChipsHtml = (list) => {
        if (list.length === 0) {
          return `<span style="font-size: 11px; color: var(--text-muted);">Type to see per-key latency chips...</span>`;
        }
        return list.slice(0, 14).map(item => {
          const isFast = item.avgMs < 160;
          const isMid = item.avgMs >= 160 && item.avgMs <= 280;
          const bg = isFast ? 'rgba(16,185,129,0.14)' : (isMid ? 'rgba(245,158,11,0.16)' : 'rgba(239,68,68,0.16)');
          const border = isFast ? '#10b981' : (isMid ? '#f59e0b' : '#ef4444');
          const color = isFast ? '#059669' : (isMid ? '#d97706' : '#dc2626');
          return `<span style="display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:6px; font-size:10.5px; font-weight:800; background:${bg}; border:1px solid ${border}; color:${color};">
            <span>${item.key}</span>
            <span style="font-size:9.5px; opacity:0.9;">${item.avgMs}ms</span>
          </span>`;
        }).join('');
      };

      const learnChips = document.getElementById('learning-latency-key-chips');
      const testChips = document.getElementById('active-test-hm-mini-keys') || document.getElementById('test-latency-key-chips');
      if (learnChips) learnChips.innerHTML = renderChipsHtml(sortedBySlowest);
      if (testChips) testChips.innerHTML = renderChipsHtml(sortedBySlowest);

      const adaptiveHintEl = document.getElementById('adaptive-heatmap-suggestion-text');
      if (adaptiveHintEl && sortedBySlowest.length > 0) {
        const topWeakKeys = escapeHtml(sortedBySlowest.slice(0, 5).map(k => k.key).join(', '));
        adaptiveHintEl.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles" style="color: #ea580c;"></i> <strong>Adaptive Lesson Generator:</strong> Detected high finger latency on <strong>[${topWeakKeys}]</strong>. Click <em>"Start Recommended Weak-Key Exercise"</em> to practice a targeted 2-minute drill!`;
      }

      entries.forEach(item => {
        const keyEl = document.getElementById(`vkey-${item.key}`);
        if (keyEl && keyEl.style.background !== 'var(--primary)') {
          if (item.avgMs < 160) {
            keyEl.style.background = 'rgba(16,185,129,0.18)';
          } else if (item.avgMs <= 280) {
            keyEl.style.background = 'rgba(245,158,11,0.20)';
          } else {
            keyEl.style.background = 'rgba(239,68,68,0.22)';
          }
        }
      });
    }

export function ensurePortalDataArrays() {
      if (!Array.isArray(portalState.materialsData)) portalState.materialsData = [];
      if (!Array.isArray(portalState.subtabsData)) portalState.subtabsData = [];
      if (!Array.isArray(portalState.allTestHistoryList)) portalState.allTestHistoryList = [];

      if (portalState.globalData) {
        if (!Array.isArray(portalState.globalData.materials)) portalState.globalData.materials = portalState.materialsData;
        if (!Array.isArray(portalState.globalData.subtabs)) portalState.globalData.subtabs = portalState.subtabsData;
        if (!Array.isArray(portalState.globalData.history)) portalState.globalData.history = portalState.allTestHistoryList;
        if (!Array.isArray(portalState.globalData.userHistory)) portalState.globalData.userHistory = portalState.allTestHistoryList;
        if (!Array.isArray(portalState.globalData.homework)) portalState.globalData.homework = [];
        if (!Array.isArray(portalState.globalData.announcements)) portalState.globalData.announcements = [];
        if (!Array.isArray(portalState.globalData.videos)) portalState.globalData.videos = [];
        if (!Array.isArray(portalState.globalData.adminContacts)) portalState.globalData.adminContacts = [];
      }

      if (!portalState.adminData || typeof portalState.adminData !== 'object') {
        portalState.adminData = {
          users: [],
          materials: portalState.materialsData,
          subtabs: portalState.subtabsData,
          history: portalState.allTestHistoryList,
          logs: [],
          feedback: [],
          banner: { enabled: false, startTime: '', stopTime: '', text: '' },
          evaluationRulesMap: portalState.allEvaluationRules
        };
      } else {
        if (!Array.isArray(portalState.adminData.users)) portalState.adminData.users = [];
        if (!Array.isArray(portalState.adminData.materials)) portalState.adminData.materials = portalState.materialsData;
        if (!Array.isArray(portalState.adminData.subtabs)) portalState.adminData.subtabs = portalState.subtabsData;
        if (!Array.isArray(portalState.adminData.history)) portalState.adminData.history = portalState.allTestHistoryList;
      }
    }

window.currentHindiKeymapLayout = 'inscript';

export const HINDI_KEYMAP_LAYOUTS = {
      inscript: {
        title: '🇮🇳 Mangal Inscript Standard Keymap (Government SSC / CPCT / High Court)',
        rows: [
          ['ौ (q)', 'ै (w)', 'ा (e)', 'ी (r)', 'ू (t)', 'ब (y)', 'ह (u)', 'ग (i)', 'द (o)', 'ज (p)', 'ड ([)', '़ (])'],
          ['ो (a)', 'े (s)', '् (d)', 'ि (f)', 'ु (g)', 'प (h)', 'र (j)', 'क (k)', 'त (l)', 'च (;)', 'ट (\')'],
          ['ं (z)', 'म (x)', 'न (c)', 'व (v)', 'ल (b)', 'स (n)', 'य (m)', ', (,)', '. (.)', 'य (/)']
        ]
      },
      krutidev: {
        title: '🇮🇳 KrutiDev 010 / Remington Traditional Keymap (UPSSSC / Rajasthan / Bihar Steno)',
        rows: [
          ['ु (q)', 'ू (w)', 'म (e)', 'त (r)', 'ज (t)', 'ल (y)', 'न (u)', 'प (i)', 'व (o)', 'च (p)', 'ख् ([)', ', (])'],
          ['ं (a)', 'े (s)', 'क (d)', 'ि (f)', 'ह (g)', 'ी (h)', 'र (j)', 'ा (k)', 'स (l)', 'य (;)', 'श् (\')'],
          ['्र (z)', 'ग (x)', 'ब (c)', 'अ (v)', 'इ (b)', 'द (n)', 'उ (m)', 'ए (,)', 'ण (.)', 'ध् (/)']
        ]
      },
      remington: {
        title: '🇮🇳 Remington Gail (Unicode) Keymap (SSC / AIIMS / Central Exams)',
        rows: [
          ['ु (q)', 'ू (w)', 'म (e)', 'त (r)', 'ज (t)', 'ल (y)', 'न (u)', 'प (i)', 'व (o)', 'च (p)', 'क्ष ([)', 'द्व (])'],
          ['ं (a)', 'े (s)', 'क (d)', 'ि (f)', 'ह (g)', 'ी (h)', 'र (j)', 'ा (k)', 'स (l)', 'य (;)', 'श (\')'],
          ['्र (z)', 'ग (x)', 'ब (c)', 'अ (v)', 'इ (b)', 'द (n)', 'उ (m)', 'ए (,)', 'ण (.)', 'ध (/)']
        ]
      }
    };

export function renderHindiKeymapOverlayBox(targetId) {
      const box = document.getElementById(targetId);
      if (!box) return;
      const layoutKey = window.currentHindiKeymapLayout || 'inscript';
      const layout = HINDI_KEYMAP_LAYOUTS[layoutKey] || HINDI_KEYMAP_LAYOUTS.inscript;

      const safeTargetId = escapeHtml(String(targetId || '').replace(/[^a-zA-Z0-9_-]/g, ''));

      box.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px;">
          <strong style="font-size: 12px; color: #6d28d9;">${escapeHtml(layout.title)}</strong>
          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn btn-sm ${layoutKey === 'inscript' ? 'btn-primary' : 'btn-secondary'}" style="padding: 2px 9px; font-size: 10.5px;" onclick="switchHindiKeymapLayout('inscript', '${safeTargetId}')">Mangal Inscript</button>
            <button type="button" class="btn btn-sm ${layoutKey === 'krutidev' ? 'btn-primary' : 'btn-secondary'}" style="padding: 2px 9px; font-size: 10.5px;" onclick="switchHindiKeymapLayout('krutidev', '${safeTargetId}')">KrutiDev 010</button>
            <button type="button" class="btn btn-sm ${layoutKey === 'remington' ? 'btn-primary' : 'btn-secondary'}" style="padding: 2px 9px; font-size: 10.5px;" onclick="switchHindiKeymapLayout('remington', '${safeTargetId}')">Remington Gail</button>
          </div>
        </div>
        <div style="display: flex; flex-direction: column; gap: 5px; align-items: center;">
          ${layout.rows.map(row => `
            <div style="display: flex; gap: 5px; flex-wrap: wrap; justify-content: center;">
              ${row.map(k => `<span style="padding: 4px 8px; border-radius: 6px; background: var(--background); border: 1px solid var(--border); font-size: 12px; font-weight: 800; color: var(--secondary); box-shadow: 0 1px 2px rgba(0,0,0,0.05);">${escapeHtml(k)}</span>`).join('')}
            </div>
          `).join('')}
        </div>
      `;
    }

export function switchHindiKeymapLayout(layoutKey, targetId) {
      window.currentHindiKeymapLayout = layoutKey;
      ['learning-hindi-keymap-overlay', 'typingtest-hindi-keymap-overlay', 'modal-hindi-keymap-overlay'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.style.display !== 'none') renderHindiKeymapOverlayBox(id);
      });
      if (targetId) renderHindiKeymapOverlayBox(targetId);
    }
window.switchHindiKeymapLayout = switchHindiKeymapLayout;

export function toggleHindiKeymapOverlay(context = 'learning') {
      const idMap = {
        learning: 'learning-hindi-keymap-overlay',
        typingtest: 'typingtest-hindi-keymap-overlay',
        modal: 'modal-hindi-keymap-overlay'
      };
      const targetId = idMap[context] || 'learning-hindi-keymap-overlay';
      const box = document.getElementById(targetId);
      if (!box) return;
      const isHidden = box.style.display === 'none' || !box.style.display;
      box.style.display = isHidden ? 'block' : 'none';
      if (isHidden) {
        renderHindiKeymapOverlayBox(targetId);
        showToast('🇮🇳 Hindi Character Keymap Overlay enabled!');
      }
    }

'use strict';

window.__keystrokeLatencyStatsMap = window.keystrokeLatencyStatsMap || (window.keystrokeLatencyStatsMap = {});

window.__lastLearningKeystrokeTs = 0;

window.renderKeystrokeRhythmHeatmap = function() {
    const grid = document.getElementById('keystroke-rhythm-heatmap-grid');
    if (!grid) return;
    const stats = window.__keystrokeLatencyStatsMap || {};
    const keys = Object.keys(stats);
    if (keys.length === 0) {
      grid.innerHTML = '<span style="color:var(--text-muted); font-size:11px;">Start typing in the Touch-Typing Studio box above to see your live per-key speed &amp; hesitation latency (ms)...</span>';
      return;
    }
    grid.innerHTML = keys.map(k => {
      const entry = stats[k];
      const avgMs = Math.round(entry.totalMs / Math.max(1, entry.count));
      let bg = 'rgba(16,185,129,0.14)';
      let border = 'rgba(16,185,129,0.4)';
      let col = '#059669';
      if (avgMs > 280) {
        bg = 'rgba(239,68,68,0.14)';
        border = 'rgba(239,68,68,0.4)';
        col = '#dc2626';
      } else if (avgMs >= 160) {
        bg = 'rgba(245,158,11,0.15)';
        border = 'rgba(245,158,11,0.4)';
        col = '#d97706';
      }
      const dispKey = k === ' ' ? 'SPACE' : escapeHtml(String(k).toUpperCase());
      return `<span style="padding:3px 8px; border-radius:6px; background:${bg}; border:1px solid ${border}; color:${col}; font-weight:800; font-size:11px; font-family:monospace;">${dispKey}: ${avgMs}ms</span>`;
    }).join('');
  };

window.resetKeystrokeRhythmHeatmap = function() {
    window.__keystrokeLatencyStatsMap = {};
    window.__lastLearningKeystrokeTs = 0;
    window.renderKeystrokeRhythmHeatmap();
  };

document.addEventListener('keydown', function(e) {
    if (!e || !e.target || e.target.id !== 'learning-user-input') return;
    if (e.isComposing || e.keyCode === 229 || e.key === 'Unidentified') return;
    const prac = document.getElementById('learning-studio-screen-practice');
    if (!prac || prac.style.display === 'none') return;
    if (e.key && e.key.length === 1) {
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (window.__lastLearningKeystrokeTs > 0) {
        const delta = now - window.__lastLearningKeystrokeTs;
        if (delta > 15 && delta < 2500) {
          const k = e.key.toLowerCase();
          if (!window.__keystrokeLatencyStatsMap[k]) {
            window.__keystrokeLatencyStatsMap[k] = { totalMs: 0, count: 0 };
          }
          window.__keystrokeLatencyStatsMap[k].totalMs += delta;
          window.__keystrokeLatencyStatsMap[k].count += 1;
          if (!window.__rpRhythmHeatmapRaf) {
            window.__rpRhythmHeatmapRaf = requestAnimationFrame(() => {
              window.__rpRhythmHeatmapRaf = null;
              if (typeof window.renderKeystrokeRhythmHeatmap === 'function') {
                window.renderKeystrokeRhythmHeatmap();
              }
            });
          }
        }
      }
      window.__lastLearningKeystrokeTs = now;
    }
  });

export const FAKE_INJECTED_RULE_KEYS = [
    'typingtest_SSC_CGL_CHSL',
    'typingtest_High_Court_Civil_Court',
    'typingtest_High_Court_Typing',
    'typingtest_Bihar_Beltron_BSSC',
    'audio_SSC_Steno_Grade_C_D',
    'audio_High_Court_Steno',
    'pitman_Parliament_Reporter',
    'pitman_SSC_Steno_Shorthand'
  ];

export function purgeFakeInjectedRules() {
    if (typeof portalState.allEvaluationRules === 'object' && portalState.allEvaluationRules) {
      let modified = false;
      FAKE_INJECTED_RULE_KEYS.forEach(k => {
        if (portalState.allEvaluationRules[k]) {
          delete portalState.allEvaluationRules[k];
          modified = true;
        }
      });
      if (modified) {
        window.allEvaluationRules = portalState.allEvaluationRules;
        try {
          const serialized = JSON.stringify(portalState.allEvaluationRules);
          localStorage.setItem('steno_all_eval_rules', serialized);
          localStorage.setItem('rp_eval_rules_cache_v1', serialized);
        } catch (e) {}
      }
    }
  }

// #14 Toggle Video Courses Auto-Play Next Lecture preference
window.toggleVideoAutoPlayNext = function(checked) {
  try {
    localStorage.setItem(VIDEO_AUTOPLAY_NEXT_KEY, checked ? '1' : '0');
  } catch (_e) {}
  if (typeof showToast === 'function') {
    showToast(checked ? 'Auto-play next lecture enabled (5s countdown).' : 'Auto-play next lecture turned off.');
  }
};


