// @ts-nocheck
/**
 * RP Skill Portal — Buy Batches & Member Plans, UPI Checkout, Coupons, Receipts & Ledgers
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { onDomReady } from '../core/domReady.ts';
import { escapeHtml, formatHumanReadableDate, formatLocalDate } from '../utils/formatting.ts';
import { filterEligibleCouponsForPlan, isCouponEligibleForBatch, normalizeCouponTargetBatches, normalizePlanIncludedBooks } from '../utils/feeMath.ts';
import { SPECIAL_COURSE_MODULES, SPECIAL_COURSE_MODULE_KEYS, buildStudentTabsWithSpecialCourses, getBatchAdmissionStateFromMeta, getRestrictedAdminBatchScope, isBatchEnrollmentClosedFromMeta, resolvePlanAllowedModules } from '../utils/permissions.ts';
import { getInstituteBatchesList, getUserAssignedBatchesList, loadAdminData, safeNotify, saveInstituteBatchesList, userHasBatchAssigned } from './adminPanel.js';
import { applyStudentPortalTabPermissions, closeAllDeviceNavMenu, navigateTo } from './authAndNavigation.js';
import { apiCall, filterRecordsForCurrentUser, mountServerPaginationToolbar, rpWithActionLock, showToast, syncPublicHeaderThemeToggle } from './apiAndCore.js';
import { computeGstInvoiceBreakdown } from '../utils/enterpriseHelpers.ts';
import { formatInr, sanitizePdfText } from '../utils/portalStats.ts';
import { ensureRazorpay } from '../utils/lazyScripts.ts';

let _rpGatewayConfigCache = null;
let _rpGatewayConfigPromise = null;

async function fetchPaymentGatewayConfig(forceRefresh = false) {
  if (typeof window === 'undefined' || !window.location || window.location.protocol === 'file:') {
    return { enabled: false, provider: 'razorpay', keyId: '', webhookConfigured: false };
  }
  const now = Date.now();
  if (!forceRefresh && _rpGatewayConfigCache && (now - _rpGatewayConfigCache.fetchedAt) < 60000) {
    return _rpGatewayConfigCache.data;
  }
  if (_rpGatewayConfigPromise && !forceRefresh) return _rpGatewayConfigPromise;
  _rpGatewayConfigPromise = (async () => {
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
      const resp = await fetch('/api/payment-gateway/config', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (timer) clearTimeout(timer);
      if (!resp.ok) throw new Error('Gateway config unavailable');
      const json = await resp.json();
      const data = {
        enabled: Boolean(json && json.enabled && json.keyId),
        provider: String((json && json.provider) || 'razorpay'),
        keyId: String((json && json.keyId) || ''),
        webhookConfigured: Boolean(json && json.webhookConfigured),
      };
      _rpGatewayConfigCache = { fetchedAt: Date.now(), data };
      return data;
    } catch {
      const fallback = { enabled: false, provider: 'razorpay', keyId: '', webhookConfigured: false };
      _rpGatewayConfigCache = { fetchedAt: Date.now(), data: fallback };
      return fallback;
    } finally {
      _rpGatewayConfigPromise = null;
    }
  })();
  return _rpGatewayConfigPromise;
}

function getBatchAdmissionStateClient(batchName) {
  const metaMap = (window.rpBatchMetaMap && typeof window.rpBatchMetaMap === 'object' && Object.keys(window.rpBatchMetaMap).length > 0)
    ? window.rpBatchMetaMap
    : ((portalState.globalData && portalState.globalData.batchMetaMap) || (portalState.adminData && portalState.adminData.batchMetaMap) || {});
  return getBatchAdmissionStateFromMeta(batchName, metaMap);
}

function isBatchEnrollmentClosedClient(batchName) {
  const metaMap = (window.rpBatchMetaMap && typeof window.rpBatchMetaMap === 'object' && Object.keys(window.rpBatchMetaMap).length > 0)
    ? window.rpBatchMetaMap
    : ((portalState.globalData && portalState.globalData.batchMetaMap) || (portalState.adminData && portalState.adminData.batchMetaMap) || {});
  return isBatchEnrollmentClosedFromMeta(batchName, metaMap);
}

function formatSpecialCoursesSummaryText(rawMods) {
  const effectiveKeys = resolvePlanAllowedModules(rawMods);
  if (effectiveKeys.length === 0) {
    return '0 of 7 Special Courses (Batch Core Only)';
  }
  if (effectiveKeys.length >= SPECIAL_COURSE_MODULE_KEYS.length) {
    return 'All 7 Special Courses';
  }
  return effectiveKeys.map((k) => {
    const found = SPECIAL_COURSE_MODULES.find((m) => m.key === k);
    return found ? found.shortLabel : k;
  }).join(', ');
}

const SPECIAL_COURSE_ICONS = {
  audio: 'fa-headphones-simple',
  pitman: 'fa-book-open',
  words: 'fa-spell-check',
  typingtest: 'fa-keyboard',
  cbttest: 'fa-laptop-code',
  videocourse: 'fa-circle-play',
  pdf: 'fa-file-pdf'
};

function resolveEffectivePlanModules(rawMods) {
  return resolvePlanAllowedModules(rawMods);
}

function renderSpecialCoursesBadgesHtml(rawMods) {
  const effectiveKeys = resolveEffectivePlanModules(rawMods);
  const effectiveList = SPECIAL_COURSE_MODULES.filter((m) => effectiveKeys.includes(m.key));
  if (effectiveList.length === 0) {
    return `<div class="rp-plan-courses-block" style="margin-top:7px;">
      <span class="rp-plan-course-summary-line is-none">
        <i class="fa-solid fa-circle-info"></i> Batch Core Only (0 of ${SPECIAL_COURSE_MODULES.length} Special Courses)
      </span>
    </div>`;
  }
  const chips = effectiveList.map((m) => {
    const icon = SPECIAL_COURSE_ICONS[m.key] || 'fa-check';
    return `<span class="rp-plan-course-tag"><i class="fa-solid ${icon}" style="color:var(--primary); font-size:10px;"></i> ${escapeHtml(m.label)}</span>`;
  }).join('');
  return `<div class="rp-plan-courses-block" style="margin-top:7px;">
    <div style="font-size:11px; font-weight:800; color:var(--text-muted);">
      <i class="fa-solid fa-graduation-cap" style="color:var(--primary);"></i> Available Courses (${effectiveList.length} of ${SPECIAL_COURSE_MODULES.length}):
    </div>
    <div class="rp-plan-courses-inline-list">${chips}</div>
  </div>`;
}

function resolveAdminBookCatalogForFees() {
  const pool = (portalState.adminData && Array.isArray(portalState.adminData.booksCatalog) && portalState.adminData.booksCatalog.length > 0)
    ? portalState.adminData.booksCatalog
    : (Array.isArray(portalState.booksCatalog) ? portalState.booksCatalog : []);
  return pool.map((b) => {
    const id = String(b.bookId || b.id || b.BookID || '').trim();
    const title = String(b.title || b.Title || id || 'Untitled Book').trim();
    const fmt = String(b.formatType || b.FormatType || 'both').toLowerCase().trim();
    const stock = Math.max(0, Number(b.stockQty ?? b.StockQty ?? 0) || 0);
    const vRaw = b.virtualAvailable !== undefined ? b.virtualAvailable : (b.VirtualAvailable !== undefined ? b.VirtualAvailable : true);
    const vAvail = vRaw !== false && !['no', 'false', '0', 'unavailable'].includes(String(vRaw).toLowerCase().trim());
    return { bookId: id, title, formatType: fmt, stockQty: stock, virtualAvailable: vAvail };
  }).filter((b) => b.bookId);
}

function lookupPlanIncludedBooksFromCfg(cfg, feeType, batchName, mainOrPlanName) {
  if (!cfg || typeof cfg !== 'object') return [];
  const normType = String(feeType || 'batch').toLowerCase().includes('member') ? 'member' : 'batch';
  const targetName = String(mainOrPlanName || '').trim().toLowerCase();
  if (normType === 'member') {
    const mp = (cfg.memberPlans || []).find((p) => {
      const nm = String(p.name || '').trim().toLowerCase();
      return nm && (nm === targetName || targetName.startsWith(nm + ' —') || targetName.startsWith(nm + ' -') || targetName.startsWith(nm + ' ('));
    });
    return mp ? normalizePlanIncludedBooks(mp.includedBooks) : [];
  }
  const plans = (cfg.batchPlans && cfg.batchPlans[batchName]) ? cfg.batchPlans[batchName] : [];
  const bp = plans.find((p) => String(p.name || '').trim().toLowerCase() === targetName) || plans[0];
  return bp ? normalizePlanIncludedBooks(bp.includedBooks) : [];
}

function renderIncludedBooksBadgesHtml(rawBooks) {
  const list = normalizePlanIncludedBooks(rawBooks);
  if (list.length === 0) return '';
  const catalog = resolveAdminBookCatalogForFees();
  const chips = list.map((item) => {
    const cat = catalog.find((c) => c.bookId.toLowerCase() === item.bookId.toLowerCase());
    const label = (cat && cat.title) ? cat.title : item.title;
    const isBoth = item.formatType === 'both';
    const isPhys = item.formatType === 'physical';
    const icon = isBoth ? 'fa-book-open' : (isPhys ? 'fa-box' : 'fa-file-pdf');
    const fmtText = isBoth ? 'Virtual + Physical' : (isPhys ? 'Physical Copy' : 'Virtual eBook');
    const borderCol = isBoth ? 'rgba(79,70,229,0.35)' : (isPhys ? 'rgba(217,119,6,0.35)' : 'rgba(13,148,136,0.35)');
    const bgCol = isBoth ? 'rgba(79,70,229,0.08)' : (isPhys ? 'rgba(245,158,11,0.08)' : 'rgba(13,148,136,0.08)');
    const txtCol = isBoth ? '#4f46e5' : (isPhys ? '#b45309' : '#0f766e');
    return `<span class="rp-plan-book-tag" style="border:1px solid ${borderCol}; background:${bgCol}; color:${txtCol};"><i class="fa-solid ${icon}" style="font-size:10px; flex-shrink:0;"></i> <span>${escapeHtml(label)}</span> <span class="rp-plan-book-fmt">${fmtText}</span></span>`;
  }).join('');
  return `<div class="rp-plan-courses-block" style="margin-top:7px;">
    <div style="font-size:11px; font-weight:800; color:var(--text-muted);">
      <i class="fa-solid fa-book-open" style="color:#0d9488;"></i> Bundled Books Included (${list.length}):
    </div>
    <div class="rp-plan-courses-inline-list">${chips}</div>
  </div>`;
}

function renderPlanIncludedBooksSelectorHtml(prefixCls, selectedBooks) {
  const catalog = resolveAdminBookCatalogForFees();
  const currentList = normalizePlanIncludedBooks(selectedBooks);
  const selectedById = {};
  currentList.forEach((b) => {
    selectedById[b.bookId.toLowerCase()] = b;
  });
  const missingManual = currentList.filter((b) => !catalog.some((c) => c.bookId.toLowerCase() === b.bookId.toLowerCase()));
  if (catalog.length === 0 && missingManual.length === 0) {
    return `<div style="font-size:11.5px; color:var(--text-muted);">No books found in RP Book Store yet. Add books under <strong>Admin → RP Book Store</strong> to bundle them with plans.</div>`;
  }
  const combined = [
    ...catalog,
    ...missingManual.map((m) => ({ bookId: m.bookId, title: m.title, formatType: 'both', stockQty: 0, virtualAvailable: true }))
  ];
  return `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:8px;">
      ${combined.map((bk) => {
        const sel = selectedById[bk.bookId.toLowerCase()];
        const isChecked = Boolean(sel);
        const defaultFmt = sel
          ? sel.formatType
          : ((bk.formatType === 'physical') ? 'physical' : 'virtual');
        const stockHint = (bk.formatType === 'physical' || bk.formatType === 'both')
          ? `Stock: ${bk.stockQty}`
          : 'eBook Only';
        const virtHint = (bk.formatType === 'virtual' || bk.formatType === 'both')
          ? (bk.virtualAvailable ? 'eBook Ready' : 'eBook Unavailable')
          : 'No eBook';
        return `
          <div class="rp-plan-book-row ${isChecked ? 'is-checked' : ''}" style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 9px; border-radius:8px; border:1px solid ${isChecked ? 'var(--primary)' : 'var(--border)'}; background:var(--surface);">
            <label style="display:flex; align-items:flex-start; gap:7px; margin:0; cursor:pointer; flex:1; min-width:0;">
              <input type="checkbox" class="adm-${prefixCls}-book-cb" value="${escapeHtml(bk.bookId)}" data-book-title="${escapeHtml(bk.title)}" ${isChecked ? 'checked' : ''} onchange="const row=this.closest('.rp-plan-book-row'); if(row){ row.classList.toggle('is-checked', this.checked); row.style.borderColor=this.checked?'var(--primary)':'var(--border)'; }" style="margin-top:3px;">
              <span style="min-width:0;">
                <span style="display:block; font-size:11.5px; font-weight:800; color:var(--secondary); line-height:1.25;">${escapeHtml(bk.title)}</span>
                <span style="display:block; font-size:10px; color:var(--text-muted); margin-top:1px;">${escapeHtml(virtHint)} · ${escapeHtml(stockHint)}</span>
              </span>
            </label>
            <select class="form-control adm-${prefixCls}-book-fmt" style="width:auto; min-width:118px; min-height:28px; padding:3px 6px; margin:0; font-size:11px;">
              <option value="virtual" ${defaultFmt === 'virtual' ? 'selected' : ''}>Virtual eBook</option>
              <option value="physical" ${defaultFmt === 'physical' ? 'selected' : ''}>Physical Copy</option>
              <option value="both" ${defaultFmt === 'both' ? 'selected' : ''}>Virtual + Physical (Both)</option>
            </select>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

const COMPARE_REATTEMPT_SECTIONS = [
  { key: 'cbttest', label: 'CBT' },
  { key: 'typingtest', label: 'Typing' },
  { key: 'pitman', label: 'Pitman' },
  { key: 'audio', label: 'Audio' }
];

function formatPlanReattemptCompareHtml(modulesSet, scopeLabel) {
  const set = modulesSet instanceof Set ? modulesSet : new Set(resolveEffectivePlanModules(modulesSet));
  const unlocked = COMPARE_REATTEMPT_SECTIONS.filter((s) => set.has(s.key));
  const locked = COMPARE_REATTEMPT_SECTIONS.filter((s) => !set.has(s.key));
  if (unlocked.length === 0) {
    return `<span style="color:#dc2626; font-weight:700;"><i class="fa-solid fa-lock"></i> Locked (0 Test Sections Opened)</span>`;
  }
  if (unlocked.length < COMPARE_REATTEMPT_SECTIONS.length) {
    return `<span style="color:#059669; font-weight:700;"><i class="fa-solid fa-rotate"></i> Opened Only: ${escapeHtml(unlocked.map((s) => s.label).join(', '))}</span><div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">Includes ${escapeHtml(scopeLabel)} + Free Batch (RP-Trial) + All-Batch · No reattempt in locked (${escapeHtml(locked.map((s) => s.label).join(', '))})</div>`;
  }
  return `<span style="color:#059669; font-weight:700;"><i class="fa-solid fa-rotate"></i> Opened Sections: CBT, Typing, Pitman, Audio</span><div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">Includes ${escapeHtml(scopeLabel)} + Free Batch (RP-Trial) + All-Batch tests</div>`;
}


export let _selectedStudentFeePlan = null;

export let _activeBuyPlansSubtab = 'plans';

export let _studentHistoryFilter = 'ALL';

export let _studentHistorySearch = '';

export let _adminFeeBuilderState = null;

export let _activePrintableReceiptRecord = null;

export const MEMBER_SCOPE_LABELS = {
    'ALL_PAST_CURRENT_UPCOMING': 'All Batches (Past + Current + Upcoming)',
    'ALL_EXISTING_ONLY': 'All Existing Batches Only (Excludes Future)',
    'CURRENT_AND_UPCOMING': 'Current & All Upcoming Batches',
    'CUSTOM_SELECTED': 'Specific Selected Batches'
  };

export function normalizeFeeStatusDisplay(rawStatus) {
    const s = String(rawStatus || 'Pending').trim().toLowerCase();
    if (s === 'approved' || s === 'verified' || s === 'paid') return 'Approved';
    if (s === 'rejected' || s === 'declined' || s === 'failed') return 'Rejected';
    return 'Pending';
  }

export function renderFeeStatusBadgeHtml(rawStatus) {
    const st = normalizeFeeStatusDisplay(rawStatus);
    const cls = st === 'Approved' ? 'is-approved' : (st === 'Rejected' ? 'is-rejected' : 'is-pending');
    const icon = st === 'Approved' ? 'fa-circle-check' : (st === 'Rejected' ? 'fa-circle-xmark' : 'fa-clock');
    return `<span class="rp-fee-status-badge ${cls}"><i class="fa-solid ${icon}"></i> ${st}</span>`;
  }

export function inferBillingCycle(rawCycle, rawName, validityDays) {
    const c = String(rawCycle || '').trim();
    if (c) {
      const cLow = c.toLowerCase();
      if (cLow.includes('till batch') || cLow.includes('batch validity') || cLow.includes('till validity')) {
        return 'Till Batch Validity';
      }
      return c;
    }
    const nm = String(rawName || '').toLowerCase();
    if (nm.includes('till batch') || nm.includes('batch validity') || nm.includes('till validity')) {
      return 'Till Batch Validity';
    }
    const d = Number(validityDays || 0) || 0;
    if (nm.includes('month') || d === 28 || d === 30 || d === 31) return 'Monthly';
    if (nm.includes('quarter') || nm.includes('3 month') || d === 90 || d === 91 || d === 92) return 'Quarterly';
    if (nm.includes('half') || nm.includes('6 month') || d === 180 || d === 182 || d === 183) return 'Half-Yearly';
    if (nm.includes('annual') || nm.includes('year') || nm.includes('12 month') || d >= 360) return 'Annual';
    return 'Custom';
  }

export function getBatchValidityYmdForFee(batchName) {
    const target = String(batchName || '').trim().toLowerCase();
    if (!target || target === 'rp-trail') return '';
    const normalizeYmd = (raw) => {
      return formatLocalDate(raw);
    };
    const maps = [
      typeof window !== 'undefined' ? window.rpBatchMetaMap : null,
      portalState.adminData?.batchMetaMap,
      portalState.globalData?.batchMetaMap
    ];
    for (const mp of maps) {
      if (!mp || typeof mp !== 'object') continue;
      for (const k of Object.keys(mp)) {
        if (String(k || '').trim().toLowerCase() === target) {
          const ymd = normalizeYmd(mp[k]?.validityDate);
          if (ymd) return ymd;
        }
      }
    }
    if (typeof window !== 'undefined' && typeof window.getBatchValidityMap === 'function') {
      try {
        const vMap = window.getBatchValidityMap() || {};
        for (const k of Object.keys(vMap)) {
          if (String(k || '').trim().toLowerCase() === target) {
            const ymd = normalizeYmd(vMap[k]);
            if (ymd) return ymd;
          }
        }
      } catch (_e) {}
    }
    return '';
  }

export function computeBatchValidityPlanInfo(batchName) {
    const validityDate = getBatchValidityYmdForFee(batchName);
    if (!validityDate) return { validityDate: '', days: 0, isExpired: false };
    const endMs = new Date(`${validityDate}T23:59:59`).getTime();
    if (Number.isNaN(endMs)) return { validityDate: '', days: 0, isExpired: false };
    const diffMs = endMs - Date.now();
    return {
      validityDate,
      days: Math.max(1, Math.ceil(diffMs / 86400000)),
      isExpired: diffMs <= 0
    };
  }

export function resolveEffectiveBatchPlanValidity(batchName, plan) {
    const cycle = inferBillingCycle(plan?.cycle, plan?.name, plan?.validityDays);
    const fallbackDays = Math.max(1, Number(plan?.validityDays || 90) || 90);
    if (cycle === 'Till Batch Validity') {
      const info = computeBatchValidityPlanInfo(batchName);
      if (info.validityDate) {
        const prettyDate = formatHumanReadableDate(info.validityDate) || info.validityDate;
        return {
          isTillBatchValidity: true,
          cycle,
          validityDate: info.validityDate,
          days: info.days,
          displayText: `Valid till ${prettyDate} (${info.days}d)`
        };
      }
      return {
        isTillBatchValidity: true,
        cycle,
        validityDate: '',
        days: fallbackDays,
        displayText: `${fallbackDays} days validity (Batch Validity)`
      };
    }
    return {
      isTillBatchValidity: false,
      cycle,
      validityDate: '',
      days: fallbackDays,
      displayText: `${fallbackDays} days validity`
    };
  }

function formatCleanPlanCopy(rawText) {
    const s = String(rawText || '').trim();
    if (!s) return '';
    return s
      .replace(/\bMonth Access Plan\b/gi, 'Monthly Access Plan')
      .replace(/\b([0-9]+)\s*Month Access Plan\b/gi, '$1-Month Access Plan');
  }

function computeCycleSavingsPercent(opt, allOptions) {
    if (!opt || !Array.isArray(allOptions) || allOptions.length < 2) return 0;
    const amt = Number(opt.amount || 0);
    const days = Number(opt.validityDays || 0);
    if (amt <= 0 || days <= 0) return 0;
    const paidOpts = allOptions.filter((o) => Number(o && o.amount || 0) > 0 && Number(o && o.validityDays || 0) > 0);
    if (paidOpts.length < 2) return 0;
    let baseOpt = paidOpts[0];
    paidOpts.forEach((o) => {
      if (Number(o.validityDays) < Number(baseOpt.validityDays)) baseOpt = o;
    });
    if (!baseOpt || days <= Number(baseOpt.validityDays)) return 0;
    const baseRatePerDay = Number(baseOpt.amount) / Number(baseOpt.validityDays);
    const curRatePerDay = amt / days;
    if (baseRatePerDay <= 0 || curRatePerDay >= baseRatePerDay) return 0;
    const pct = Math.round((1 - (curRatePerDay / baseRatePerDay)) * 100);
    return pct >= 5 && pct <= 90 ? pct : 0;
  }

export function normalizeIncludedBatchesArray(raw) {
    if (Array.isArray(raw)) {
      return Array.from(new Set(raw.map((x) => String(x || '').trim()).filter(Boolean)));
    }
    return Array.from(new Set(String(raw || '').split(',').map((x) => x.trim()).filter(Boolean)));
  }

function _isCurrentCallerRestrictedAdmin() {
    const cu = portalState.currentUser;
    if (!cu || String(cu.role || cu.Role || '').toLowerCase().trim() !== 'admin') return false;
    const raw = String(cu.adminPermissions || cu.AdminPermissions || '').trim();
    if (!raw || raw.toUpperCase() === 'ALL' || raw === '*' || raw === '-') return false;
    return /;(BATCHES|MAT_BATCHES|MAT_BLOCKED)=/i.test(raw);
  }

export function getAllAvailableFeeBatches(extraBatchPlansObj) {
    const isRestrictedAdm = _isCurrentCallerRestrictedAdmin();
    const fromCatalog = [
      ...((portalState.globalData && Array.isArray(portalState.globalData.catalogBatches)) ? portalState.globalData.catalogBatches : []),
      ...((portalState.adminData && Array.isArray(portalState.adminData.catalogBatches)) ? portalState.adminData.catalogBatches : [])
    ];
    const fromGlobal = (portalState.globalData && Array.isArray(portalState.globalData.instituteBatches)) ? portalState.globalData.instituteBatches : [];
    const fromAdmin = (!isRestrictedAdm && portalState.adminData && Array.isArray(portalState.adminData.instituteBatches)) ? portalState.adminData.instituteBatches : [];
    const fromInst = (!isRestrictedAdm && typeof getInstituteBatchesList === 'function') ? getInstituteBatchesList() : [];
    const fromCfg = (extraBatchPlansObj && typeof extraBatchPlansObj === 'object') ? Object.keys(extraBatchPlansObj) : [];
    const combined = [...fromCatalog, ...fromGlobal, ...fromAdmin, ...fromInst, ...fromCfg];
    const seenLow = new Set();
    const out = [];
    combined.forEach((raw) => {
      const clean = String(raw || '').trim();
      const low = clean.toLowerCase();
      if (!clean || low === 'rp-trail' || low === 'rp-trial' || low === 'general batch' || low === 'free tier' || low === 'all' || low === 'all_batches' || seenLow.has(low)) return;
      seenLow.add(low);
      out.push(clean);
    });
    return out;
  }

export function resolvePlanIncludedBatches(plan, availableBatches) {
    const allBatches = Array.isArray(availableBatches) ? availableBatches : getAllAvailableFeeBatches();
    const sc = String((plan && plan.accessScope) || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase().trim();
    const selected = normalizeIncludedBatchesArray(plan ? plan.includedBatches : []);
    const incUpc = Boolean(plan && plan.includeUpcoming);
    if (sc === 'CUSTOM_SELECTED') {
      if (selected.length === 0) {
        return {
          scopeLabel: MEMBER_SCOPE_LABELS.CUSTOM_SELECTED,
          batches: [],
          suffix: incUpc ? '+ All Upcoming Batches' : '',
          displayText: incUpc ? 'Upcoming Batches Only (No existing batch selected)' : 'No batches selected yet'
        };
      }
      return {
        scopeLabel: MEMBER_SCOPE_LABELS.CUSTOM_SELECTED,
        batches: selected,
        suffix: incUpc ? '+ Future Upcoming Batches' : '',
        displayText: selected.join(', ') + (incUpc ? ' + Future Upcoming Batches' : '')
      };
    }
    if (sc === 'ALL_EXISTING_ONLY') {
      return {
        scopeLabel: MEMBER_SCOPE_LABELS.ALL_EXISTING_ONLY,
        batches: allBatches,
        suffix: '(Excludes Future Batches)',
        displayText: (allBatches.length ? allBatches.join(', ') : 'All Current Institute Batches') + ' (No Future Batches)'
      };
    }
    if (sc === 'CURRENT_AND_UPCOMING') {
      const list = selected.length ? selected : allBatches;
      return {
        scopeLabel: MEMBER_SCOPE_LABELS.CURRENT_AND_UPCOMING,
        batches: list,
        suffix: '+ All Upcoming Batches',
        displayText: (list.length ? list.join(', ') : 'Current Batches') + ' + All Upcoming Batches'
      };
    }
    return {
      scopeLabel: MEMBER_SCOPE_LABELS.ALL_PAST_CURRENT_UPCOMING,
      batches: allBatches,
      suffix: '+ All Past & Upcoming Batches',
      displayText: (allBatches.length ? allBatches.join(', ') + ' + ' : '') + 'All Past & Upcoming Batches'
    };
  }

export function normalizeMemberBillingOptionsClient(mp, planIdx = 0) {
    const rawList = Array.isArray(mp && mp.billingOptions) && mp.billingOptions.length > 0
      ? mp.billingOptions
      : (Array.isArray(mp && mp.plans) && mp.plans.length > 0 ? mp.plans : []);
    const clean = rawList.map((opt, oIdx) => {
      const amt = Math.max(0, Number(opt.amount !== undefined ? opt.amount : (opt.fee || 0)) || 0);
      const days = Math.max(1, Number(opt.validityDays || 30) || 30);
      const cycle = inferBillingCycle(opt.cycle, opt.label || opt.name, days);
      const label = String(opt.label || opt.name || (cycle === 'Custom' ? `Option ${oIdx + 1}` : cycle)).trim();
      return {
        id: String(opt.id || `MO-${planIdx + 1}-${oIdx + 1}`),
        cycle,
        label,
        amount: amt,
        validityDays: days,
        note: String(opt.note || opt.description || '').trim(),
        allowInstallments: Boolean(opt.allowInstallments),
        installmentCount: Math.max(2, Math.min(4, Number(opt.installmentCount || 2) || 2)),
        firstInstallmentPercent: Math.max(20, Math.min(80, Number(opt.firstInstallmentPercent || 50) || 50))
      };
    });
    if (clean.length > 0) return clean;
    const baseAmt = Math.max(0, Number(mp && (mp.amount !== undefined ? mp.amount : mp.fee) || 0) || 0);
    const baseDays = Math.max(1, Number((mp && mp.validityDays) || 365) || 365);
    const baseCycle = inferBillingCycle(mp && mp.cycle, mp && mp.name, baseDays);
    return [{
      id: `MO-${planIdx + 1}-1`,
      cycle: baseCycle,
      label: baseCycle === 'Custom' ? 'Standard' : baseCycle,
      amount: baseAmt,
      validityDays: baseDays,
      note: '',
      allowInstallments: Boolean(mp && mp.allowInstallments),
      installmentCount: 2,
      firstInstallmentPercent: Math.max(20, Math.min(80, Number((mp && mp.firstInstallmentPercent) || 50) || 50))
    }];
  }

export function formatScopeSummary(scope, includedBatches, includeUpcoming) {
    const sc = String(scope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase();
    if (sc === 'CUSTOM_SELECTED') {
      const list = Array.isArray(includedBatches)
        ? includedBatches.join(', ')
        : String(includedBatches || '').trim();
      const base = list ? `Batches: ${list}` : 'Custom Batches';
      return includeUpcoming ? `${base} + All Upcoming` : base;
    }
    return MEMBER_SCOPE_LABELS[sc] || sc;
  }

export function formatReadableFeeDate(rawVal) {
    const s = String(rawVal || '').trim();
    if (!s || s === '-') return '-';
    const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/);
    if (isoMatch) {
      const dt = new Date(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T${isoMatch[4] || '00:00'}:00`);
      if (!isNaN(dt.getTime())) {
        return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      }
    }
    return formatHumanReadableDate(s) || s;
  }

export function getResolvedFeeConfig() {
    const raw = (typeof portalState.adminData !== 'undefined' && portalState.adminData && portalState.adminData.feeConfig)
      || (typeof portalState.globalData !== 'undefined' && portalState.globalData && portalState.globalData.feeConfig)
      || {};

    const upiId = String(raw.upiId || '').trim();
    const payeeName = String(raw.payeeName || 'Ranjan Pathshala').trim();
    const qrImageUrl = String(raw.qrImageUrl || '').trim();
    const paymentInstructions = String(raw.paymentInstructions || raw.instructions || 'Pay via any UPI app (GPay / PhonePe / Paytm), then enter your 12-digit UTR / Transaction Reference ID below for verification.').trim();

    // Resolve multi-plan Member Main Plans (with attached Monthly / Quarterly / Annual billingOptions)
    let memberPlans = [];
    if (Array.isArray(raw.memberPlans) && raw.memberPlans.length > 0) {
      memberPlans = raw.memberPlans.map((p, idx) => {
        const billingOptions = normalizeMemberBillingOptionsClient(p, idx);
        const incBatchesArr = normalizeIncludedBatchesArray(p.includedBatches);
        const scope = String(p.accessScope || 'ALL_PAST_CURRENT_UPCOMING').trim().toUpperCase();
        const allowedModulesArr = Array.isArray(p.allowedModules)
          ? p.allowedModules.map((m) => String(m || '').trim().toLowerCase()).filter(Boolean)
          : (String(p.allowedModules || '').trim().toUpperCase() === 'ALL'
              ? []
              : (String(p.allowedModules || '').trim().toUpperCase() === 'NONE'
                  ? ['none']
                  : String(p.allowedModules || '').split(/[,;|]+/).map((m) => m.trim().toLowerCase()).filter(Boolean)));
        return {
          id: String(p.id || ('MP-' + (idx + 1))),
          name: String(p.name || 'Member Plan').trim(),
          amount: billingOptions[0].amount,
          validityDays: billingOptions[0].validityDays,
          billingOptions,
          accessScope: scope,
          includedBatches: incBatchesArr.join(', '),
          includedBatchesList: incBatchesArr,
          includeUpcoming: Boolean(p.includeUpcoming || scope === 'ALL_PAST_CURRENT_UPCOMING' || scope === 'CURRENT_AND_UPCOMING'),
          allowedModules: allowedModulesArr,
          includedBooks: normalizePlanIncludedBooks(p.includedBooks),
          description: String(p.description || '').trim()
        };
      }).filter(p => p.name);
    } else {
      const legacyAmt = Math.max(0, Number(raw.memberFee || raw.memberFeeAmount || 0) || 0);
      if (legacyAmt > 0) {
        const legDays = Math.max(1, Number(raw.memberValidityDays || 365) || 365);
        const legCycle = inferBillingCycle('', 'Annual', legDays);
        memberPlans = [{
          id: 'MP-1',
          name: String(raw.memberPlanTitle || 'Member All-Access Pass').trim(),
          amount: legacyAmt,
          validityDays: legDays,
          billingOptions: [{
            id: 'MO-1-1',
            cycle: legCycle,
            label: legCycle === 'Custom' ? 'Standard' : legCycle,
            amount: legacyAmt,
            validityDays: legDays,
            note: '',
            allowInstallments: false,
            installmentCount: 2,
            firstInstallmentPercent: 50
          }],
          accessScope: 'ALL_PAST_CURRENT_UPCOMING',
          includedBatches: '',
          includedBatchesList: [],
          includeUpcoming: true,
          description: String(raw.memberDescription || raw.memberPlanDescription || 'Unlocks all past, current, and upcoming batches.').trim()
        }];
      }
    }

    // Resolve multi-plan per-Batch pricing (with attached Monthly / Quarterly / Annual cycles, Installments & Special Courses)
    const batchPlans = {};
    if (raw.batchPlans && typeof raw.batchPlans === 'object') {
      Object.keys(raw.batchPlans).forEach((bName) => {
        const cleanB = String(bName || '').trim();
        if (!cleanB || cleanB.toLowerCase() === 'rp-trail') return;
        const arr = Array.isArray(raw.batchPlans[bName]) ? raw.batchPlans[bName] : [];
        batchPlans[cleanB] = arr.map((p, idx) => {
          const days = Math.max(1, Number(p.validityDays || 90) || 90);
          const nm = String(p.name || 'Standard Plan').trim();
          const bpMods = Array.isArray(p.allowedModules)
            ? p.allowedModules.map((m) => String(m || '').trim().toLowerCase()).filter(Boolean)
            : (String(p.allowedModules || '').trim().toUpperCase() === 'ALL'
                ? []
                : (String(p.allowedModules || '').trim().toUpperCase() === 'NONE'
                    ? ['none']
                    : String(p.allowedModules || '').split(/[,;|]+/).map((m) => m.trim().toLowerCase()).filter(Boolean)));
          return {
            id: String(p.id || ('BP-' + (idx + 1))),
            cycle: inferBillingCycle(p.cycle, nm, days),
            name: nm,
            amount: Math.max(0, Number(p.amount !== undefined ? p.amount : (p.fee || 0)) || 0),
            validityDays: days,
            note: String(p.note || p.description || '').trim(),
            allowInstallments: Boolean(p.allowInstallments),
            installmentCount: Math.max(2, Math.min(4, Number(p.installmentCount || 2) || 2)),
            firstInstallmentPercent: Math.max(20, Math.min(80, Number(p.firstInstallmentPercent ?? p.firstInstallmentPct ?? 50) || 50)),
            allowedModules: bpMods,
            includedBooks: normalizePlanIncludedBooks(p.includedBooks)
          };
        });
      });
    }
    // Mirror any legacy batchFees not present in batchPlans
    if (raw.batchFees && typeof raw.batchFees === 'object') {
      Object.keys(raw.batchFees).forEach((bName) => {
        const cleanB = String(bName || '').trim();
        if (!cleanB || cleanB.toLowerCase() === 'rp-trail') return;
        if (!batchPlans[cleanB] || batchPlans[cleanB].length === 0) {
          const entry = raw.batchFees[bName];
          const amt = typeof entry === 'object' ? Math.max(0, Number(entry.amount !== undefined ? entry.amount : (entry.fee || 0)) || 0) : Math.max(0, Number(entry || 0) || 0);
          const days = typeof entry === 'object' ? Math.max(1, Number(entry.validityDays || 90) || 90) : 90;
          const note = typeof entry === 'object' ? String(entry.note || entry.description || '').trim() : '';
          const allowInst = typeof entry === 'object' ? Boolean(entry.allowInstallments) : false;
          const legMods = (typeof entry === 'object' && entry && Array.isArray(entry.allowedModules)) ? entry.allowedModules : [];
          if (amt > 0 || note || (typeof entry === 'object' && entry && entry.amount !== undefined)) {
            batchPlans[cleanB] = [{
              id: 'BP-1',
              cycle: inferBillingCycle('', 'Full Batch Plan', days),
              name: 'Full Batch Plan',
              amount: amt,
              validityDays: days,
              allowedModules: legMods,
              note,
              allowInstallments: allowInst,
              installmentCount: 2,
              firstInstallmentPercent: 50
            }];
          }
        }
      });
    }

    // Resolve Promo / Discount Coupons (including Batch-Wise targetBatches & effective usedCount)
    const localUsageMap = getLocalCouponUsageCountMap();
    const ledgerUsageMap = computeCouponUsageFromLedgers();
    const coupons = Array.isArray(raw.coupons)
      ? raw.coupons.map((c) => {
          const code = String(c.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
          const serverUsed = Math.max(0, parseInt(c.usedCount || 0, 10) || 0);
          const localUsed = Math.max(0, Number(localUsageMap[code] || 0) || 0);
          const ledgerUsed = Math.max(0, Number(ledgerUsageMap[code] || 0) || 0);
          const parsedBatches = normalizeCouponTargetBatches(c.targetBatches || c.applicableBatches || c.batches || c.batchScope);
          return {
            code,
            discountType: String(c.discountType || 'FLAT').toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FLAT',
            value: Math.max(0, Number(c.value || 0) || 0),
            appliesTo: ['BATCH', 'MEMBER'].includes(String(c.appliesTo || 'ALL').toUpperCase())
              ? String(c.appliesTo).toUpperCase()
              : 'ALL',
            targetBatches: parsedBatches,
            applicableBatches: parsedBatches,
            minAmount: Math.max(0, Number(c.minAmount || 0) || 0),
            maxUses: Math.max(0, parseInt(c.maxUses || 0, 10) || 0),
            usedCount: Math.max(serverUsed, localUsed, ledgerUsed),
            validUntil: String(c.validUntil || '').trim().slice(0, 10),
            active: c.active !== false,
            note: String(c.note || '').trim()
          };
        }).filter(c => c.code)
      : [];

    return {
      upiId,
      payeeName,
      qrImageUrl,
      paymentInstructions,
      instructions: paymentInstructions,
      memberPlans,
      batchPlans,
      coupons,
      memberFeeAmount: memberPlans[0] ? memberPlans[0].amount : Math.max(0, Number(raw.memberFee || raw.memberFeeAmount || 0) || 0),
      memberValidityDays: memberPlans[0] ? memberPlans[0].validityDays : Math.max(1, Number(raw.memberValidityDays || 365) || 365),
      memberPlanTitle: memberPlans[0] ? memberPlans[0].name : String(raw.memberPlanTitle || 'Member All-Access Pass').trim(),
      memberPlanDescription: memberPlans[0] ? memberPlans[0].description : String(raw.memberDescription || '').trim(),
      gstRegistered: Boolean(raw.gstRegistered || raw.gstEnabled || String(raw.gstin || raw.gstNumber || '').trim()),
      gstin: String(raw.gstin || raw.gstNumber || '').trim(),
      businessAddress: String(raw.businessAddress || raw.registeredAddress || raw.instituteAddress || '').trim()
    };
  }

function resolveFormattedReceiptValidUntil(rec) {
    if (!rec || typeof rec !== 'object') return '-';
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    const isMem = String(rec.FeeType || '').toLowerCase().includes('member');
    const isPlaceholder = (val) => {
      const s = String(val || '').trim().toLowerCase();
      return !s || s === '-' || s === 'active' || s === 'active (assigned)' || s === 'assigned';
    };
    let raw = String(rec.ValidityUntil || rec.ValidUntil || '').trim();
    if (isPlaceholder(raw)) {
      const userVal = cu ? (isMem ? (cu.membershipValidUntil || cu.MembershipValidUntil) : (cu.enrollmentValidUntil || cu.EnrollmentValidUntil)) : '';
      if (!isPlaceholder(userVal)) {
        raw = String(userVal).trim();
      }
    }
    if (isPlaceholder(raw) && !isMem && rec.Batch) {
      const batchVal = getBatchValidityYmdForFee(rec.Batch);
      if (batchVal) raw = batchVal;
    }
    if (isPlaceholder(raw)) {
      const baseTs = rec.Timestamp || rec.PaymentDate || '';
      const parsedBase = baseTs ? new Date(baseTs) : null;
      const days = Math.max(0, Number(rec.ValidityDays || 0) || 0);
      if (parsedBase && !Number.isNaN(parsedBase.getTime()) && days > 0) {
        const exp = new Date(parsedBase.getTime() + days * 86400000);
        raw = `${exp.getFullYear()}-${String(exp.getMonth() + 1).padStart(2, '0')}-${String(exp.getDate()).padStart(2, '0')}`;
      }
    }
    if (isPlaceholder(raw)) return '-';
    return formatReadableFeeDate(raw);
  }

function resolveReceiptGstContext(rec) {
    const cfg = getResolvedFeeConfig();
    const gstin = String(rec?.GSTIN || rec?.gstin || cfg.gstin || '').trim();
    const businessAddress = String(rec?.BusinessAddress || rec?.businessAddress || cfg.businessAddress || '').trim();
    const isGstRegistered = Boolean((cfg.gstRegistered && gstin) || (rec && (rec.GSTIN || rec.gstin)));
    return { isGstRegistered, gstin, businessAddress };
  }

const RP_COUPON_USAGE_STORAGE_KEY = 'rp_coupon_usage_counts_v1';

function getLocalCouponUsageCountMap() {
    try {
      const parsed = JSON.parse(localStorage.getItem(RP_COUPON_USAGE_STORAGE_KEY) || '{}');
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

function computeCouponUsageFromLedgers() {
    const counts = {};
    const seen = new Set();
    const pools = [
      (portalState.adminData && Array.isArray(portalState.adminData.feeLedger)) ? portalState.adminData.feeLedger : [],
      (portalState.globalData && Array.isArray(portalState.globalData.userFeeReceipts)) ? portalState.globalData.userFeeReceipts : []
    ];
    pools.forEach((arr) => {
      arr.forEach((r) => {
        if (!r || typeof r !== 'object') return;
        const st = String(r.Status || '').trim().toLowerCase();
        if (st.includes('reject') || st.includes('cancel') || st.includes('fail')) return;
        const code = String(r.CouponCode || r.couponCode || '').trim().toUpperCase();
        if (!code || code === '-') return;
        const recKey = String(r.ReceiptNo || r.ReceiptID || r.UTR || `${r.UserID}_${r.Timestamp}_${code}`);
        if (seen.has(recKey)) return;
        seen.add(recKey);
        counts[code] = (counts[code] || 0) + 1;
      });
    });
    return counts;
  }

function recordCouponRedemptionUsage(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) return;
    try {
      const map = getLocalCouponUsageCountMap();
      const ledgerMap = computeCouponUsageFromLedgers();
      const current = Math.max(Number(map[code] || 0) || 0, Number(ledgerMap[code] || 0) || 0);
      map[code] = current + 1;
      localStorage.setItem(RP_COUPON_USAGE_STORAGE_KEY, JSON.stringify(map));
      if (typeof window !== 'undefined' && typeof window.scheduleAdminOpsPrefsCloudSync === 'function') {
        window.scheduleAdminOpsPrefsCloudSync({ rp_coupon_usage_counts_v1: map });
      }
    } catch (_e) {}

    // Also update in-memory feeConfig caches immediately so UI & subsequent checks reflect new usage count
    [portalState.globalData?.feeConfig, portalState.adminData?.feeConfig, _adminFeeBuilderState].forEach((cfgObj) => {
      if (cfgObj && Array.isArray(cfgObj.coupons)) {
        cfgObj.coupons.forEach((c) => {
          if (String(c.code || '').trim().toUpperCase() === code) {
            c.usedCount = (Math.max(0, parseInt(c.usedCount || 0, 10) || 0)) + 1;
          }
        });
      }
    });
  }

window.getResolvedFeeConfig = getResolvedFeeConfig;

export function evaluateFeeCouponLocally(cfg, rawCode, feeType, baseAmount, targetBatchName = '') {
    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const amt = Math.max(0, Number(baseAmount || 0) || 0);
    if (!code) return { valid: false, message: 'Enter a promo coupon code first.' };
    const found = (cfg.coupons || []).find(c => String(c.code || '').toUpperCase() === code);
    if (!found || !found.active) return { valid: false, message: `Coupon "${code}" is invalid or inactive.` };
    const normType = String(feeType || 'batch').toLowerCase().includes('member') ? 'MEMBER' : 'BATCH';
    if (found.appliesTo !== 'ALL' && found.appliesTo !== normType) {
      return { valid: false, message: `Coupon "${code}" applies only to ${found.appliesTo === 'MEMBER' ? 'Member Plans' : 'Batch Plans'}.` };
    }
    const restrictedBatches = normalizeCouponTargetBatches(found.targetBatches);
    if (restrictedBatches.length > 0 && !isCouponEligibleForBatch(restrictedBatches, targetBatchName, normType)) {
      return {
        valid: false,
        message: `Coupon "${code}" is valid only for batch(es): ${restrictedBatches.join(', ')}.`
      };
    }
    if (found.validUntil) {
      const exp = new Date(found.validUntil + 'T23:59:59');
      if (!isNaN(exp.getTime()) && Date.now() > exp.getTime()) {
        return { valid: false, message: `Coupon "${code}" expired on ${formatHumanReadableDate(found.validUntil) || found.validUntil}.` };
      }
    }
    const localMap = getLocalCouponUsageCountMap();
    const ledgerMap = computeCouponUsageFromLedgers();
    const effectiveUsed = Math.max(
      Number(found.usedCount || 0) || 0,
      Number(localMap[code] || 0) || 0,
      Number(ledgerMap[code] || 0) || 0
    );
    if (Number(found.maxUses || 0) > 0 && effectiveUsed >= Number(found.maxUses || 0)) {
      return { valid: false, message: `Coupon "${code}" has reached its maximum usage limit (${effectiveUsed}/${found.maxUses}).` };
    }
    if (found.minAmount > 0 && amt < found.minAmount) {
      return { valid: false, message: `Minimum fee of ₹${found.minAmount.toLocaleString('en-IN')} required for "${code}".` };
    }
    let discount = found.discountType === 'PERCENT'
      ? Math.round((amt * Math.min(100, found.value)) / 100)
      : Math.round(found.value);
    discount = Math.max(0, Math.min(amt, discount));
    return {
      valid: true,
      code,
      discountAmount: discount,
      netAmount: Math.max(0, amt - discount),
      message: `Coupon "${code}" applied! You save ₹${discount.toLocaleString('en-IN')}.`
    };
  }

export function getEligibleCouponsForPlan(cfg, feeType, baseAmount, targetBatchName = '') {
    const safeCfg = cfg && typeof cfg === 'object' ? cfg : getResolvedFeeConfig();
    return filterEligibleCouponsForPlan(safeCfg.coupons, feeType, baseAmount, Date.now(), targetBatchName);
  }

window.getEligibleCouponsForPlan = getEligibleCouponsForPlan;

export function isZeroFeeLedgerRecord(rec) {
    if (!rec || typeof rec !== 'object') return false;
    const rawAmt = Number(rec.AmountPaid);
    if (!Number.isNaN(rawAmt) && rawAmt === 0) return true;
    const utr = String(rec.UTR || '').trim().toUpperCase();
    const mode = String(rec.PaymentMode || '').trim();
    const remarks = String(rec.Remarks || '').trim();
    const inst = String(rec.InstallmentLabel || rec.InstallmentNo || '').trim();
    if (remarks.includes('[₹0_FREE]') || remarks.includes('[ZERO_FEE]')) return true;
    if (utr.startsWith('FREE-')) return true;
    if (mode.includes('₹0') || inst.includes('₹0')) return true;
    const totalFee = Number(rec.TotalPlanFee || 0) || 0;
    const discAmt = Number(rec.DiscountAmount || 0) || 0;
    if (totalFee > 0 && discAmt >= totalFee) return true;
    return false;
  }

export function getEffectiveFeeAmountPaid(rec) {
    if (isZeroFeeLedgerRecord(rec)) return 0;
    return Math.max(0, Number(rec && rec.AmountPaid ? rec.AmountPaid : 0) || 0);
  }

export function getEffectiveFeeRemainingBalance(rec) {
    if (isZeroFeeLedgerRecord(rec)) return 0;
    if (!rec || typeof rec !== 'object') return 0;
    return Math.max(0, Number(rec.RemainingBalance !== undefined && rec.RemainingBalance !== '' && rec.RemainingBalance !== '-' ? rec.RemainingBalance : (rec.DueAmount || 0)) || 0);
  }

export function cleanFeeRemarksForDisplay(rawRemarks) {
    const s = String(rawRemarks || '')
      .replace(/\[₹0_FREE\]/g, '')
      .replace(/\[ZERO_FEE\]/g, '')
      .trim();
    return s === '-' ? '' : s;
  }

export const MANUAL_ZERO_INVOICE_STORAGE_KEY = 'rp_manual_zero_invoices_v1';

export function getStoredManualZeroInvoices() {
    try {
      const raw = JSON.parse(localStorage.getItem(MANUAL_ZERO_INVOICE_STORAGE_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) {
      return [];
    }
  }

export function saveStoredManualZeroInvoice(record) {
    if (!record || typeof record !== 'object') return;
    const list = getStoredManualZeroInvoices();
    const recNo = String(record.ReceiptNo || record.ReceiptID || '').trim();
    const uid = String(record.UserID || '').trim().toLowerCase();
    const batch = String(record.Batch || '').trim().toLowerCase();
    const todayPrefix = String(record.Timestamp || new Date().toISOString()).slice(0, 10);
    const existsIdx = list.findIndex((r) => {
      const rNo = String(r.ReceiptNo || r.ReceiptID || '').trim();
      if (recNo && rNo && rNo === recNo) return true;
      const rUid = String(r.UserID || '').trim().toLowerCase();
      const rBatch = String(r.Batch || '').trim().toLowerCase();
      const rDay = String(r.Timestamp || r.PaymentDate || '').slice(0, 10);
      return Boolean(uid && batch && rUid === uid && rBatch === batch && rDay === todayPrefix && isZeroFeeLedgerRecord(r));
    });
    if (existsIdx >= 0) {
      list[existsIdx] = { ...list[existsIdx], ...record };
    } else {
      list.unshift(record);
    }
    try {
      localStorage.setItem(MANUAL_ZERO_INVOICE_STORAGE_KEY, JSON.stringify(list.slice(0, 500)));
      if (typeof window !== 'undefined' && typeof window.scheduleAdminOpsPrefsCloudSync === 'function') {
        window.scheduleAdminOpsPrefsCloudSync({ rp_manual_zero_invoices_v1: list.slice(0, 150) });
      }
    } catch (e) {}
  }

export function mergeFeeReceiptListsUnique(primaryList, extraList) {
    const out = [];
    const seenReceipt = new Set();
    const seenComposite = new Set();
    const addRow = (row) => {
      if (!row || typeof row !== 'object') return;
      const rNo = String(row.ReceiptNo || row.ReceiptID || '').trim();
      const utr = String(row.UTR || '').trim();
      const uid = String(row.UserID || '').trim().toLowerCase();
      const batch = String(row.Batch || '').trim().toLowerCase();
      const day = String(row.Timestamp || row.PaymentDate || '').slice(0, 10);
      if (rNo && seenReceipt.has(rNo)) return;
      const comp = (uid && batch && utr) ? `${uid}|${batch}|${utr}` : (uid && batch && isZeroFeeLedgerRecord(row) ? `${uid}|${batch}|${day}|ZERO` : '');
      if (comp && seenComposite.has(comp)) return;
      if (rNo) seenReceipt.add(rNo);
      if (comp) seenComposite.add(comp);
      out.push(row);
    };
    (Array.isArray(primaryList) ? primaryList : []).forEach(addRow);
    (Array.isArray(extraList) ? extraList : []).forEach(addRow);
    return out;
  }

export function mergeManualZeroInvoicesForUser(rows, user) {
    const u = user || (typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null);
    if (!u || !u.userId) return [];
    const ownedPrimary = filterRecordsForCurrentUser(Array.isArray(rows) ? rows : [], u);
    const ownedLocal = filterRecordsForCurrentUser(getStoredManualZeroInvoices(), u);
    return mergeFeeReceiptListsUnique(ownedPrimary, ownedLocal);
  }

export function mergeAllManualZeroInvoices(rows) {
    return mergeFeeReceiptListsUnique(Array.isArray(rows) ? rows : [], getStoredManualZeroInvoices());
  }

window.saveStoredManualZeroInvoice = saveStoredManualZeroInvoice;
window.mergeManualZeroInvoicesForUser = mergeManualZeroInvoicesForUser;
window.mergeAllManualZeroInvoices = mergeAllManualZeroInvoices;

export function computeStudentBatchInstallmentLedger(userId) {
    const map = {};
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    const rawRows = (portalState.globalData && Array.isArray(portalState.globalData.userFeeReceipts)) ? portalState.globalData.userFeeReceipts : [];
    const targetUser = (cu && (!userId || String(cu.userId) === String(userId))) ? cu : (userId ? { userId: String(userId) } : null);
    const rows = targetUser ? mergeManualZeroInvoicesForUser(rawRows, targetUser) : [];
    rows.forEach((r) => {
      if (userId && String(r.UserID || '').trim() !== String(userId).trim()) return;
      const isMem = String(r.FeeType || '').toLowerCase().includes('member');
      if (isMem) return;
      const st = normalizeFeeStatusDisplay(r.Status);
      if (st !== 'Approved') return;
      const bName = String(r.Batch || '').trim();
      if (!bName || bName.toLowerCase() === 'rp-trail') return;
      const isZeroRec = isZeroFeeLedgerRecord(r);
      const paid = getEffectiveFeeAmountPaid(r);
      const total = isZeroRec ? 0 : Math.max(paid, Number(r.TotalPlanFee || 0) || 0);
      const rem = getEffectiveFeeRemainingBalance(r);
      if (!map[bName]) {
        map[bName] = {
          batchName: bName,
          planName: r.PlanName || 'Batch Plan',
          validityDays: Number(r.ValidityDays || 90) || 90,
          totalPlanFee: total,
          totalPaid: 0,
          remainingBalance: 0,
          installmentsPaidCount: 0,
          lastReceiptNo: r.ReceiptNo || r.ReceiptID || ''
        };
      }
      map[bName].totalPaid += paid;
      if (total > map[bName].totalPlanFee) map[bName].totalPlanFee = total;
      map[bName].installmentsPaidCount += 1;
      if (r.PlanName) map[bName].planName = r.PlanName;
      map[bName].lastReceiptNo = r.ReceiptNo || r.ReceiptID || map[bName].lastReceiptNo;
      if (isZeroRec) {
        map[bName].remainingBalance = 0;
      } else {
        map[bName].remainingBalance = Math.max(0, Math.min(rem > 0 ? rem : Math.max(0, map[bName].totalPlanFee - map[bName].totalPaid), Math.max(0, map[bName].totalPlanFee - map[bName].totalPaid)));
      }
    });
    return map;
  }

export function buildUpiPaymentLink(upiId, payeeName, amount, note) {
    if (!upiId) return '';
    const params = [
      `pa=${encodeURIComponent(upiId)}`,
      `pn=${encodeURIComponent(payeeName || 'Ranjan Pathshala')}`,
      `cu=INR`,
      `tn=${encodeURIComponent(note || 'RP Skill Fee')}`
    ];
    if (Number(amount) > 0) params.push(`am=${encodeURIComponent(String(Number(amount)))}`);
    return `upi://pay?${params.join('&')}`;
  }

export function buildQrCodeImgSrc(cfg, upiLink) {
    if (cfg && cfg.qrImageUrl && /^https?:\/\//i.test(cfg.qrImageUrl)) {
      return cfg.qrImageUrl;
    }
    if (!upiLink) return '';
    return `https://api.qrserver.com/v1/create-qr-code/?size=210x210&margin=6&data=${encodeURIComponent(upiLink)}`;
  }

export function parseLocalExpiryDate(rawDateStr) {
    const s = String(rawDateStr || '').trim();
    if (!s || s === '-' || s.toLowerCase() === 'pending approval' || s.toLowerCase() === 'lifetime') return null;
    const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (ymd) {
      return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 23, 59, 59);
    }
    const parsed = new Date(s);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

window.renderDashboardExpiryRenewalAlert = function () {
    const banner = document.getElementById('dashboard-plan-expiry-alert-banner');
    if (!banner) return;
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    if (!cu || !cu.userId) {
      banner.style.display = 'none';
      banner.innerHTML = '';
      return;
    }
    const roleLow = String(cu.role || '').toLowerCase();

    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const alerts = [];

    const isMember = roleLow === 'member' || Boolean(cu.isMemberAllAccess);
    if (isMember && cu.membershipValidUntil) {
      const exp = parseLocalExpiryDate(cu.membershipValidUntil);
      if (exp) {
        const expMidnight = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate()).getTime();
        const daysLeft = Math.round((expMidnight - todayMidnight) / 86400000);
        if (daysLeft <= 7) {
          alerts.push({
            feeType: 'member',
            batchName: 'ALL_BATCHES',
            planName: cu.membershipPlan || 'Member All-Access Pass',
            validUntil: formatLocalDate(cu.membershipValidUntil) || String(cu.membershipValidUntil).slice(0, 10),
            daysLeft
          });
        }
      }
    }

    if (cu.enrollmentValidUntil) {
      const userBatches = typeof getUserAssignedBatchesList === 'function'
        ? getUserAssignedBatchesList(cu.userId, cu.batch || cu.Batch || '')
        : [cu.batch || 'RP-Trail'];
      const paidBatch = userBatches.find(b => b && b.toLowerCase() !== 'rp-trail');
      const exp = parseLocalExpiryDate(cu.enrollmentValidUntil);
      if (paidBatch && exp) {
        const expMidnight = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate()).getTime();
        const daysLeft = Math.round((expMidnight - todayMidnight) / 86400000);
        if (daysLeft <= 7) {
          alerts.push({
            feeType: 'batch',
            batchName: paidBatch,
            planName: paidBatch,
            validUntil: formatLocalDate(cu.enrollmentValidUntil) || String(cu.enrollmentValidUntil).slice(0, 10),
            daysLeft
          });
        }
      }
    }

    if (alerts.length === 0) {
      banner.style.display = 'none';
      banner.innerHTML = '';
      return;
    }

    // Show the most urgent expiring plan first
    alerts.sort((a, b) => a.daysLeft - b.daysLeft);
    const primary = alerts[0];
    const isExpired = primary.daysLeft < 0;
    const isToday = primary.daysLeft === 0;
    const formattedValidUntil = formatHumanReadableDate(primary.validUntil) || primary.validUntil;
    const urgencyText = isExpired
      ? `Expired ${Math.abs(primary.daysLeft)} day${Math.abs(primary.daysLeft) === 1 ? '' : 's'} ago (${formattedValidUntil})`
      : isToday
        ? `Expires Today (${formattedValidUntil})`
        : `Expires in ${primary.daysLeft} day${primary.daysLeft === 1 ? '' : 's'} (${formattedValidUntil})`;

    const safeType = escapeHtml(primary.feeType).replace(/'/g, "\\'");
    const safeBatch = escapeHtml(primary.batchName).replace(/'/g, "\\'");
    const safePlan = escapeHtml(primary.planName).replace(/'/g, "\\'");

    banner.style.display = 'block';
    banner.innerHTML = `
      <div class="rp-expiry-renewal-banner ${isExpired ? 'is-expired' : 'is-expiring'}">
        <div style="display:flex; align-items:flex-start; gap:12px; min-width:0;">
          <div class="rp-expiry-icon-wrap">
            <i class="fa-solid ${isExpired ? 'fa-triangle-exclamation' : 'fa-hourglass-half'}"></i>
          </div>
          <div style="min-width:0;">
            <div style="font-size:13px; font-weight:800; color:var(--secondary);">
              ${primary.feeType === 'member' ? 'Member Plan' : 'Batch Plan'} Renewal Notice: <span style="color:${isExpired ? '#b91c1c' : '#b45309'};">${escapeHtml(primary.planName)}</span>
            </div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
              <strong>${escapeHtml(urgencyText)}</strong> — Renew now to keep uninterrupted access to dictations, mocks, and batch materials.
            </div>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
          <button type="button" class="btn btn-sm ${isExpired ? 'btn-danger' : 'btn-primary'}" onclick="window.triggerOneClickPlanRenewal('${safeType}', '${safeBatch}', '${safePlan}')">
            <i class="fa-solid fa-rotate"></i> Renew Plan
          </button>
        </div>
      </div>
    `;
  };

window.triggerOneClickPlanRenewal = async function (feeType, batchName, planName) {
    if (typeof navigateTo === 'function') {
      navigateTo('buy-plans');
    }
    _activeBuyPlansSubtab = 'plans';
    if (typeof window.switchBuyPlansSubtab === 'function') {
      window.switchBuyPlansSubtab('plans');
    }
    const cfg = getResolvedFeeConfig();
    const isMem = String(feeType || '').toLowerCase().includes('member');
    if (isMem) {
      const targetLow = String(planName || '').toLowerCase();
      const matched = (cfg.memberPlans || []).find((p) => {
        const nm = String(p.name || '').toLowerCase();
        return nm && (nm === targetLow || targetLow.startsWith(nm + ' —') || targetLow.startsWith(nm + ' -'));
      }) || (cfg.memberPlans || [])[0];
      if (matched) {
        const firstOpt = (matched.billingOptions && matched.billingOptions[0]) || { label: 'Standard', cycle: 'Annual', amount: matched.amount || 0, validityDays: matched.validityDays || 365 };
        const fullLabel = matched.billingOptions && matched.billingOptions.length > 1 ? `${matched.name} — ${firstOpt.label}` : matched.name;
        setTimeout(() => {
          window.openStudentUpiFeeCheckout('member', 'ALL_BATCHES', firstOpt.amount, fullLabel, firstOpt.validityDays, fullLabel, 'buy-plans-upi-checkout-panel', {
            isRenewal: true,
            mainPlanName: matched.name,
            billingCycle: firstOpt.cycle || firstOpt.label,
            accessScope: matched.accessScope,
            includedBatches: matched.includedBatches,
            includeUpcoming: matched.includeUpcoming,
            allowInstallments: Boolean(firstOpt.allowInstallments && firstOpt.amount > 0),
            firstInstallmentPercent: firstOpt.firstInstallmentPercent || 50
          });
        }, 120);
      } else {
        safeNotify('Please choose a Member Plan below to renew your membership.');
      }
    } else {
      const plans = (cfg.batchPlans && cfg.batchPlans[batchName]) ? cfg.batchPlans[batchName] : [];
      const matched = plans.find(p => String(p.name || '').toLowerCase() === String(planName || '').toLowerCase()) || plans[0];
      if (matched) {
        const effRenewVal = resolveEffectiveBatchPlanValidity(batchName, matched);
        setTimeout(() => {
          window.openStudentUpiFeeCheckout('batch', batchName, matched.amount, `${batchName} — ${matched.name}`, effRenewVal.days, matched.name, 'buy-plans-upi-checkout-panel', {
            allowInstallments: Boolean(matched.allowInstallments && matched.amount > 0),
            firstInstallmentPercent: matched.firstInstallmentPercent || 50,
            billingCycle: effRenewVal.cycle || matched.cycle || matched.name,
            isRenewal: true
          });
        }, 120);
      } else {
        safeNotify(`Please select a pricing plan for ${batchName} below to renew.`);
      }
    }
  };

window.switchBuyPlansSubtab = function (subtab, btnEl, _bypassUnsavedGuard = false) {
    const nextSub = (subtab === 'history') ? 'history' : 'plans';
    if (!_bypassUnsavedGuard && nextSub !== _activeBuyPlansSubtab && typeof window.confirmDiscardUnsavedChanges === 'function') {
      const curEl = document.getElementById(_activeBuyPlansSubtab === 'plans' ? 'profile-subtab-buy-plans' : 'profile-subtab-history');
      if (curEl) {
        const ok = window.confirmDiscardUnsavedChanges(curEl, () => window.switchBuyPlansSubtab(subtab, btnEl, true));
        if (!ok) return;
      }
    }
    _activeBuyPlansSubtab = nextSub;
    const plansWrap = document.getElementById('buy-plans-subtab-plans');
    const histWrap = document.getElementById('view-fee-payment-history');
    const plansPanel = document.getElementById('buy-plans-catalog-mount');
    const histPanel = document.getElementById('buy-plans-history-mount');

    if (plansWrap) plansWrap.style.display = 'flex';
    if (histWrap) histWrap.style.display = 'flex';
    if (plansPanel) plansPanel.style.display = 'block';
    if (histPanel) histPanel.style.display = 'block';

    if (typeof window.switchProfileSubtab === 'function') {
      window.switchProfileSubtab(_activeBuyPlansSubtab === 'history' ? 'history' : 'buy-plans', btnEl, true);
    } else if (_activeBuyPlansSubtab === 'plans') {
      window.renderBuyPlansCatalog('buy-plans-catalog-mount', false);
    } else {
      window.renderFeePaymentHistorySubtab('buy-plans-history-mount', true);
    }
  };

window.refreshBuyPlansView = async function (forceFetch = false) {
    if (forceFetch && typeof apiCall === 'function') {
      const cfgRes = await apiCall('getFeeConfig', {}, true);
      if (cfgRes && cfgRes.success) {
        portalState.globalData = portalState.globalData || {};
        if (cfgRes.feeConfig) portalState.globalData.feeConfig = cfgRes.feeConfig;
        if (Array.isArray(cfgRes.instituteBatches)) {
          portalState.globalData.catalogBatches = cfgRes.instituteBatches;
          portalState.globalData.instituteBatches = cfgRes.instituteBatches;
          if (portalState.adminData && !_isCurrentCallerRestrictedAdmin()) {
            portalState.adminData.instituteBatches = cfgRes.instituteBatches;
          }
          if (portalState.adminData) {
            portalState.adminData.catalogBatches = cfgRes.instituteBatches;
          }
        }
      }
    }
    if (_activeBuyPlansSubtab === 'history') {
      await window.renderFeePaymentHistorySubtab('buy-plans-history-mount', true);
    } else {
      await window.renderBuyPlansCatalog('buy-plans-catalog-mount', forceFetch);
    }
  };

window.selectMemberPlanChip = function (memberIdx, optIdx) {
    const card = document.querySelector(`[data-buy-member-card="${memberIdx}"]`);
    if (!card) return;
    card.querySelectorAll('.rp-plan-chip-btn').forEach((b) => {
      b.classList.toggle('is-selected', b.getAttribute('data-opt-idx') === String(optIdx));
    });
    const cfg = getResolvedFeeConfig();
    const mp = (cfg.memberPlans || [])[memberIdx];
    if (!mp) return;
    const opts = mp.billingOptions || [];
    const opt = opts[optIdx] || opts[0];
    if (!opt) return;

    const amt = Math.max(0, Number(opt.amount || 0));
    const days = Math.max(1, Number(opt.validityDays || 365));
    const isZeroFreePlan = amt <= 0;
    const fullPlanName = opts.length > 1 ? `${mp.name} — ${opt.label}` : mp.name;

    const priceEl = card.querySelector('.rp-member-active-price');
    const saveEl = card.querySelector('.rp-member-active-save');
    const daysEl = card.querySelector('.rp-member-active-days');
    const noteEl = card.querySelector('.rp-member-active-note');
    const instBadgeEl = card.querySelector('.rp-member-inst-badge');
    const payBtn = card.querySelector('.rp-member-pay-cta');
    const savePct = computeCycleSavingsPercent(opt, opts);

    if (priceEl) priceEl.textContent = isZeroFreePlan ? '₹0 (Free)' : ('₹' + amt.toLocaleString('en-IN'));
    if (saveEl) {
      saveEl.style.display = savePct > 0 ? 'inline-flex' : 'none';
      saveEl.textContent = savePct > 0 ? `Save ${savePct}%` : '';
    }
    if (daysEl) daysEl.textContent = `${formatCleanPlanCopy(opt.label || opt.cycle)} · ${days} days validity`;
    if (noteEl) noteEl.textContent = formatCleanPlanCopy(opt.note || mp.description || '');
    if (instBadgeEl) {
      instBadgeEl.style.display = (opt.allowInstallments && !isZeroFreePlan) ? 'inline-flex' : 'none';
    }
    if (payBtn) {
      if (payBtn.getAttribute('data-pending-blocked') === '1') {
        payBtn.disabled = true;
        payBtn.innerHTML = '<i class="fa-solid fa-hourglass-half"></i> Request Pending';
        payBtn.onclick = null;
        return;
      }
      payBtn.innerHTML = isZeroFreePlan
        ? '<i class="fa-solid fa-paper-plane"></i> Request Free (₹0)'
        : '<i class="fa-solid fa-qrcode"></i> Buy Member Plan';
      payBtn.onclick = () => window.openStudentUpiFeeCheckout('member', 'ALL_BATCHES', amt, fullPlanName, days, fullPlanName, 'buy-plans-upi-checkout-panel', {
        mainPlanName: mp.name,
        billingCycle: opt.cycle || opt.label,
        accessScope: mp.accessScope,
        includedBatches: mp.includedBatches,
        includeUpcoming: mp.includeUpcoming,
        allowInstallments: Boolean(opt.allowInstallments && !isZeroFreePlan),
        firstInstallmentPercent: opt.firstInstallmentPercent || 50
      });
    }
  };

window.selectBatchPlanChip = function (batchIdx, planIdx) {
    const card = document.querySelector(`[data-buy-batch-card="${batchIdx}"]`);
    if (!card) return;
    card.querySelectorAll('.rp-plan-chip-btn').forEach((b) => {
      b.classList.toggle('is-selected', b.getAttribute('data-plan-idx') === String(planIdx));
    });
    const activeChip = card.querySelector(`.rp-plan-chip-btn[data-plan-idx="${planIdx}"]`);
    if (!activeChip) return;
    const amt = Number(activeChip.getAttribute('data-amt') || 0);
    const days = Number(activeChip.getAttribute('data-days') || 90);
    const validDate = activeChip.getAttribute('data-valid-date') || '';
    const planName = activeChip.getAttribute('data-plan-name') || 'Standard Plan';
    const cycle = activeChip.getAttribute('data-cycle') || planName;
    const note = activeChip.getAttribute('data-note') || '';
    const allowInst = activeChip.getAttribute('data-inst') === '1';
    const firstPct = Number(activeChip.getAttribute('data-inst-pct') || 50) || 50;
    const bName = card.getAttribute('data-batch-name') || '';

    const priceEl = card.querySelector('.rp-batch-active-price');
    const daysEl = card.querySelector('.rp-batch-active-days');
    const noteEl = card.querySelector('.rp-batch-active-note');
    const instBadgeEl = card.querySelector('.rp-batch-inst-badge');
    const coursesWrapEl = card.querySelector('.rp-batch-courses-wrap');
    const booksWrapEl = card.querySelector('.rp-batch-books-wrap');
    const payBtn = card.querySelector('.rp-batch-pay-cta');
    const isClosedCard = card.classList.contains('is-enrollment-closed');
    const isZeroFreePlan = amt <= 0;
    const prettyValidDate = validDate ? formatReadableFeeDate(validDate) : '';
    if (priceEl && !isClosedCard) priceEl.textContent = isZeroFreePlan ? '₹0 (Free)' : ('₹' + amt.toLocaleString('en-IN'));
    if (daysEl) daysEl.textContent = prettyValidDate && prettyValidDate !== '-'
      ? `${formatCleanPlanCopy(planName)} · Valid till ${prettyValidDate} (${days}d)`
      : `${formatCleanPlanCopy(planName)} · ${days} days validity`;
    if (noteEl && note && !isClosedCard) {
      noteEl.textContent = formatCleanPlanCopy(note);
    }
    if (instBadgeEl) {
      instBadgeEl.style.display = allowInst && amt > 0 && !isClosedCard ? 'inline-flex' : 'none';
    }
    if (coursesWrapEl || booksWrapEl) {
      const cfg = getResolvedFeeConfig();
      const bPlans = (cfg.batchPlans && cfg.batchPlans[bName]) || [];
      const chosenPlan = bPlans[planIdx] || bPlans[0];
      if (chosenPlan) {
        if (coursesWrapEl) coursesWrapEl.innerHTML = renderSpecialCoursesBadgesHtml(chosenPlan.allowedModules);
        if (booksWrapEl) booksWrapEl.innerHTML = renderIncludedBooksBadgesHtml(chosenPlan.includedBooks);
      }
    }
    if (payBtn) {
      if (payBtn.getAttribute('data-enrollment-closed') === '1') {
        payBtn.disabled = true;
        payBtn.innerHTML = '<i class="fa-solid fa-lock"></i> Enrollment Closed';
        payBtn.onclick = null;
        return;
      }
      if (payBtn.getAttribute('data-pending-blocked') === '1') {
        payBtn.disabled = true;
        payBtn.innerHTML = '<i class="fa-solid fa-hourglass-half"></i> Request Pending';
        payBtn.onclick = null;
        return;
      }
      payBtn.disabled = false;
      const alreadyEnrolled = card.classList.contains('is-enrolled');
      payBtn.innerHTML = isZeroFreePlan
        ? `<i class="fa-solid fa-paper-plane"></i> Request Free (₹0)`
        : `<i class="fa-solid fa-indian-rupee-sign"></i> ${alreadyEnrolled ? 'Renew Plan' : 'Buy Batch'}`;
      payBtn.onclick = () => window.openStudentUpiFeeCheckout('batch', bName, amt, `${bName} — ${planName}`, days, planName, 'buy-plans-upi-checkout-panel', {
        allowInstallments: allowInst && !isZeroFreePlan,
        firstInstallmentPercent: firstPct,
        billingCycle: cycle
      });
    }
  };

function _getPendingCacheKey(uid) {
  return `rp_local_pending_fee_reqs_v1::${String(uid || 'guest').trim().toLowerCase()}`;
}

function _recordLocalPendingFeeRequest(uid, rec) {
  try {
    if (!uid || !rec) return;
    const key = _getPendingCacheKey(uid);
    const prev = JSON.parse(localStorage.getItem(key) || '[]');
    const arr = Array.isArray(prev) ? prev : [];
    arr.push({ ...rec, Status: 'Pending', createdAt: new Date().toISOString() });
    localStorage.setItem(key, JSON.stringify(arr.slice(-30)));
  } catch (_e) {}
}

function _getMergedUserFeeReceiptsForCurrentUser() {
  const cu = portalState.currentUser;
  if (!cu || !cu.userId) return [];
  const serverRows = (portalState.globalData && Array.isArray(portalState.globalData.userFeeReceipts))
    ? portalState.globalData.userFeeReceipts
    : [];
  // Prune any local pending cache entries that are now resolved (Approved/Rejected) on server
  let localRows = [];
  try {
    const raw = JSON.parse(localStorage.getItem(_getPendingCacheKey(cu.userId)) || '[]');
    if (Array.isArray(raw)) {
      localRows = raw.filter((lr) => {
        const lrUtr = String(lr.UTR || '').trim().toUpperCase();
        const lrBatch = String(lr.Batch || '').trim().toLowerCase();
        const matchedSrv = serverRows.find((sr) => {
          const sUtr = String(sr.UTR || '').trim().toUpperCase();
          const sBatch = String(sr.Batch || '').trim().toLowerCase();
          return (lrUtr && sUtr && lrUtr === sUtr) || (lrBatch && sBatch && lrBatch === sBatch && normalizeFeeStatusDisplay(sr.Status) !== 'Pending');
        });
        return !matchedSrv;
      });
      localStorage.setItem(_getPendingCacheKey(cu.userId), JSON.stringify(localRows));
    }
  } catch (_e) {}
  return [...serverRows, ...localRows];
}

window.getPendingFeeRequestForTarget = function (feeType, batchName, mainPlanName = '') {
  const cu = portalState.currentUser;
  if (!cu || !cu.userId) return null;
  const rows = _getMergedUserFeeReceiptsForCurrentUser();
  const isMember = String(feeType || '').toLowerCase().includes('member');
  const targetBatchLc = String(batchName || '').trim().toLowerCase();
  const targetPlanLc = String(mainPlanName || '').trim().toLowerCase();

  return rows.find((r) => {
    if (!r) return false;
    if (normalizeFeeStatusDisplay(r.Status) !== 'Pending') return false;
    const rUid = String(r.UserID || r.userId || cu.userId || '').trim().toLowerCase();
    if (rUid && rUid !== String(cu.userId).trim().toLowerCase()) return false;
    const rFeeType = String(r.FeeType || r.feeType || '').toLowerCase();
    const rBatchLc = String(r.Batch || r.batch || '').trim().toLowerCase();
    const rPlanLc = String(r.PlanName || r.planName || '').trim().toLowerCase();

    if (isMember) {
      const rowIsMember = rFeeType.includes('member') || rBatchLc === 'all_batches';
      if (!rowIsMember) return false;
      if (!targetPlanLc) return true;
      return rPlanLc === targetPlanLc || rPlanLc.startsWith(targetPlanLc + ' —') || rPlanLc.startsWith(targetPlanLc + ' -') || targetPlanLc.startsWith(rPlanLc);
    } else {
      if (!targetBatchLc) return false;
      if (rBatchLc === targetBatchLc) return true;
      return rPlanLc.startsWith(targetBatchLc + ' —') || rPlanLc.startsWith(targetBatchLc + ' -');
    }
  }) || null;
};

window.renderBuyPlansCatalog = async function (mountId = 'buy-plans-catalog-mount', forceFetch = false) {
    const mount = document.getElementById(mountId);
    if (!mount) return;
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    if (!cu || !cu.userId) {
      mount.innerHTML = '<div class="card"><div style="font-size:13px; color:var(--text-muted);">Please log in to view available Batch Plans and Member Passes.</div></div>';
      return;
    }

    const needsCatalogFetch = Boolean(
      forceFetch
      || (_isCurrentCallerRestrictedAdmin() && !Array.isArray(portalState.globalData?.catalogBatches))
      || !portalState.globalData?.feeConfig
    );
    if ((needsCatalogFetch || !Array.isArray(portalState.booksCatalog) || portalState.booksCatalog.length === 0) && typeof apiCall === 'function') {
      if (forceFetch) {
        mount.innerHTML = '<div class="card" style="text-align:center; padding:26px;"><span class="mini-spin"></span> <span style="font-size:13px; font-weight:700; color:var(--primary); margin-left:6px;">Loading latest Batch &amp; Member Plans...</span></div>';
      }
      const [cfgRes, ledRes, booksRes] = await Promise.all([
        needsCatalogFetch ? apiCall('getFeeConfig', {}, true) : Promise.resolve(null),
        forceFetch ? apiCall('getFeeLedger', { userId: cu.userId }, true) : Promise.resolve(null),
        (!Array.isArray(portalState.booksCatalog) || portalState.booksCatalog.length === 0)
          ? apiCall('getBooks', { includeInactive: false }, true).catch(() => null)
          : Promise.resolve(null)
      ]);
      portalState.globalData = portalState.globalData || {};
      if (cfgRes && cfgRes.success) {
        if (cfgRes.feeConfig) portalState.globalData.feeConfig = cfgRes.feeConfig;
        if (Array.isArray(cfgRes.instituteBatches)) {
          portalState.globalData.catalogBatches = cfgRes.instituteBatches;
          portalState.globalData.instituteBatches = cfgRes.instituteBatches;
          if (portalState.adminData) {
            portalState.adminData.catalogBatches = cfgRes.instituteBatches;
            if (!_isCurrentCallerRestrictedAdmin()) {
              portalState.adminData.instituteBatches = cfgRes.instituteBatches;
            }
          }
        }
      }
      if (ledRes && ledRes.success && Array.isArray(ledRes.ledger || ledRes.rows)) {
        portalState.globalData.userFeeReceipts = mergeManualZeroInvoicesForUser(ledRes.ledger || ledRes.rows, cu);
      }
      if (booksRes && booksRes.success && Array.isArray(booksRes.books)) {
        portalState.booksCatalog = booksRes.books;
      }
    }

    const cfg = getResolvedFeeConfig();
    const userBatches = typeof getUserAssignedBatchesList === 'function'
      ? getUserAssignedBatchesList(cu.userId, cu.batch || cu.Batch || '')
      : ['RP-Trail'];
    const allBatchNames = getAllAvailableFeeBatches(cfg.batchPlans);
    const installmentMap = computeStudentBatchInstallmentLedger(cu.userId);

    const roleLow = String(cu.role || '').toLowerCase();
    const _nowBanner = new Date();
    const todayIsoBanner = `${_nowBanner.getFullYear()}-${String(_nowBanner.getMonth() + 1).padStart(2, '0')}-${String(_nowBanner.getDate()).padStart(2, '0')}`;
    const memValidRawBanner = String(cu.membershipValidUntil || cu.MembershipValidUntil || '').trim();
    const memValidIsoBanner = memValidRawBanner && memValidRawBanner !== '-' ? (formatLocalDate(memValidRawBanner) || memValidRawBanner.slice(0, 10)) : '';
    const isMemberExpiredBanner = Boolean(roleLow === 'member' && memValidIsoBanner && /^\d{4}-\d{2}-\d{2}$/.test(memValidIsoBanner) && memValidIsoBanner < todayIsoBanner);
    const isActiveMember = (roleLow === 'member' && !isMemberExpiredBanner) || (Boolean(cu.isMemberAllAccess) && !isMemberExpiredBanner);
    const memberScopeText = isActiveMember
      ? formatScopeSummary(cu.memberAccessScope, cu.memberIncludedBatches, cu.memberIncludeUpcoming)
      : '';

    const activeCoupons = (cfg.coupons || []).filter((c) => {
      if (!c.active) return false;
      if (c.validUntil && Date.now() > new Date(c.validUntil + 'T23:59:59').getTime()) return false;
      if (c.maxUses > 0 && c.usedCount >= c.maxUses) return false;
      return true;
    });
    const activeCouponsCount = activeCoupons.length;
    const formattedMemValid = cu.membershipValidUntil ? formatReadableFeeDate(cu.membershipValidUntil) : '';
    const formattedMemExpired = memValidIsoBanner ? formatReadableFeeDate(memValidIsoBanner) : '';
    const formattedEnrollValid = cu.enrollmentValidUntil ? formatReadableFeeDate(cu.enrollmentValidUntil) : '';

    const mergedUserReceipts = _getMergedUserFeeReceiptsForCurrentUser();
    const pendingRequestsCount = mergedUserReceipts.filter(r => normalizeFeeStatusDisplay(r.Status) === 'Pending').length;

    const statusBannerHtml = `
      <div class="card rp-fee-status-overview-card" style="margin-bottom:14px; border:1px solid var(--border); padding:14px 16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div style="flex:1; min-width:min(100%, 220px);">
            ${isActiveMember
              ? `<div style="font-size:13.5px; font-weight:800; color:#059669;"><i class="fa-solid fa-crown"></i> Active Member: ${escapeHtml(cu.membershipPlan || 'Member Pass')}${formattedMemValid && formattedMemValid !== '-' ? ` · Valid till ${escapeHtml(formattedMemValid)}` : ''}</div>
                 <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">Included Batches Scope: <strong style="color:var(--secondary);">${escapeHtml(memberScopeText)}</strong>${activeCouponsCount > 0 ? ` · <button type="button" class="rp-promo-count-badge" onclick="window.toggleBuyPlansPromoDrawer()"><i class="fa-solid fa-tag"></i> ${activeCouponsCount} Promo Coupon${activeCouponsCount === 1 ? '' : 's'} Available</button>` : ''}</div>`
              : (isMemberExpiredBanner
                  ? `<div style="font-size:13.5px; font-weight:800; color:#dc2626;"><i class="fa-solid fa-triangle-exclamation"></i> Member Plan Expired (${escapeHtml(cu.membershipPlan || 'Member Pass')} · ended ${escapeHtml(formattedMemExpired || memValidIsoBanner)})</div>
                     <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">Renew below to restore Member access. Permanent Free Batch <strong>RP-Trial (₹0)</strong> remains active.${formattedEnrollValid && formattedEnrollValid !== '-' ? ` Active Batch Valid till ${escapeHtml(formattedEnrollValid)}.` : ''}${activeCouponsCount > 0 ? ` · <button type="button" class="rp-promo-count-badge" onclick="window.toggleBuyPlansPromoDrawer()"><i class="fa-solid fa-tag"></i> ${activeCouponsCount} Promo Coupon${activeCouponsCount === 1 ? '' : 's'} Available</button>` : ''}</div>`
                  : `<div style="font-size:13.5px; font-weight:800; color:var(--secondary);">Your Current Batches: <span style="color:var(--primary);">${escapeHtml(userBatches.join(', '))}</span>${formattedEnrollValid && formattedEnrollValid !== '-' ? ` · Valid till ${escapeHtml(formattedEnrollValid)}` : ''}</div>
                     <div style="font-size:12px; color:var(--text-muted); margin-top:3px; display:flex; align-items:center; flex-wrap:wrap; gap:6px;"><span>Permanent Free Tier <strong>RP-Trial (₹0)</strong> always stays active alongside any paid batch or membership.${_isCurrentCallerRestrictedAdmin() ? ' You can buy any other batch below for personal learning — purchasing a batch does not grant admin upload permission in that batch.' : ''}</span>${activeCouponsCount > 0 ? `<button type="button" class="rp-promo-count-badge" onclick="window.toggleBuyPlansPromoDrawer()"><i class="fa-solid fa-tag"></i> ${activeCouponsCount} Promo Coupon${activeCouponsCount === 1 ? '' : 's'} Available</button>` : ''}</div>`)}
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            ${pendingRequestsCount > 0 ? `
              <button type="button" class="btn btn-sm" style="background:rgba(245,158,11,0.14); color:#d97706; border:1px solid rgba(245,158,11,0.38); font-weight:800; white-space:nowrap;" onclick="window.switchBuyPlansSubtab('history')">
                <i class="fa-solid fa-hourglass-half"></i> ${pendingRequestsCount} Pending Approval
              </button>
            ` : ''}
            <button type="button" class="btn btn-secondary btn-sm" style="white-space:nowrap;" onclick="window.switchBuyPlansSubtab('history')">
              <i class="fa-solid fa-receipt"></i> Fee Payment History
            </button>
          </div>
        </div>
        ${activeCouponsCount > 0 ? `
          <div id="rp-buy-plans-promo-drawer" style="display:none; margin-top:12px; padding-top:12px; border-top:1px dashed var(--border);">
            <div style="font-size:11.5px; font-weight:800; color:var(--secondary); margin-bottom:8px;"><i class="fa-solid fa-ticket" style="color:#059669;"></i> Active Promo Coupons (Click Copy and apply at checkout)</div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap:8px;">
              ${activeCoupons.map((cp) => {
                const safeCode = escapeHtml(cp.code).replace(/'/g, "\\'");
                const discText = cp.discountType === 'PERCENT' ? `${cp.value}% OFF` : `₹${Number(cp.value || 0).toLocaleString('en-IN')} OFF`;
                const scopeText = cp.appliesTo === 'MEMBER' ? 'Member Plans' : (cp.appliesTo === 'BATCH' ? (cp.targetBatches?.length ? cp.targetBatches.join(', ') : 'Batch Plans') : 'All Paid Plans');
                const expText = cp.validUntil ? `Valid till ${formatReadableFeeDate(cp.validUntil)}` : 'No expiry';
                return `
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 11px; border-radius:9px; background:rgba(16,185,129,0.06); border:1px dashed rgba(16,185,129,0.35);">
                    <div style="min-width:0;">
                      <div class="mono-num" style="font-size:12.5px; font-weight:900; color:#047857;">${escapeHtml(cp.code)} <span style="font-weight:700; color:var(--secondary);">· ${escapeHtml(discText)}</span></div>
                      <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">${escapeHtml(scopeText)} · ${escapeHtml(expText)}</div>
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 9px; font-size:11px; white-space:nowrap;" onclick="if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText('${safeCode}').catch(()=>{}); showToast('Copied coupon code ${safeCode}', 'success');">Copy</button>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;

    const batchColorThemes = [
      { accent: '#2563eb', border: 'var(--border)', gradient: 'linear-gradient(90deg, #2563eb 0%, #0284c7 100%)', bg: 'var(--surface)', icon: 'fa-graduation-cap' },
      { accent: '#0d9488', border: 'var(--border)', gradient: 'linear-gradient(90deg, #0d9488 0%, #059669 100%)', bg: 'var(--surface)', icon: 'fa-bolt' },
      { accent: '#d97706', border: 'var(--border)', gradient: 'linear-gradient(90deg, #d97706 0%, #ea580c 100%)', bg: 'var(--surface)', icon: 'fa-fire' },
      { accent: '#0284c7', border: 'var(--border)', gradient: 'linear-gradient(90deg, #0284c7 0%, #4f46e5 100%)', bg: 'var(--surface)', icon: 'fa-award' },
      { accent: '#4f46e5', border: 'var(--border)', gradient: 'linear-gradient(90deg, #4f46e5 0%, #2563eb 100%)', bg: 'var(--surface)', icon: 'fa-book-open' }
    ];

    const memberTierThemes = [
      { accent: '#4f46e5', gradient: 'linear-gradient(90deg, #1d4ed8 0%, #0d9488 100%)' },
      { accent: '#0f766e', gradient: 'linear-gradient(90deg, #0f766e 0%, #2563eb 100%)' },
      { accent: '#1e40af', gradient: 'linear-gradient(90deg, #1e40af 0%, #0284c7 100%)' }
    ];

    const totalMemberCount = (cfg.memberPlans || []).length;
    const freeTierCardHtml = `
      <div class="rp-plan-card is-free-tier" data-plan-category="free" data-plan-title="rp-trail rp-trial permanent free tier starter" data-min-price="0" data-sort-order="${totalMemberCount + allBatchNames.length}">
        <div class="rp-plan-card-body">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <span class="rp-plan-type-badge" style="color:#047857; background:rgba(16,185,129,0.1); border-color:rgba(16,185,129,0.28);"><i class="fa-solid fa-seedling"></i> Free Tier</span>
            <span style="font-size:11px; font-weight:800; color:#059669;"><i class="fa-solid fa-circle-check"></i> Active Always</span>
          </div>
          <div style="font-size:16.5px; font-weight:900; color:var(--secondary); line-height:1.25;">RP-Trial (Free Forever)</div>
          <div class="rp-plan-included-batches-box">
            <div><strong>Included Tier:</strong> <span style="color:var(--secondary); font-weight:700;">RP-Trial Free Starter</span></div>
            <div style="margin-top:4px; font-size:11.5px; color:var(--text-muted); line-height:1.45;">
              Includes public Audio Dictations, Pitman Lessons, Skill Typing &amp; CBT Trial tests (1 free attempt on public test pool).
            </div>
          </div>
        </div>
        <div class="rp-plan-card-footer">
          <div>
            <div class="mono-num rp-plan-price-highlight" style="color:#059669;">₹0</div>
            <div style="font-size:11.5px; color:var(--text-muted); font-weight:700; margin-top:2px;">Permanent Validity</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" style="border-radius:9px; font-weight:800;" onclick="window.openEnrolledBatchWorkspace('RP-Trail', 'audio')">
            <i class="fa-solid fa-play"></i> Start Practice
          </button>
        </div>
      </div>
    `;

    // Merged Member Main Plan Cards (with attached Monthly / Quarterly / Annual billing cycle selector + explicit Included Batches)
    const memberCardsHtml = (cfg.memberPlans || []).map((mp, mIdx) => {
      const opts = Array.isArray(mp.billingOptions) && mp.billingOptions.length > 0
        ? mp.billingOptions
        : [{ id: 'mo-1', cycle: 'Annual', label: 'Standard', amount: mp.amount || 0, validityDays: mp.validityDays || 365, note: '', allowInstallments: false, firstInstallmentPercent: 50 }];
      const firstOpt = opts[0];
      const firstSavePct = computeCycleSavingsPercent(firstOpt, opts);
      const minOptPrice = Math.min(...opts.map((o) => Math.max(0, Number(o.amount || 0))));
      const batchInfo = resolvePlanIncludedBatches(mp, allBatchNames);
      const tierTheme = memberTierThemes[mIdx % memberTierThemes.length];
      const fullFirstTitle = opts.length > 1 ? `${mp.name} — ${firstOpt.label}` : mp.name;
      const safeFullTitle = escapeHtml(fullFirstTitle).replace(/'/g, "\\'");
      const safeMainName = escapeHtml(mp.name).replace(/'/g, "\\'");
      const safeCycle = escapeHtml(firstOpt.cycle || firstOpt.label).replace(/'/g, "\\'");
      const safeScope = escapeHtml(mp.accessScope || 'ALL_PAST_CURRENT_UPCOMING').replace(/'/g, "\\'");
      const safeIncBatches = escapeHtml(mp.includedBatches || '').replace(/'/g, "\\'");
      const cleanFirstNote = formatCleanPlanCopy(firstOpt.note || mp.description || '');
      return `
        <div class="rp-plan-card is-member-tier" data-plan-category="member" data-buy-member-card="${mIdx}" data-plan-title="${escapeHtml(String(mp.name || '').toLowerCase())}" data-min-price="${minOptPrice}" data-sort-order="${mIdx}" style="--plan-accent:${tierTheme.accent}; --plan-gradient:${tierTheme.gradient};">
          <div class="rp-plan-card-body">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="rp-plan-type-badge"><i class="fa-solid fa-crown"></i> Member Plan</span>
              <span style="font-size:11px; font-weight:700; color:var(--primary);">${opts.length} Billing Option${opts.length === 1 ? '' : 's'}</span>
            </div>
            <div style="font-size:16.5px; font-weight:900; color:var(--secondary); line-height:1.25;">${escapeHtml(mp.name)}</div>
            ${opts.length > 1 ? `
              <div class="rp-plan-chip-selector" style="margin-top:2px;">
                ${opts.map((o, oIdx) => {
                  const chipSave = computeCycleSavingsPercent(o, opts);
                  return `
                  <button type="button" class="rp-plan-chip-btn ${oIdx === 0 ? 'is-selected' : ''}" data-opt-idx="${oIdx}" onclick="window.selectMemberPlanChip(${mIdx}, ${oIdx})">
                    ${escapeHtml(formatCleanPlanCopy(o.label || o.cycle))} · ${Number(o.amount || 0) > 0 ? '₹' + Number(o.amount || 0).toLocaleString('en-IN') : '₹0'}${chipSave > 0 ? `<span class="rp-cycle-save-pill">Save ${chipSave}%</span>` : ''}
                  </button>`;
                }).join('')}
              </div>
            ` : ''}
            <div class="rp-plan-included-batches-box">
              <div><strong>Included Batches (${escapeHtml(batchInfo.scopeLabel)}):</strong></div>
              <div style="margin-top:2px; color:var(--secondary); font-weight:600;">${escapeHtml(batchInfo.displayText)}</div>
              ${renderSpecialCoursesBadgesHtml(mp.allowedModules)}
              ${renderIncludedBooksBadgesHtml(mp.includedBooks)}
            </div>
            <div class="rp-member-inst-badge" style="display:${firstOpt.allowInstallments && firstOpt.amount > 0 ? 'inline-flex' : 'none'}; align-items:center; gap:5px; font-size:11px; font-weight:700; color:#0369a1;">
              <i class="fa-solid fa-layer-group"></i> 2-Part Split Installments Available
            </div>
            ${cleanFirstNote ? `<p class="rp-member-active-note" style="margin:0; font-size:12px; color:var(--text-muted); line-height:1.45;">${escapeHtml(cleanFirstNote)}</p>` : ''}
            ${(() => {
              const pendingMemberReq = window.getPendingFeeRequestForTarget('member', 'ALL_BATCHES', mp.name);
              if (!pendingMemberReq) return '';
              return `
                <div style="padding:8px 10px; border-radius:9px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.4); font-size:11.5px; color:var(--secondary); font-weight:700;">
                  <i class="fa-solid fa-hourglass-half" style="color:#d97706;"></i> Approval Pending${pendingMemberReq.ReceiptNo ? ` · Ref #${escapeHtml(pendingMemberReq.ReceiptNo)}` : ''}. Duplicate request is disabled until reviewed.
                </div>
              `;
            })()}
          </div>
          <div class="rp-plan-card-footer">
            <div>
              <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                <div class="mono-num rp-member-active-price rp-plan-price-highlight">${Number(firstOpt.amount || 0) > 0 ? '₹' + Number(firstOpt.amount || 0).toLocaleString('en-IN') : '₹0 (Free)'}</div>
                <span class="rp-cycle-save-pill rp-member-active-save" style="display:${firstSavePct > 0 ? 'inline-flex' : 'none'}; margin-left:0;">${firstSavePct > 0 ? `Save ${firstSavePct}%` : ''}</span>
              </div>
              <div class="rp-member-active-days" style="font-size:11.5px; color:var(--text-muted); font-weight:700; margin-top:2px;">${escapeHtml(formatCleanPlanCopy(firstOpt.label || firstOpt.cycle))} · ${firstOpt.validityDays} days validity</div>
            </div>
            ${window.getPendingFeeRequestForTarget('member', 'ALL_BATCHES', mp.name)
              ? `<button type="button" class="btn btn-secondary btn-sm rp-member-pay-cta" data-pending-blocked="1" disabled style="opacity:0.85; cursor:not-allowed; font-weight:800; color:#d97706; border-color:rgba(245,158,11,0.45);"><i class="fa-solid fa-hourglass-half"></i> Request Pending</button>`
              : `<button type="button" class="btn btn-sm rp-plan-cta-vibrant rp-member-pay-cta" onclick="window.openStudentUpiFeeCheckout('member', 'ALL_BATCHES', ${Math.max(0, Number(firstOpt.amount || 0))}, '${safeFullTitle}', ${firstOpt.validityDays}, '${safeFullTitle}', 'buy-plans-upi-checkout-panel', { mainPlanName: '${safeMainName}', billingCycle: '${safeCycle}', accessScope: '${safeScope}', includedBatches: '${safeIncBatches}', includeUpcoming: ${mp.includeUpcoming ? 'true' : 'false'}, allowInstallments: ${firstOpt.allowInstallments && firstOpt.amount > 0 ? 'true' : 'false'}, firstInstallmentPercent: ${firstOpt.firstInstallmentPercent || 50} })">
                  ${firstOpt.amount > 0 ? '<i class="fa-solid fa-qrcode"></i> Buy Member Plan' : '<i class="fa-solid fa-paper-plane"></i> Request Free (₹0)'}
                </button>`}
          </div>
        </div>
      `;
    }).join('');

    // Merged Individual Batch Multi-Plan Cards (with Monthly / Quarterly / Annual cycle selector, Special Courses & Enrollment Status)
    const batchCardsHtml = allBatchNames.map((bName, bIdx) => {
      const plans = (cfg.batchPlans[bName] && cfg.batchPlans[bName].length > 0)
        ? cfg.batchPlans[bName]
        : [];
      const firstPlan = plans[0] || { name: 'Standard Plan', cycle: 'Custom', amount: 0, validityDays: 90, note: 'Contact Admin for pricing.', allowInstallments: false, firstInstallmentPercent: 50, allowedModules: [] };
      const minBatchPrice = plans.length > 0 ? Math.min(...plans.map((p) => Math.max(0, Number(p.amount || 0)))) : 99999999;
      const firstEffVal = resolveEffectiveBatchPlanValidity(bName, firstPlan);
      const batchAllowedMods = Array.isArray(firstPlan.allowedModules) ? firstPlan.allowedModules : [];
      const alreadyEnrolled = (typeof userHasBatchAssigned === 'function')
        ? userHasBatchAssigned(cu.userId, bName, cu.batch || cu.Batch || '')
        : userBatches.some((ub) => ub.toLowerCase() === bName.toLowerCase());
      const admState = getBatchAdmissionStateClient(bName);
      const isEnrollmentClosed = admState.isClosed;
      const closeDate = admState.admissionCloseDate;
      const prettyCloseDate = closeDate ? formatReadableFeeDate(closeDate) : '';
      const balInfo = installmentMap[bName];
      const hasPendingBalance = Boolean(balInfo && balInfo.remainingBalance > 0);
      const pendingBatchReq = window.getPendingFeeRequestForTarget('batch', bName);
      const safeB = escapeHtml(String(bName).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const safeFirstPlan = escapeHtml(String(firstPlan.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const safeFirstCycle = escapeHtml(String(firstPlan.cycle || firstPlan.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const safeBalPlan = escapeHtml(String((balInfo && balInfo.planName) || firstPlan.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const theme = batchColorThemes[bIdx % batchColorThemes.length];
      const rawNote = String(firstPlan.note || '').trim();
      const cleanedNote = isEnrollmentClosed
        ? ''
        : formatCleanPlanCopy(rawNote || 'Dedicated batch study material, dictations & tests + permanent RP-Trial free access.');

      return `
        <div class="rp-plan-card ${alreadyEnrolled ? 'is-enrolled' : ''} ${pendingBatchReq ? 'is-pending-request' : ''} ${isEnrollmentClosed ? 'is-enrollment-closed' : ''}" data-plan-category="batch" data-buy-batch-card="${bIdx}" data-batch-name="${escapeHtml(bName)}" data-plan-title="${escapeHtml(String(bName || '').toLowerCase())}" data-min-price="${minBatchPrice}" data-sort-order="${totalMemberCount + bIdx}" style="--plan-accent:${theme.accent}; --plan-border:${isEnrollmentClosed ? 'rgba(220, 38, 38, 0.45)' : (pendingBatchReq ? 'rgba(245, 158, 11, 0.55)' : (alreadyEnrolled ? 'rgba(16, 185, 129, 0.5)' : theme.border))}; --plan-gradient:${theme.gradient}; --plan-bg:${theme.bg};">
          <div class="rp-plan-card-body">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="rp-plan-type-badge"><i class="fa-solid ${theme.icon}"></i> Batch Plan</span>
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                ${isEnrollmentClosed
                  ? `<span style="font-size:10.5px; font-weight:800; color:#dc2626; background:rgba(220,38,38,0.12); padding:2px 8px; border-radius:6px; border:1px solid rgba(220,38,38,0.3);"><i class="fa-solid fa-lock"></i> ${admState.reason === 'date' && prettyCloseDate && prettyCloseDate !== '-' ? `Closed on ${escapeHtml(prettyCloseDate)}` : 'Enrollment Closed'}</span>`
                  : (prettyCloseDate && prettyCloseDate !== '-' ? `<span style="font-size:10.5px; font-weight:800; color:#b45309; background:rgba(245,158,11,0.12); padding:2px 8px; border-radius:6px; border:1px solid rgba(245,158,11,0.3);"><i class="fa-regular fa-calendar-xmark"></i> Adm Closes: ${escapeHtml(prettyCloseDate)}</span>` : '')}
                ${pendingBatchReq
                  ? '<span style="font-size:11px; font-weight:800; color:#d97706;"><i class="fa-solid fa-hourglass-half"></i> Approval Pending</span>'
                  : (alreadyEnrolled
                      ? '<span style="font-size:11px; font-weight:800; color:#059669;"><i class="fa-solid fa-circle-check"></i> Enrolled</span>'
                      : (!isEnrollmentClosed && plans.length > 0 ? `<span style="font-size:11px; font-weight:700; color:var(--text-muted);">${plans.length} Cycle${plans.length === 1 ? '' : 's'}</span>` : ''))}
              </div>
            </div>
            <div style="font-size:16.5px; font-weight:900; color:var(--secondary); line-height:1.25;">${escapeHtml(bName)}</div>
            ${!isEnrollmentClosed && plans.length > 1 ? `
              <div class="rp-plan-chip-selector" style="margin-top:2px;">
                ${plans.map((pl, pIdx) => {
                  const effPl = resolveEffectiveBatchPlanValidity(bName, pl);
                  const chipSave = computeCycleSavingsPercent(pl, plans);
                  return `
                  <button type="button" class="rp-plan-chip-btn ${pIdx === 0 ? 'is-selected' : ''}" data-plan-idx="${pIdx}" data-amt="${pl.amount}" data-days="${effPl.days}" data-valid-date="${escapeHtml(effPl.validityDate)}" data-plan-name="${escapeHtml(pl.name)}" data-cycle="${escapeHtml(pl.cycle || pl.name)}" data-note="${escapeHtml(pl.note || '')}" data-inst="${pl.allowInstallments ? '1' : '0'}" data-inst-pct="${pl.firstInstallmentPercent || 50}" onclick="window.selectBatchPlanChip(${bIdx}, ${pIdx})">
                    ${escapeHtml(formatCleanPlanCopy(pl.name))} · ${Number(pl.amount || 0) > 0 ? '₹' + Number(pl.amount || 0).toLocaleString('en-IN') : '₹0'}${chipSave > 0 ? `<span class="rp-cycle-save-pill">Save ${chipSave}%</span>` : ''}
                  </button>`;
                }).join('')}
              </div>
            ` : ''}
            <div class="rp-plan-included-batches-box">
              <div><strong>Included Batch:</strong> <span style="color:var(--secondary); font-weight:700;">${escapeHtml(bName)}</span> + RP-Trial (Free)</div>
              <div class="rp-batch-courses-wrap">${renderSpecialCoursesBadgesHtml(batchAllowedMods)}</div>
              <div class="rp-batch-books-wrap">${renderIncludedBooksBadgesHtml(firstPlan.includedBooks)}</div>
            </div>
            <div class="rp-batch-inst-badge" style="display:${firstPlan.allowInstallments && firstPlan.amount > 0 && !isEnrollmentClosed ? 'inline-flex' : 'none'}; align-items:center; gap:5px; font-size:11px; font-weight:700; color:#0284c7;">
              <i class="fa-solid fa-layer-group"></i> 2-Part Split Installments Available
            </div>
            ${isEnrollmentClosed ? `
              <div style="padding:8px 10px; border-radius:9px; background:rgba(220,38,38,0.09); border:1px solid rgba(220,38,38,0.32); font-size:11.5px; color:#b91c1c; font-weight:700; line-height:1.45;">
                <i class="fa-solid fa-ban"></i> ${admState.reason === 'date' && prettyCloseDate && prettyCloseDate !== '-' ? `Admissions for <strong>${escapeHtml(bName)}</strong> closed after <strong>${escapeHtml(prettyCloseDate)}</strong>.` : `New admissions for <strong>${escapeHtml(bName)}</strong> are currently closed by Admin.`}${alreadyEnrolled ? ' Your existing access remains active.' : ''}
              </div>
            ` : ''}
            ${pendingBatchReq ? `
              <div style="padding:8px 10px; border-radius:9px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.42); font-size:11.5px; color:var(--secondary); font-weight:700; line-height:1.45;">
                <i class="fa-solid fa-clock" style="color:#d97706;"></i> Purchase Request Already Pending${pendingBatchReq.ReceiptNo ? ` (Ref: <strong>${escapeHtml(pendingBatchReq.ReceiptNo)}</strong>)` : ''}. You cannot apply again for this batch while approval is pending.
              </div>
            ` : ''}
            ${hasPendingBalance && !pendingBatchReq ? `
              <div style="padding:8px 10px; border-radius:8px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.36); font-size:11.5px; color:var(--secondary);">
                <strong>Installment Balance Due:</strong> Paid ₹${Number(balInfo.totalPaid || 0).toLocaleString('en-IN')} of ₹${Number(balInfo.totalPlanFee || 0).toLocaleString('en-IN')} · <strong class="mono-num">Balance ₹${Number(balInfo.remainingBalance || 0).toLocaleString('en-IN')}</strong>
              </div>
            ` : ''}
            ${cleanedNote ? `<div class="rp-batch-active-note" style="font-size:12px; color:var(--text-muted); line-height:1.45;">${escapeHtml(cleanedNote)}</div>` : ''}
          </div>
          <div class="rp-plan-card-footer">
            <div>
              ${isEnrollmentClosed
                ? `<div style="font-size:13px; font-weight:800; color:#dc2626;">Admissions Closed</div>`
                : `<div class="mono-num rp-batch-active-price rp-plan-price-highlight">${plans.length > 0 ? (Number(firstPlan.amount || 0) > 0 ? '₹' + Number(firstPlan.amount || 0).toLocaleString('en-IN') : '₹0 (Free)') : 'Contact Admin'}</div>`}
              <div class="rp-batch-active-days" style="font-size:11.5px; color:var(--text-muted); font-weight:700; margin-top:2px;">${escapeHtml(formatCleanPlanCopy(firstPlan.name))} · ${escapeHtml(firstEffVal.displayText)}</div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${pendingBatchReq
                ? `<button type="button" class="btn btn-secondary btn-sm rp-batch-pay-cta" data-pending-blocked="1" disabled style="opacity:0.88; cursor:not-allowed; font-weight:800; color:#d97706; border-color:rgba(245,158,11,0.45);"><i class="fa-solid fa-hourglass-half"></i> Request Pending</button>`
                : `${hasPendingBalance
                    ? `<button type="button" class="btn btn-sm btn-warning" style="background:linear-gradient(135deg,#f59e0b,#ea580c); color:#fff; border:none; border-radius:10px; font-weight:800;" onclick="window.openStudentUpiFeeCheckout('batch', '${safeB}', ${Number(balInfo.totalPlanFee || 0)}, '${safeB} — Installment 2 / Balance', ${balInfo.validityDays}, '${safeBalPlan}', 'buy-plans-upi-checkout-panel', { mode: 'balance', remainingBalance: ${Number(balInfo.remainingBalance || 0)}, priorPaid: ${Number(balInfo.totalPaid || 0)}, totalPlanFee: ${Number(balInfo.totalPlanFee || 0)} })"><i class="fa-solid fa-wallet"></i> Pay Balance ₹${Number(balInfo.remainingBalance || 0).toLocaleString('en-IN')}</button>`
                    : ''}
                  ${isEnrollmentClosed
                    ? `<button type="button" class="btn btn-secondary btn-sm rp-batch-pay-cta" data-enrollment-closed="1" disabled style="opacity:0.85; cursor:not-allowed; font-weight:800; color:#dc2626; border-color:rgba(220,38,38,0.4);"><i class="fa-solid fa-lock"></i> Enrollment Closed</button>`
                    : (plans.length > 0
                        ? `<button type="button" class="btn btn-sm rp-plan-cta-vibrant rp-batch-pay-cta" onclick="window.openStudentUpiFeeCheckout('batch', '${safeB}', ${Math.max(0, Number(firstPlan.amount || 0))}, '${safeB} — ${safeFirstPlan}', ${firstEffVal.days}, '${safeFirstPlan}', 'buy-plans-upi-checkout-panel', { allowInstallments: ${firstPlan.allowInstallments && firstPlan.amount > 0 ? 'true' : 'false'}, firstInstallmentPercent: ${firstPlan.firstInstallmentPercent || 50}, billingCycle: '${safeFirstCycle}' })">${firstPlan.amount > 0 ? `<i class="fa-solid fa-indian-rupee-sign"></i> ${alreadyEnrolled ? 'Renew Plan' : 'Buy Batch'}` : `<i class="fa-solid fa-paper-plane"></i> Request Free (₹0)`}</button>`
                        : `<span style="font-size:11px; color:var(--text-muted); font-weight:700;">Not Priced Yet</span>`)}`}
            </div>
          </div>
        </div>
      `;
    }).join('');

    const totalBatchCount = allBatchNames.length;
    const totalShownCardsCount = 1 + totalMemberCount + totalBatchCount;
    const hasAnyPlans = totalShownCardsCount > 0;
    let activeCategoryFilter = 'all';

    window.toggleBuyPlansPromoDrawer = function () {
      const drawer = document.getElementById('rp-buy-plans-promo-drawer');
      if (!drawer) return;
      drawer.style.display = drawer.style.display === 'none' ? 'block' : 'none';
    };

    window.filterMergedBuyPlansGrid = function (category) {
      const container = document.getElementById('rp-merged-plans-hub-container');
      if (!container) return;
      if (typeof category === 'string' && category.trim()) {
        activeCategoryFilter = category.trim().toLowerCase();
      }
      container.querySelectorAll('.rp-merged-plan-filter-btn').forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute('data-filter') === activeCategoryFilter);
      });
      const q = String(document.getElementById('rp-buy-plans-search')?.value || '').trim().toLowerCase();
      const sortMode = String(document.getElementById('rp-buy-plans-sort')?.value || 'recommended').trim().toLowerCase();
      const grid = container.querySelector('.rp-merged-plans-grid');
      const cards = Array.from(container.querySelectorAll('.rp-plan-card[data-plan-category]'));
      cards.sort((a, b) => {
        if (sortMode === 'price-asc') {
          return Number(a.getAttribute('data-min-price') || 0) - Number(b.getAttribute('data-min-price') || 0);
        }
        if (sortMode === 'price-desc') {
          return Number(b.getAttribute('data-min-price') || 0) - Number(a.getAttribute('data-min-price') || 0);
        }
        if (sortMode === 'title-asc') {
          return String(a.getAttribute('data-plan-title') || '').localeCompare(String(b.getAttribute('data-plan-title') || ''));
        }
        return Number(a.getAttribute('data-sort-order') || 0) - Number(b.getAttribute('data-sort-order') || 0);
      });
      if (grid) {
        cards.forEach((card) => grid.appendChild(card));
      }
      let visibleCount = 0;
      cards.forEach((card) => {
        const catMatch = activeCategoryFilter === 'all' || card.getAttribute('data-plan-category') === activeCategoryFilter;
        const textHay = `${card.getAttribute('data-plan-title') || ''} ${card.textContent || ''}`.toLowerCase();
        const searchMatch = !q || textHay.includes(q);
        const show = catMatch && searchMatch;
        card.style.display = show ? 'flex' : 'none';
        if (show) visibleCount++;
      });
      const countEl = document.getElementById('rp-merged-plans-visible-count');
      if (countEl) {
        countEl.textContent = `${visibleCount} Plan${visibleCount === 1 ? '' : 's'} Shown`;
      }
      const emptyBox = document.getElementById('rp-merged-plans-empty-state');
      if (emptyBox) {
        emptyBox.style.display = visibleCount === 0 ? 'block' : 'none';
      }
    };

    // Build side-by-side Plan Comparison Matrix across RP-Trail + Member Plans + Batch Plans
    const compareCols = [
      {
        kind: 'free',
        title: 'RP-Trial (Free)',
        categoryLabel: 'Permanent Free Tier',
        cyclesHtml: '<strong class="tabular-nums" style="color:#059669;">₹0</strong> (Free Forever)',
        validityText: 'Permanent',
        installmentsText: 'Not Needed',
        admissionHtml: '<span style="color:#059669; font-weight:700;"><i class="fa-solid fa-circle-check"></i> Open Always</span>',
        batchesText: 'RP-Trial Free Tier Only',
        coursesSummaryText: 'Free / Public Pool Only',
        reattemptHtml: '<span style="color:#b45309; font-weight:700;"><i class="fa-solid fa-ban"></i> 1 Attempt Only</span>',
        booksSummaryText: 'None Included',
        modulesSet: new Set(SPECIAL_COURSE_MODULE_KEYS),
        actionHtml: '<span style="font-size:11px; font-weight:700; color:#059669;"><i class="fa-solid fa-circle-check"></i> Active Free Tier</span>'
      },
      ...(cfg.memberPlans || []).map((mp) => {
        const opts = Array.isArray(mp.billingOptions) && mp.billingOptions.length > 0
          ? mp.billingOptions
          : [{ cycle: 'Annual', label: 'Standard', amount: mp.amount || 0, validityDays: mp.validityDays || 365, allowInstallments: false, firstInstallmentPercent: 50 }];
        const firstOpt = opts[0];
        const batchInfo = resolvePlanIncludedBatches(mp, allBatchNames);
        const effMods = resolveEffectivePlanModules(mp.allowedModules);
        const effModsSet = new Set(effMods);
        const pendingMemberReq = window.getPendingFeeRequestForTarget('member', 'ALL_BATCHES', mp.name);
        const fullFirstTitle = opts.length > 1 ? `${mp.name} — ${firstOpt.label}` : mp.name;
        const safeFullTitle = escapeHtml(fullFirstTitle).replace(/'/g, "\\'");
        const safeMainName = escapeHtml(mp.name).replace(/'/g, "\\'");
        const safeCycle = escapeHtml(firstOpt.cycle || firstOpt.label).replace(/'/g, "\\'");
        const safeScope = escapeHtml(mp.accessScope || 'ALL_PAST_CURRENT_UPCOMING').replace(/'/g, "\\'");
        const safeIncBatches = escapeHtml(mp.includedBatches || '').replace(/'/g, "\\'");
        const cyclesHtml = opts.map((o) => {
          const savePct = computeCycleSavingsPercent(o, opts);
          return `<div class="tabular-nums">${escapeHtml(formatCleanPlanCopy(o.label || o.cycle))}: <strong>${Number(o.amount || 0) > 0 ? '₹' + Number(o.amount || 0).toLocaleString('en-IN') : '₹0'}</strong> <span style="color:var(--text-muted);">(${o.validityDays}d)</span>${savePct > 0 ? ` <span class="rp-cycle-save-pill">Save ${savePct}%</span>` : ''}</div>`;
        }).join('');
        const anyInst = opts.some((o) => o.allowInstallments && o.amount > 0);
        const actionHtml = pendingMemberReq
          ? '<span style="font-size:11px; font-weight:700; color:#d97706;"><i class="fa-solid fa-hourglass-half"></i> Pending</span>'
          : `<button type="button" class="btn btn-primary btn-sm" style="padding:4px 10px; font-size:11px;" onclick="window.openStudentUpiFeeCheckout('member', 'ALL_BATCHES', ${Math.max(0, Number(firstOpt.amount || 0))}, '${safeFullTitle}', ${firstOpt.validityDays}, '${safeFullTitle}', 'buy-plans-upi-checkout-panel', { mainPlanName: '${safeMainName}', billingCycle: '${safeCycle}', accessScope: '${safeScope}', includedBatches: '${safeIncBatches}', includeUpcoming: ${mp.includeUpcoming ? 'true' : 'false'}, allowInstallments: ${firstOpt.allowInstallments && firstOpt.amount > 0 ? 'true' : 'false'}, firstInstallmentPercent: ${firstOpt.firstInstallmentPercent || 50} })">${firstOpt.amount > 0 ? 'Buy Plan' : 'Request Free'}</button>`;
        return {
          kind: 'member',
          title: mp.name,
          categoryLabel: 'Member Pass',
          cyclesHtml,
          validityText: `${firstOpt.validityDays}${opts.length > 1 ? '+' : ''} Days`,
          installmentsText: anyInst ? '2-Part Split Available' : 'Full Payment',
          admissionHtml: '<span style="color:var(--primary); font-weight:700;"><i class="fa-solid fa-crown"></i> Open</span>',
          batchesText: batchInfo.displayText,
          coursesSummaryText: `${effMods.length} of ${SPECIAL_COURSE_MODULE_KEYS.length} Courses`,
          booksSummaryText: (mp.includedBooks && mp.includedBooks.length > 0)
            ? mp.includedBooks.map((bk) => `${bk.title} (${bk.formatType === 'physical' ? 'Physical' : (bk.formatType === 'both' ? 'Physical + Virtual' : 'Virtual')})`).join(', ')
            : 'None Included',
          reattemptHtml: formatPlanReattemptCompareHtml(effModsSet, 'Covered Batches'),
          modulesSet: effModsSet,
          actionHtml
        };
      }),
      ...allBatchNames.map((bName) => {
        const plans = (cfg.batchPlans[bName] && cfg.batchPlans[bName].length > 0) ? cfg.batchPlans[bName] : [];
        const firstPlan = plans[0] || { name: 'Standard Plan', cycle: 'Custom', amount: 0, validityDays: 90, allowInstallments: false, firstInstallmentPercent: 50, allowedModules: [], includedBooks: [] };
        const firstEffVal = resolveEffectiveBatchPlanValidity(bName, firstPlan);
        const unionMods = plans.length > 0
          ? Array.from(new Set(plans.flatMap((p) => resolveEffectivePlanModules(p.allowedModules))))
          : resolveEffectivePlanModules(firstPlan.allowedModules);
        const unionModsSet = new Set(unionMods);
        const alreadyEnrolled = (typeof userHasBatchAssigned === 'function')
          ? userHasBatchAssigned(cu.userId, bName, cu.batch || cu.Batch || '')
          : userBatches.some((ub) => ub.toLowerCase() === bName.toLowerCase());
        const admState = getBatchAdmissionStateClient(bName);
        const isEnrollmentClosed = admState.isClosed;
        const closeDate = admState.admissionCloseDate;
        const prettyCloseDate = closeDate ? formatReadableFeeDate(closeDate) : '';
        const pendingBatchReq = window.getPendingFeeRequestForTarget('batch', bName);
        const safeB = escapeHtml(String(bName).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const safeFirstPlan = escapeHtml(String(firstPlan.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const safeFirstCycle = escapeHtml(String(firstPlan.cycle || firstPlan.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const cyclesHtml = isEnrollmentClosed
          ? '<span style="color:#dc2626; font-weight:700;">Admissions Closed</span>'
          : (plans.length > 0
              ? plans.map((pl) => {
                  const effPl = resolveEffectiveBatchPlanValidity(bName, pl);
                  const prettyDate = effPl.validityDate ? formatReadableFeeDate(effPl.validityDate) : '';
                  const valLabel = prettyDate && prettyDate !== '-' ? `till ${prettyDate} · ${effPl.days}d` : `${effPl.days}d`;
                  return `<div class="tabular-nums">${escapeHtml(formatCleanPlanCopy(pl.name))}: <strong>${Number(pl.amount || 0) > 0 ? '₹' + Number(pl.amount || 0).toLocaleString('en-IN') : '₹0'}</strong> <span style="color:var(--text-muted);">(${valLabel})</span></div>`;
                }).join('')
              : '<span style="color:var(--text-muted);">Contact Admin</span>');
        const anyInst = !isEnrollmentClosed && plans.some((p) => p.allowInstallments && p.amount > 0);
        const admissionHtml = isEnrollmentClosed
          ? `<span style="color:#dc2626; font-weight:700;"><i class="fa-solid fa-lock"></i> ${admState.reason === 'date' && prettyCloseDate && prettyCloseDate !== '-' ? `Closed (${escapeHtml(prettyCloseDate)})` : 'Closed'}</span>`
          : (prettyCloseDate && prettyCloseDate !== '-'
              ? `<span style="color:#b45309; font-weight:700;">Closes ${escapeHtml(prettyCloseDate)}</span>`
              : '<span style="color:#059669; font-weight:700;">Open</span>');
        let actionHtml = '<span style="font-size:11px; color:var(--text-muted);">Not Priced</span>';
        if (pendingBatchReq) {
          actionHtml = '<span style="font-size:11px; font-weight:700; color:#d97706;"><i class="fa-solid fa-hourglass-half"></i> Pending</span>';
        } else if (isEnrollmentClosed) {
          actionHtml = '<span style="font-size:11px; font-weight:700; color:#dc2626;"><i class="fa-solid fa-lock"></i> Closed</span>';
        } else if (plans.length > 0) {
          actionHtml = `<button type="button" class="btn btn-primary btn-sm" style="padding:4px 10px; font-size:11px;" onclick="window.openStudentUpiFeeCheckout('batch', '${safeB}', ${Math.max(0, Number(firstPlan.amount || 0))}, '${safeB} — ${safeFirstPlan}', ${firstEffVal.days}, '${safeFirstPlan}', 'buy-plans-upi-checkout-panel', { allowInstallments: ${firstPlan.allowInstallments && firstPlan.amount > 0 ? 'true' : 'false'}, firstInstallmentPercent: ${firstPlan.firstInstallmentPercent || 50}, billingCycle: '${safeFirstCycle}' })">${firstPlan.amount > 0 ? (alreadyEnrolled ? 'Renew' : 'Buy Batch') : 'Request Free'}</button>`;
        }
        const unionBooks = normalizePlanIncludedBooks(plans.length > 0 ? plans.flatMap((p) => p.includedBooks || []) : firstPlan.includedBooks);
        const prettyFirstValid = firstEffVal.validityDate ? formatReadableFeeDate(firstEffVal.validityDate) : '';
        return {
          kind: 'batch',
          title: bName,
          categoryLabel: 'Dedicated Batch',
          cyclesHtml,
          validityText: plans.length > 0
            ? (prettyFirstValid && prettyFirstValid !== '-' ? `Till ${prettyFirstValid} (${firstEffVal.days}d)` : `${firstEffVal.days}${plans.length > 1 ? '+' : ''} Days`)
            : '-',
          installmentsText: isEnrollmentClosed ? 'Admissions Closed' : (anyInst ? '2-Part Split Available' : 'Full Payment'),
          admissionHtml,
          batchesText: `${bName} + RP-Trial (Free)`,
          coursesSummaryText: `${unionMods.length} of ${SPECIAL_COURSE_MODULE_KEYS.length} Courses`,
          booksSummaryText: unionBooks.length > 0
            ? unionBooks.map((bk) => `${bk.title} (${bk.formatType === 'physical' ? 'Physical' : (bk.formatType === 'both' ? 'Physical + Virtual' : 'Virtual')})`).join(', ')
            : 'None Included',
          reattemptHtml: formatPlanReattemptCompareHtml(unionModsSet, bName),
          modulesSet: unionModsSet,
          actionHtml
        };
      })
    ];

    const trialOnlyTestKeys = new Set(['audio', 'pitman', 'typingtest', 'cbttest']);
    const comparisonMatrixHtml = compareCols.length > 0 ? `
      <div class="rp-plan-compare-card" id="rp-buy-plans-compare-section">
        <div class="rp-plan-compare-head">
          <div style="min-width:0; flex:1 1 220px;">
            <h4 style="margin:0; font-size:15px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-table-columns" style="color:var(--primary);"></i> Compare All Plans Side-by-Side</h4>
            <p style="margin:2px 0 0 0; font-size:12px; color:var(--text-muted);">Compare Free Tier, Member Tiers, and Dedicated Batches across pricing, unlocked sections, and section-scoped test reattempts.</p>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span id="rp-plan-compare-scroll-hint" style="font-size:11px; font-weight:700; color:var(--primary); background:rgba(37,99,235,0.08); border:1px solid rgba(37,99,235,0.2); border-radius:999px; padding:3px 9px; display:none; align-items:center; gap:5px;">
              <i class="fa-solid fa-arrows-left-right"></i> Scroll / Swipe Left-Right
            </span>
            <span class="tabular-nums" style="font-size:11.5px; font-weight:700; color:var(--text-muted);">${compareCols.length} Plans Compared</span>
          </div>
        </div>
        <div class="rp-plan-compare-scroll" id="rp-plan-compare-scroll-box">
          <table class="rp-plan-compare-table">
            <thead>
              <tr>
                <th>Plan Feature / Course</th>
                ${compareCols.map((c) => `
                  <th>
                    <div style="font-size:10px; text-transform:uppercase; letter-spacing:0.04em; color:${c.kind === 'member' ? '#7c3aed' : (c.kind === 'free' ? '#b45309' : 'var(--primary)')};">${escapeHtml(c.categoryLabel)}</div>
                    <div style="font-size:13px; font-weight:800; color:var(--secondary); margin-top:2px;">${escapeHtml(c.title)}</div>
                  </th>
                `).join('')}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Pricing &amp; Billing Cycles</td>
                ${compareCols.map((c) => `<td>${c.cyclesHtml}</td>`).join('')}
              </tr>
              <tr>
                <td>Validity</td>
                ${compareCols.map((c) => `<td class="tabular-nums">${escapeHtml(c.validityText)}</td>`).join('')}
              </tr>
              <tr>
                <td>Split Installments</td>
                ${compareCols.map((c) => `<td>${escapeHtml(c.installmentsText)}</td>`).join('')}
              </tr>
              <tr>
                <td>Admission Status</td>
                ${compareCols.map((c) => `<td>${c.admissionHtml}</td>`).join('')}
              </tr>
              <tr>
                <td>Included Batches</td>
                ${compareCols.map((c) => `<td>${escapeHtml(c.batchesText)}</td>`).join('')}
              </tr>
              <tr>
                <td>Bundled Books</td>
                ${compareCols.map((c) => `<td style="font-size:11.5px; color:${c.booksSummaryText === 'None Included' ? 'var(--text-muted)' : '#0f766e'}; font-weight:${c.booksSummaryText === 'None Included' ? '500' : '700'};">${escapeHtml(c.booksSummaryText)}</td>`).join('')}
              </tr>
              <tr>
                <td>Test Reattempts (Opened Sections Only)</td>
                ${compareCols.map((c) => `<td>${c.reattemptHtml}</td>`).join('')}
              </tr>
              <tr>
                <td>Special Courses Coverage</td>
                ${compareCols.map((c) => {
                  const cnt = c.modulesSet.size;
                  const colColor = c.kind === 'free' ? '#b45309' : (cnt >= SPECIAL_COURSE_MODULE_KEYS.length ? '#059669' : (cnt === 0 ? '#dc2626' : 'var(--primary)'));
                  return `<td style="color:${colColor}; font-weight:800;">${escapeHtml(c.coursesSummaryText)}</td>`;
                }).join('')}
              </tr>
              ${SPECIAL_COURSE_MODULES.map((mod) => `
                <tr>
                  <td><i class="fa-solid ${SPECIAL_COURSE_ICONS[mod.key] || 'fa-book'}" style="color:var(--primary); width:16px;"></i> ${escapeHtml(mod.label)}</td>
                  ${compareCols.map((c) => {
                    if (c.kind === 'free') {
                      return trialOnlyTestKeys.has(mod.key)
                        ? '<td><span class="rp-cmp-pill is-trial"><i class="fa-solid fa-circle-half-stroke"></i> Public Trial (1 Attempt)</span></td>'
                        : '<td><span class="rp-cmp-pill is-limited"><i class="fa-regular fa-circle-dot"></i> Free Pool Only</span></td>';
                    }
                    const ok = c.modulesSet.has(mod.key);
                    return ok
                      ? '<td><span class="rp-cmp-pill is-full"><i class="fa-solid fa-circle-check"></i> Full Access</span></td>'
                      : '<td><span class="rp-cmp-pill is-excluded"><i class="fa-solid fa-circle-xmark"></i> Not Included</span></td>';
                  }).join('')}
                </tr>
              `).join('')}
              <tr>
                <td>Enroll / Action</td>
                ${compareCols.map((c) => `<td>${c.actionHtml}</td>`).join('')}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    ` : '';

    const mergedPlansShowcaseHtml = `
      <div id="rp-merged-plans-hub-container" class="rp-merged-plans-hub">
        <div class="rp-merged-plans-hero">
          <div style="position:relative; z-index:1;">
            <div style="display:inline-flex; align-items:center; gap:6px; font-size:11px; font-weight:800; letter-spacing:0.06em; text-transform:uppercase; background:rgba(255,255,255,0.18); padding:4px 10px; border-radius:8px; margin-bottom:7px;">
              <i class="fa-solid fa-crown"></i> Membership Passes &amp; Dedicated Batches
            </div>
            <h3 style="margin:0; font-size:19px; font-weight:900; color:#ffffff; letter-spacing:-0.01em;">
              Explore All Member Tiers &amp; Batch Plans
            </h3>
            <p style="margin:4px 0 0 0; font-size:12.5px; color:rgba(255,255,255,0.88);">
              Switch billing cycles, check which courses are available in each plan, and compare plans side-by-side below.
            </p>
          </div>
          <div class="rp-merged-plans-filter-bar" role="tablist" aria-label="Filter plans">
            <button type="button" class="rp-merged-plan-filter-btn is-active" data-filter="all" onclick="window.filterMergedBuyPlansGrid('all')">
              All (${totalShownCardsCount})
            </button>
            <button type="button" class="rp-merged-plan-filter-btn" data-filter="member" onclick="window.filterMergedBuyPlansGrid('member')">
              <i class="fa-solid fa-crown"></i> Member (${totalMemberCount})
            </button>
            <button type="button" class="rp-merged-plan-filter-btn" data-filter="batch" onclick="window.filterMergedBuyPlansGrid('batch')">
              <i class="fa-solid fa-graduation-cap"></i> Batches (${totalBatchCount})
            </button>
            <button type="button" class="rp-merged-plan-filter-btn" data-filter="free" onclick="window.filterMergedBuyPlansGrid('free')">
              <i class="fa-solid fa-seedling"></i> Free (1)
            </button>
          </div>
        </div>
        <div class="rp-merged-plans-body">
          ${hasAnyPlans ? `
            <div class="rp-merged-plans-controls">
              <div class="rp-buy-plans-search-wrap">
                <i class="fa-solid fa-magnifying-glass"></i>
                <input type="search" id="rp-buy-plans-search" name="rp_q_buy_plans_search" class="form-control" placeholder="Search batches, member passes, included books or courses..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" oninput="window.filterMergedBuyPlansGrid()" />
              </div>
              <div class="rp-buy-plans-controls-right">
                <select id="rp-buy-plans-sort" class="form-control rp-buy-plans-sort" onchange="window.filterMergedBuyPlansGrid()">
                  <option value="recommended">Sort: Recommended</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                  <option value="title-asc">Name: A to Z</option>
                </select>
                <span id="rp-merged-plans-visible-count" class="tabular-nums rp-buy-plans-count">${totalShownCardsCount} Plans Shown</span>
              </div>
            </div>
            <div class="rp-merged-plans-grid">
              ${memberCardsHtml}
              ${batchCardsHtml}
              ${freeTierCardHtml}
            </div>
            <div id="rp-merged-plans-empty-state" style="display:none; padding:22px; border-radius:12px; border:1px dashed var(--border); background:var(--background); text-align:center; font-size:13px; color:var(--text-muted); margin-top:10px;">
              No matching plans found. Clear your search or switch to <strong>All</strong> to view all published plans.
            </div>
          ` : `
            <div style="padding:22px; border-radius:12px; border:1px dashed var(--border); background:var(--background); text-align:center; font-size:13px; color:var(--text-muted);">
              No Member Plans or paid batches published yet. You currently have permanent free access to <strong>RP-Trial</strong>.
            </div>
          `}
          ${comparisonMatrixHtml}
        </div>
      </div>
    `;

    mount.innerHTML = `
      ${statusBannerHtml}
      ${mergedPlansShowcaseHtml}
      <div id="buy-plans-upi-checkout-panel" class="card" style="display:none; border:2px solid var(--primary); margin-bottom:18px;"></div>
    `;

    const syncCompareScrollHint = () => {
      const box = document.getElementById('rp-plan-compare-scroll-box');
      const hint = document.getElementById('rp-plan-compare-scroll-hint');
      if (!box || !hint) return;
      const needsScroll = (box.scrollWidth - box.clientWidth) > 4;
      hint.style.display = needsScroll ? 'inline-flex' : 'none';
    };
    window.syncPlanCompareScrollHint = syncCompareScrollHint;
    requestAnimationFrame(() => syncCompareScrollHint());
    if (!window._rpCompareHintResizeBound) {
      window._rpCompareHintResizeBound = true;
      window.addEventListener('resize', () => {
        if (typeof window.syncPlanCompareScrollHint === 'function') window.syncPlanCompareScrollHint();
      });
    }

    // Highlight & scroll directly to the required batch when arriving from an item's Enroll button
    const pendingBatchRaw = String(window._rpPendingEnrollBatch || '').trim();
    if (pendingBatchRaw) {
      window._rpPendingEnrollBatch = '';
      const normTarget = pendingBatchRaw.replace(/^batch\s*:\s*/i, '').trim().toLowerCase();
      if (normTarget) {
        if (typeof window.filterMergedBuyPlansGrid === 'function') {
          window.filterMergedBuyPlansGrid('batch');
        }
        const batchCards = Array.from(mount.querySelectorAll('.rp-plan-card[data-batch-name]'));
        let matched = batchCards.find((el) => String(el.dataset.batchName || '').trim().toLowerCase() === normTarget);
        if (!matched) {
          matched = batchCards.find((el) => {
            const dn = String(el.dataset.batchName || '').trim().toLowerCase();
            return dn && (dn.includes(normTarget) || normTarget.includes(dn));
          });
        }
        if (matched) {
          setTimeout(() => {
            try { matched.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_e) {}
            matched.classList.add('rp-plan-target-highlight');
            setTimeout(() => matched.classList.remove('rp-plan-target-highlight'), 4200);
          }, 90);
          if (typeof showToast === 'function') {
            showToast(`Highlighted required batch: ${matched.dataset.batchName || pendingBatchRaw}`);
          }
        } else if (typeof window.filterMergedBuyPlansGrid === 'function') {
          window.filterMergedBuyPlansGrid('all');
        }
      }
    }
  };

window.setStudentFeeHistoryFilter = function (filterVal) {
    _studentHistoryFilter = filterVal || 'ALL';
    renderStudentFeeHistoryRowsOnly();
  };

window.setStudentFeeHistorySearch = function (searchVal) {
    _studentHistorySearch = String(searchVal || '').trim().toLowerCase();
    renderStudentFeeHistoryRowsOnly();
  };

export function renderStudentInstallmentTrackerBanner() {
    const mount = document.getElementById('student-installment-tracker-mount');
    if (!mount) return;
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    const balMap = computeStudentBatchInstallmentLedger(cu ? cu.userId : '');
    const openBalances = Object.values(balMap).filter(b => b.remainingBalance > 0);
    if (openBalances.length === 0) {
      mount.innerHTML = '';
      mount.style.display = 'none';
      return;
    }
    mount.style.display = 'block';
    mount.innerHTML = `
      <div style="margin-bottom:14px; display:flex; flex-direction:column; gap:10px;">
        ${openBalances.map((b) => {
          const totalFeeNum = Math.max(0, Number(b?.totalPlanFee || 0) || 0);
          const totalPaidNum = Math.max(0, Number(b?.totalPaid || 0) || 0);
          const remBalNum = Math.max(0, Number(b?.remainingBalance || 0) || 0);
          const valDaysNum = Math.max(0, Number(b?.validityDays || 0) || 0);
          const pct = totalFeeNum > 0 ? Math.min(100, Math.round((totalPaidNum / totalFeeNum) * 100)) : 50;
          const safeB = escapeHtml(b?.batchName || '').replace(/'/g, "\\'");
          const safeP = escapeHtml(b?.planName || '').replace(/'/g, "\\'");
          return `
            <div class="rp-installment-bar">
              <div style="flex:1; min-width:min(100%, 220px);">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                  <strong style="font-size:13px; color:var(--secondary);"><i class="fa-solid fa-layer-group" style="color:#d97706;"></i> Installment Balance — ${escapeHtml(b?.batchName || '')} (${escapeHtml(b?.planName || '')})</strong>
                  <span class="mono-num" style="font-size:12px; font-weight:800; color:#b45309;">Balance Due: ₹${remBalNum.toLocaleString('en-IN')}</span>
                </div>
                <div style="font-size:11.5px; color:var(--text-muted); margin-top:3px;">
                  Total Fee: <strong class="mono-num">₹${totalFeeNum.toLocaleString('en-IN')}</strong> · Paid: <strong class="mono-num" style="color:#047857;">₹${totalPaidNum.toLocaleString('en-IN')}</strong> (${pct}%)
                </div>
                <div style="height:6px; border-radius:999px; background:rgba(15,23,42,0.08); margin-top:6px; overflow:hidden;">
                  <div style="height:100%; width:${pct}%; background:linear-gradient(90deg, #10b981, #059669); border-radius:999px;"></div>
                </div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" onclick="window.switchBuyPlansSubtab('plans'); setTimeout(()=>window.openStudentUpiFeeCheckout('batch', '${safeB}', ${totalFeeNum}, '${safeB} — Installment 2 / Balance', ${valDaysNum}, '${safeP}', 'buy-plans-upi-checkout-panel', { mode: 'balance', remainingBalance: ${remBalNum}, priorPaid: ${totalPaidNum}, totalPlanFee: ${totalFeeNum} }), 100);">
                <i class="fa-solid fa-wallet"></i> Pay Installment 2 (₹${remBalNum.toLocaleString('en-IN')})
              </button>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

export function renderStudentFeeHistoryRowsOnly() {
    renderStudentInstallmentTrackerBanner();
    const tbody = document.getElementById('student-fee-history-tbody');
    if (!tbody) return;
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    const rawRows = (portalState.globalData && Array.isArray(portalState.globalData.userFeeReceipts)) ? portalState.globalData.userFeeReceipts : [];
    const rows = mergeManualZeroInvoicesForUser(rawRows, cu);

    // Update Summary KPI strip inside Fee Payment History subtab
    const kpiMount = document.getElementById('student-fee-history-kpi-mount');
    if (kpiMount) {
      let approvedAmt = 0;
      let approvedCnt = 0;
      let pendingAmt = 0;
      let pendingCnt = 0;
      rows.forEach((r) => {
        const st = normalizeFeeStatusDisplay(r.Status);
        const amt = getEffectiveFeeAmountPaid(r);
        if (st === 'Approved') {
          approvedAmt += amt;
          approvedCnt += 1;
        } else if (st === 'Pending') {
          pendingAmt += amt;
          pendingCnt += 1;
        }
      });
      const balMap = computeStudentBatchInstallmentLedger(cu ? cu.userId : '');
      const openBalances = Object.values(balMap).filter((b) => b.remainingBalance > 0);
      const totalBalDue = openBalances.reduce((sum, b) => sum + (Number(b.remainingBalance) || 0), 0);
      kpiMount.innerHTML = `
        <div class="rp-fee-kpi-grid">
          <div class="rp-fee-kpi-card" style="--fee-accent: #059669;">
            <div class="rp-fee-kpi-label">Approved Paid</div>
            <div class="rp-fee-kpi-val mono-num">₹${approvedAmt.toLocaleString('en-IN')}</div>
            <div class="rp-fee-kpi-sub">${approvedCnt} verified receipt${approvedCnt === 1 ? '' : 's'}</div>
          </div>
          <div class="rp-fee-kpi-card" style="--fee-accent: #d97706;">
            <div class="rp-fee-kpi-label">Pending Approval</div>
            <div class="rp-fee-kpi-val mono-num">₹${pendingAmt.toLocaleString('en-IN')}</div>
            <div class="rp-fee-kpi-sub">${pendingCnt} awaiting verification</div>
          </div>
          <div class="rp-fee-kpi-card" style="--fee-accent: ${totalBalDue > 0 ? '#dc2626' : '#0284c7'};">
            <div class="rp-fee-kpi-label">Installment Balance Due</div>
            <div class="rp-fee-kpi-val mono-num">${totalBalDue > 0 ? '₹' + totalBalDue.toLocaleString('en-IN') : '₹0'}</div>
            <div class="rp-fee-kpi-sub">${totalBalDue > 0 ? openBalances.length + ' active balance(s)' : 'All installments cleared'}</div>
          </div>
          <div class="rp-fee-kpi-card" style="--fee-accent: #4f46e5;">
            <div class="rp-fee-kpi-label">Total Receipts</div>
            <div class="rp-fee-kpi-val mono-num">${rows.length}</div>
            <div class="rp-fee-kpi-sub">Click Receipt to print or download PDF</div>
          </div>
        </div>
      `;
    }

    const q = String(_studentHistorySearch || '').trim().toLowerCase();
    const filtered = rows.filter((r) => {
      let typeMatch = true;
      if (_studentHistoryFilter !== 'ALL') {
        const st = normalizeFeeStatusDisplay(r.Status);
        if (_studentHistoryFilter === 'Pending' || _studentHistoryFilter === 'Approved' || _studentHistoryFilter === 'Rejected') {
          typeMatch = st === _studentHistoryFilter;
        } else {
          const ft = String(r.FeeType || '').toLowerCase();
          if (_studentHistoryFilter === 'Member') typeMatch = ft.includes('member');
          else if (_studentHistoryFilter === 'Batch') typeMatch = !ft.includes('member');
        }
      }
      if (!typeMatch) return false;
      if (!q) return true;
      const hay = [
        r.ReceiptNo, r.ReceiptID, r.PlanName, r.Batch, r.UTR,
        r.PaymentMode, r.Status, r.CouponCode, r.Remarks, r.InstallmentLabel
      ].map((v) => String(v || '').toLowerCase()).join(' ');
      return hay.includes(q);
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px 16px; color:var(--text-muted); font-size:13px;"><i class="fa-solid fa-receipt" style="opacity:0.45; margin-right:6px;"></i>No matching fee transactions found${q ? ' for "' + escapeHtml(_studentHistorySearch) + '"' : ''}.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map((r) => {
      const receiptNo = String(r.ReceiptNo || r.ReceiptID || '-');
      const safeRid = escapeHtml(receiptNo).replace(/'/g, "\\'");
      const isMem = String(r.FeeType || '').toLowerCase().includes('member');
      const planTitle = r.PlanName || (isMem ? 'Member Pass' : (r.Batch || 'Batch Fee'));
      const batchSub = isMem ? 'Membership Tier' : (r.Batch || 'Batch');
      const amt = getEffectiveFeeAmountPaid(r);
      const totalFee = Number(r.TotalPlanFee || 0) || 0;
      const remBal = getEffectiveFeeRemainingBalance(r);
      const rawInstLabel = String(r.InstallmentLabel || r.InstallmentNo || '').trim();
      const couponCode = String(r.CouponCode || '').trim();
      const discAmt = Number(r.DiscountAmount || 0) || 0;
      const showInstPill = Boolean(rawInstLabel && rawInstLabel !== '-' && !(couponCode && /coupon|₹0|zero/i.test(rawInstLabel)));
      const utr = r.UTR || '-';
      const rawPayMode = String(r.PaymentMode || '').trim();
      const payModeClean = (amt === 0 && couponCode && couponCode !== '-')
        ? 'Coupon Grant'
        : (/100%\s*coupon|zero\s*fee|₹0/i.test(rawPayMode) ? 'Free Grant' : (rawPayMode || 'UPI'));
      const payDate = formatReadableFeeDate(r.Timestamp || r.PaymentDate || '-');
      const validTill = resolveFormattedReceiptValidUntil(r);
      const rawRemarks = cleanFeeRemarksForDisplay(r.Remarks);
      const remarks = (couponCode && /coupon|free|₹0/i.test(rawRemarks)) ? '' : rawRemarks;
      const normSt = normalizeFeeStatusDisplay(r.Status);

      return `
        <tr>
          <td>
            <div style="font-weight:800; color:var(--secondary);">${escapeHtml(planTitle)}</div>
            <div style="font-size:11px; color:var(--text-muted);">${isMem ? 'Member Fee' : 'Batch Fee'} · ${escapeHtml(batchSub)}</div>
            <div class="mono-num" style="font-size:10.5px; font-weight:700; color:var(--text-muted); margin-top:2px;">Receipt #${escapeHtml(receiptNo)}</div>
            ${(showInstPill || (couponCode && couponCode !== '-')) ? `
              <div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:4px;">
                ${showInstPill ? `<span style="font-size:10px; font-weight:700; padding:1px 6px; border-radius:4px; background:rgba(37,99,235,0.09); color:var(--primary);">${escapeHtml(rawInstLabel)}</span>` : ''}
                ${couponCode && couponCode !== '-' ? `<span style="font-size:10px; font-weight:700; padding:1px 6px; border-radius:4px; background:rgba(16,185,129,0.12); color:#047857;"><i class="fa-solid fa-tag"></i> ${escapeHtml(couponCode)}${discAmt > 0 ? ' (-₹' + discAmt.toLocaleString('en-IN') + ')' : ''}</span>` : ''}
              </div>
            ` : ''}
          </td>
          <td class="mono-num" style="white-space:nowrap;">
            <div style="font-weight:900; color:var(--secondary);">₹${amt.toLocaleString('en-IN')}</div>
            ${remBal > 0
              ? `<div style="font-size:10.5px; font-weight:700; color:#b45309;">Bal Due: ₹${remBal.toLocaleString('en-IN')}</div>`
              : (amt > 0 && totalFee > 0 ? `<div style="font-size:10.5px; color:#047857; font-weight:700;">Paid in Full</div>` : '')}
          </td>
          <td class="mono-num"><strong>${escapeHtml(utr)}</strong><div style="font-size:10.5px; color:var(--text-muted);">${escapeHtml(payModeClean)}</div></td>
          <td>${renderFeeStatusBadgeHtml(r.Status)}</td>
          <td class="mono-num" style="font-size:11.5px; color:var(--text-muted); white-space:nowrap;">${escapeHtml(payDate)}</td>
          <td style="font-size:11.5px; white-space:nowrap;">
            <div class="mono-num" style="font-weight:700; color:var(--secondary);">${escapeHtml(validTill)}</div>
            ${remarks ? `<div style="font-size:11px; color:var(--text-muted); white-space:normal;">${escapeHtml(remarks)}</div>` : ''}
          </td>
          <td>
            <div style="display:flex; flex-direction:column; gap:5px; align-items:flex-start;">
              ${normSt === 'Approved'
                ? `<button type="button" class="btn btn-primary btn-sm" style="white-space:nowrap; font-size:11.5px;" onclick="window.openPrintableFeeReceipt('${safeRid}')"><i class="fa-solid fa-receipt"></i> Receipt</button>`
                : `<span style="font-size:11px; color:var(--text-muted); white-space:nowrap;">${normSt === 'Pending' ? 'Awaiting Approval' : '—'}</span>`}
              <button type="button" class="btn btn-secondary btn-sm" style="white-space:nowrap; font-size:10.5px; padding:2px 8px; min-height:24px;" onclick="if(typeof window.openFeeDisputeTicket==='function') window.openFeeDisputeTicket('${safeRid}', '${escapeHtml(String(utr || '').replace(/'/g, "\\'"))}', ${Number(amt) || 0})"><i class="fa-solid fa-flag"></i> Report Issue</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

window.openFeeDisputeTicket = function (receiptNo, utr, amountPaid) {
  const safeRcpt = String(receiptNo || '').trim();
  const safeUtr = String(utr || '').trim();
  const amtNum = Number(amountPaid || 0) || 0;
  const prefill = `Fee / Duplicate Payment Claim\nReceipt #: ${safeRcpt || '-'}\nUTR / Payment ID: ${safeUtr || '-'}\nAmount: ₹${amtNum.toLocaleString('en-IN')}\nIssue Description: `;
  if (typeof window.prefillHelpFeedbackTemplate === 'function') {
    window.prefillHelpFeedbackTemplate('General Query', prefill);
  } else if (typeof window.navigateTo === 'function') {
    window.navigateTo('feedback', true, true);
  }
  setTimeout(() => {
    const prioEl = document.getElementById('fb-priority');
    if (prioEl) prioEl.value = 'Urgent';
    const msgEl = document.getElementById('fb-message');
    if (msgEl && !msgEl.value.includes(safeRcpt)) {
      msgEl.value = prefill;
      msgEl.focus();
    }
    const catEl = document.getElementById('fb-category');
    if (catEl) {
      let opt = Array.from(catEl.options).find(o => /payment|duplicate|fee/i.test(o.value));
      if (!opt) {
        opt = document.createElement('option');
        opt.value = 'Payment / Duplicate Deduction Claim';
        opt.textContent = 'Payment / Duplicate Deduction Claim';
        catEl.appendChild(opt);
      }
      catEl.value = opt.value;
    }
  }, 160);
};

export async function downloadFeeReceiptGstInvoicePdf(receiptNo) {
  const rec = findFeeReceiptRecordById(receiptNo);
  if (!rec) {
    showToast('Fee receipt record not found.', 'error');
    return;
  }
  const amtPaid = Math.max(0, Number(getEffectiveFeeAmountPaid(rec)) || 0);
  const { isGstRegistered, gstin, businessAddress } = resolveReceiptGstContext(rec);
  const gst = isGstRegistered ? computeGstInvoiceBreakdown(amtPaid, 'fee_receipt') : null;
  const taxableVal = gst && Number.isFinite(Number(gst.taxableValue)) ? Number(gst.taxableValue) : amtPaid;
  const cgstVal = gst && Number.isFinite(Number(gst.cgstAmount)) ? Number(gst.cgstAmount) : 0;
  const sgstVal = gst && Number.isFinite(Number(gst.sgstAmount)) ? Number(gst.sgstAmount) : 0;
  const totalTaxVal = gst && Number.isFinite(Number(gst.totalTax)) ? Number(gst.totalTax) : (cgstVal + sgstVal);
  const grandTotalVal = gst && Number.isFinite(Number(gst.grandTotal)) ? Number(gst.grandTotal) : amtPaid;

  const rid = sanitizePdfText(rec.ReceiptNo || rec.ReceiptID || receiptNo || 'FEE', 'FEE');
  const isMem = String(rec.FeeType || '').toLowerCase().includes('member');
  const planDesc = sanitizePdfText(rec.PlanName || (isMem ? 'Member All-Access Pass' : rec.Batch) || 'Institute Batch Fee', 'Institute Fee');
  const batchLine = sanitizePdfText(isMem ? 'Member Tier All-Access' : (rec.Batch || 'General Batch'), 'General Batch');
  const studentName = sanitizePdfText(rec.StudentName || rec.UserName || rec.Name || portalState.currentUser?.name || 'Student', 'Student');
  const studentId = sanitizePdfText(rec.UserID || portalState.currentUser?.userId || '-', '-');
  const utrRef = sanitizePdfText(rec.UTR || (amtPaid === 0 ? 'FREE-ZERO-FEE' : '-'), '-');
  const payMode = sanitizePdfText(rec.PaymentMode || (amtPaid === 0 ? 'Coupon Grant' : 'UPI / Online'), 'UPI / Online');
  const validUntil = sanitizePdfText(resolveFormattedReceiptValidUntil(rec), '-');
  const couponCode = sanitizePdfText(rec.CouponCode || '', '');
  const discAmt = Math.max(0, Number(rec.DiscountAmount || 0) || 0);
  const rawTotalPlanFee = Math.max(0, Number(rec.TotalPlanFee || 0) || 0);
  const origFeeVal = rawTotalPlanFee > 0 ? Math.max(rawTotalPlanFee, amtPaid + discAmt) : (amtPaid + discAmt);
  const remBalVal = getEffectiveFeeRemainingBalance(rec);
  const receiptDateStr = sanitizePdfText(formatReadableFeeDate(rec.Timestamp || rec.PaymentDate || new Date()), new Date().toISOString().slice(0, 10));
  const statusStr = sanitizePdfText(normalizeFeeStatusDisplay(rec.Status), 'Approved');

  const safePdfText = (pdf, txt, x, yPos, opts) => {
    const clean = sanitizePdfText(txt, ' ');
    const sx = Number.isFinite(Number(x)) ? Number(x) : 14;
    const sy = Number.isFinite(Number(yPos)) ? Number(yPos) : 20;
    if (opts && typeof opts === 'object') {
      pdf.text(clean, sx, sy, opts);
    } else {
      pdf.text(clean, sx, sy);
    }
  };

  try {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
    pdf.setFillColor(15, 23, 42);
    pdf.rect(0, 0, 210, isGstRegistered ? 38 : 34, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    safePdfText(pdf, 'RP SKILL | RANJAN PATHSHALA', 14, 14);
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'normal');
    safePdfText(
      pdf,
      isGstRegistered ? 'OFFICIAL FEE RECEIPT & TAX INVOICE (SAC 999293)' : 'OFFICIAL FEE PAYMENT RECEIPT',
      14,
      22
    );
    if (isGstRegistered && gstin) {
      pdf.setFontSize(8.5);
      safePdfText(pdf, `GSTIN: ${sanitizePdfText(gstin)}${businessAddress ? ` | ${sanitizePdfText(businessAddress).slice(0, 58)}` : ''}`, 14, 29);
      pdf.setFontSize(10);
    }
    safePdfText(pdf, `Receipt No: ${rid}`, 136, 14);
    safePdfText(pdf, `Date: ${receiptDateStr}`, 136, 22);

    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    safePdfText(pdf, 'Student & Enrollment Details:', 14, 48);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    safePdfText(pdf, `Student Name: ${studentName}`, 14, 55);
    safePdfText(pdf, `Student ID: ${studentId}`, 14, 61);
    safePdfText(pdf, `Plan / Course: ${planDesc}`, 14, 67);
    safePdfText(pdf, `Batch / Scope: ${batchLine}`, 14, 73);
    safePdfText(pdf, `UTR / Ref: ${utrRef} (${payMode})`, 122, 55);
    safePdfText(pdf, `Valid Until: ${validUntil}`, 122, 61);
    safePdfText(pdf, `Status: ${statusStr}`, 122, 67);

    let y = 86;
    pdf.setFillColor(241, 245, 249);
    pdf.rect(14, y, 182, 9, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    if (isGstRegistered) {
      safePdfText(pdf, 'Course / Fee Description', 17, y + 6);
      safePdfText(pdf, 'SAC', 112, y + 6);
      safePdfText(pdf, 'GST (18%)', 136, y + 6);
      safePdfText(pdf, 'Taxable (INR)', 166, y + 6);
      y += 14;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      safePdfText(pdf, planDesc.slice(0, 48), 17, y);
      safePdfText(pdf, sanitizePdfText(gst?.hsnSac || '999293', '999293'), 112, y);
      safePdfText(pdf, `Rs. ${totalTaxVal.toFixed(2)}`, 136, y);
      safePdfText(pdf, `Rs. ${taxableVal.toFixed(2)}`, 166, y);
    } else {
      safePdfText(pdf, 'Description', 17, y + 6);
      safePdfText(pdf, 'Amount (INR)', 166, y + 6);
      y += 14;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      safePdfText(pdf, planDesc.slice(0, 62), 17, y);
      safePdfText(pdf, `Rs. ${origFeeVal.toFixed(2)}`, 166, y);
    }

    if (discAmt > 0) {
      y += 8;
      pdf.setTextColor(4, 120, 87);
      safePdfText(pdf, `Promo Coupon Discount${couponCode && couponCode !== '-' ? ` (${couponCode})` : ''}`, 17, y);
      safePdfText(pdf, `- Rs. ${discAmt.toFixed(2)}`, 166, y);
      pdf.setTextColor(15, 23, 42);
    }

    y += 12;
    pdf.setDrawColor(203, 213, 225);
    pdf.line(14, y, 196, y);
    if (isGstRegistered) {
      y += 9;
      safePdfText(pdf, `Taxable Value: Rs. ${taxableVal.toFixed(2)}`, 128, y);
      y += 6;
      safePdfText(pdf, `CGST (9%): Rs. ${cgstVal.toFixed(2)}`, 128, y);
      y += 6;
      safePdfText(pdf, `SGST (9%): Rs. ${sgstVal.toFixed(2)}`, 128, y);
    }
    y += 8;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    safePdfText(pdf, `AMOUNT PAID: Rs. ${grandTotalVal.toFixed(2)}`, 128, y);
    y += 7;
    pdf.setFontSize(9.5);
    pdf.setFont('helvetica', 'normal');
    safePdfText(pdf, `Remaining Balance: ${remBalVal > 0 ? 'Rs. ' + remBalVal.toFixed(2) : 'Rs. 0 (Paid in Full)'}`, 128, y);
    y += 14;
    pdf.setFontSize(9);
    pdf.setTextColor(100, 116, 139);
    safePdfText(
      pdf,
      isGstRegistered
        ? 'Educational Training Services (SAC 999293). Computer-generated verified digital GST invoice (Online Portal).'
        : 'Computer-generated verified digital fee receipt issued by RP Skill | Ranjan Pathshala (Online Portal).',
      14,
      y
    );
    pdf.save(isGstRegistered ? `RP_Fee_GST_Invoice_${rid.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf` : `RP_Fee_Receipt_${rid.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
    showToast(isGstRegistered ? 'Official Fee GST Tax Invoice PDF downloaded!' : 'Official Fee Receipt PDF downloaded!', 'success');
  } catch (err) {
    console.error('Fee Receipt PDF error:', err);
    showToast('Could not generate Fee Receipt PDF.', 'error');
  }
}
window.downloadFeeReceiptGstInvoicePdf = downloadFeeReceiptGstInvoicePdf;

window.renderFeePaymentHistorySubtab = async function (mountId = 'buy-plans-history-mount', forceStream = true) {
    const mount = document.getElementById(mountId);
    if (!mount) return;
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    if (!cu || !cu.userId) {
      mount.innerHTML = '<div class="card"><div style="font-size:13px; color:var(--text-muted);">Please log in to view your Fee Payment History.</div></div>';
      return;
    }

    mount.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div id="student-fee-history-kpi-mount"></div>
        <div id="student-installment-tracker-mount" style="display:none;"></div>
        <div class="rp-fee-toolbar">
          <div class="rp-fee-search-wrap">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input type="search" id="student-fee-history-search" name="rp_q_student_fee_history_search" class="form-control" value="${escapeHtml(_studentHistorySearch)}" placeholder="Search receipt no, UTR, plan or batch..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" oninput="window.setStudentFeeHistorySearch(this.value)" />
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <select class="form-control" style="width:auto; min-height:36px; font-size:12.5px; margin:0;" onchange="window.setStudentFeeHistoryFilter(this.value)">
              <option value="ALL" ${_studentHistoryFilter === 'ALL' ? 'selected' : ''}>All Transactions</option>
              <option value="Approved" ${_studentHistoryFilter === 'Approved' ? 'selected' : ''}>Approved</option>
              <option value="Pending" ${_studentHistoryFilter === 'Pending' ? 'selected' : ''}>Pending</option>
              <option value="Rejected" ${_studentHistoryFilter === 'Rejected' ? 'selected' : ''}>Rejected</option>
              <option value="Batch" ${_studentHistoryFilter === 'Batch' ? 'selected' : ''}>Batch Fees Only</option>
              <option value="Member" ${_studentHistoryFilter === 'Member' ? 'selected' : ''}>Member Plans Only</option>
            </select>
          </div>
        </div>
        <div class="table-responsive rp-fee-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Plan / Batch</th>
                <th>Amount</th>
                <th>UTR / Ref</th>
                <th>Status</th>
                <th>Payment Date</th>
                <th>Valid Until</th>
                <th>Receipt</th>
              </tr>
            </thead>
            <tbody id="student-fee-history-tbody"></tbody>
          </table>
        </div>
      </div>
    `;

    renderStudentFeeHistoryRowsOnly();

    if (forceStream) {
      const streamedReceipts = [];
      let confirmedTotal = null;
      await window.streamCollectionOneByOne({
        streamKey: 'student_fee_ledger_' + cu.userId,
        collection: 'fee_ledger',
        extraParams: { userId: cu.userId },
        anchorId: 'student-fee-history-tbody',
        labelSingular: 'payment record',
        fallbackAction: 'getFeeLedger',
        fallbackParams: { userId: cu.userId },
        extractFallbackItems: (res) => (res && Array.isArray(res.ledger || res.rows)) ? (res.ledger || res.rows) : [],
        onMeta: (res) => {
          if (res && typeof res.total === 'number') confirmedTotal = res.total;
          else if (res && typeof res.totalCount === 'number') confirmedTotal = res.totalCount;
        },
        onBatch: (records) => {
          if (!Array.isArray(records) || records.length === 0) return;
          const ownedBatch = filterRecordsForCurrentUser(records, cu);
          for (let i = 0; i < ownedBatch.length; i++) {
            if (ownedBatch[i]) streamedReceipts.push(ownedBatch[i]);
          }
          portalState.globalData = portalState.globalData || {};
          portalState.globalData.userFeeReceipts = mergeManualZeroInvoicesForUser(streamedReceipts, cu);
          renderStudentFeeHistoryRowsOnly();
        },
        onDone: () => {
          portalState.globalData = portalState.globalData || {};
          const existing = Array.isArray(portalState.globalData.userFeeReceipts) ? portalState.globalData.userFeeReceipts : [];
          if (streamedReceipts.length > 0 || confirmedTotal === 0 || existing.length === 0) {
            portalState.globalData.userFeeReceipts = mergeManualZeroInvoicesForUser(streamedReceipts, cu);
          }
          renderStudentFeeHistoryRowsOnly();
        }
      });
    }
  };

export function findFeeReceiptRecordById(receiptNo) {
    const target = String(receiptNo || '').trim();
    if (!target) return null;
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    const role = String((cu && (cu.role || cu.Role)) || '').toLowerCase().trim();
    const isAdminUser = role === 'admin' || role === 'superadmin';
    const userReceipts = mergeManualZeroInvoicesForUser(
      (portalState.globalData && Array.isArray(portalState.globalData.userFeeReceipts)) ? portalState.globalData.userFeeReceipts : [],
      cu
    );
    const pools = isAdminUser
      ? [
          mergeAllManualZeroInvoices((typeof portalState.adminData !== 'undefined' && portalState.adminData && Array.isArray(portalState.adminData.feeLedger)) ? portalState.adminData.feeLedger : []),
          userReceipts
        ]
      : [userReceipts];
    for (const pool of pools) {
      const hit = pool.find(r => String(r.ReceiptNo || r.ReceiptID || '').trim() === target);
      if (hit) return hit;
    }
    return null;
  }

export function buildPrintableFeeReceiptMarkup(rec) {
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    const receiptNo = String(rec.ReceiptNo || rec.ReceiptID || '-');
    const studentName = rec.StudentName || rec.UserName || (cu ? cu.name : '') || rec.UserID || '-';
    const studentId = rec.UserID || (cu ? cu.userId : '-') || '-';
    const isMem = String(rec.FeeType || '').toLowerCase().includes('member');
    const planName = rec.PlanName || (isMem ? 'Member All-Access Pass' : (rec.Batch || 'Batch Fee'));
    const batchLabel = isMem ? 'Member Tier All-Access' : (rec.Batch || '-');
    const rawInstLabel = String(rec.InstallmentLabel || rec.InstallmentNo || '').trim();
    const cleanInstLabel = (!rawInstLabel || /coupon|₹0|zero/i.test(rawInstLabel)) ? 'Full Payment' : rawInstLabel;
    const amountPaid = getEffectiveFeeAmountPaid(rec);
    const discAmt = Math.max(0, Number(rec.DiscountAmount || 0) || 0);
    const rawTotalPlanFee = Math.max(0, Number(rec.TotalPlanFee || 0) || 0);
    const originalPlanFee = rawTotalPlanFee > 0 ? Math.max(rawTotalPlanFee, amountPaid + discAmt) : (amountPaid + discAmt);
    const remBal = getEffectiveFeeRemainingBalance(rec);
    const couponCode = String(rec.CouponCode || '').trim();
    const isZeroPaid = amountPaid === 0;
    const utr = rec.UTR || (isZeroPaid ? 'FREE-ZERO-FEE' : '-');
    const rawPayMode = String(rec.PaymentMode || '').trim();
    const payMode = (isZeroPaid && couponCode)
      ? 'Coupon Grant'
      : (/100%\s*coupon|zero\s*fee|₹0/i.test(rawPayMode) ? (isZeroPaid ? 'Free Grant' : 'UPI / Online') : (rawPayMode || 'UPI / QR'));
    const payDate = formatReadableFeeDate(rec.Timestamp || rec.PaymentDate || '-');
    const validUntil = resolveFormattedReceiptValidUntil(rec);
    const reviewedBy = rec.ReviewedBy && rec.ReviewedBy !== '-' ? rec.ReviewedBy : 'Institute Accounts Desk';
    const statusLabel = normalizeFeeStatusDisplay(rec.Status);
    const { isGstRegistered, gstin, businessAddress } = resolveReceiptGstContext(rec);
    const gst = isGstRegistered ? computeGstInvoiceBreakdown(amountPaid, 'fee_receipt') : null;

    return `
      <div class="rp-receipt-sheet">
        <div class="rp-receipt-header">
          <div>
            <div style="font-size:11px; font-weight:800; letter-spacing:0.1em; text-transform:uppercase; color:#2563eb;">${isGstRegistered ? 'OFFICIAL GST RECEIPT' : 'FEE PAYMENT RECEIPT'}</div>
            <h2 style="margin:3px 0 2px 0; font-size:21px; font-weight:900; color:#0f172a;">RP Skill | Ranjan Pathshala</h2>
            <div style="font-size:12px; color:#475569;">Stenography, Typing &amp; Skill Excellence Portal</div>
            ${isGstRegistered && (gstin || businessAddress) ? `
              <div style="font-size:11px; color:#475569; margin-top:4px;">
                ${gstin ? `<strong>GSTIN:</strong> <span class="mono-num">${escapeHtml(gstin)}</span>` : ''}${gstin && businessAddress ? ' · ' : ''}${businessAddress ? escapeHtml(businessAddress) : ''}
              </div>
            ` : ''}
          </div>
          <div style="text-align:right;">
            <div style="display:inline-block; padding:4px 10px; border-radius:6px; background:#ecfdf5; border:1px solid #10b981; color:#047857; font-size:11px; font-weight:900; letter-spacing:0.06em;">
              <i class="fa-solid fa-circle-check"></i> ${escapeHtml(statusLabel.toUpperCase())}
            </div>
            <div class="mono-num" style="margin-top:6px; font-size:13px; font-weight:800; color:#0f172a;">Receipt #${escapeHtml(receiptNo)}</div>
            <div style="font-size:11.5px; color:#64748b;">Date: ${escapeHtml(payDate)}</div>
          </div>
        </div>

        <div class="rp-receipt-meta-grid">
          <div class="rp-receipt-meta-box">
            <div class="rp-receipt-meta-label">Student Details</div>
            <div style="font-size:14px; font-weight:800; color:#0f172a;">${escapeHtml(studentName)}</div>
            <div class="mono-num" style="font-size:12px; color:#475569; margin-top:2px;">Student ID: <strong>${escapeHtml(studentId)}</strong></div>
          </div>
          <div class="rp-receipt-meta-box">
            <div class="rp-receipt-meta-label">Enrollment &amp; Validity</div>
            <div style="font-size:14px; font-weight:800; color:#0f172a;">${escapeHtml(planName)}</div>
            <div style="font-size:12px; color:#475569; margin-top:2px;">${isMem ? 'Category: Member Tier' : 'Batch: ' + escapeHtml(batchLabel)}</div>
            <div class="mono-num" style="font-size:12px; font-weight:700; color:#047857; margin-top:3px;">Valid Until: ${escapeHtml(validUntil)}</div>
          </div>
        </div>

        <div style="overflow-x:auto; -webkit-overflow-scrolling:touch; max-width:100%;">
        <table class="rp-receipt-table">
          <thead>
            <tr>
              <th>Description</th>
              <th style="text-align:right; white-space:nowrap;">Amount (INR)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>${escapeHtml(planName)}</strong>
                <div style="font-size:11.5px; color:#64748b;">${escapeHtml(batchLabel)} · ${escapeHtml(cleanInstLabel)}</div>
              </td>
              <td class="mono-num" style="text-align:right; font-weight:700; white-space:nowrap;">₹${originalPlanFee.toLocaleString('en-IN')}</td>
            </tr>
            ${discAmt > 0 ? `
              <tr>
                <td style="color:#047857;">Promo Coupon Discount ${couponCode && couponCode !== '-' ? `(<strong>${escapeHtml(couponCode)}</strong>)` : ''}</td>
                <td class="mono-num" style="text-align:right; font-weight:700; color:#047857; white-space:nowrap;">- ₹${discAmt.toLocaleString('en-IN')}</td>
              </tr>
            ` : ''}
            <tr class="rp-receipt-total-row">
              <td><strong>Amount Paid</strong></td>
              <td class="mono-num" style="text-align:right; font-size:17px; font-weight:900; color:#0f172a; white-space:nowrap;">₹${amountPaid.toLocaleString('en-IN')}</td>
            </tr>
            <tr>
              <td style="font-size:12px; color:#475569;">Remaining Balance</td>
              <td class="mono-num" style="text-align:right; font-weight:800; white-space:nowrap; color:${remBal > 0 ? '#b45309' : '#047857'};">${remBal > 0 ? '₹' + remBal.toLocaleString('en-IN') : '₹0 (Paid in Full)'}</td>
            </tr>
          </tbody>
        </table>
        </div>

        <div class="rp-receipt-tx-strip">
          <div><span style="color:#64748b;">UTR / Transaction Ref:</span> <strong class="mono-num" style="color:#0f172a;">${escapeHtml(utr)}</strong></div>
          <div><span style="color:#64748b;">Payment Mode:</span> <strong style="color:#0f172a;">${escapeHtml(payMode)}</strong></div>
          <div><span style="color:#64748b;">Verified By:</span> <strong style="color:#0f172a;">${escapeHtml(reviewedBy)}</strong></div>
        </div>

        ${isGstRegistered && gst ? `
          <div class="rp-receipt-gst-strip">
            <div><span style="color:#475569;">SAC:</span> <strong class="mono-num">${escapeHtml(gst.hsnSac)}</strong> <span style="color:#64748b;">(${gst.gstRatePercent}% GST Incl.)</span></div>
            <div><span style="color:#475569;">Taxable:</span> <strong class="mono-num">₹${formatInr(gst?.taxableValue, 2)}</strong></div>
            <div><span style="color:#475569;">CGST (9%):</span> <strong class="mono-num">₹${formatInr(gst?.cgstAmount, 2)}</strong></div>
            <div><span style="color:#475569;">SGST (9%):</span> <strong class="mono-num">₹${formatInr(gst?.sgstAmount, 2)}</strong></div>
          </div>
        ` : ''}

        <div class="rp-receipt-footer">
          <div>
            This is a computer-generated digital fee receipt issued by <strong>RP Skill | Ranjan Pathshala</strong> (100% Online Portal). No physical signature required.
          </div>
          <div style="font-weight:800; color:#047857; white-space:nowrap;">VERIFIED DIGITAL RECEIPT · ONLINE</div>
        </div>
      </div>
    `;
  }

window.openPrintableFeeReceipt = function (receiptNo) {
    const rec = findFeeReceiptRecordById(receiptNo);
    if (!rec) {
      safeNotify('Could not locate receipt details. Please refresh the fee ledger.');
      return;
    }
    _activePrintableReceiptRecord = rec;
    const modal = document.getElementById('rp-fee-receipt-modal');
    const mount = document.getElementById('rp-fee-receipt-printable');
    if (!modal || !mount) return;
    mount.innerHTML = buildPrintableFeeReceiptMarkup(rec);
    modal.style.display = 'flex';
  };

window.closePrintableFeeReceipt = function () {
    const modal = document.getElementById('rp-fee-receipt-modal');
    if (modal) modal.style.display = 'none';
    document.body.classList.remove('rp-printing-receipt');
  };

window.printCurrentFeeReceiptPdf = function () {
    if (!_activePrintableReceiptRecord) return;
    document.body.classList.add('rp-printing-receipt');
    const cleanup = () => {
      document.body.classList.remove('rp-printing-receipt');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1200);
    }, 60);
  };

window.downloadCurrentFeeReceiptHtml = function () {
    if (typeof window.downloadCurrentFeeReceiptGstPdf === 'function') {
      window.downloadCurrentFeeReceiptGstPdf();
    }
  };

window.downloadCurrentFeeReceiptGstPdf = function () {
    if (!_activePrintableReceiptRecord) {
      safeNotify('Please open a receipt first to download the PDF receipt.');
      return;
    }
    const rec = _activePrintableReceiptRecord;
    const rid = String(rec.ReceiptNo || rec.ReceiptID || '').trim();
    if (!rid) {
      safeNotify('Receipt ID missing.');
      return;
    }
    downloadFeeReceiptGstInvoicePdf(rid);
  };

window.openEnrolledBatchWorkspace = function (batchName, targetTab = 'batchhub', actionToast = '') {
    const cleanBatch = String(batchName || '').trim();
    if (cleanBatch) {
      window.currentDashboardMonitoredBatch = cleanBatch;
      const sel = document.getElementById('dashboard-batch-monitor-select');
      if (sel && Array.from(sel.options || []).some((o) => o.value === cleanBatch)) {
        sel.value = cleanBatch;
      }
    }
    if (actionToast) {
      showToast(actionToast, 'info');
    }
    if (typeof navigateTo === 'function') {
      navigateTo(targetTab, true, true);
    }
  };

window.renderProfileFeesSection = async function (forceRefresh = false) {
    const mount = document.getElementById('profile-fees-section-mount');
    if (!mount) return;
    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    if (!cu || !cu.userId) {
      mount.innerHTML = '<div style="font-size:12.5px; color:var(--text-muted);">Please log in to view Batch Fees and Membership Plans.</div>';
      return;
    }

    if (forceRefresh && typeof apiCall === 'function') {
      const [cfgRes, ledRes] = await Promise.all([
        apiCall('getFeeConfig', {}, true),
        apiCall('getFeeLedger', { userId: cu.userId }, true)
      ]);
      portalState.globalData = portalState.globalData || {};
      if (cfgRes && cfgRes.success && cfgRes.feeConfig) portalState.globalData.feeConfig = cfgRes.feeConfig;
      if (ledRes && ledRes.success && Array.isArray(ledRes.ledger || ledRes.rows)) {
        portalState.globalData.userFeeReceipts = mergeManualZeroInvoicesForUser(ledRes.ledger || ledRes.rows, cu);
      }
    }

    const cfg = getResolvedFeeConfig();
    const myReceipts = mergeManualZeroInvoicesForUser(
      (portalState.globalData && Array.isArray(portalState.globalData.userFeeReceipts)) ? portalState.globalData.userFeeReceipts : [],
      cu
    );
    const userBatches = typeof getUserAssignedBatchesList === 'function'
      ? getUserAssignedBatchesList(cu.userId, cu.batch || cu.Batch || '')
      : ['RP-Trail'];
    const isActiveMember = String(cu.role || '').toLowerCase() === 'member' || Boolean(cu.isMemberAllAccess);
    const installmentMap = typeof computeStudentBatchInstallmentLedger === 'function'
      ? computeStudentBatchInstallmentLedger(cu.userId)
      : {};
    const activeMonitoredBatch = String(window.currentDashboardMonitoredBatch || userBatches[0] || '').trim();

    const cardGradients = [
      'linear-gradient(135deg, #10b981, #0d9488)',
      'linear-gradient(135deg, #4f46e5, #0ea5e9)',
      'linear-gradient(135deg, #7c3aed, #ec4899)',
      'linear-gradient(135deg, #f59e0b, #ea580c)',
      'linear-gradient(135deg, #0284c7, #2563eb)'
    ];

    const isPlaceholderValidity = (val) => {
      const s = String(val || '').trim().toLowerCase();
      return !s || s === '-' || s === 'active' || s === 'active (assigned)' || s === 'assigned';
    };

    const enrolledCardsHtml = userBatches.map((batchName, idx) => {
      const bStr = String(batchName || '').trim();
      const isFreeTrail = bStr.toLowerCase() === 'rp-trail';
      const safeB = escapeHtml(bStr).replace(/'/g, "\\'");
      const grad = cardGradients[idx % cardGradients.length];
      const balInfo = installmentMap[bStr];
      const hasBalanceDue = balInfo && Number(balInfo.remainingBalance || 0) > 0;
      const latestApproved = myReceipts.find((r) =>
        normalizeFeeStatusDisplay(r.Status) === 'Approved' &&
        String(r.Batch || '').toLowerCase() === bStr.toLowerCase()
      );
      const batchPlansList = (cfg.batchPlans && cfg.batchPlans[bStr]) ? cfg.batchPlans[bStr] : [];
      const matchedBatchPlan = latestApproved?.PlanName
        ? batchPlansList.find((p) => String(p.name || '').trim().toLowerCase() === String(latestApproved.PlanName).trim().toLowerCase()) || batchPlansList[0]
        : batchPlansList[0];

      const receiptValidRaw = latestApproved?.ValidityUntil || latestApproved?.ValidUntil || '';
      const batchMetaValid = !isFreeTrail ? getBatchValidityYmdForFee(bStr) : '';
      const profileValidRaw = isActiveMember ? cu.membershipValidUntil : cu.enrollmentValidUntil;
      const resolvedValidRaw = !isPlaceholderValidity(receiptValidRaw)
        ? receiptValidRaw
        : (!isPlaceholderValidity(batchMetaValid)
            ? batchMetaValid
            : (!isPlaceholderValidity(profileValidRaw) ? profileValidRaw : ''));
      const formattedValidTill = resolvedValidRaw ? formatReadableFeeDate(resolvedValidRaw) : '';

      const courseScopeText = isFreeTrail
        ? 'Public Trial Pool (Audio, Pitman, Typing, CBT)'
        : (isActiveMember
            ? (formatScopeSummary(cu.memberAccessScope, cu.memberIncludedBatches, cu.memberIncludeUpcoming) || 'All Special Courses')
            : formatSpecialCoursesSummaryText(matchedBatchPlan?.allowedModules));

      const statusText = isFreeTrail
        ? 'Permanent Free Access'
        : hasBalanceDue
          ? `Installment Balance Due · ₹${Number(balInfo.remainingBalance).toLocaleString('en-IN')}`
          : 'Active Enrollment';
      const statusColor = hasBalanceDue ? '#d97706' : '#059669';
      const initials = bStr.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'BT';
      const safeBalPlan = escapeHtml((balInfo && balInfo.planName) || 'Standard Plan').replace(/'/g, "\\'");
      const isCurrentActiveBatch = activeMonitoredBatch.toLowerCase() === bStr.toLowerCase();

      return `
        <div class="rp-enrolled-card" style="--ec-grad: ${grad};">
          <div class="rp-enrolled-card-top">
            <span class="rp-enrolled-badge-icon">${escapeHtml(initials)}</span>
            <div style="min-width: 0; flex: 1;">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                <div style="font-size: 15px; font-weight: 800; color: var(--secondary); line-height: 1.25;">${escapeHtml(bStr)}</div>
                ${isCurrentActiveBatch && userBatches.length > 1
                  ? '<span style="font-size:10.5px; font-weight:800; color:#047857; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.28); border-radius:6px; padding:2px 7px;">Active Batch</span>'
                  : ''}
              </div>
              <div style="font-size: 12px; font-weight: 700; color: ${statusColor}; margin-top: 3px;">${escapeHtml(statusText)}</div>
            </div>
          </div>
          <div class="rp-enrolled-meta">
            <span>${isFreeTrail ? 'Starter Trial Tier' : escapeHtml(latestApproved?.PlanName || (isActiveMember ? (cu.membershipPlan || 'Member Access') : 'Enrolled Batch'))}</span>
            <span aria-hidden="true">&middot;</span>
            <span>${isFreeTrail ? 'Lifetime Validity' : (formattedValidTill && formattedValidTill !== '-' ? `Valid till ${escapeHtml(formattedValidTill)}` : 'Active Access')}</span>
            ${latestApproved && Number(latestApproved.AmountPaid || 0) > 0 ? `<span aria-hidden="true">&middot;</span><span>Paid ₹${Number(latestApproved.AmountPaid).toLocaleString('en-IN')}</span>` : ''}
          </div>
          <div style="font-size:11.5px; color:var(--text-muted); background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:6px 9px; line-height:1.4;">
            <strong style="color:var(--secondary);">Course Scope:</strong> ${escapeHtml(courseScopeText)}
          </div>
          <div class="rp-enrolled-actions">
            ${hasBalanceDue
              ? `<button type="button" class="btn btn-sm btn-warning" style="background:linear-gradient(135deg,#f59e0b,#ea580c); color:#fff; border:none; border-radius:10px; font-weight:700;" onclick="if(typeof window.switchProfileSubtab==='function') window.switchProfileSubtab('buy-plans'); setTimeout(()=>window.openStudentUpiFeeCheckout('batch', '${safeB}', ${balInfo.totalPlanFee}, '${safeB} — Installment 2 / Balance', ${balInfo.validityDays}, '${safeBalPlan}', 'buy-plans-upi-checkout-panel', { mode: 'balance', remainingBalance: ${balInfo.remainingBalance}, priorPaid: ${balInfo.totalPaid}, totalPlanFee: ${balInfo.totalPlanFee} }), 120);"><i class="fa-solid fa-wallet"></i> Pay Balance ₹${Number(balInfo.remainingBalance).toLocaleString('en-IN')}</button>`
              : (isFreeTrail
                  ? `<button type="button" class="btn btn-primary btn-sm" style="border-radius:10px;" onclick="window.openEnrolledBatchWorkspace('${safeB}', 'audio')"><i class="fa-solid fa-headphones"></i> Start Free Practice</button>`
                  : `<button type="button" class="btn btn-primary btn-sm" style="border-radius:10px;" onclick="window.openEnrolledBatchWorkspace('${safeB}', 'batchhub')"><i class="fa-solid fa-book-open"></i> View Courses</button>`)}
            ${!isFreeTrail && userBatches.length > 1 && !isCurrentActiveBatch
              ? `<button type="button" class="btn btn-secondary btn-sm" style="border-radius:10px;" onclick="window.currentDashboardMonitoredBatch='${safeB}'; if(typeof window.switchDashboardMonitoredBatch==='function') window.switchDashboardMonitoredBatch('${safeB}'); window.renderProfileFeesSection(false); showToast('Switched active batch to ${safeB}.', 'success');"><i class="fa-solid fa-repeat"></i> Switch Active Batch</button>`
              : ''}
            ${!isFreeTrail
              ? `<button type="button" class="btn btn-secondary btn-sm" style="border-radius:10px;" onclick="if(typeof window.switchProfileSubtab==='function') window.switchProfileSubtab('buy-plans');"><i class="fa-solid fa-rotate"></i> Renew / Upgrade</button>`
              : `<button type="button" class="btn btn-secondary btn-sm" style="border-radius:10px;" onclick="if(typeof window.switchProfileSubtab==='function') window.switchProfileSubtab('buy-plans');"><i class="fa-solid fa-bag-shopping"></i> Explore Paid Batches</button>`
            }
          </div>
        </div>
      `;
    }).join('');

    mount.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:16px;">
        <div class="rp-enrolled-grid">
          ${enrolledCardsHtml || `<div style="padding:20px; text-align:center; color:var(--text-muted); font-size:13px;">No batches assigned yet. Visit <strong>Buy New Batch</strong> to enroll.</div>`}
        </div>

        <div id="profile-upi-checkout-panel" style="display:none; padding:18px; border-radius:12px; border:1.5px solid var(--primary); background:var(--background);"></div>
      </div>
    `;
  };

export function recomputeCheckoutPayableAndQr() {
    if (!_selectedStudentFeePlan) return;
    const plan = _selectedStudentFeePlan;
    const cfg = getResolvedFeeConfig();

    const basePlanFee = Math.max(0, Number(plan.originalAmount || 0));
    const discountAmt = Math.max(0, Math.min(basePlanFee, Number(plan.discountAmount || 0)));
    const netPlanFee = Math.max(0, basePlanFee - discountAmt);

    let payableNow = netPlanFee;
    let remainingAfter = 0;
    let instLabel = 'Full Payment';

    if (plan.mode === 'balance') {
      const remBase = Math.max(0, Number(plan.remainingBalanceBase || 0));
      const balDiscount = Math.max(0, Math.min(remBase, discountAmt));
      payableNow = Math.max(0, remBase - balDiscount);
      remainingAfter = 0;
      instLabel = payableNow === 0 ? 'Balance Settled (₹0 Payable)' : 'Installment 2 of 2 (Balance)';
    } else if (netPlanFee === 0) {
      payableNow = 0;
      remainingAfter = 0;
      instLabel = plan.couponCode ? '100% Coupon Discount (₹0 Fee)' : 'Free Batch Enrollment (₹0 Fee)';
    } else if (plan.installmentMode === 'installment1' && plan.allowInstallments) {
      const pct = Math.max(20, Math.min(80, Number(plan.firstInstallmentPercent || 50) || 50));
      payableNow = Math.max(1, Math.round((netPlanFee * pct) / 100));
      remainingAfter = Math.max(0, netPlanFee - payableNow);
      instLabel = `Installment 1 of 2 (${pct}%)`;
    }

    plan.amount = payableNow;
    plan.netPlanFee = netPlanFee;
    plan.remainingAfter = remainingAfter;
    plan.installmentLabel = instLabel;

    const isZeroFeeNow = payableNow <= 0;
    const upiNote = `${plan.planName} ${instLabel} (${portalState.currentUser ? portalState.currentUser.userId : ''})`.slice(0, 50);
    const upiLink = !isZeroFeeNow ? buildUpiPaymentLink(cfg.upiId, cfg.payeeName, payableNow, upiNote) : '';
    const qrSrc = !isZeroFeeNow ? buildQrCodeImgSrc(cfg, upiLink) : '';

    const qrImg = document.getElementById('checkout-qr-img');
    const upiMeta = document.getElementById('checkout-upi-payee-meta');
    const upiActions = document.getElementById('checkout-upi-actions-wrap');
    const upiAnchor = document.getElementById('checkout-upi-link');
    const headerAmtEl = document.getElementById('checkout-header-payable-amt');
    const summaryEl = document.getElementById('checkout-fee-breakdown-summary');
    const instWrap = document.getElementById('checkout-installment-schedule-wrap');
    const payFieldsWrap = document.getElementById('checkout-payment-fields-wrap');
    const zeroBanner = document.getElementById('checkout-zero-fee-banner');
    const submitBtn = document.getElementById('student-fee-submit-btn');
    const footerHint = document.getElementById('checkout-footer-hint');
    const noUpiWarning = document.getElementById('checkout-missing-upi-warning');

    if (qrImg) {
      if (isZeroFeeNow) {
        qrImg.style.display = 'none';
      } else if (qrSrc) {
        qrImg.src = qrSrc;
        qrImg.style.display = 'block';
      }
    }
    if (upiMeta) upiMeta.style.display = isZeroFeeNow ? 'none' : 'block';
    if (upiActions) upiActions.style.display = isZeroFeeNow ? 'none' : 'flex';
    if (upiAnchor && upiLink) upiAnchor.href = upiLink;
    if (instWrap) instWrap.style.display = (!isZeroFeeNow && plan.allowInstallments) ? 'block' : 'none';
    if (payFieldsWrap) payFieldsWrap.style.display = isZeroFeeNow ? 'none' : 'flex';
    if (zeroBanner) zeroBanner.style.display = isZeroFeeNow ? 'block' : 'none';
    if (noUpiWarning) noUpiWarning.style.display = (!isZeroFeeNow && !cfg.upiId && !cfg.qrImageUrl) ? 'block' : 'none';
    if (headerAmtEl) headerAmtEl.textContent = isZeroFeeNow ? '₹0 (Free)' : ('₹' + payableNow.toLocaleString('en-IN'));
    if (submitBtn) {
      submitBtn.disabled = (!isZeroFeeNow && !cfg.upiId && !cfg.qrImageUrl);
      submitBtn.innerHTML = isZeroFeeNow
        ? '<i class="fa-solid fa-paper-plane"></i> Send ₹0 Free Enrollment Request for Approval'
        : '<i class="fa-solid fa-paper-plane"></i> Submit UTR for Admin Approval';
    }
    if (footerHint) {
      footerHint.textContent = isZeroFeeNow
        ? 'No UPI payment or UTR is needed because the total payable fee is ₹0. Once Admin approves your request, your access will activate and a ₹0 Official Fee Receipt will unlock in Fee Payment History.'
        : 'Duplicate UTRs are automatically blocked. After Admin approves your UTR, your access will activate automatically and a printable PDF receipt will unlock in Fee Payment History.';
    }
    const gwWrap = document.getElementById('student-fee-gateway-actions-wrap');
    if (gwWrap) {
      const existingGwBtn = document.getElementById('student-fee-razorpay-btn');
      if (isZeroFeeNow) {
        if (existingGwBtn) existingGwBtn.remove();
      } else {
        fetchPaymentGatewayConfig().then((gwCfg) => {
          const wrapNow = document.getElementById('student-fee-gateway-actions-wrap');
          if (!wrapNow || !_selectedStudentFeePlan || Number(_selectedStudentFeePlan.amount || 0) <= 0) return;
          const curBtn = document.getElementById('student-fee-razorpay-btn');
          if (gwCfg && gwCfg.enabled) {
            if (!curBtn) {
              const gwBtn = document.createElement('button');
              gwBtn.type = 'button';
              gwBtn.id = 'student-fee-razorpay-btn';
              gwBtn.className = 'btn btn-primary';
              gwBtn.style.cssText = 'background:linear-gradient(135deg,#0284c7,#2563eb); border:none;';
              gwBtn.innerHTML = `<i class="fa-solid fa-bolt"></i> Pay Online Instantly (Card / UPI / NetBanking)`;
              gwBtn.onclick = () => { window.payStudentFeeViaRazorpay(); };
              wrapNow.insertBefore(gwBtn, wrapNow.firstChild);
            }
          } else if (curBtn) {
            curBtn.remove();
          }
        }).catch(() => {});
      }
    }

    if (summaryEl) {
      summaryEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted);">
          <span>${plan.mode === 'balance' ? 'Remaining Balance Due' : 'Total Plan Fee'}</span>
          <span class="mono-num" style="font-weight:700; color:var(--secondary);">₹${(plan.mode === 'balance' ? plan.remainingBalanceBase : basePlanFee).toLocaleString('en-IN')}</span>
        </div>
        ${discountAmt > 0 ? `
          <div style="display:flex; justify-content:space-between; font-size:12px; color:#047857; margin-top:3px;">
            <span>Coupon <strong>${escapeHtml(plan.couponCode)}</strong></span>
            <span class="mono-num" style="font-weight:800;">- ₹${discountAmt.toLocaleString('en-IN')}</span>
          </div>
        ` : ''}
        <div style="display:flex; justify-content:space-between; font-size:13.5px; font-weight:900; color:var(--secondary); margin-top:6px; padding-top:6px; border-top:1px dashed var(--border);">
          <span>Payable Now (${escapeHtml(instLabel)})</span>
          <span class="mono-num" style="color:${isZeroFeeNow ? '#059669' : 'var(--primary)'};">₹${payableNow.toLocaleString('en-IN')}</span>
        </div>
        ${remainingAfter > 0 ? `
          <div style="display:flex; justify-content:space-between; font-size:11.5px; color:#b45309; margin-top:4px; font-weight:700;">
            <span>Remaining Balance (Pay later)</span>
            <span class="mono-num">₹${remainingAfter.toLocaleString('en-IN')}</span>
          </div>
        ` : ''}
      `;
    }

    const couponListEl = document.getElementById('student-fee-available-coupons-list');
    if (couponListEl) {
      const couponBaseAmt = plan.mode === 'balance' ? plan.remainingBalanceBase : basePlanFee;
      couponListEl.outerHTML = buildCheckoutAvailableCouponsHtml(cfg, plan.feeType, couponBaseAmt, plan.batchName);
    }
  }

export function buildCheckoutAvailableCouponsHtml(cfg, feeType, couponBaseAmt, targetBatchName = '') {
    const activeCoupons = getEligibleCouponsForPlan(cfg, feeType, couponBaseAmt, targetBatchName);
    if (!activeCoupons.length) {
      return `<div id="student-fee-available-coupons-list" style="font-size:11px; color:var(--text-muted); margin-top:6px;">No active coupons currently applicable for this plan/batch.</div>`;
    }
    return `
      <div id="student-fee-available-coupons-list" style="margin-top:8px; display:flex; flex-direction:column; gap:6px;">
        <div style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.04em;">Available Active Coupons (${activeCoupons.length}) — Tap to Apply</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${activeCoupons.map((cp) => {
            const safeCode = escapeHtml(cp.code).replace(/'/g, "\\'");
            const borderCol = cp.eligibleNow ? 'rgba(16,185,129,0.45)' : 'var(--border)';
            const bgCol = cp.eligibleNow ? 'rgba(16,185,129,0.08)' : 'var(--background)';
            const batchHint = Array.isArray(cp.targetBatches) && cp.targetBatches.length > 0
              ? ` · ${escapeHtml(cp.targetBatches.join(', '))}`
              : '';
            const remUsesHint = Number(cp.maxUses || 0) > 0
              ? ` · ${Math.max(0, Number(cp.maxUses) - Number(cp.usedCount || 0))} left`
              : '';
            return `
              <button type="button" ${cp.eligibleNow ? '' : 'disabled'} onclick="const inp=document.getElementById('student-fee-coupon-input'); if(inp){ inp.value='${safeCode}'; } window.applyStudentFeeCoupon();" style="display:inline-flex; flex-direction:column; align-items:flex-start; gap:2px; padding:6px 10px; border-radius:8px; border:1px dashed ${borderCol}; background:${bgCol}; cursor:${cp.eligibleNow ? 'pointer' : 'not-allowed'}; opacity:${cp.eligibleNow ? '1' : '0.68'}; text-align:left; font-size:11px;">
                <div style="display:flex; align-items:center; gap:6px;">
                  <span class="mono-num" style="font-weight:800; color:#047857;">${escapeHtml(cp.code)}</span>
                  <span style="font-weight:800; color:var(--primary);">${escapeHtml(cp.benefitLabel)}</span>
                </div>
                <span style="font-size:10.5px; color:var(--text-muted);">${cp.eligibleNow ? `Save ₹${formatInr(cp.estimatedDiscount)}` : `Min ₹${formatInr(cp.minAmount)} required`}${batchHint}${remUsesHint}${cp.validUntil ? ` · Till ${escapeHtml(formatHumanReadableDate(cp.validUntil) || cp.validUntil)}` : ''}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

window.setStudentCheckoutInstallmentMode = function (modeVal) {
    if (!_selectedStudentFeePlan) return;
    _selectedStudentFeePlan.installmentMode = (modeVal === 'installment1') ? 'installment1' : 'full';
    recomputeCheckoutPayableAndQr();
  };

window.applyStudentFeeCoupon = async function () {
    if (!_selectedStudentFeePlan) return;
    const inp = document.getElementById('student-fee-coupon-input');
    const feedback = document.getElementById('student-fee-coupon-feedback');
    const code = String(inp ? inp.value : '').trim().toUpperCase();
    if (!code) {
      if (feedback) feedback.innerHTML = `<span style="color:#b91c1c;">Enter a promo coupon code first.</span>`;
      return;
    }
    const baseAmt = _selectedStudentFeePlan.mode === 'balance'
      ? _selectedStudentFeePlan.remainingBalanceBase
      : _selectedStudentFeePlan.originalAmount;
    const cfg = getResolvedFeeConfig();
    const targetBatch = _selectedStudentFeePlan.batchName || '';

    // Always validate locally first so batch-wise restrictions & usage limits are strictly enforced
    const localCheck = evaluateFeeCouponLocally(cfg, code, _selectedStudentFeePlan.feeType, baseAmt, targetBatch);
    const existsInCfg = (cfg.coupons || []).some(c => String(c.code || '').toUpperCase() === code);
    if (existsInCfg && !localCheck.valid) {
      _selectedStudentFeePlan.couponCode = '';
      _selectedStudentFeePlan.discountAmount = 0;
      if (feedback) {
        feedback.innerHTML = `<span style="color:#b91c1c; font-weight:700;"><i class="fa-solid fa-circle-xmark"></i> ${escapeHtml(localCheck.message)}</span>`;
      }
      recomputeCheckoutPayableAndQr();
      return;
    }

    if (feedback) feedback.innerHTML = `<span style="color:var(--primary);"><span class="mini-spin"></span> Validating coupon...</span>`;
    let res = null;
    if (typeof apiCall === 'function') {
      try {
        res = await apiCall('validateFeeCoupon', {
          couponCode: code,
          feeType: _selectedStudentFeePlan.feeType,
          batchName: targetBatch,
          baseAmount: baseAmt
        }, true);
      } catch (e) {
        res = null;
      }
    }
    if (!res || (res.valid === undefined && res.discountAmount === undefined)) {
      res = localCheck;
    } else if (existsInCfg && (res.valid || res.success) && !localCheck.valid) {
      // Never allow server response to bypass local batch-restriction or maxUses exhaustion
      res = localCheck;
    }

    if (res && (res.valid || res.success)) {
      _selectedStudentFeePlan.couponCode = res.code || code;
      _selectedStudentFeePlan.discountAmount = Math.max(0, Number(res.discountAmount || 0) || 0);
      if (feedback) {
        feedback.innerHTML = `<span style="color:#047857; font-weight:700;"><i class="fa-solid fa-circle-check"></i> ${escapeHtml(res.message || ('Coupon applied! Saved ₹' + _selectedStudentFeePlan.discountAmount))}</span> <button type="button" class="btn btn-secondary btn-sm" style="padding:1px 7px; font-size:10.5px; margin-left:6px;" onclick="window.clearStudentFeeCoupon()">Remove</button>`;
      }
      recomputeCheckoutPayableAndQr();
    } else {
      _selectedStudentFeePlan.couponCode = '';
      _selectedStudentFeePlan.discountAmount = 0;
      if (feedback) {
        feedback.innerHTML = `<span style="color:#b91c1c; font-weight:700;"><i class="fa-solid fa-circle-xmark"></i> ${escapeHtml((res && res.message) || 'Invalid or expired coupon code.')}</span>`;
      }
      recomputeCheckoutPayableAndQr();
    }
  };

window.clearStudentFeeCoupon = function () {
    if (!_selectedStudentFeePlan) return;
    _selectedStudentFeePlan.couponCode = '';
    _selectedStudentFeePlan.discountAmount = 0;
    const inp = document.getElementById('student-fee-coupon-input');
    const feedback = document.getElementById('student-fee-coupon-feedback');
    if (inp) inp.value = '';
    if (feedback) feedback.innerHTML = '';
    recomputeCheckoutPayableAndQr();
  };

window.openStudentUpiFeeCheckout = function (feeType, batchName, amount, planLabel, validityDays, planName, panelId, opts) {
    const options = opts || {};
    const normFeeType = String(feeType || '').toLowerCase().includes('member') ? 'member' : 'batch';
    const existingPending = typeof window.getPendingFeeRequestForTarget === 'function'
      ? window.getPendingFeeRequestForTarget(normFeeType, batchName, options.mainPlanName || planName || planLabel)
      : null;
    if (existingPending) {
      const targetName = normFeeType === 'member' ? (options.mainPlanName || planName || 'Member Plan') : batchName;
      safeNotify(`⏳ Request Already Pending For "${targetName}"${existingPending.ReceiptNo ? ` (Ref: ${existingPending.ReceiptNo})` : ''}. Wait For Admin Review Before Applying Again.`);
      return;
    }
    const targetPanelId = panelId || (document.getElementById('buy-plans-upi-checkout-panel') ? 'buy-plans-upi-checkout-panel' : 'profile-upi-checkout-panel');
    const panel = document.getElementById(targetPanelId);
    if (!panel) return;
    const cfg = getResolvedFeeConfig();

    const origAmt = Math.max(0, Number(options.totalPlanFee || amount || 0) || 0);
    const isBalanceMode = options.mode === 'balance' && Number(options.remainingBalance || 0) > 0;

    const resolvedIncludedBooks = normalizePlanIncludedBooks(
      options.includedBooks || lookupPlanIncludedBooksFromCfg(cfg, normFeeType, batchName, options.mainPlanName || planName)
    );
    const hasPhysicalBundledBook = !isBalanceMode && resolvedIncludedBooks.some((b) => b.formatType === 'physical' || b.formatType === 'both');

    _selectedStudentFeePlan = {
      feeType: normFeeType,
      batchName: normFeeType === 'member' ? 'ALL_BATCHES' : batchName,
      mainPlanName: options.mainPlanName || planName || planLabel || batchName,
      billingCycle: options.billingCycle || '',
      accessScope: options.accessScope || '',
      includedBatches: options.includedBatches || '',
      includeUpcoming: Boolean(options.includeUpcoming),
      includedBooks: resolvedIncludedBooks,
      hasPhysicalBundledBook,
      originalAmount: origAmt,
      amount: isBalanceMode ? Number(options.remainingBalance) : origAmt,
      planLabel: planLabel || planName || batchName,
      planName: planName || planLabel || batchName,
      validityDays: Number(validityDays) || 90,
      panelId: targetPanelId,
      allowInstallments: Boolean(options.allowInstallments && !isBalanceMode),
      firstInstallmentPercent: Math.max(20, Math.min(80, Number(options.firstInstallmentPercent || 50) || 50)),
      installmentMode: 'full',
      mode: isBalanceMode ? 'balance' : 'new',
      remainingBalanceBase: isBalanceMode ? Number(options.remainingBalance) : 0,
      priorPaid: Number(options.priorPaid || 0) || 0,
      couponCode: '',
      discountAmount: 0,
      installmentLabel: isBalanceMode ? 'Installment 2 of 2 (Balance)' : 'Full Payment'
    };

    const checkoutBatchInfo = normFeeType === 'member'
      ? resolvePlanIncludedBatches({
          accessScope: _selectedStudentFeePlan.accessScope || 'ALL_PAST_CURRENT_UPCOMING',
          includedBatches: _selectedStudentFeePlan.includedBatches,
          includeUpcoming: _selectedStudentFeePlan.includeUpcoming
        }, getAllAvailableFeeBatches(cfg.batchPlans)).displayText
      : `${batchName} + RP-Trial (Permanent Free)`;

    const isInitiallyZero = _selectedStudentFeePlan.amount <= 0;
    const firstInstPct = _selectedStudentFeePlan.firstInstallmentPercent;
    const firstInstPreviewAmt = Math.round((origAmt * firstInstPct) / 100);
    const upiNote = `${_selectedStudentFeePlan.planName} (${portalState.currentUser ? portalState.currentUser.userId : ''})`.slice(0, 50);
    const initialUpiLink = (!isInitiallyZero && cfg.upiId) ? buildUpiPaymentLink(cfg.upiId, cfg.payeeName, _selectedStudentFeePlan.amount, upiNote) : '';
    const initialQrSrc = (!isInitiallyZero && (cfg.upiId || cfg.qrImageUrl)) ? buildQrCodeImgSrc(cfg, initialUpiLink) : '';
    const cuPrefill = portalState.currentUser || {};

    panel.style.display = 'block';
    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid var(--border);">
        <div>
          <div style="font-size:11px; font-weight:800; color:var(--primary); text-transform:uppercase; letter-spacing:0.05em;">
            ${options.isRenewal ? 'PLAN RENEWAL · ' : ''}${isInitiallyZero ? 'FREE (₹0) ENROLLMENT REQUEST' : 'UPI / QR FEE CHECKOUT'}
          </div>
          <h4 style="margin:3px 0 0 0; font-size:16px; color:var(--secondary);">${escapeHtml(_selectedStudentFeePlan.planLabel)} · <span id="checkout-header-payable-amt" class="mono-num">${isInitiallyZero ? '₹0 (Free)' : ('₹' + Number(_selectedStudentFeePlan.amount || 0).toLocaleString('en-IN'))}</span></h4>
          <div style="font-size:11.5px; color:var(--secondary); font-weight:700; margin-top:3px;">Included Batches: <span style="font-weight:600; color:var(--text-muted);">${escapeHtml(checkoutBatchInfo)}</span></div>
          ${(!isBalanceMode && resolvedIncludedBooks.length > 0) ? renderIncludedBooksBadgesHtml(resolvedIncludedBooks) : ''}
          <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">${escapeHtml(cfg.paymentInstructions)}</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('${targetPanelId}').style.display='none'"><i class="fa-solid fa-xmark"></i> Close</button>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:18px; align-items:start;">
        <div id="checkout-qr-column" style="display:flex; flex-direction:column; align-items:center; gap:10px; padding:14px; border-radius:10px; background:var(--background); border:1px solid var(--border);">
          <img id="checkout-qr-img" src="${escapeHtml(initialQrSrc)}" alt="UPI Payment QR Code" style="display:${initialQrSrc && !isInitiallyZero ? 'block' : 'none'}; width:196px; height:196px; object-fit:contain; border-radius:8px; border:1px solid var(--border); background:#fff; padding:6px;">
          <div id="checkout-upi-payee-meta" style="display:${isInitiallyZero ? 'none' : 'block'}; text-align:center;">
            <div style="font-size:12px; font-weight:800; color:var(--secondary);">${escapeHtml(cfg.payeeName)}</div>
            ${cfg.upiId ? `<div class="mono-num" style="font-size:12.5px; font-weight:700; color:var(--primary); margin-top:2px;">${escapeHtml(cfg.upiId)}</div>` : ''}
          </div>
          <div id="checkout-missing-upi-warning" style="display:${!isInitiallyZero && !cfg.upiId && !cfg.qrImageUrl ? 'block' : 'none'}; width:100%; padding:10px; border-radius:8px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); color:#b45309; font-size:12px; font-weight:700;">
            <i class="fa-solid fa-circle-info"></i> Admin has not configured UPI/QR yet. If you have a 100% discount coupon, apply it on the right to enroll for ₹0!
          </div>
          <div id="checkout-fee-breakdown-summary" style="width:100%; padding:10px 12px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"></div>
          <div id="checkout-upi-actions-wrap" style="display:${isInitiallyZero ? 'none' : 'flex'}; gap:8px; flex-wrap:wrap; justify-content:center;">
            ${cfg.upiId ? `<button type="button" class="btn btn-secondary btn-sm" onclick="navigator.clipboard && navigator.clipboard.writeText('${escapeHtml(cfg.upiId).replace(/'/g, "\\'")}').then(()=>showToast('📋 UPI ID copied!'))"><i class="fa-regular fa-copy"></i> Copy UPI ID</button>` : ''}
            ${cfg.upiId ? `<a id="checkout-upi-link" href="${escapeHtml(initialUpiLink)}" class="btn btn-primary btn-sm" style="text-decoration:none;"><i class="fa-solid fa-mobile-screen-button"></i> Pay in UPI App</a>` : ''}
          </div>
        </div>

        <div style="display:flex; flex-direction:column; gap:11px;">
          ${_selectedStudentFeePlan.allowInstallments ? `
            <div id="checkout-installment-schedule-wrap" style="padding:10px 12px; border-radius:9px; border:1px solid var(--border); background:var(--background);">
              <div style="font-size:11.5px; font-weight:800; color:var(--secondary); margin-bottom:6px;"><i class="fa-solid fa-layer-group" style="color:var(--primary);"></i> Payment Schedule</div>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                <label style="display:flex; align-items:flex-start; gap:7px; padding:8px; border-radius:8px; border:1px solid var(--border); background:var(--surface); cursor:pointer; font-size:12px; margin:0;">
                  <input type="radio" name="checkout-installment-mode" value="full" checked onchange="window.setStudentCheckoutInstallmentMode('full')" style="margin-top:2px;">
                  <span><strong>Full Payment</strong><br><span style="font-size:11px; color:var(--text-muted);">₹${origAmt.toLocaleString('en-IN')} · ₹0 balance</span></span>
                </label>
                <label style="display:flex; align-items:flex-start; gap:7px; padding:8px; border-radius:8px; border:1px solid var(--border); background:var(--surface); cursor:pointer; font-size:12px; margin:0;">
                  <input type="radio" name="checkout-installment-mode" value="installment1" onchange="window.setStudentCheckoutInstallmentMode('installment1')" style="margin-top:2px;">
                  <span><strong>Installment 1 of 2</strong><br><span style="font-size:11px; color:var(--text-muted);">Pay ${firstInstPct}% (₹${firstInstPreviewAmt.toLocaleString('en-IN')}) now</span></span>
                </label>
              </div>
            </div>
          ` : ''}

          <!-- Promo / Discount Coupon Box (hidden if plan is already ₹0 from Admin) -->
          ${(isBalanceMode ? _selectedStudentFeePlan.remainingBalanceBase : origAmt) > 0 ? `
            <div class="rp-coupon-box">
              <label style="font-size:11.5px; font-weight:800; color:var(--secondary); display:block; margin-bottom:5px;"><i class="fa-solid fa-tag" style="color:#047857;"></i> Have a Promo / Discount Coupon?</label>
              <div style="display:flex; gap:6px;">
                <input type="text" id="student-fee-coupon-input" class="form-control mono-num" placeholder="Enter coupon code (e.g. SAVE100)" maxlength="32" style="text-transform:uppercase; min-height:34px; margin:0; flex:1;">
                <button type="button" class="btn btn-secondary btn-sm" onclick="window.applyStudentFeeCoupon()" style="white-space:nowrap;">Apply</button>
              </div>
              ${buildCheckoutAvailableCouponsHtml(cfg, normFeeType, isBalanceMode ? _selectedStudentFeePlan.remainingBalanceBase : origAmt, _selectedStudentFeePlan.batchName)}
              <div id="student-fee-coupon-feedback" style="font-size:11.5px; margin-top:5px;"></div>
            </div>` : ''}

          <div id="checkout-zero-fee-banner" style="display:${isInitiallyZero ? 'block' : 'none'}; padding:11px 13px; border-radius:10px; background:rgba(16,185,129,0.12); border:1.5px solid rgba(16,185,129,0.4); color:#047857; font-size:12.5px; font-weight:700; line-height:1.45;">
            <i class="fa-solid fa-circle-check"></i> Total Payable Fee is <strong>₹0</strong> — No payment or UTR details required! Click below to send your enrollment request directly for Admin Approval.
          </div>

          <div id="student-fee-checkout-error" style="display:none; padding:9px 12px; border-radius:8px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.35); color:#b91c1c; font-size:12px; font-weight:700;"></div>

          ${hasPhysicalBundledBook ? `
            <div id="checkout-shipping-fields-wrap" style="padding:10px 12px; border-radius:9px; border:1px solid rgba(217,119,6,0.35); background:rgba(245,158,11,0.06); display:flex; flex-direction:column; gap:8px;">
              <div style="font-size:12px; font-weight:800; color:#b45309;"><i class="fa-solid fa-truck-fast"></i> Delivery Address for Bundled Physical Book(s)</div>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                <input type="text" id="student-fee-ship-name" class="form-control" value="${escapeHtml(cuPrefill.name || '')}" placeholder="Receiver Name *" style="margin:0; min-height:34px; font-size:12px;">
                <input type="tel" id="student-fee-ship-phone" class="form-control" value="${escapeHtml(cuPrefill.mobile || '')}" placeholder="Mobile Number *" style="margin:0; min-height:34px; font-size:12px;">
              </div>
              <textarea id="student-fee-ship-address" class="form-control" rows="2" placeholder="Full Street / House Address &amp; Landmark *" style="margin:0; font-size:12px;"></textarea>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                <input type="text" id="student-fee-ship-city" class="form-control" placeholder="City / District *" style="margin:0; min-height:34px; font-size:12px;">
                <input type="text" id="student-fee-ship-pincode" class="form-control mono-num" maxlength="8" placeholder="Pincode (6 digits) *" style="margin:0; min-height:34px; font-size:12px;">
              </div>
            </div>
          ` : ''}

          <div id="checkout-payment-fields-wrap" style="display:${isInitiallyZero ? 'none' : 'flex'}; flex-direction:column; gap:11px;">
            <div class="form-group" style="margin:0;">
              <label style="font-size:12px; font-weight:700;">12-Digit UTR / UPI Transaction Reference ID <span style="color:#ef4444;">*</span></label>
              <input type="text" id="student-fee-utr-input" class="form-control mono-num" placeholder="e.g. 423198765432" maxlength="40" oninput="const e=document.getElementById('student-fee-checkout-error'); if(e) e.style.display='none';">
            </div>
            <div class="form-group" style="margin:0;">
              <label style="font-size:12px; font-weight:700;">Payment Mode</label>
              <select id="student-fee-mode-select" class="form-control">
                <option value="UPI">UPI (GPay / PhonePe / Paytm / BHIM)</option>
                <option value="QR Scan">QR Code Scan</option>
                <option value="Bank Transfer">NEFT / IMPS / Bank Transfer</option>
              </select>
            </div>
          </div>
          <div class="form-group" style="margin:0;">
            <label style="font-size:12px; font-weight:700;">Remarks (Optional)</label>
            <input type="text" id="student-fee-remarks-input" class="form-control" placeholder="${isInitiallyZero ? 'e.g. Requesting free enrollment approval' : 'e.g. Paid via PhonePe'}">
          </div>
          <label style="display:flex; align-items:flex-start; gap:8px; font-size:11.5px; line-height:1.45; color:var(--secondary); padding:8px 10px; border-radius:9px; background:var(--background); border:1px solid var(--border); cursor:pointer; margin:0;">
            <input type="checkbox" id="student-fee-policy-consent-chk" style="width:15px; height:15px; margin-top:2px; flex-shrink:0; accent-color:var(--primary);">
            <span>
              I accept the
              <button type="button" onclick="if(typeof window.openOnlinePolicyModal==='function') window.openOnlinePolicyModal('refund')" style="background:none; border:none; padding:0; color:var(--primary); font-weight:800; text-decoration:underline; cursor:pointer; font-size:inherit;">Digital Batch &amp; Cancellation / Refund Policy</button>
              and Online Terms of Service.
            </span>
          </label>
          <div id="student-fee-gateway-actions-wrap" style="display:flex; flex-direction:column; gap:8px;">
            <button type="button" id="student-fee-submit-btn" class="btn btn-success" onclick="window.submitStudentFeeUtrPayment()">
              <i class="fa-solid fa-paper-plane"></i> ${isInitiallyZero ? 'Send ₹0 Free Enrollment Request for Approval' : 'Submit UTR for Admin Approval'}
            </button>
          </div>
          <div id="checkout-footer-hint" style="font-size:11px; color:var(--text-muted); line-height:1.45;">
            Duplicate UTRs are automatically blocked. After Admin approves your request, your ${normFeeType === 'member' ? 'Member Plan & batch access' : `enrollment in "${escapeHtml(batchName)}"`} will activate automatically and a verified digital PDF receipt will unlock in Fee Payment History.
          </div>
        </div>
      </div>
    `;
    recomputeCheckoutPayableAndQr();
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

let _submittingStudentFeeUtr = false;

window.submitStudentFeeUtrPayment = async function () {
    if (_submittingStudentFeeUtr) return;
    return rpWithActionLock('student_fee_submit', 'student-fee-submit-btn', async () => {
    if (_submittingStudentFeeUtr) return;
    if (!_selectedStudentFeePlan || !portalState.currentUser) return;
    const errBox = document.getElementById('student-fee-checkout-error');
    const showCheckoutErr = (msg) => {
      if (errBox) {
        errBox.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> ${escapeHtml(msg)}`;
        errBox.style.display = 'block';
      }
      safeNotify(msg);
    };

    const existingPendingSubmit = typeof window.getPendingFeeRequestForTarget === 'function'
      ? window.getPendingFeeRequestForTarget(_selectedStudentFeePlan.feeType, _selectedStudentFeePlan.batchName, _selectedStudentFeePlan.mainPlanName || _selectedStudentFeePlan.planName)
      : null;
    if (existingPendingSubmit) {
      const targetName = _selectedStudentFeePlan.feeType === 'member'
        ? (_selectedStudentFeePlan.mainPlanName || _selectedStudentFeePlan.planName)
        : _selectedStudentFeePlan.batchName;
      showCheckoutErr(`A Pending Request Already Exists For "${targetName}"${existingPendingSubmit.ReceiptNo ? ` (Receipt ${existingPendingSubmit.ReceiptNo})` : ''}. You Cannot Apply Again Until Admin Reviews It.`);
      return;
    }

    const isZeroFeeRequest = Number(_selectedStudentFeePlan.amount || 0) <= 0;
    const remarks = String(document.getElementById('student-fee-remarks-input')?.value || '').trim();
    let utr = '';
    let mode = '';

    if (isZeroFeeRequest) {
      utr = `FREE-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      mode = _selectedStudentFeePlan.couponCode ? '100% Coupon (₹0 Paid)' : 'Free Batch (₹0 Fee)';
    } else {
      utr = String(document.getElementById('student-fee-utr-input')?.value || '').trim();
      const normUtr = utr.toUpperCase().replace(/\s+/g, '');
      mode = String(document.getElementById('student-fee-mode-select')?.value || 'UPI').trim();
      if (!normUtr || normUtr.length < 6) {
        showCheckoutErr('Please enter a valid UPI UTR / Transaction Reference ID (at least 6 characters).');
        return;
      }

      // Client-side Duplicate UTR Pre-Check before hitting server
      const existingRows = (portalState.globalData && Array.isArray(portalState.globalData.userFeeReceipts)) ? portalState.globalData.userFeeReceipts : [];
      const dupRow = existingRows.find((r) => {
        const rUtr = String(r.UTR || '').trim().toUpperCase().replace(/\s+/g, '');
        const rSt = normalizeFeeStatusDisplay(r.Status);
        return rUtr && rUtr === normUtr && rSt !== 'Rejected';
      });
      if (dupRow) {
        showCheckoutErr(`Duplicate UTR blocked: "${utr}" was already submitted under Receipt ${dupRow.ReceiptNo || '-'} (${normalizeFeeStatusDisplay(dupRow.Status)}).`);
        return;
      }
    }

    let shipName = '';
    let shipPhone = '';
    let shipAddress = '';
    let shipCity = '';
    let shipPincode = '';
    if (_selectedStudentFeePlan.hasPhysicalBundledBook) {
      shipName = String(document.getElementById('student-fee-ship-name')?.value || '').trim();
      shipPhone = String(document.getElementById('student-fee-ship-phone')?.value || '').trim();
      shipAddress = String(document.getElementById('student-fee-ship-address')?.value || '').trim();
      shipCity = String(document.getElementById('student-fee-ship-city')?.value || '').trim();
      shipPincode = String(document.getElementById('student-fee-ship-pincode')?.value || '').replace(/\D/g, '').slice(0, 10);
      if (!shipName || !shipAddress || !shipCity || shipPincode.length < 5) {
        showCheckoutErr('Please enter your complete delivery Name, Address, City, and Pincode for the included Physical Book.');
        return;
      }
    }

    const feePolicyChk = document.getElementById('student-fee-policy-consent-chk');
    if (feePolicyChk && !feePolicyChk.checked) {
      showCheckoutErr('Please accept the Digital Batch & Cancellation / Refund Policy before submitting.');
      feePolicyChk.focus();
      return;
    }
    const policyAcceptedAt = new Date().toISOString();

    const btn = document.getElementById('student-fee-submit-btn');
    _submittingStudentFeeUtr = true;
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mini-spin"></span> Submitting...'; }
    try {
      const zeroFeeBaseRemarks = remarks
        || (_selectedStudentFeePlan.couponCode ? `100% Coupon (${_selectedStudentFeePlan.couponCode}) — ₹0 Paid` : 'Free Batch (₹0 Fee) Approval Request');
      const finalRemarks = isZeroFeeRequest
        ? `${zeroFeeBaseRemarks} [₹0_FREE]`.trim()
        : remarks;

      const basePayload = {
        userId: portalState.currentUser.userId,
        feeType: _selectedStudentFeePlan.feeType,
        batchName: _selectedStudentFeePlan.batchName,
        mainPlanName: _selectedStudentFeePlan.mainPlanName || _selectedStudentFeePlan.planName,
        billingCycle: _selectedStudentFeePlan.billingCycle || '',
        planName: _selectedStudentFeePlan.planName,
        validityDays: _selectedStudentFeePlan.validityDays,
        amountPaid: isZeroFeeRequest ? 0 : _selectedStudentFeePlan.amount,
        totalPlanFee: _selectedStudentFeePlan.originalAmount,
        couponCode: _selectedStudentFeePlan.couponCode || '',
        discountAmount: _selectedStudentFeePlan.discountAmount || 0,
        installmentLabel: _selectedStudentFeePlan.installmentLabel || (isZeroFeeRequest ? 'Free Enrollment (₹0 Paid)' : 'Full Payment'),
        utr: utr,
        paymentMode: mode,
        remarks: finalRemarks,
        isZeroFeeRequest: isZeroFeeRequest,
        autoApprove: false,
        isSelfEnrollmentRequest: true,
        termsAccepted: true,
        policyAcceptedAt: policyAcceptedAt,
        includedBooks: _selectedStudentFeePlan.includedBooks || [],
        shippingName: shipName,
        shippingPhone: shipPhone,
        shippingAddress: shipAddress,
        city: shipCity,
        pincode: shipPincode
      };

      // Re-validate coupon usage limit & batch scope immediately prior to submitting payment
      if (_selectedStudentFeePlan.couponCode) {
        const freshCfg = getResolvedFeeConfig();
        const couponBaseAmt = _selectedStudentFeePlan.mode === 'balance'
          ? _selectedStudentFeePlan.remainingBalanceBase
          : _selectedStudentFeePlan.originalAmount;
        const recheck = evaluateFeeCouponLocally(freshCfg, _selectedStudentFeePlan.couponCode, _selectedStudentFeePlan.feeType, couponBaseAmt, _selectedStudentFeePlan.batchName);
        const isTracked = (freshCfg.coupons || []).some(c => String(c.code || '').toUpperCase() === String(_selectedStudentFeePlan.couponCode).toUpperCase());
        if (isTracked && !recheck.valid) {
          showCheckoutErr(recheck.message || 'Applied coupon is no longer valid or has reached its usage limit.');
          return;
        }
      }

      let res = await apiCall('submitStudentFeePayment', basePayload);

      if (res && res.success) {
        if (_selectedStudentFeePlan.couponCode) {
          recordCouponRedemptionUsage(_selectedStudentFeePlan.couponCode);
        }
        _recordLocalPendingFeeRequest(portalState.currentUser.userId, {
          ReceiptNo: res.receiptNo || res.ReceiptNo || ('REQ-' + Date.now().toString().slice(-5)),
          UserID: portalState.currentUser.userId,
          FeeType: _selectedStudentFeePlan.feeType === 'member' ? 'Member Fee' : 'Batch Fee',
          Batch: _selectedStudentFeePlan.batchName,
          PlanName: _selectedStudentFeePlan.planName,
          AmountPaid: basePayload.amountPaid,
          UTR: utr
        });
        safeNotify(res.message || (isZeroFeeRequest
          ? '✅ ₹0 Enrollment Request Sent For Admin Approval! Track Status & Receipt In Fee Payment History.'
          : '✅ Payment UTR Submitted! Track Approval In Fee Payment History.'));
        const panel = document.getElementById(_selectedStudentFeePlan.panelId || 'buy-plans-upi-checkout-panel');
        if (panel) panel.style.display = 'none';
        if (typeof window.switchBuyPlansSubtab === 'function' && document.getElementById('buy-plans-history-mount')) {
          window.switchBuyPlansSubtab('history');
        } else {
          await window.renderProfileFeesSection(true);
        }
      } else {
        showCheckoutErr((res && res.message) || 'Could not submit fee request.');
      }
    } catch (_feeErr) {
      showCheckoutErr('Network error while submitting fee request. Please check your connection and try again.');
    } finally {
      _submittingStudentFeeUtr = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = isZeroFeeRequest
          ? '<i class="fa-solid fa-paper-plane"></i> Send ₹0 Free Enrollment Request for Approval'
          : '<i class="fa-solid fa-paper-plane"></i> Submit UTR for Admin Approval';
      }
    }
    });
  };

window.payStudentFeeViaRazorpay = async function () {
    return rpWithActionLock('student_fee_razorpay', 'student-fee-razorpay-btn', async () => {
      if (!_selectedStudentFeePlan || !portalState.currentUser) return;
      const errBox = document.getElementById('student-fee-checkout-error');
      const showCheckoutErr = (msg) => {
        if (errBox) {
          errBox.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> ${escapeHtml(msg)}`;
          errBox.style.display = 'block';
        }
        safeNotify(msg);
      };
      if (errBox) errBox.style.display = 'none';

      const existingPendingSubmit = typeof window.getPendingFeeRequestForTarget === 'function'
        ? window.getPendingFeeRequestForTarget(_selectedStudentFeePlan.feeType, _selectedStudentFeePlan.batchName, _selectedStudentFeePlan.mainPlanName || _selectedStudentFeePlan.planName)
        : null;
      if (existingPendingSubmit) {
        showCheckoutErr(`A Pending Request Already Exists For "${_selectedStudentFeePlan.planName || _selectedStudentFeePlan.batchName}". You Cannot Apply Again Until Admin Reviews It.`);
        return;
      }

      const amountInr = Number(_selectedStudentFeePlan.amount || 0);
      if (amountInr <= 0) {
        showCheckoutErr('Use the ₹0 Free Enrollment button for ₹0 plans.');
        return;
      }

      let shipName = '';
      let shipPhone = '';
      let shipAddress = '';
      let shipCity = '';
      let shipPincode = '';
      if (_selectedStudentFeePlan.hasPhysicalBundledBook) {
        shipName = String(document.getElementById('student-fee-ship-name')?.value || '').trim();
        shipPhone = String(document.getElementById('student-fee-ship-phone')?.value || '').trim();
        shipAddress = String(document.getElementById('student-fee-ship-address')?.value || '').trim();
        shipCity = String(document.getElementById('student-fee-ship-city')?.value || '').trim();
        shipPincode = String(document.getElementById('student-fee-ship-pincode')?.value || '').replace(/\D/g, '').slice(0, 10);
        if (!shipName || !shipAddress || !shipCity || shipPincode.length < 5) {
          showCheckoutErr('Please enter your complete delivery Name, Address, City, and Pincode for the included Physical Book.');
          return;
        }
      }

      const feePolicyChk = document.getElementById('student-fee-policy-consent-chk');
      if (feePolicyChk && !feePolicyChk.checked) {
        showCheckoutErr('Please accept the Digital Batch & Cancellation / Refund Policy before paying.');
        feePolicyChk.focus();
        return;
      }
      const policyAcceptedAt = new Date().toISOString();
      const remarks = String(document.getElementById('student-fee-remarks-input')?.value || '').trim();

      const gwBtn = document.getElementById('student-fee-razorpay-btn');
      if (gwBtn) { gwBtn.disabled = true; gwBtn.innerHTML = '<span class="mini-spin"></span> Opening Checkout...'; }
      try {
        const sdkLoaded = await ensureRazorpay();
        if (!sdkLoaded || typeof window.Razorpay !== 'function') {
          showCheckoutErr('Could not load online payment checkout. Please use Manual UPI QR + UTR checking below.');
          return;
        }
        const tok = String(portalState.currentUser.sessionToken || portalState.currentUser.token || '');
        const orderRes = await fetch('/api/payment-gateway/create-order', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'x-rp-user-id': String(portalState.currentUser.userId || ''),
            'x-rp-session-token': tok,
          },
          body: JSON.stringify({
            amountInr,
            feeType: _selectedStudentFeePlan.feeType,
            planName: _selectedStudentFeePlan.planName,
            batchName: _selectedStudentFeePlan.batchName,
          }),
        });
        const orderJson = await orderRes.json().catch(() => ({}));
        if (!orderRes.ok || !orderJson.success || !orderJson.order) {
          showCheckoutErr((orderJson && orderJson.message) || 'Could not initialize payment order. Use Manual UPI QR + UTR below.');
          return;
        }

        const baseFeePayload = {
          userId: portalState.currentUser.userId,
          feeType: _selectedStudentFeePlan.feeType,
          batchName: _selectedStudentFeePlan.batchName,
          mainPlanName: _selectedStudentFeePlan.mainPlanName || _selectedStudentFeePlan.planName,
          billingCycle: _selectedStudentFeePlan.billingCycle || '',
          planName: _selectedStudentFeePlan.planName,
          validityDays: _selectedStudentFeePlan.validityDays,
          amountPaid: amountInr,
          totalPlanFee: _selectedStudentFeePlan.originalAmount,
          couponCode: _selectedStudentFeePlan.couponCode || '',
          discountAmount: _selectedStudentFeePlan.discountAmount || 0,
          installmentLabel: _selectedStudentFeePlan.installmentLabel || 'Full Payment',
          remarks,
          isZeroFeeRequest: false,
          autoApprove: false,
          isSelfEnrollmentRequest: true,
          termsAccepted: true,
          policyAcceptedAt,
          includedBooks: _selectedStudentFeePlan.includedBooks || [],
          shippingName: shipName,
          shippingPhone: shipPhone,
          shippingAddress: shipAddress,
          city: shipCity,
          pincode: shipPincode,
        };

        const rzp = new window.Razorpay({
          key: orderJson.keyId,
          amount: orderJson.order.amount,
          currency: orderJson.order.currency || 'INR',
          name: 'RP Skill & Ranjan Pathshala',
          description: String(_selectedStudentFeePlan.planName || _selectedStudentFeePlan.batchName || 'Online Batch Fee').slice(0, 120),
          order_id: orderJson.order.id,
          prefill: {
            name: String(portalState.currentUser.name || ''),
            email: String(portalState.currentUser.email || ''),
            contact: String(portalState.currentUser.mobile || ''),
          },
          theme: { color: '#2563eb' },
          handler: async (rzpResp) => {
            try {
              const verifyRes = await fetch('/api/payment-gateway/verify', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                  'Content-Type': 'application/json',
                  'x-rp-user-id': String(portalState.currentUser.userId || ''),
                  'x-rp-session-token': tok,
                },
                body: JSON.stringify({
                  razorpay_order_id: rzpResp.razorpay_order_id,
                  razorpay_payment_id: rzpResp.razorpay_payment_id,
                  razorpay_signature: rzpResp.razorpay_signature,
                  feePayload: baseFeePayload,
                }),
              });
              const vJson = await verifyRes.json().catch(() => ({}));
              if (verifyRes.ok && vJson.success) {
                if (_selectedStudentFeePlan.couponCode) {
                  recordCouponRedemptionUsage(_selectedStudentFeePlan.couponCode);
                }
                _recordLocalPendingFeeRequest(portalState.currentUser.userId, {
                  ReceiptNo: vJson.receiptNo || ('REQ-' + Date.now().toString().slice(-5)),
                  UserID: portalState.currentUser.userId,
                  FeeType: _selectedStudentFeePlan.feeType === 'member' ? 'Member Fee' : 'Batch Fee',
                  Batch: _selectedStudentFeePlan.batchName,
                  PlanName: _selectedStudentFeePlan.planName,
                  AmountPaid: amountInr,
                  UTR: rzpResp.razorpay_payment_id,
                });
                safeNotify(vJson.message || '✅ Payment Verified! Receipt recorded in Fee Payment History.');
                const panel = document.getElementById(_selectedStudentFeePlan.panelId || 'buy-plans-upi-checkout-panel');
                if (panel) panel.style.display = 'none';
                if (typeof window.switchBuyPlansSubtab === 'function' && document.getElementById('buy-plans-history-mount')) {
                  window.switchBuyPlansSubtab('history');
                } else {
                  await window.renderProfileFeesSection(true);
                }
              } else {
                showCheckoutErr((vJson && vJson.message) || 'Could not record verified payment. Contact support with Payment ID: ' + (rzpResp.razorpay_payment_id || ''));
              }
            } catch {
              showCheckoutErr('Network error while confirming payment. Keep your Payment ID: ' + (rzpResp.razorpay_payment_id || ''));
            }
          },
        });
        rzp.open();
      } catch {
        showCheckoutErr('Payment gateway could not open right now. Please use Manual UPI QR + UTR checking below.');
      } finally {
        if (gwBtn) {
          gwBtn.disabled = false;
          gwBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> Pay Online Instantly (Card / UPI / NetBanking)';
        }
      }
    });
  };

let _adminPublishedPlansFilter = 'all';
let _adminEditingFocusKey = '';
let _adminFeeBuilderPreEditSnapshot = null;
let _adminUpiConfigEditing = false;
let _adminRenderedBatchKeys = [];

async function confirmFeePlanDelete(title, message) {
    if (typeof window.rpConfirmDelete === 'function') {
      return Boolean(await window.rpConfirmDelete({
        title: title || 'Delete Plan?',
        message: message || 'Are you sure you want to delete this item?',
        confirmText: 'Delete'
      }));
    }
    return true;
  }

export function readAdminFeeBuilderInputsIntoState() {
    if (!_adminFeeBuilderState) return;
    // Capture Member Main Plan edits + attached billingOptions + checked batches from DOM
    document.querySelectorAll('#adm-member-plans-list [data-mp-idx]').forEach((row) => {
      const idx = Number(row.getAttribute('data-mp-idx'));
      if (!_adminFeeBuilderState.memberPlans[idx]) return;
      const checkedBatches = Array.from(row.querySelectorAll('.adm-mp-batch-cb:checked'))
        .map((cb) => String(cb.value || '').trim())
        .filter(Boolean);
      const extraBatches = normalizeIncludedBatchesArray(row.querySelector('.adm-mp-batches-extra')?.value || '');
      const mergedBatches = Array.from(new Set([...checkedBatches, ...extraBatches]));

      const billingOptions = [];
      row.querySelectorAll('[data-mp-opt-idx]').forEach((optRow, oFallback) => {
        const cycleSel = String(optRow.querySelector('.adm-mp-opt-cycle')?.value || 'Custom').trim();
        const labelVal = String(optRow.querySelector('.adm-mp-opt-label')?.value || '').trim();
        const amtVal = Math.max(0, Number(optRow.querySelector('.adm-mp-opt-amt')?.value || 0) || 0);
        const daysVal = Math.max(1, Number(optRow.querySelector('.adm-mp-opt-days')?.value || 30) || 30);
        const noteVal = String(optRow.querySelector('.adm-mp-opt-note')?.value || '').trim();
        const allowInst = Boolean(optRow.querySelector('.adm-mp-opt-inst')?.checked);
        const firstPct = Math.max(20, Math.min(80, Number(optRow.querySelector('.adm-mp-opt-inst-pct')?.value || 50) || 50));
        const existingOpt = (_adminFeeBuilderState.memberPlans[idx].billingOptions || [])[oFallback] || {};
        const finalCycle = inferBillingCycle(cycleSel, labelVal, daysVal);
        billingOptions.push({
          id: existingOpt.id || `MO-${idx + 1}-${oFallback + 1}`,
          cycle: finalCycle,
          label: labelVal || (finalCycle === 'Custom' ? `Option ${oFallback + 1}` : finalCycle),
          amount: amtVal,
          validityDays: daysVal,
          note: noteVal,
          allowInstallments: allowInst,
          installmentCount: 2,
          firstInstallmentPercent: firstPct
        });
      });

      const safeOpts = billingOptions.length > 0
        ? billingOptions
        : normalizeMemberBillingOptionsClient(_adminFeeBuilderState.memberPlans[idx], idx);
      const scopeVal = String(row.querySelector('.adm-mp-scope')?.value || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase();
      const checkedModules = Array.from(row.querySelectorAll('.adm-mp-module-cb:checked'))
        .map((cb) => String(cb.value || '').trim().toLowerCase())
        .filter(Boolean);
      const normalizedModules = checkedModules.length === 0
        ? ['none']
        : (checkedModules.length >= SPECIAL_COURSE_MODULE_KEYS.length ? [] : checkedModules);

      const checkedMemberBooks = Array.from(row.querySelectorAll('.adm-mp-book-cb:checked')).map((cb) => {
        const bookRow = cb.closest('.rp-plan-book-row');
        const rawFmt = String(bookRow?.querySelector('.adm-mp-book-fmt')?.value || 'virtual').toLowerCase();
        const fmt = rawFmt === 'both' ? 'both' : (rawFmt === 'physical' ? 'physical' : 'virtual');
        return {
          bookId: String(cb.value || '').trim(),
          title: String(cb.getAttribute('data-book-title') || cb.value || '').trim(),
          formatType: fmt
        };
      }).filter((b) => b.bookId);

      _adminFeeBuilderState.memberPlans[idx] = {
        ..._adminFeeBuilderState.memberPlans[idx],
        name: String(row.querySelector('.adm-mp-name')?.value || '').trim(),
        amount: safeOpts[0].amount,
        validityDays: safeOpts[0].validityDays,
        billingOptions: safeOpts,
        accessScope: scopeVal,
        includedBatches: mergedBatches.join(', '),
        includedBatchesList: mergedBatches,
        includeUpcoming: Boolean(row.querySelector('.adm-mp-upcoming')?.checked),
        allowedModules: normalizedModules,
        includedBooks: checkedMemberBooks,
        description: String(row.querySelector('.adm-mp-desc')?.value || '').trim()
      };
    });

    // Capture Batch-level Included Special Courses & Bundled Books from active Batch Editor Card
    const batchModulesByName = {};
    const batchBooksByName = {};
    document.querySelectorAll('#adm-batch-plans-builder [data-batch-card-idx]').forEach((cardEl) => {
      const bIdx = Number(cardEl.getAttribute('data-batch-card-idx'));
      const bName = _adminRenderedBatchKeys[bIdx] || cardEl.getAttribute('data-batch-card-name') || '';
      if (!bName) return;
      const modCbs = cardEl.querySelectorAll('.adm-bp-module-cb');
      if (modCbs.length > 0) {
        const checkedMods = Array.from(cardEl.querySelectorAll('.adm-bp-module-cb:checked'))
          .map((cb) => String(cb.value || '').trim().toLowerCase())
          .filter(Boolean);
        batchModulesByName[bName] = checkedMods.length === 0
          ? ['none']
          : (checkedMods.length >= SPECIAL_COURSE_MODULE_KEYS.length ? [] : checkedMods);
      }
      const bookCbs = cardEl.querySelectorAll('.adm-bp-book-cb');
      if (bookCbs.length > 0) {
        batchBooksByName[bName] = Array.from(cardEl.querySelectorAll('.adm-bp-book-cb:checked')).map((cb) => {
          const bookRow = cb.closest('.rp-plan-book-row');
          const rawFmt = String(bookRow?.querySelector('.adm-bp-book-fmt')?.value || 'virtual').toLowerCase();
          const fmt = rawFmt === 'both' ? 'both' : (rawFmt === 'physical' ? 'physical' : 'virtual');
          return {
            bookId: String(cb.value || '').trim(),
            title: String(cb.getAttribute('data-book-title') || cb.value || '').trim(),
            formatType: fmt
          };
        }).filter((b) => b.bookId);
      }
    });

    // Capture Batch Plan edits from DOM (including cycle, Installments, Special Courses & Bundled Books)
    document.querySelectorAll('#adm-batch-plans-builder [data-bp-batch-idx]').forEach((row) => {
      const bIdx = Number(row.getAttribute('data-bp-batch-idx'));
      const bName = _adminRenderedBatchKeys[bIdx] || row.getAttribute('data-bp-batch') || '';
      const idx = Number(row.getAttribute('data-bp-idx'));
      if (!bName || !_adminFeeBuilderState.batchPlans[bName] || !_adminFeeBuilderState.batchPlans[bName][idx]) return;
      const cycleSel = String(row.querySelector('.adm-bp-cycle')?.value || 'Custom').trim();
      const nameVal = String(row.querySelector('.adm-bp-name')?.value || '').trim();
      let daysVal = Math.max(1, Number(row.querySelector('.adm-bp-days')?.value || 90) || 90);
      const finalCycle = inferBillingCycle(cycleSel, nameVal, daysVal);
      if (finalCycle === 'Till Batch Validity') {
        const bvInfo = computeBatchValidityPlanInfo(bName);
        if (bvInfo.validityDate) daysVal = bvInfo.days;
      }
      const resolvedBpMods = batchModulesByName[bName] !== undefined
        ? batchModulesByName[bName]
        : (Array.isArray(_adminFeeBuilderState.batchPlans[bName][idx].allowedModules) ? _adminFeeBuilderState.batchPlans[bName][idx].allowedModules : []);
      const resolvedBpBooks = batchBooksByName[bName] !== undefined
        ? batchBooksByName[bName]
        : normalizePlanIncludedBooks(_adminFeeBuilderState.batchPlans[bName][idx].includedBooks);
      _adminFeeBuilderState.batchPlans[bName][idx] = {
        ..._adminFeeBuilderState.batchPlans[bName][idx],
        cycle: finalCycle,
        name: nameVal || (finalCycle === 'Till Batch Validity' ? 'Till Batch Validity' : (finalCycle === 'Custom' ? 'Standard Plan' : `${finalCycle} Plan`)),
        amount: Math.max(0, Number(row.querySelector('.adm-bp-amt')?.value || 0) || 0),
        validityDays: daysVal,
        note: String(row.querySelector('.adm-bp-note')?.value || '').trim(),
        allowInstallments: Boolean(row.querySelector('.adm-bp-inst')?.checked),
        installmentCount: 2,
        firstInstallmentPercent: Math.max(20, Math.min(80, Number(row.querySelector('.adm-bp-inst-pct')?.value || 50) || 50)),
        allowedModules: resolvedBpMods,
        includedBooks: resolvedBpBooks
      };
    });
    // Also persist batch-level special courses & bundled books even if a batch currently has 0 cycles added yet
    Object.keys(batchModulesByName).forEach((bName) => {
      _adminFeeBuilderState.batchAllowedModules = _adminFeeBuilderState.batchAllowedModules || {};
      _adminFeeBuilderState.batchAllowedModules[bName] = batchModulesByName[bName];
      if (Array.isArray(_adminFeeBuilderState.batchPlans[bName])) {
        _adminFeeBuilderState.batchPlans[bName].forEach((tier) => {
          tier.allowedModules = batchModulesByName[bName];
        });
      }
    });
    Object.keys(batchBooksByName).forEach((bName) => {
      _adminFeeBuilderState.batchIncludedBooks = _adminFeeBuilderState.batchIncludedBooks || {};
      _adminFeeBuilderState.batchIncludedBooks[bName] = batchBooksByName[bName];
      if (Array.isArray(_adminFeeBuilderState.batchPlans[bName])) {
        _adminFeeBuilderState.batchPlans[bName].forEach((tier) => {
          tier.includedBooks = batchBooksByName[bName];
        });
      }
    });

    // Capture Promo Coupon edits from DOM (including Batch-Wise targetBatches)
    document.querySelectorAll('#adm-coupons-list [data-cp-idx]').forEach((row) => {
      const idx = Number(row.getAttribute('data-cp-idx'));
      if (!_adminFeeBuilderState.coupons[idx]) return;
      const checkedBatches = Array.from(row.querySelectorAll('.adm-cp-batch-cb:checked'))
        .map((cb) => String(cb.value || '').trim())
        .filter(Boolean);
      const appliesVal = String(row.querySelector('.adm-cp-applies')?.value || 'ALL').toUpperCase();
      _adminFeeBuilderState.coupons[idx] = {
        ..._adminFeeBuilderState.coupons[idx],
        code: String(row.querySelector('.adm-cp-code')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
        discountType: String(row.querySelector('.adm-cp-type')?.value || 'FLAT').toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FLAT',
        value: Math.max(0, Number(row.querySelector('.adm-cp-val')?.value || 0) || 0),
        appliesTo: checkedBatches.length > 0 ? 'BATCH' : appliesVal,
        targetBatches: checkedBatches,
        applicableBatches: checkedBatches,
        minAmount: Math.max(0, Number(row.querySelector('.adm-cp-min')?.value || 0) || 0),
        maxUses: Math.max(0, parseInt(row.querySelector('.adm-cp-max')?.value || 0, 10) || 0),
        validUntil: String(row.querySelector('.adm-cp-exp')?.value || '').trim().slice(0, 10),
        active: Boolean(row.querySelector('.adm-cp-active')?.checked)
      };
    });
  }

window.onAdminCyclePresetSelectChange = function (selectEl) {
    if (!selectEl) return;
    const row = selectEl.closest('[data-mp-opt-idx], [data-bp-idx]');
    if (!row) return;
    const cycle = String(selectEl.value || '').trim();
    const presetDays = { 'Monthly': 30, 'Quarterly': 90, 'Half-Yearly': 180, 'Annual': 365 };
    const daysInput = row.querySelector('.adm-mp-opt-days, .adm-bp-days');
    const nameInput = row.querySelector('.adm-mp-opt-label, .adm-bp-name');
    const hintEl = row.nextElementSibling && row.nextElementSibling.classList.contains('adm-bp-validity-hint')
      ? row.nextElementSibling
      : null;

    if (cycle === 'Till Batch Validity' && row.hasAttribute('data-bp-idx')) {
      const bIdxAttr = row.getAttribute('data-bp-batch-idx');
      const bName = (bIdxAttr !== null ? _adminRenderedBatchKeys[Number(bIdxAttr)] : '') || row.getAttribute('data-bp-batch') || '';
      const info = computeBatchValidityPlanInfo(bName);
      if (daysInput && info.validityDate) {
        daysInput.value = String(info.days);
      }
      if (nameInput && (!nameInput.value.trim() || /^(Monthly|Quarterly|Half-Yearly|Annual|Till Batch Validity|Standard|Option \d+|Plan \d+)(\s+Plan)?$/i.test(nameInput.value.trim()))) {
        nameInput.value = 'Till Batch Validity';
      }
      if (hintEl) {
        hintEl.style.display = 'flex';
        hintEl.innerHTML = info.validityDate
          ? `<i class="fa-regular fa-calendar-check" style="color:#059669;"></i> Auto-detected <strong>${escapeHtml(bName)}</strong> validity: <strong class="mono-num" style="color:#059669;">${escapeHtml(info.validityDate)}</strong> (${info.days} days remaining)`
          : `<i class="fa-solid fa-triangle-exclamation" style="color:#d97706;"></i> No Batch Validity date set for <strong>${escapeHtml(bName)}</strong> yet — set it in <strong>Users &amp; Roles → Edit Batch</strong> or enter Days manually.`;
      }
      if (typeof showToast === 'function') {
        showToast(info.validityDate
          ? `📅 Auto-detected "${bName}" batch validity: ${info.validityDate} (${info.days} days left).`
          : `⚠️ No Batch Validity date set for "${bName}" yet — enter Days manually or edit batch validity first.`);
      }
      return;
    }

    if (hintEl) {
      hintEl.style.display = 'none';
      hintEl.innerHTML = '';
    }
    if (presetDays[cycle] && daysInput) {
      daysInput.value = String(presetDays[cycle]);
    }
    if (nameInput && (!nameInput.value.trim() || /^(Monthly|Quarterly|Half-Yearly|Annual|Till Batch Validity|Standard|Option \d+|Plan \d+)(\s+Plan)?$/i.test(nameInput.value.trim()))) {
      nameInput.value = cycle === 'Custom' ? nameInput.value : (row.hasAttribute('data-bp-idx') ? `${cycle} Plan` : cycle);
    }
  };

window.addAdminMemberPlanRow = function () {
    readAdminFeeBuilderInputsIntoState();
    _adminFeeBuilderState = _adminFeeBuilderState || { memberPlans: [], batchPlans: {}, coupons: [] };
    const newIdx = _adminFeeBuilderState.memberPlans.length;
    const ts = Date.now();
    _adminFeeBuilderState.memberPlans.push({
      id: 'MP-' + ts,
      name: 'Member Plan ' + (newIdx + 1),
      amount: 0,
      validityDays: 30,
      billingOptions: [
        { id: `MO-${ts}-M`, cycle: 'Monthly', label: 'Monthly', amount: 0, validityDays: 30, note: '30-day access', allowInstallments: false, installmentCount: 2, firstInstallmentPercent: 50 },
        { id: `MO-${ts}-Q`, cycle: 'Quarterly', label: 'Quarterly', amount: 0, validityDays: 90, note: '3-month access', allowInstallments: false, installmentCount: 2, firstInstallmentPercent: 50 },
        { id: `MO-${ts}-A`, cycle: 'Annual', label: 'Annual', amount: 0, validityDays: 365, note: 'Full-year best value', allowInstallments: true, installmentCount: 2, firstInstallmentPercent: 50 }
      ],
      accessScope: 'ALL_PAST_CURRENT_UPCOMING',
      includedBatches: '',
      includedBatchesList: [],
      includeUpcoming: true,
      description: ''
    });
    _adminEditingFocusKey = `member:${newIdx}`;
    renderAdminFeeBuildersOnly();
    setTimeout(() => window.focusEditAdminFeePlan('member', newIdx), 40);
  };

window.addAdminMemberBillingOption = function (mpIdx) {
    readAdminFeeBuilderInputsIntoState();
    const mp = _adminFeeBuilderState && _adminFeeBuilderState.memberPlans && _adminFeeBuilderState.memberPlans[mpIdx];
    if (!mp) return;
    if (!Array.isArray(mp.billingOptions)) mp.billingOptions = [];
    mp.billingOptions.push({
      id: 'MO-' + Date.now(),
      cycle: 'Custom',
      label: 'Custom Cycle ' + (mp.billingOptions.length + 1),
      amount: 0,
      validityDays: 60,
      note: '',
      allowInstallments: false,
      installmentCount: 2,
      firstInstallmentPercent: 50
    });
    _adminEditingFocusKey = `member:${mpIdx}`;
    renderAdminFeeBuildersOnly();
  };

window.addAdminMemberStandardCycles = function (mpIdx) {
    readAdminFeeBuilderInputsIntoState();
    const mp = _adminFeeBuilderState && _adminFeeBuilderState.memberPlans && _adminFeeBuilderState.memberPlans[mpIdx];
    if (!mp) return;
    if (!Array.isArray(mp.billingOptions)) mp.billingOptions = [];
    const existingCycles = new Set(mp.billingOptions.map((o) => String(o.cycle || o.label || '').toLowerCase()));
    const ts = Date.now();
    const presets = [
      { id: `MO-${ts}-M`, cycle: 'Monthly', label: 'Monthly', amount: 0, validityDays: 30, note: '30-day rolling membership', allowInstallments: false, installmentCount: 2, firstInstallmentPercent: 50 },
      { id: `MO-${ts}-Q`, cycle: 'Quarterly', label: 'Quarterly', amount: 0, validityDays: 90, note: '3-month membership', allowInstallments: false, installmentCount: 2, firstInstallmentPercent: 50 },
      { id: `MO-${ts}-A`, cycle: 'Annual', label: 'Annual', amount: 0, validityDays: 365, note: 'Full-year membership (best value)', allowInstallments: true, installmentCount: 2, firstInstallmentPercent: 50 }
    ];
    let added = 0;
    presets.forEach((p) => {
      if (!existingCycles.has(p.cycle.toLowerCase())) {
        mp.billingOptions.push(p);
        added++;
      }
    });
    _adminEditingFocusKey = `member:${mpIdx}`;
    renderAdminFeeBuildersOnly();
    safeNotify(added > 0 ? `Attached ${added} Monthly/Quarterly/Annual billing option(s) to "${mp.name}" — enter ₹ fees & Save!` : `Monthly, Quarterly & Annual options are already attached to "${mp.name}".`);
  };

window.removeAdminMemberBillingOption = function (mpIdx, optIdx) {
    readAdminFeeBuilderInputsIntoState();
    const mp = _adminFeeBuilderState && _adminFeeBuilderState.memberPlans && _adminFeeBuilderState.memberPlans[mpIdx];
    if (!mp || !Array.isArray(mp.billingOptions)) return;
    if (mp.billingOptions.length <= 1) {
      safeNotify('Each Main Member Plan needs at least 1 billing cycle option.');
      return;
    }
    mp.billingOptions.splice(optIdx, 1);
    mp.amount = mp.billingOptions[0].amount;
    mp.validityDays = mp.billingOptions[0].validityDays;
    renderAdminFeeBuildersOnly();
  };

window.toggleAdminMemberAllBatches = function (mpIdx, selectAll) {
    readAdminFeeBuilderInputsIntoState();
    const mp = _adminFeeBuilderState && _adminFeeBuilderState.memberPlans && _adminFeeBuilderState.memberPlans[mpIdx];
    if (!mp) return;
    const allBatches = getAllAvailableFeeBatches(_adminFeeBuilderState.batchPlans);
    mp.includedBatchesList = selectAll ? allBatches.slice() : [];
    mp.includedBatches = mp.includedBatchesList.join(', ');
    if (selectAll && mp.accessScope !== 'CUSTOM_SELECTED' && mp.accessScope !== 'CURRENT_AND_UPCOMING') {
      mp.accessScope = 'CUSTOM_SELECTED';
    }
    renderAdminFeeBuildersOnly();
  };

window.onAdminMemberPlanScopeChange = function (mpIdx, newScope) {
    readAdminFeeBuilderInputsIntoState();
    const mp = _adminFeeBuilderState && _adminFeeBuilderState.memberPlans && _adminFeeBuilderState.memberPlans[mpIdx];
    if (!mp) return;
    mp.accessScope = String(newScope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase();
    if (mp.accessScope === 'ALL_PAST_CURRENT_UPCOMING' || mp.accessScope === 'CURRENT_AND_UPCOMING') {
      mp.includeUpcoming = true;
    } else if (mp.accessScope === 'ALL_EXISTING_ONLY') {
      mp.includeUpcoming = false;
    }
    renderAdminFeeBuildersOnly();
  };

window.removeAdminMemberPlanRow = async function (idx) {
    readAdminFeeBuilderInputsIntoState();
    const mp = _adminFeeBuilderState && Array.isArray(_adminFeeBuilderState.memberPlans) ? _adminFeeBuilderState.memberPlans[idx] : null;
    if (!mp) return;
    const ok = await confirmFeePlanDelete('Delete Member Plan?', `Delete "${mp.name || 'this Member Plan'}" and all its attached billing cycles? Click Save to confirm.`);
    if (!ok) return;
    _adminFeeBuilderState.memberPlans.splice(idx, 1);
    renderAdminFeeBuildersOnly();
  };

window.addAdminBatchPlanRow = function (batchName) {
    readAdminFeeBuilderInputsIntoState();
    _adminFeeBuilderState = _adminFeeBuilderState || { memberPlans: [], batchPlans: {}, coupons: [] };
    if (!Array.isArray(_adminFeeBuilderState.batchPlans[batchName])) {
      _adminFeeBuilderState.batchPlans[batchName] = [];
    }
    const inheritedMods = (_adminFeeBuilderState.batchAllowedModules && Array.isArray(_adminFeeBuilderState.batchAllowedModules[batchName]))
      ? _adminFeeBuilderState.batchAllowedModules[batchName]
      : ((_adminFeeBuilderState.batchPlans[batchName][0] && Array.isArray(_adminFeeBuilderState.batchPlans[batchName][0].allowedModules))
          ? _adminFeeBuilderState.batchPlans[batchName][0].allowedModules
          : []);
    const inheritedBooks = (_adminFeeBuilderState.batchIncludedBooks && Array.isArray(_adminFeeBuilderState.batchIncludedBooks[batchName]))
      ? _adminFeeBuilderState.batchIncludedBooks[batchName]
      : ((_adminFeeBuilderState.batchPlans[batchName][0] && Array.isArray(_adminFeeBuilderState.batchPlans[batchName][0].includedBooks))
          ? _adminFeeBuilderState.batchPlans[batchName][0].includedBooks
          : []);
    _adminFeeBuilderState.batchPlans[batchName].push({
      id: 'BP-' + Date.now(),
      cycle: 'Custom',
      name: 'Plan ' + (_adminFeeBuilderState.batchPlans[batchName].length + 1),
      amount: 0,
      validityDays: 90,
      note: '',
      allowInstallments: false,
      installmentCount: 2,
      firstInstallmentPercent: 50,
      allowedModules: inheritedMods.slice(),
      includedBooks: inheritedBooks.map((b) => ({ ...b }))
    });
    _adminEditingFocusKey = `batch:${batchName}`;
    renderAdminFeeBuildersOnly();
  };

window.addAdminBatchPlanRowByIdx = function (bIdx) {
    const bName = _adminRenderedBatchKeys[bIdx];
    if (bName) window.addAdminBatchPlanRow(bName);
  };

window.addAdminBatchStandardTierPresets = function (batchName) {
    readAdminFeeBuilderInputsIntoState();
    _adminFeeBuilderState = _adminFeeBuilderState || { memberPlans: [], batchPlans: {}, coupons: [] };
    if (!Array.isArray(_adminFeeBuilderState.batchPlans[batchName])) {
      _adminFeeBuilderState.batchPlans[batchName] = [];
    }
    const inheritedMods = (_adminFeeBuilderState.batchAllowedModules && Array.isArray(_adminFeeBuilderState.batchAllowedModules[batchName]))
      ? _adminFeeBuilderState.batchAllowedModules[batchName]
      : ((_adminFeeBuilderState.batchPlans[batchName][0] && Array.isArray(_adminFeeBuilderState.batchPlans[batchName][0].allowedModules))
          ? _adminFeeBuilderState.batchPlans[batchName][0].allowedModules
          : []);
    const inheritedBooks = (_adminFeeBuilderState.batchIncludedBooks && Array.isArray(_adminFeeBuilderState.batchIncludedBooks[batchName]))
      ? _adminFeeBuilderState.batchIncludedBooks[batchName]
      : ((_adminFeeBuilderState.batchPlans[batchName][0] && Array.isArray(_adminFeeBuilderState.batchPlans[batchName][0].includedBooks))
          ? _adminFeeBuilderState.batchPlans[batchName][0].includedBooks
          : []);
    const existingCycles = new Set(_adminFeeBuilderState.batchPlans[batchName].map(p => String(p.cycle || p.name || '').toLowerCase()));
    const ts = Date.now();
    const presets = [
      { id: 'BP-' + ts + '-M', cycle: 'Monthly', name: 'Monthly Plan', amount: 0, validityDays: 30, note: '30-day rolling batch access', allowInstallments: false, installmentCount: 2, firstInstallmentPercent: 50, allowedModules: inheritedMods.slice(), includedBooks: inheritedBooks.map((b) => ({ ...b })) },
      { id: 'BP-' + ts + '-Q', cycle: 'Quarterly', name: 'Quarterly Plan', amount: 0, validityDays: 90, note: '3-month batch access with priority review', allowInstallments: true, installmentCount: 2, firstInstallmentPercent: 50, allowedModules: inheritedMods.slice(), includedBooks: inheritedBooks.map((b) => ({ ...b })) },
      { id: 'BP-' + ts + '-A', cycle: 'Annual', name: 'Annual Plan', amount: 0, validityDays: 365, note: 'Full-year batch access (best value)', allowInstallments: true, installmentCount: 2, firstInstallmentPercent: 50, allowedModules: inheritedMods.slice(), includedBooks: inheritedBooks.map((b) => ({ ...b })) }
    ];
    let added = 0;
    presets.forEach((p) => {
      if (!existingCycles.has(p.cycle.toLowerCase()) && !existingCycles.has(p.name.toLowerCase())) {
        _adminFeeBuilderState.batchPlans[batchName].push(p);
        added++;
      }
    });
    _adminEditingFocusKey = `batch:${batchName}`;
    renderAdminFeeBuildersOnly();
    safeNotify(added > 0 ? `Attached ${added} Monthly/Quarterly/Annual cycle(s) to "${batchName}" — enter ₹ fees & Save!` : `Monthly, Quarterly & Annual plans already exist for "${batchName}".`);
  };

window.addAdminBatchStandardTierPresetsByIdx = function (bIdx) {
    const bName = _adminRenderedBatchKeys[bIdx];
    if (bName) window.addAdminBatchStandardTierPresets(bName);
  };

window.removeAdminBatchPlanRow = function (batchName, idx) {
    readAdminFeeBuilderInputsIntoState();
    if (_adminFeeBuilderState && Array.isArray(_adminFeeBuilderState.batchPlans[batchName])) {
      _adminFeeBuilderState.batchPlans[batchName].splice(idx, 1);
    }
    renderAdminFeeBuildersOnly();
  };

window.removeAdminBatchPlanRowByIdx = function (bIdx, pIdx) {
    const bName = _adminRenderedBatchKeys[bIdx];
    if (bName) window.removeAdminBatchPlanRow(bName, pIdx);
  };

window.addNewBatchToFeeBuilder = function () {
    const inp = document.getElementById('adm-fee-custom-batch-name-input');
    const bName = String(inp ? inp.value : '').trim();
    if (!bName || bName.toLowerCase() === 'rp-trail') {
      safeNotify('Enter a valid Batch name (RP-Trial is always permanent Free ₹0).');
      return;
    }
    readAdminFeeBuilderInputsIntoState();
    const existingList = typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : [];
    if (!existingList.some((b) => String(b).toLowerCase() === bName.toLowerCase()) && typeof saveInstituteBatchesList === 'function') {
      saveInstituteBatchesList([...existingList, bName], true);
    }
    _adminFeeBuilderState = _adminFeeBuilderState || { memberPlans: [], batchPlans: {}, coupons: [] };
    if (!Array.isArray(_adminFeeBuilderState.batchPlans[bName]) || _adminFeeBuilderState.batchPlans[bName].length === 0) {
      const ts = Date.now();
      _adminFeeBuilderState.batchPlans[bName] = [
        { id: 'BP-' + ts + '-M', cycle: 'Monthly', name: 'Monthly Plan', amount: 0, validityDays: 30, note: '30-day batch access', allowInstallments: false, installmentCount: 2, firstInstallmentPercent: 50 },
        { id: 'BP-' + ts + '-Q', cycle: 'Quarterly', name: 'Quarterly Plan', amount: 0, validityDays: 90, note: '3-month batch access', allowInstallments: true, installmentCount: 2, firstInstallmentPercent: 50 },
        { id: 'BP-' + ts + '-A', cycle: 'Annual', name: 'Annual Plan', amount: 0, validityDays: 365, note: 'Full-year batch access', allowInstallments: true, installmentCount: 2, firstInstallmentPercent: 50 }
      ];
    }
    if (inp) inp.value = '';
    _adminEditingFocusKey = `batch:${bName}`;
    renderAdminFeeBuildersOnly();
    setTimeout(() => window.focusEditAdminFeePlan('batch', bName), 40);
  };

window.addAdminCouponRow = function () {
    readAdminFeeBuilderInputsIntoState();
    _adminFeeBuilderState = _adminFeeBuilderState || { memberPlans: [], batchPlans: {}, coupons: [] };
    if (!Array.isArray(_adminFeeBuilderState.coupons)) _adminFeeBuilderState.coupons = [];
    const newIdx = _adminFeeBuilderState.coupons.length;
    _adminFeeBuilderState.coupons.push({
      code: '',
      discountType: 'FLAT',
      value: 0,
      appliesTo: 'ALL',
      targetBatches: [],
      minAmount: 0,
      maxUses: 0,
      usedCount: 0,
      validUntil: '',
      active: true,
      note: ''
    });
    _adminEditingFocusKey = `coupon:${newIdx}`;
    renderAdminFeeBuildersOnly();
    setTimeout(() => {
      const inp = document.querySelector(`#adm-coupons-list [data-cp-idx="${newIdx}"] .adm-cp-code`);
      if (inp) inp.focus();
    }, 40);
  };

window.removeAdminCouponRow = function (idx) {
    readAdminFeeBuilderInputsIntoState();
    if (_adminFeeBuilderState && Array.isArray(_adminFeeBuilderState.coupons)) {
      _adminFeeBuilderState.coupons.splice(idx, 1);
    }
    if (_adminEditingFocusKey === `coupon:${idx}`) {
      _adminEditingFocusKey = '';
    }
    renderAdminFeeBuildersOnly();
  };

window.focusEditAdminCoupon = function (idx) {
    if (typeof window.switchAdminFeeSectionTab === 'function') {
      window.switchAdminFeeSectionTab('upi', true);
    }
    readAdminFeeBuilderInputsIntoState();
    try {
      _adminFeeBuilderPreEditSnapshot = _adminFeeBuilderState ? JSON.stringify(_adminFeeBuilderState) : null;
    } catch (_) {
      _adminFeeBuilderPreEditSnapshot = null;
    }
    _adminEditingFocusKey = `coupon:${idx}`;
    renderAdminFeeBuildersOnly();
    setTimeout(() => {
      const card = document.querySelector(`#adm-coupons-list [data-cp-idx="${idx}"]`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const inp = card.querySelector('.adm-cp-code');
        if (inp) inp.focus();
      }
    }, 40);
  };

window.closeAdminFeeEditorFocus = function () {
    readAdminFeeBuilderInputsIntoState();
    _adminEditingFocusKey = '';
    _adminFeeBuilderPreEditSnapshot = null;
    renderAdminFeeBuildersOnly();
  };

window.cancelAdminFeeEditorFocus = function () {
    if (_adminFeeBuilderPreEditSnapshot) {
      try {
        _adminFeeBuilderState = JSON.parse(_adminFeeBuilderPreEditSnapshot);
      } catch (_) {}
    }
    _adminFeeBuilderPreEditSnapshot = null;
    _adminEditingFocusKey = '';
    renderAdminFeeBuildersOnly();
    if (typeof showToast === 'function') {
      showToast('Edit cancelled — unsaved changes discarded.');
    }
  };

window.toggleAdminUpiConfigEdit = function (openState) {
    _adminUpiConfigEditing = Boolean(openState);
    const cfg = getResolvedFeeConfig();
    const mount = document.getElementById('adm-upi-config-mount');
    if (mount) {
      mount.innerHTML = renderAdminUpiConfigInnerHtml(cfg);
    }
  };

window.filterAdminPublishedPlansDir = function (category) {
    _adminPublishedPlansFilter = (category === 'member' || category === 'batch') ? category : 'all';
    renderAdminPublishedPlansDirectory();
  };

window.focusEditAdminFeePlan = function (type, keyOrIdx) {
    if (typeof window.switchAdminFeeSectionTab === 'function') {
      window.switchAdminFeeSectionTab('plans', true);
    }
    readAdminFeeBuilderInputsIntoState();
    try {
      _adminFeeBuilderPreEditSnapshot = _adminFeeBuilderState ? JSON.stringify(_adminFeeBuilderState) : null;
    } catch (_) {
      _adminFeeBuilderPreEditSnapshot = null;
    }
    _adminEditingFocusKey = `${type}:${keyOrIdx}`;
    renderAdminFeeBuildersOnly();
    let targetEl = null;
    if (type === 'member') {
      targetEl = document.querySelector(`#adm-member-plans-list [data-mp-idx="${keyOrIdx}"]`);
    } else {
      const bIdx = _adminRenderedBatchKeys.findIndex((b) => b === String(keyOrIdx));
      if (bIdx >= 0) {
        targetEl = document.querySelector(`#adm-batch-plans-builder [data-batch-card-idx="${bIdx}"]`);
      }
    }
    if (targetEl) {
      targetEl.classList.add('is-editing-focus');
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const firstInput = targetEl.querySelector('input[type="text"], input[type="number"]');
      if (firstInput) setTimeout(() => firstInput.focus(), 140);
    }
  };

window.deleteAdminPublishedPlan = async function (type, keyOrIdx) {
    return rpWithActionLock(`fee_plan_del_${type}_${keyOrIdx}`, null, async () => {
    readAdminFeeBuilderInputsIntoState();
    if (!_adminFeeBuilderState) return;
    if (type === 'member') {
      const idx = Number(keyOrIdx);
      const mp = (_adminFeeBuilderState.memberPlans || [])[idx];
      if (!mp) return;
      const ok = await confirmFeePlanDelete('Delete Uploaded Member Plan?', `Permanently delete "${mp.name}" and its attached billing cycles?`);
      if (!ok) return;
      _adminFeeBuilderState.memberPlans.splice(idx, 1);
    } else {
      const bName = String(keyOrIdx || '');
      if (!bName || !_adminFeeBuilderState.batchPlans[bName]) return;
      const ok = await confirmFeePlanDelete('Delete Uploaded Batch Plans?', `Permanently delete all uploaded pricing cycles for batch "${bName}"?`);
      if (!ok) return;
      delete _adminFeeBuilderState.batchPlans[bName];
    }
    renderAdminFeeBuildersOnly();
    await window.saveAdminFeeConfiguration();
    });
  };

export function renderAdminPublishedPlansDirectory() {
    const dirMount = document.getElementById('adm-published-plans-directory-mount');
    if (!dirMount || !_adminFeeBuilderState) return;

    const availableBatches = getAllAvailableFeeBatches(_adminFeeBuilderState.batchPlans);
    const rows = [];

    (_adminFeeBuilderState.memberPlans || []).forEach((mp, idx) => {
      if (!mp || !mp.name) return;
      const opts = normalizeMemberBillingOptionsClient(mp, idx);
      const batchInfo = resolvePlanIncludedBatches(mp, availableBatches);
      rows.push({
        type: 'member',
        keyOrIdx: idx,
        title: mp.name,
        subtitle: mp.description || batchInfo.scopeLabel,
        cycles: opts.map((o) => ({
          label: o.label || o.cycle,
          amount: o.amount,
          days: o.validityDays,
          installments: Boolean(o.allowInstallments && o.amount > 0)
        })),
        includedBatchesText: batchInfo.displayText,
        includedBooksText: (mp.includedBooks && mp.includedBooks.length > 0)
          ? mp.includedBooks.map((b) => `${b.title} (${b.formatType === 'both' ? 'Virtual + Physical' : (b.formatType === 'physical' ? 'Physical' : 'Virtual')})`).join(', ')
          : '',
        scopeLabel: `${batchInfo.scopeLabel} · ${formatSpecialCoursesSummaryText(mp.allowedModules)}`
      });
    });

    Object.keys(_adminFeeBuilderState.batchPlans || {}).forEach((bName) => {
      const plans = _adminFeeBuilderState.batchPlans[bName];
      if (!Array.isArray(plans) || plans.length === 0) return;
      const bpMods = Array.isArray(plans[0]?.allowedModules) ? plans[0].allowedModules : [];
      const bpBooks = normalizePlanIncludedBooks(plans[0]?.includedBooks);
      const admState = getBatchAdmissionStateClient(bName);
      const isClosed = admState.isClosed;
      const closeStatusTxt = isClosed
        ? (admState.reason === 'date' && admState.admissionCloseDate ? `Closed after ${admState.admissionCloseDate}` : 'Enrollment Closed')
        : (admState.admissionCloseDate ? `Adm Closes ${admState.admissionCloseDate}` : '');
      rows.push({
        type: 'batch',
        keyOrIdx: bName,
        title: bName,
        subtitle: closeStatusTxt ? `Individual Batch Plan · ${closeStatusTxt}` : 'Individual Batch Main Plan',
        cycles: plans.map((pl) => {
          const effPl = resolveEffectiveBatchPlanValidity(bName, pl);
          return {
            label: pl.name || pl.cycle || 'Standard',
            amount: Math.max(0, Number(pl.amount || 0)),
            days: effPl.days,
            validTill: effPl.validityDate,
            installments: Boolean(pl.allowInstallments && Number(pl.amount || 0) > 0)
          };
        }),
        includedBatchesText: `${bName} (+ RP-Trial Permanent Free)`,
        includedBooksText: bpBooks.length > 0
          ? bpBooks.map((b) => `${b.title} (${b.formatType === 'both' ? 'Virtual + Physical' : (b.formatType === 'physical' ? 'Physical' : 'Virtual')})`).join(', ')
          : '',
        scopeLabel: `${closeStatusTxt ? `${closeStatusTxt} · ` : ''}${formatSpecialCoursesSummaryText(bpMods)}`
      });
    });

    const memberCount = rows.filter((r) => r.type === 'member').length;
    const batchCount = rows.filter((r) => r.type === 'batch').length;
    const filtered = rows.filter((r) => _adminPublishedPlansFilter === 'all' || r.type === _adminPublishedPlansFilter);

    const kpiPlanCountEl = document.getElementById('adm-kpi-published-plans-count');
    if (kpiPlanCountEl) kpiPlanCountEl.textContent = String(rows.length);

    dirMount.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
        <div>
          <h4 style="margin:0; font-size:15px; color:var(--secondary);"><i class="fa-solid fa-table-list" style="color:var(--primary);"></i> Uploaded / Published Plans Directory (${rows.length})</h4>
          <p style="margin:3px 0 0 0; font-size:12px; color:var(--text-muted);">View every saved Member Main Plan &amp; Batch Plan, attached Monthly / Quarterly / Annual cycles, included batches, and click <strong>Edit</strong> or <strong>Delete</strong> directly.</p>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <button type="button" class="btn btn-sm ${_adminPublishedPlansFilter === 'all' ? 'btn-primary' : 'btn-secondary'}" onclick="window.filterAdminPublishedPlansDir('all')">All (${rows.length})</button>
          <button type="button" class="btn btn-sm ${_adminPublishedPlansFilter === 'member' ? 'btn-primary' : 'btn-secondary'}" onclick="window.filterAdminPublishedPlansDir('member')">Member (${memberCount})</button>
          <button type="button" class="btn btn-sm ${_adminPublishedPlansFilter === 'batch' ? 'btn-primary' : 'btn-secondary'}" onclick="window.filterAdminPublishedPlansDir('batch')">Batches (${batchCount})</button>
        </div>
      </div>
      ${filtered.length > 0 ? `
        <div class="table-responsive">
          <table class="rp-fee-dir-table">
            <thead>
              <tr>
                <th>Main Plan</th>
                <th>Type</th>
                <th>Attached Billing Cycles (Monthly / Quarterly / Annual)</th>
                <th>Included Batches</th>
                <th style="text-align:right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map((r) => {
                const safeKey = r.type === 'member'
                  ? String(r.keyOrIdx)
                  : `'${escapeHtml(String(r.keyOrIdx).replace(/\\/g, '\\\\').replace(/'/g, "\\'"))}'`;
                return `
                  <tr>
                    <td>
                      <div style="font-weight:800; color:var(--secondary); font-size:13px;">${escapeHtml(r.title)}</div>
                      <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">${escapeHtml(r.subtitle)}</div>
                    </td>
                    <td style="white-space:nowrap;">
                      <span style="font-weight:800; font-size:11.5px; color:${r.type === 'member' ? '#7c3aed' : 'var(--primary)'};">
                        <i class="fa-solid ${r.type === 'member' ? 'fa-crown' : 'fa-graduation-cap'}"></i> ${r.type === 'member' ? 'Member Plan' : 'Batch Plan'}
                      </span>
                    </td>
                    <td style="min-width:min(100%, 210px);">
                      <div class="rp-fee-cycle-summary-list">
                        ${r.cycles.map((c) => `
                          <div class="rp-fee-cycle-summary-row">
                            <span style="font-weight:700; color:var(--secondary);">${escapeHtml(c.label)}${c.installments ? ' <span style="font-size:10px; color:#0369a1;">(2-Split)</span>' : ''}</span>
                            <span class="mono-num" style="font-weight:800; color:${Number(c.amount || 0) > 0 ? 'var(--secondary)' : '#047857'};">${Number(c.amount || 0) > 0 ? '₹' + Number(c.amount || 0).toLocaleString('en-IN') : '₹0 Free'} · ${c.validTill ? `till ${escapeHtml(c.validTill)} (${c.days}d)` : `${c.days}d`}</span>
                          </div>
                        `).join('')}
                      </div>
                    </td>
                    <td style="max-width:280px;">
                      <div style="font-size:11px; font-weight:700; color:var(--text-muted);">${escapeHtml(r.scopeLabel)}</div>
                      <div style="font-size:12px; font-weight:700; color:var(--secondary); margin-top:2px; line-height:1.4;">${escapeHtml(r.includedBatchesText)}</div>
                      ${r.includedBooksText ? `<div style="font-size:11px; font-weight:700; color:#0f766e; margin-top:3px;"><i class="fa-solid fa-book-open"></i> Books: ${escapeHtml(r.includedBooksText)}</div>` : ''}
                    </td>
                    <td style="text-align:right; white-space:nowrap;">
                      <div style="display:inline-flex; gap:6px;">
                        <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 10px; min-height:28px;" onclick="window.focusEditAdminFeePlan('${r.type}', ${safeKey})"><i class="fa-solid fa-pen-to-square"></i> Edit</button>
                        <button type="button" class="btn btn-danger btn-sm" style="padding:4px 9px; min-height:28px;" onclick="window.deleteAdminPublishedPlan('${r.type}', ${safeKey})" title="Delete & Save"><i class="fa-solid fa-trash"></i></button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : `
        <div style="padding:18px; border-radius:8px; border:1px dashed var(--border); text-align:center; font-size:12.5px; color:var(--text-muted);">
          No uploaded plans found in this view yet. Add a <strong>Member Main Plan</strong> or <strong>Batch Pricing Plan</strong> below and click <strong>Save Plans &amp; Coupons</strong>.
        </div>
      `}
    `;
  }

export function renderAdminFeeBuildersOnly() {
    const mpMount = document.getElementById('adm-member-plans-list');
    const bpMount = document.getElementById('adm-batch-plans-builder');
    const cpMount = document.getElementById('adm-coupons-list');
    if (!_adminFeeBuilderState) return;

    const allAvailableBatches = getAllAvailableFeeBatches(_adminFeeBuilderState.batchPlans);
    _adminRenderedBatchKeys = allAvailableBatches.slice();

    renderAdminPublishedPlansDirectory();

    const cycleOptionsHtml = (selectedCycle, allowBatchValidity = false) => {
      const c = String(selectedCycle || 'Custom');
      const opts = allowBatchValidity
        ? ['Monthly', 'Quarterly', 'Half-Yearly', 'Annual', 'Till Batch Validity', 'Custom']
        : ['Monthly', 'Quarterly', 'Half-Yearly', 'Annual', 'Custom'];
      return opts
        .map((opt) => `<option value="${escapeHtml(opt)}" ${c.toLowerCase() === opt.toLowerCase() ? 'selected' : ''}>${escapeHtml(opt)}</option>`)
        .join('');
    };

    if (mpMount) {
      const mPlans = _adminFeeBuilderState.memberPlans || [];
      const activeMpPair = mPlans
        .map((mp, idx) => ({ mp, idx }))
        .find(({ idx }) => _adminEditingFocusKey === `member:${idx}`);
      mpMount.innerHTML = activeMpPair ? [activeMpPair].map(({ mp, idx }) => {
        const opts = normalizeMemberBillingOptionsClient(mp, idx);
        const selectedBatchesArr = normalizeIncludedBatchesArray(mp.includedBatchesList || mp.includedBatches);
        const selectedSet = new Set(selectedBatchesArr.map((b) => b.toLowerCase()));
        const extraBatchesOnly = selectedBatchesArr.filter((b) => !allAvailableBatches.some((ab) => ab.toLowerCase() === b.toLowerCase()));
        const batchPreview = resolvePlanIncludedBatches(mp, allAvailableBatches);
        const showCheckboxes = mp.accessScope === 'CUSTOM_SELECTED' || mp.accessScope === 'CURRENT_AND_UPCOMING';

        return `
          <div data-mp-idx="${idx}" class="rp-fee-plan-editor-box is-editing-focus">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding-bottom:8px; border-bottom:1px solid var(--border);">
              <div style="font-size:13.5px; font-weight:800; color:#7c3aed;">
                <i class="fa-solid fa-crown"></i> Editing Member Plan #${idx + 1}: <span style="color:var(--secondary);">${escapeHtml(mp.name || 'Untitled Plan')}</span>
              </div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; min-height:28px;" onclick="window.addAdminMemberStandardCycles(${idx})"><i class="fa-solid fa-wand-magic-sparkles"></i> + Monthly / Quarterly / Annual</button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; min-height:28px;" onclick="window.addAdminMemberBillingOption(${idx})"><i class="fa-solid fa-plus"></i> Add Cycle</button>
                <button type="button" class="btn btn-primary btn-sm" style="padding:4px 9px; font-size:11px; min-height:28px;" onclick="window.closeAdminFeeEditorFocus()"><i class="fa-solid fa-check"></i> Done Editing</button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; min-height:28px;" onclick="window.cancelAdminFeeEditorFocus()"><i class="fa-solid fa-xmark"></i> Cancel Edit</button>
                <button type="button" class="btn btn-danger btn-sm" style="padding:4px 8px; min-height:28px;" onclick="window.removeAdminMemberPlanRow(${idx})" title="Remove Member Plan"><i class="fa-solid fa-trash"></i></button>
              </div>
            </div>

            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:10px; align-items:end;">
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Main Plan Name</label>
                <input type="text" class="form-control adm-mp-name" value="${escapeHtml(mp.name)}" placeholder="e.g. Gold All-Access Pass" style="min-height:34px; margin:0;">
              </div>
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Batch Access Scope</label>
                <select class="form-control adm-mp-scope" onchange="window.onAdminMemberPlanScopeChange(${idx}, this.value)" style="min-height:34px; margin:0; font-size:12px;">
                  <option value="ALL_PAST_CURRENT_UPCOMING" ${mp.accessScope === 'ALL_PAST_CURRENT_UPCOMING' ? 'selected' : ''}>All Batches (Past + Current + Upcoming)</option>
                  <option value="ALL_EXISTING_ONLY" ${mp.accessScope === 'ALL_EXISTING_ONLY' ? 'selected' : ''}>All Existing Batches Only (No Future)</option>
                  <option value="CURRENT_AND_UPCOMING" ${mp.accessScope === 'CURRENT_AND_UPCOMING' ? 'selected' : ''}>Current / Selected &amp; All Upcoming Batches</option>
                  <option value="CUSTOM_SELECTED" ${mp.accessScope === 'CUSTOM_SELECTED' ? 'selected' : ''}>Specific Selected Batches</option>
                </select>
              </div>
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Plan Description</label>
                <input type="text" class="form-control adm-mp-desc" value="${escapeHtml(mp.description || '')}" placeholder="Shown to students on Buy Plans page" style="min-height:34px; margin:0;">
              </div>
              <div style="display:flex; align-items:center; min-height:34px;">
                <label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; cursor:pointer; margin:0;">
                  <input type="checkbox" class="adm-mp-upcoming" ${mp.includeUpcoming ? 'checked' : ''}> Auto-Unlock Future Upcoming Batches
                </label>
              </div>
            </div>

            <!-- Interactive Included Batches Selector -->
            <div style="margin-top:10px; padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--background);">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                <div style="font-size:11.5px; font-weight:800; color:var(--secondary);">
                  <i class="fa-solid fa-layer-group" style="color:var(--primary);"></i> Which Batches Are Included in This Plan?
                </div>
                ${showCheckboxes && allAvailableBatches.length > 0 ? `
                  <div style="display:flex; gap:6px;">
                    <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px; min-height:24px;" onclick="window.toggleAdminMemberAllBatches(${idx}, true)">Select All</button>
                    <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px; min-height:24px;" onclick="window.toggleAdminMemberAllBatches(${idx}, false)">Clear</button>
                  </div>
                ` : ''}
              </div>
              <div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">
                Effective Coverage: <strong style="color:var(--secondary);">${escapeHtml(batchPreview.displayText)}</strong>
              </div>
              <div style="display:${showCheckboxes ? 'block' : 'none'}; margin-top:6px;">
                ${allAvailableBatches.length > 0 ? `
                  <div class="rp-batch-checklist-grid">
                    ${allAvailableBatches.map((bName) => {
                      const checked = selectedSet.has(bName.toLowerCase());
                      return `
                        <label class="rp-batch-check-item ${checked ? 'is-checked' : ''}">
                          <input type="checkbox" class="adm-mp-batch-cb" value="${escapeHtml(bName)}" ${checked ? 'checked' : ''} onchange="this.closest('label').classList.toggle('is-checked', this.checked)">
                          <span>${escapeHtml(bName)}</span>
                        </label>
                      `;
                    }).join('')}
                  </div>
                ` : `<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">No custom batches found yet. Create batches in Users &amp; Roles or type batch names below.</div>`}
                <input type="text" class="form-control adm-mp-batches-extra" value="${escapeHtml(extraBatchesOnly.join(', '))}" placeholder="Optional extra batch names (comma-separated)" style="min-height:30px; margin-top:8px; margin-bottom:0; font-size:11.5px;">
              </div>
            </div>

            <!-- Interactive Included Special Courses Selector (7 Core Modules) -->
            <div style="margin-top:10px; padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--background);">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                <div style="font-size:11.5px; font-weight:800; color:var(--secondary);">
                  <i class="fa-solid fa-graduation-cap" style="color:var(--primary);"></i> Included Special Courses (Select 2+ Courses or All 7)
                </div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px; min-height:24px;" onclick="this.closest('[data-mp-idx]').querySelectorAll('.adm-mp-module-cb').forEach(c=>{c.checked=true;c.closest('label')?.classList.add('is-checked');})">All 7</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px; min-height:24px;" onclick="this.closest('[data-mp-idx]').querySelectorAll('.adm-mp-module-cb').forEach(c=>{c.checked=false;c.closest('label')?.classList.remove('is-checked');})">Clear</button>
                </div>
              </div>
              <div class="rp-batch-checklist-grid">
                ${SPECIAL_COURSE_MODULES.map((mod) => {
                  const effMpMods = resolveEffectivePlanModules(mp.allowedModules);
                  const isModChecked = effMpMods.includes(mod.key);
                  return `
                    <label class="rp-batch-check-item ${isModChecked ? 'is-checked' : ''}">
                      <input type="checkbox" class="adm-mp-module-cb" value="${escapeHtml(mod.key)}" ${isModChecked ? 'checked' : ''} onchange="this.closest('label').classList.toggle('is-checked', this.checked)">
                      <span>${escapeHtml(mod.label)}</span>
                    </label>
                  `;
                }).join('')}
              </div>
            </div>

            <!-- Interactive Included Books Selector (Virtual eBook or Physical Copy) -->
            <div style="margin-top:10px; padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--background);">
              <div style="font-size:11.5px; font-weight:800; color:var(--secondary); margin-bottom:6px;">
                <i class="fa-solid fa-book-open" style="color:#0d9488;"></i> Bundled Books with This Member Plan (Optional — Virtual eBook or Physical Copy)
              </div>
              ${renderPlanIncludedBooksSelectorHtml('mp', mp.includedBooks)}
            </div>

            <!-- Attached Monthly / Quarterly / Annual Billing Cycles -->
            <div class="rp-billing-cycles-wrap">
              <div style="font-size:11.5px; font-weight:800; color:var(--secondary); margin-bottom:6px;">
                <i class="fa-solid fa-calendar-days" style="color:#7c3aed;"></i> Attached Billing Cycles (${opts.length}) — Monthly / Quarterly / Half-Yearly / Annual
              </div>
              <div class="rp-billing-cycle-grid-head">
                <span>Billing Cycle</span>
                <span>Display Label</span>
                <span>Fee (₹)</span>
                <span>Days</span>
                <span>Cycle Note</span>
                <span>2-Split</span>
                <span>1st %</span>
                <span></span>
              </div>
              ${opts.map((opt, oIdx) => `
                <div data-mp-opt-idx="${oIdx}" class="rp-billing-cycle-grid-row">
                  <select class="form-control adm-mp-opt-cycle" onchange="window.onAdminCyclePresetSelectChange(this)" style="min-height:32px; margin:0; font-size:12px;">
                    ${cycleOptionsHtml(opt.cycle)}
                  </select>
                  <input type="text" class="form-control adm-mp-opt-label" value="${escapeHtml(opt.label)}" placeholder="e.g. Monthly / Annual" style="min-height:32px; margin:0; font-size:12px;">
                  <input type="number" min="0" class="form-control mono-num adm-mp-opt-amt" value="${opt.amount}" placeholder="₹ Fee" style="min-height:32px; margin:0; font-size:12px;">
                  <input type="number" min="1" class="form-control mono-num adm-mp-opt-days" value="${opt.validityDays}" placeholder="Days" style="min-height:32px; margin:0; font-size:12px;">
                  <input type="text" class="form-control adm-mp-opt-note" value="${escapeHtml(opt.note || '')}" placeholder="Optional note" style="min-height:32px; margin:0; font-size:12px;">
                  <label style="display:inline-flex; align-items:center; gap:4px; font-size:11px; font-weight:700; white-space:nowrap; margin:0; cursor:pointer;" title="Allow 2-part split installment">
                    <input type="checkbox" class="adm-mp-opt-inst" ${opt.allowInstallments ? 'checked' : ''}> Split
                  </label>
                  <input type="number" min="20" max="80" class="form-control mono-num adm-mp-opt-inst-pct" value="${opt.firstInstallmentPercent || 50}" title="1st installment %" style="min-height:32px; margin:0; font-size:11.5px;">
                  <button type="button" class="btn btn-danger btn-sm" style="padding:4px 8px; min-height:30px;" onclick="window.removeAdminMemberBillingOption(${idx}, ${oIdx})" title="Remove Billing Cycle"><i class="fa-solid fa-xmark"></i></button>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }).join('') : `<div style="padding:12px 14px; border-radius:8px; border:1px dashed var(--border); font-size:12px; color:var(--text-muted);">
        ${mPlans.length > 0
          ? `<strong>${mPlans.length} saved Member Plan(s)</strong> are listed in the Published Plans Directory above. Click <strong>Edit</strong> on any plan above or click <strong>+ Add Member Plan</strong> to create a new plan cleanly (input boxes stay clear after saving).`
          : `No Member Main Plans added yet. Click <strong>+ Add Member Plan</strong> to create one.`}
      </div>`;
    }

    if (bpMount) {
      const addCustomBatchBar = `
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:10px; padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--background);">
          <input type="text" id="adm-fee-custom-batch-name-input" class="form-control" placeholder="Add pricing for a batch name (e.g. SSC Steno 2026)..." style="min-height:32px; margin:0; flex:1; min-width:200px; font-size:12px;">
          <button type="button" class="btn btn-secondary btn-sm" style="min-height:32px; white-space:nowrap;" onclick="window.addNewBatchToFeeBuilder()"><i class="fa-solid fa-plus"></i> Add Batch Pricing Card</button>
        </div>
      `;

      const activeBatchEntry = allAvailableBatches
        .map((bName, bIdx) => ({ bName, bIdx }))
        .find(({ bName }) => _adminEditingFocusKey === `batch:${bName}`);

      if (activeBatchEntry) {
        const { bName, bIdx } = activeBatchEntry;
        const plans = _adminFeeBuilderState.batchPlans[bName] || [];
        const currentBpMods = (_adminFeeBuilderState.batchAllowedModules && Array.isArray(_adminFeeBuilderState.batchAllowedModules[bName]))
          ? _adminFeeBuilderState.batchAllowedModules[bName]
          : (Array.isArray(plans[0]?.allowedModules) ? plans[0].allowedModules.map((x) => String(x).toLowerCase()) : []);
        const admState = getBatchAdmissionStateClient(bName);
        const isClosedBatch = admState.isClosed;
        const batchValidityInfo = computeBatchValidityPlanInfo(bName);
        bpMount.innerHTML = addCustomBatchBar + `
          <div data-batch-card-idx="${bIdx}" data-batch-card-name="${escapeHtml(bName)}" class="rp-fee-plan-editor-box is-editing-focus" style="margin-bottom:10px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
              <div>
                <strong style="font-size:13.5px; color:var(--secondary);">
                  <i class="fa-solid fa-layer-group" style="color:var(--primary);"></i> Editing Batch: ${escapeHtml(bName)}
                  <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(${plans.length} billing cycle${plans.length === 1 ? '' : 's'})</span>
                  ${batchValidityInfo.validityDate ? `<span style="margin-left:6px; font-size:10.5px; font-weight:800; color:#059669; background:rgba(16,185,129,0.12); padding:2px 7px; border-radius:6px;"><i class="fa-regular fa-calendar-check"></i> Valid till ${escapeHtml(batchValidityInfo.validityDate)} (${batchValidityInfo.days}d)</span>` : ''}
                  ${isClosedBatch
                    ? `<span style="margin-left:6px; font-size:10.5px; font-weight:800; color:#dc2626; background:rgba(220,38,38,0.12); padding:2px 7px; border-radius:6px;"><i class="fa-solid fa-lock"></i> ${admState.reason === 'date' && admState.admissionCloseDate ? `Closed after ${escapeHtml(admState.admissionCloseDate)}` : 'Enrollment Closed'}</span>`
                    : (admState.admissionCloseDate ? `<span style="margin-left:6px; font-size:10.5px; font-weight:800; color:#b45309; background:rgba(245,158,11,0.12); padding:2px 7px; border-radius:6px;"><i class="fa-regular fa-calendar-xmark"></i> Adm Closes ${escapeHtml(admState.admissionCloseDate)}</span>` : '')}
                </strong>
                <div style="font-size:11px; color:var(--text-muted);">Includes batch: <strong style="color:var(--secondary);">${escapeHtml(bName)}</strong> + RP-Trial (Free)</div>
              </div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; min-height:28px;" onclick="window.addAdminBatchStandardTierPresetsByIdx(${bIdx})" title="Attach Monthly (30d), Quarterly (90d), and Annual (365d) cycles"><i class="fa-solid fa-wand-magic-sparkles"></i> + Monthly / Quarterly / Annual</button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 10px; font-size:11.5px; min-height:28px;" onclick="window.addAdminBatchPlanRowByIdx(${bIdx})"><i class="fa-solid fa-plus"></i> Add Cycle</button>
                <button type="button" class="btn btn-primary btn-sm" style="padding:4px 10px; font-size:11.5px; min-height:28px;" onclick="window.closeAdminFeeEditorFocus()"><i class="fa-solid fa-check"></i> Done Editing</button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 10px; font-size:11.5px; min-height:28px;" onclick="window.cancelAdminFeeEditorFocus()"><i class="fa-solid fa-xmark"></i> Cancel Edit</button>
              </div>
            </div>

            <!-- Interactive Included Special Courses Selector for Batch Plan (1, 2+ Courses or All 7) -->
            <div style="margin-bottom:10px; padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--background);">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                <div style="font-size:11.5px; font-weight:800; color:var(--secondary);">
                  <i class="fa-solid fa-graduation-cap" style="color:var(--primary);"></i> Included Special Courses for this Batch (Select 1, 2+ Courses, or All 7)
                </div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px; min-height:24px;" onclick="this.closest('[data-batch-card-idx]').querySelectorAll('.adm-bp-module-cb').forEach(c=>{c.checked=true;c.closest('label')?.classList.add('is-checked');})">All 7</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px; min-height:24px;" onclick="this.closest('[data-batch-card-idx]').querySelectorAll('.adm-bp-module-cb').forEach(c=>{c.checked=false;c.closest('label')?.classList.remove('is-checked');})">Clear</button>
                </div>
              </div>
              <div class="rp-batch-checklist-grid">
                ${SPECIAL_COURSE_MODULES.map((mod) => {
                  const effBpMods = resolveEffectivePlanModules(currentBpMods);
                  const isModChecked = effBpMods.includes(mod.key);
                  return `
                    <label class="rp-batch-check-item ${isModChecked ? 'is-checked' : ''}">
                      <input type="checkbox" class="adm-bp-module-cb" value="${escapeHtml(mod.key)}" ${isModChecked ? 'checked' : ''} onchange="this.closest('label').classList.toggle('is-checked', this.checked)">
                      <span>${escapeHtml(mod.label)}</span>
                    </label>
                  `;
                }).join('')}
              </div>
              <div style="font-size:10.5px; color:var(--text-muted); margin-top:5px;">
                If a student enrolls in 2+ Special Course batches, their unlocked courses automatically combine (union) so they access all purchased courses.
              </div>
            </div>

            <!-- Interactive Bundled Books Selector for Batch Plan (Virtual eBook or Physical Copy) -->
            <div style="margin-bottom:10px; padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--background);">
              <div style="font-size:11.5px; font-weight:800; color:var(--secondary); margin-bottom:6px;">
                <i class="fa-solid fa-book-open" style="color:#0d9488;"></i> Bundled Books for this Batch (Optional — Virtual eBook or Physical Copy)
              </div>
              ${renderPlanIncludedBooksSelectorHtml('bp', (_adminFeeBuilderState.batchIncludedBooks && _adminFeeBuilderState.batchIncludedBooks[bName]) || plans[0]?.includedBooks)}
            </div>

            ${plans.length > 0 ? `
              <div class="rp-billing-cycle-grid-head">
                <span>Billing Cycle</span>
                <span>Plan Label</span>
                <span>Fee (₹)</span>
                <span>Days</span>
                <span>Plan Note</span>
                <span>2-Split</span>
                <span>1st %</span>
                <span></span>
              </div>
              ${plans.map((pl, idx) => {
                const effPl = resolveEffectiveBatchPlanValidity(bName, pl);
                return `
                <div data-bp-batch="${escapeHtml(bName)}" data-bp-batch-idx="${bIdx}" data-bp-idx="${idx}" class="rp-billing-cycle-grid-row">
                  <select class="form-control adm-bp-cycle" onchange="window.onAdminCyclePresetSelectChange(this)" style="min-height:32px; margin:0; font-size:12px;">
                    ${cycleOptionsHtml(effPl.cycle, true)}
                  </select>
                  <input type="text" class="form-control adm-bp-name" value="${escapeHtml(pl.name)}" placeholder="e.g. Monthly Plan" style="min-height:32px; margin:0; font-size:12px;">
                  <input type="number" min="0" class="form-control mono-num adm-bp-amt" value="${pl.amount}" placeholder="₹ Fee" style="min-height:32px; margin:0; font-size:12px;">
                  <input type="number" min="1" class="form-control mono-num adm-bp-days" value="${effPl.days}" placeholder="Days" style="min-height:32px; margin:0; font-size:12px;">
                  <input type="text" class="form-control adm-bp-note" value="${escapeHtml(pl.note || '')}" placeholder="Plan note (optional)" style="min-height:32px; margin:0; font-size:12px;">
                  <label style="display:inline-flex; align-items:center; gap:4px; font-size:11px; font-weight:700; white-space:nowrap; margin:0; cursor:pointer;" title="Allow student to split fee into 2 installments">
                    <input type="checkbox" class="adm-bp-inst" ${pl.allowInstallments ? 'checked' : ''}> Split
                  </label>
                  <input type="number" min="20" max="80" class="form-control mono-num adm-bp-inst-pct" value="${pl.firstInstallmentPercent || 50}" placeholder="1st %" title="Installment 1 percentage (20-80%)" style="min-height:32px; margin:0; font-size:11.5px;">
                  <button type="button" class="btn btn-danger btn-sm" style="padding:4px 8px; min-height:30px;" onclick="window.removeAdminBatchPlanRowByIdx(${bIdx}, ${idx})" title="Delete Cycle"><i class="fa-solid fa-trash"></i></button>
                </div>
                <div class="adm-bp-validity-hint" style="display:${effPl.isTillBatchValidity ? 'flex' : 'none'}; align-items:center; gap:6px; flex-wrap:wrap; margin:-4px 0 8px 4px; font-size:11px; font-weight:600; color:var(--text-muted);">
                  ${effPl.isTillBatchValidity
                    ? (effPl.validityDate
                        ? `<i class="fa-regular fa-calendar-check" style="color:#059669;"></i> Auto-detected <strong>${escapeHtml(bName)}</strong> validity: <strong class="mono-num" style="color:#059669;">${escapeHtml(effPl.validityDate)}</strong> (${effPl.days} days remaining)`
                        : `<i class="fa-solid fa-triangle-exclamation" style="color:#d97706;"></i> No Batch Validity date set for <strong>${escapeHtml(bName)}</strong> yet — set it in <strong>Users &amp; Roles → Edit Batch</strong> or enter Days manually.`)
                    : ''}
                </div>`;
              }).join('')}
            ` : `<div style="font-size:11.5px; color:var(--text-muted);">No pricing cycle attached to ${escapeHtml(bName)} yet. Click <strong>+ Monthly / Quarterly / Annual</strong> to add cycles.</div>`}
          </div>
        `;
      } else if (allAvailableBatches.length === 0) {
        bpMount.innerHTML = addCustomBatchBar + `<div style="padding:14px; border-radius:10px; border:1px dashed var(--border); font-size:12.5px; color:var(--text-muted);">No custom batches found yet. Type a batch name above or create a batch in <strong>Users &amp; Roles</strong>, then attach Monthly / Quarterly / Annual fees.</div>`;
      } else {
        bpMount.innerHTML = addCustomBatchBar + `
          <div style="display:flex; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:10px; border:1px solid var(--border); background:var(--background); align-items:center;">
            <span style="font-size:12px; color:var(--text-muted); font-weight:700;">Configure / Edit Batch Pricing:</span>
            ${allAvailableBatches.map((bName) => {
              const count = (_adminFeeBuilderState.batchPlans[bName] || []).length;
              const safeB = escapeHtml(bName).replace(/'/g, "\\'");
              return `<button type="button" class="btn btn-secondary btn-sm" style="min-height:30px; font-size:11.5px;" onclick="window.focusEditAdminFeePlan('batch', '${safeB}')"><i class="fa-solid fa-pen-to-square"></i> ${escapeHtml(bName)} <span class="mono-num" style="opacity:0.75;">(${count})</span></button>`;
            }).join('')}
          </div>
        `;
      }
    }

    if (cpMount) {
      const coupons = _adminFeeBuilderState.coupons || [];
      const activeCpPair = coupons
        .map((cp, idx) => ({ cp, idx }))
        .find(({ idx }) => _adminEditingFocusKey === `coupon:${idx}`);
      const localUsageMap = getLocalCouponUsageCountMap();
      const ledgerUsageMap = computeCouponUsageFromLedgers();

      const savedCouponsSummaryHtml = coupons.length > 0 ? `
        <div class="table-responsive" style="margin-bottom:8px;">
          <table class="data-table" style="font-size:12px;">
            <thead>
              <tr>
                <th>Code</th>
                <th>Benefit</th>
                <th>Plan / Batch Scope</th>
                <th>Min Fee</th>
                <th>Expiry / Usage Limit</th>
                <th>Status</th>
                <th style="text-align:right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${coupons.map((cp, idx) => {
                const cpCode = String(cp.code || '').toUpperCase();
                const effUsed = Math.max(Number(cp.usedCount || 0), Number(localUsageMap[cpCode] || 0), Number(ledgerUsageMap[cpCode] || 0));
                const maxU = Number(cp.maxUses || 0);
                const limitReached = maxU > 0 && effUsed >= maxU;
                const tBatches = normalizeCouponTargetBatches(cp.targetBatches);
                const scopeLabel = tBatches.length > 0
                  ? `<strong style="color:var(--primary);">Batch-Wise:</strong> ${escapeHtml(tBatches.join(', '))}`
                  : escapeHtml(cp.appliesTo === 'MEMBER' ? 'Member Plans Only' : (cp.appliesTo === 'BATCH' ? 'All Batch Fees' : 'All Plans & Batches'));
                return `
                  <tr>
                    <td class="mono-num" style="font-weight:800; color:#047857;">${escapeHtml(cp.code || 'NEW')}</td>
                    <td class="mono-num" style="font-weight:700;">${cp.discountType === 'PERCENT' ? `${cp.value}% OFF` : `₹${cp.value} OFF`}</td>
                    <td style="font-size:11.5px;">${scopeLabel}</td>
                    <td class="mono-num">₹${cp.minAmount || 0}</td>
                    <td class="mono-num" style="font-size:11px;">${escapeHtml(cp.validUntil ? (formatHumanReadableDate(cp.validUntil) || cp.validUntil) : 'No Expiry')} · <strong>${effUsed}/${maxU > 0 ? maxU : '∞'}</strong> used</td>
                    <td>
                      <span class="role-badge" style="background:${limitReached ? '#dc2626' : (cp.active !== false ? 'var(--success)' : '#64748b')};">
                        ${limitReached ? 'Limit Reached' : (cp.active !== false ? 'Active' : 'Paused')}
                      </span>
                    </td>
                    <td style="text-align:right; white-space:nowrap;">
                      <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 9px; min-height:26px;" onclick="window.focusEditAdminCoupon(${idx})"><i class="fa-solid fa-pen"></i> Edit</button>
                      <button type="button" class="btn btn-danger btn-sm" style="padding:3px 8px; min-height:26px;" onclick="window.removeAdminCouponRow(${idx})" title="Delete Coupon"><i class="fa-solid fa-trash"></i></button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div style="padding:12px; border-radius:8px; border:1px dashed var(--border); font-size:12px; color:var(--text-muted);">No discount coupons created yet. Click <strong>+ Add Coupon</strong> to create global or batch-wise ₹ / % promo codes with usage limits.</div>`;

      const couponEditorHtml = activeCpPair ? (() => {
        const { cp, idx } = activeCpPair;
        const selectedBatchesSet = new Set(normalizeCouponTargetBatches(cp.targetBatches).map(b => b.toLowerCase()));
        return `
          <div data-cp-idx="${idx}" class="rp-fee-plan-editor-box is-editing-focus" style="padding:14px; border-radius:10px; border:1.5px solid var(--primary); background:var(--background); display:flex; flex-direction:column; gap:10px; margin-bottom:10px;">
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(125px, 1fr)); gap:8px; align-items:end;">
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Coupon Code</label>
                <input type="text" class="form-control mono-num adm-cp-code" value="${escapeHtml(cp.code)}" placeholder="e.g. SSC200" maxlength="32" style="text-transform:uppercase; min-height:32px; margin:0; font-size:12px;">
              </div>
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Discount Type</label>
                <select class="form-control adm-cp-type" style="min-height:32px; margin:0; font-size:12px;">
                  <option value="FLAT" ${cp.discountType === 'FLAT' ? 'selected' : ''}>Flat ₹ Off</option>
                  <option value="PERCENT" ${cp.discountType === 'PERCENT' ? 'selected' : ''}>Percent % Off</option>
                </select>
              </div>
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Value (₹ / %)</label>
                <input type="number" min="0" class="form-control mono-num adm-cp-val" value="${cp.value}" style="min-height:32px; margin:0; font-size:12px;">
              </div>
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Applies To</label>
                <select class="form-control adm-cp-applies" style="min-height:32px; margin:0; font-size:12px;">
                  <option value="ALL" ${cp.appliesTo === 'ALL' ? 'selected' : ''}>All Plans</option>
                  <option value="BATCH" ${cp.appliesTo === 'BATCH' ? 'selected' : ''}>Batch Fees Only</option>
                  <option value="MEMBER" ${cp.appliesTo === 'MEMBER' ? 'selected' : ''}>Member Plans Only</option>
                </select>
              </div>
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Min Fee (₹)</label>
                <input type="number" min="0" class="form-control mono-num adm-cp-min" value="${cp.minAmount || 0}" style="min-height:32px; margin:0; font-size:12px;">
              </div>
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Expiry Date</label>
                <input type="date" class="form-control adm-cp-exp" value="${escapeHtml(cp.validUntil || '')}" style="min-height:32px; margin:0; font-size:12px;">
              </div>
              <div class="form-group" style="margin:0;">
                <label style="font-size:11px; font-weight:700;">Max Uses (0=∞)</label>
                <input type="number" min="0" class="form-control mono-num adm-cp-max" value="${cp.maxUses || 0}" style="min-height:32px; margin:0; font-size:12px;">
              </div>
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                <label style="display:inline-flex; align-items:center; gap:5px; font-size:11.5px; font-weight:700; cursor:pointer; margin:0;">
                  <input type="checkbox" class="adm-cp-active" ${cp.active !== false ? 'checked' : ''}> Active
                </label>
                <div style="display:flex; gap:6px; align-items:center;">
                  <button type="button" class="btn btn-primary btn-sm" style="padding:4px 10px; min-height:28px;" onclick="window.closeAdminFeeEditorFocus()"><i class="fa-solid fa-check"></i> Done</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; min-height:28px;" onclick="window.cancelAdminFeeEditorFocus()"><i class="fa-solid fa-xmark"></i> Cancel Edit</button>
                </div>
              </div>
            </div>

            <!-- Batch-Wise Coupon Scope Selector -->
            <div style="padding:9px 11px; border-radius:8px; background:var(--surface); border:1px solid var(--border);">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                <div style="font-size:11.5px; font-weight:800; color:var(--secondary);">
                  <i class="fa-solid fa-layer-group" style="color:var(--primary);"></i> Batch-Wise Coupon Restriction <span style="font-weight:500; color:var(--text-muted);">(Leave all unchecked for global / all batches; check specific batches to make this a Batch-Wise Coupon)</span>
                </div>
              </div>
              ${allAvailableBatches.length > 0 ? `
                <div class="rp-batch-checklist-grid">
                  ${allAvailableBatches.map((bName) => {
                    const checked = selectedBatchesSet.has(bName.toLowerCase());
                    return `
                      <label class="rp-batch-check-item ${checked ? 'is-checked' : ''}">
                        <input type="checkbox" class="adm-cp-batch-cb" value="${escapeHtml(bName)}" ${checked ? 'checked' : ''} onchange="this.closest('label').classList.toggle('is-checked', this.checked); const box=this.closest('[data-cp-idx]'); if(box){ const sel=box.querySelector('.adm-cp-applies'); const cnt=box.querySelectorAll('.adm-cp-batch-cb:checked').length; if(sel && cnt>0){ sel.value='BATCH'; } }">
                        <span>${escapeHtml(bName)}</span>
                      </label>
                    `;
                  }).join('')}
                </div>
              ` : `<div style="font-size:11px; color:var(--text-muted);">No custom batches added yet — coupon applies to all plans.</div>`}
            </div>
          </div>
        `;
      })() : '';

      cpMount.innerHTML = couponEditorHtml + savedCouponsSummaryHtml;
    }
  }

let _adminFeeLedgerPage = 1;
const ADMIN_FEE_LEDGER_PER_PAGE = 30;

window.paginateAdminFeeLedger = function (direction) {
    const rawLedger = (portalState.adminData && Array.isArray(portalState.adminData.feeLedger)) ? portalState.adminData.feeLedger : [];
    const ledger = mergeAllManualZeroInvoices(rawLedger);
    const totalPages = Math.max(1, Math.ceil(ledger.length / ADMIN_FEE_LEDGER_PER_PAGE));
    _adminFeeLedgerPage = Math.max(1, Math.min(totalPages, _adminFeeLedgerPage + (Number(direction) || 0)));
    renderAdminLedgerRowsOnly();
    const secEl = document.getElementById('admin-fee-sec-ledger');
    if (secEl && typeof secEl.scrollIntoView === 'function') {
      secEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

export function renderAdminLedgerRowsOnly() {
    const tbody = document.getElementById('admin-fee-ledger-tbody');
    if (!tbody) return;
    const rawLedger = (portalState.adminData && Array.isArray(portalState.adminData.feeLedger)) ? portalState.adminData.feeLedger : [];
    const ledger = mergeAllManualZeroInvoices(rawLedger);
    const pagBar = document.getElementById('admin-fee-ledger-pagination-bar');
    const prevBtn = document.getElementById('admin-fee-ledger-prev-btn');
    const nextBtn = document.getElementById('admin-fee-ledger-next-btn');
    const pageInd = document.getElementById('admin-fee-ledger-page-indicator');

    if (ledger.length === 0) {
      _adminFeeLedgerPage = 1;
      if (pagBar) pagBar.style.display = 'none';
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (pageInd) pageInd.textContent = 'Page 1 of 1 (0 records)';
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:16px; color:var(--text-muted); font-size:12.5px;">Fee ledger is empty. Student UPI submissions and verified payments will appear here automatically.</td></tr>`;
      return;
    }

    const totalPages = Math.max(1, Math.ceil(ledger.length / ADMIN_FEE_LEDGER_PER_PAGE));
    if (_adminFeeLedgerPage > totalPages) _adminFeeLedgerPage = totalPages;
    if (_adminFeeLedgerPage < 1) _adminFeeLedgerPage = 1;
    const startIdx = (_adminFeeLedgerPage - 1) * ADMIN_FEE_LEDGER_PER_PAGE;
    const pageRows = ledger.slice(startIdx, startIdx + ADMIN_FEE_LEDGER_PER_PAGE);

    if (pagBar) pagBar.style.display = 'flex';
    if (prevBtn) prevBtn.disabled = _adminFeeLedgerPage <= 1;
    if (nextBtn) nextBtn.disabled = _adminFeeLedgerPage >= totalPages;
    if (pageInd) {
      const fromNum = startIdx + 1;
      const toNum = startIdx + pageRows.length;
      pageInd.textContent = `Page ${_adminFeeLedgerPage} of ${totalPages} (${fromNum}–${toNum} of ${ledger.length} records)`;
    }

    tbody.innerHTML = pageRows.map((r) => {
      const receiptNo = String(r.ReceiptNo || r.ReceiptID || '-');
      const safeRid = escapeHtml(receiptNo).replace(/'/g, "\\'");
      const stName = r.StudentName || r.UserName || r.UserID || '-';
      const isMem = String(r.FeeType || '').toLowerCase().includes('member');
      const rawPlanName = String(r.PlanName || '').trim();
      const rawBatchName = String(r.Batch || '').trim();
      const batchAlreadyInPlan = rawPlanName && rawBatchName && rawPlanName.toLowerCase().includes(rawBatchName.toLowerCase());
      const planCol = rawPlanName
        ? `${rawPlanName}${(!isMem && rawBatchName && !batchAlreadyInPlan) ? ' (' + rawBatchName + ')' : ''}`
        : (isMem ? '★ Member Plan' : (rawBatchName || '-'));
      const instLabel = String(r.InstallmentLabel || r.InstallmentNo || '').trim();
      const couponCode = String(r.CouponCode || '').trim();
      const hasCoupon = Boolean(couponCode && couponCode !== '-');
      const remBal = getEffectiveFeeRemainingBalance(r);
      const effAmt = getEffectiveFeeAmountPaid(r);
      const isApproved = normalizeFeeStatusDisplay(r.Status) === 'Approved';
      const metaParts = [];
      if (instLabel && instLabel !== '-') metaParts.push(escapeHtml(instLabel));
      if (hasCoupon) metaParts.push(`Coupon: ${escapeHtml(couponCode)}`);
      return `
        <tr>
          <td class="mono-num" style="font-weight:700; white-space:nowrap;">${escapeHtml(receiptNo)}</td>
          <td><strong>${escapeHtml(stName)}</strong> <span class="mono-num" style="font-size:11px; color:var(--text-muted);">(${escapeHtml(r.UserID || '-')})</span></td>
          <td>
            <div>${escapeHtml(planCol)}</div>
            ${metaParts.length ? `<div style="font-size:10.5px; color:var(--text-muted);">${metaParts.join(' · ')}</div>` : ''}
          </td>
          <td class="mono-num" style="white-space:nowrap;">
            <div style="font-weight:800;">₹${effAmt.toLocaleString('en-IN')}</div>
            ${remBal > 0
              ? `<div style="font-size:10.5px; color:#b45309; font-weight:700;">Bal ₹${remBal.toLocaleString('en-IN')}</div>`
              : (effAmt === 0 && !hasCoupon ? `<div style="font-size:10.5px; color:#047857; font-weight:700;">Free Waiver</div>` : '')}
          </td>
          <td class="mono-num">${escapeHtml(r.UTR || r.PaymentMode || '-')}</td>
          <td>${renderFeeStatusBadgeHtml(r.Status)}</td>
          <td class="mono-num" style="font-size:11.5px; color:var(--text-muted); white-space:nowrap;">${escapeHtml(formatReadableFeeDate(r.Timestamp || r.PaymentDate || '-'))}</td>
          <td>${isApproved ? `<button type="button" class="btn btn-secondary btn-sm" style="padding:3px 8px; font-size:11px; white-space:nowrap;" onclick="window.openPrintableFeeReceipt('${safeRid}')"><i class="fa-solid fa-file-pdf"></i> Receipt</button>` : '—'}</td>
        </tr>
      `;
    }).join('');
  }

window.streamAdminFeeLedgerOneByOne = async function () {
    const streamed = [];
    _adminFeeLedgerPage = 1;
    portalState.adminData = portalState.adminData || {};
    portalState.adminData.feeLedger = [];
    renderAdminLedgerRowsOnly();
    await window.streamCollectionOneByOne({
      streamKey: 'admin_fee_ledger_stream',
      collection: 'fee_ledger',
      anchorId: 'admin-fee-ledger-tbody',
      labelSingular: 'fee record',
      fallbackAction: 'getFeeLedger',
      fallbackParams: {},
      extractFallbackItems: (res) => (res && Array.isArray(res.ledger || res.rows)) ? (res.ledger || res.rows) : [],
      onBatch: (records) => {
        if (!Array.isArray(records) || records.length === 0) return;
        for (let i = 0; i < records.length; i++) {
          if (records[i]) streamed.push(records[i]);
        }
        portalState.adminData.feeLedger = mergeAllManualZeroInvoices(streamed);
        renderAdminLedgerRowsOnly();
      },
      onDone: () => {
        portalState.adminData.feeLedger = mergeAllManualZeroInvoices(streamed);
        renderAdminLedgerRowsOnly();
      }
    });
  };

function renderAdminUpiConfigInnerHtml(cfg) {
    const qrPreviewSrc = cfg.qrImageUrl || buildQrCodeImgSrc(cfg, buildUpiPaymentLink(cfg.upiId, cfg.payeeName, 0, 'RP Skill'));
    const viewerRole = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase();
    const isSuperadminViewer = viewerRole === 'superadmin';
    if (isSuperadminViewer && (_adminUpiConfigEditing || (!cfg.upiId && !cfg.qrImageUrl))) {
      return `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px; flex-wrap:wrap;">
          <h4 style="margin:0; font-size:15px; color:var(--secondary);"><i class="fa-solid fa-qrcode"></i> UPI / QR Payment Configuration</h4>
          ${(cfg.upiId || cfg.qrImageUrl) ? `<button type="button" class="btn btn-secondary btn-sm" onclick="window.toggleAdminUpiConfigEdit(false)"><i class="fa-solid fa-xmark"></i> Cancel Edit</button>` : ''}
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; align-items:start;">
          <div class="form-group" style="margin:0;">
            <label style="font-size:12px; font-weight:700;">Institute UPI ID</label>
            <input type="text" id="adm-fee-upi-id" class="form-control mono-num" value="${escapeHtml(cfg.upiId)}" placeholder="e.g. ranjanpathshala@upi">
          </div>
          <div class="form-group" style="margin:0;">
            <label style="font-size:12px; font-weight:700;">Payee Display Name</label>
            <input type="text" id="adm-fee-payee-name" class="form-control" value="${escapeHtml(cfg.payeeName)}" placeholder="Ranjan Pathshala">
          </div>
          <div class="form-group" style="margin:0;">
            <label style="font-size:12px; font-weight:700;">Custom QR Code Image Link (Optional)</label>
            <input type="url" id="adm-fee-qr-url" class="form-control" value="${escapeHtml(cfg.qrImageUrl)}" placeholder="https://... (leave blank for auto UPI QR)">
          </div>
          ${qrPreviewSrc ? `
            <div style="display:flex; align-items:center; gap:10px; padding:8px; border-radius:8px; background:var(--background); border:1px solid var(--border);">
              <img src="${escapeHtml(qrPreviewSrc)}" alt="QR Preview" style="width:54px; height:54px; object-fit:contain; background:#fff; border-radius:6px; border:1px solid var(--border); padding:2px;">
              <div style="font-size:11px; color:var(--text-muted);">Live QR Preview<br><strong style="color:var(--secondary);">${escapeHtml(cfg.upiId || 'Custom QR')}</strong></div>
            </div>
          ` : ''}
          <div class="form-group" style="margin:0; grid-column:1 / -1;">
            <label style="font-size:12px; font-weight:700;">Student Payment Instructions</label>
            <input type="text" id="adm-fee-instructions" class="form-control" value="${escapeHtml(cfg.paymentInstructions)}" placeholder="Instructions displayed on UPI checkout">
          </div>
        </div>
      `;
    }
    const rawUpiDisplay = String(cfg.upiId || '').trim();
    const displayUpiId = rawUpiDisplay
      ? (isSuperadminViewer ? rawUpiDisplay : (rawUpiDisplay.includes('@') ? `${rawUpiDisplay.slice(0, 2)}***@${rawUpiDisplay.split('@')[1]}` : rawUpiDisplay))
      : 'Custom QR Only';
    const cleanInstructions = (() => {
      const s = String(cfg.paymentInstructions || '').trim();
      if (!s) return '-';
      const lowered = s.charAt(0).toUpperCase() + s.slice(1);
      return lowered.replace(/\bUPI APP\b/gi, 'UPI app').replace(/\bUTR\b/g, 'UTR').replace(/\bQR\b/g, 'QR');
    })();
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
          ${qrPreviewSrc ? `<img src="${escapeHtml(qrPreviewSrc)}" alt="Saved QR" style="width:52px; height:52px; object-fit:contain; background:#fff; border-radius:8px; border:1px solid var(--border); padding:3px;">` : ''}
          <div>
            <h4 style="margin:0; font-size:14.5px; color:var(--secondary);"><i class="fa-solid fa-qrcode" style="color:var(--primary);"></i> Saved UPI / QR Payment Configuration</h4>
            <div style="font-size:12px; color:var(--text-muted); margin-top:4px; line-height:1.5;">
              UPI ID: <strong class="mono-num" style="color:var(--primary); user-select:all;" title="${isSuperadminViewer ? 'Full UPI ID visible to Superadmins' : 'Masked for non-Superadmin roles'}">${escapeHtml(displayUpiId)}</strong> · Payee: <strong style="color:var(--secondary);">${escapeHtml(cfg.payeeName || 'Ranjan Pathshala')}</strong><br>
              Instructions: <span>${escapeHtml(cleanInstructions)}</span>
            </div>
          </div>
        </div>
        ${isSuperadminViewer
          ? `<button type="button" class="btn btn-secondary btn-sm" onclick="window.toggleAdminUpiConfigEdit(true)"><i class="fa-solid fa-pen-to-square"></i> Edit UPI / QR</button>`
          : `<span style="font-size:11px; color:var(--text-muted); font-weight:700;"><i class="fa-solid fa-lock"></i> Superadmin-only edit</span>`}
      </div>
    `;
  }

window.renderAdminFeesManager = async function (forceFetch = false) {
    const mount = document.getElementById('admin-fees-manager-mount');
    if (!mount) return;
    const needsAutoFetch = Boolean(
      forceFetch
      || !portalState.adminData?.feeConfig
      || !Array.isArray(portalState.adminData?.feeLedger)
      || !Array.isArray(portalState.adminData?.instituteBatches)
    );
    if (needsAutoFetch && typeof apiCall === 'function') {
      if (!mount.innerHTML.trim()) {
        mount.innerHTML = `<div class="card" style="padding: 18px; display:flex; flex-direction:column; gap:10px;"><div class="rp-skel rp-skel-line is-title"></div><div class="rp-skel rp-skel-line"></div><div class="rp-skel rp-skel-box" style="height:84px;"></div></div>`;
      }
      try {
        const [cfgRes, ledRes, booksRes] = await Promise.all([
          apiCall('getFeeConfig', {}, true),
          apiCall('getFeeLedger', {}, true),
          (!portalState.adminData?.booksCatalog && (!Array.isArray(portalState.booksCatalog) || portalState.booksCatalog.length === 0))
            ? apiCall('getBooks', { includeInactive: true }, true).catch(() => null)
            : Promise.resolve(null)
        ]);
        portalState.adminData = portalState.adminData || {};
        portalState.globalData = portalState.globalData || {};
        if (cfgRes && cfgRes.success) {
          if (cfgRes.feeConfig) {
            portalState.adminData.feeConfig = cfgRes.feeConfig;
            portalState.globalData.feeConfig = cfgRes.feeConfig;
          }
          if (Array.isArray(cfgRes.instituteBatches)) {
            portalState.adminData.catalogBatches = cfgRes.instituteBatches;
            portalState.globalData.catalogBatches = cfgRes.instituteBatches;
            portalState.globalData.instituteBatches = cfgRes.instituteBatches;
            if (!_isCurrentCallerRestrictedAdmin()) {
              portalState.adminData.instituteBatches = cfgRes.instituteBatches;
            }
          }
          if (cfgRes.batchMetaMap && typeof cfgRes.batchMetaMap === 'object') {
            portalState.adminData.batchMetaMap = cfgRes.batchMetaMap;
            portalState.globalData.batchMetaMap = cfgRes.batchMetaMap;
          }
        }
        if (ledRes && ledRes.success && Array.isArray(ledRes.ledger || ledRes.rows)) {
          portalState.adminData.feeLedger = mergeAllManualZeroInvoices(ledRes.ledger || ledRes.rows);
        } else if (!Array.isArray(portalState.adminData.feeLedger)) {
          portalState.adminData.feeLedger = mergeAllManualZeroInvoices([]);
        }
        if (booksRes && booksRes.success && Array.isArray(booksRes.books)) {
          portalState.adminData.booksCatalog = booksRes.books;
          portalState.booksCatalog = booksRes.books;
        }
      } catch (_feeErr) {
        portalState.adminData = portalState.adminData || {};
        if (!Array.isArray(portalState.adminData.feeLedger)) portalState.adminData.feeLedger = mergeAllManualZeroInvoices([]);
      }
    }

    const cfg = getResolvedFeeConfig();
    _adminFeeBuilderState = {
      memberPlans: Array.isArray(cfg?.memberPlans) ? JSON.parse(JSON.stringify(cfg.memberPlans)) : [],
      batchPlans: (cfg?.batchPlans && typeof cfg.batchPlans === 'object') ? JSON.parse(JSON.stringify(cfg.batchPlans)) : {},
      coupons: Array.isArray(cfg?.coupons) ? JSON.parse(JSON.stringify(cfg.coupons)) : []
    };

    const ledger = mergeAllManualZeroInvoices((portalState.adminData && Array.isArray(portalState.adminData.feeLedger)) ? portalState.adminData.feeLedger : []);
    const approvedTotal = ledger
      .filter((r) => normalizeFeeStatusDisplay(r.Status) === 'Approved')
      .reduce((acc, r) => acc + getEffectiveFeeAmountPaid(r), 0);
    const pendingRows = ledger.filter((r) => normalizeFeeStatusDisplay(r.Status) === 'Pending');
    const activeMembersCount = ((portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users : [])
      .filter((u) => String(u.Role || u.role || '').toLowerCase() === 'member' || Boolean(u.IsMemberAllAccess || u.isMemberAllAccess)).length;
    const publishedBatchPlansCount = Object.keys(_adminFeeBuilderState.batchPlans || {}).filter((b) =>
      b.toLowerCase() !== 'rp-trail' && Array.isArray(_adminFeeBuilderState.batchPlans[b]) && _adminFeeBuilderState.batchPlans[b].length > 0
    ).length;
    const initialPublishedPlansCount = (_adminFeeBuilderState.memberPlans || []).length + publishedBatchPlansCount;

    const pendingQueueHtml = pendingRows.length > 0
      ? pendingRows.map((r, pIdx) => {
          const rid = String(r.ReceiptNo || r.ReceiptID || '');
          const safeRid = escapeHtml(rid).replace(/'/g, "\\'");
          const uid = String(r.UserID || '');
          const safeUid = escapeHtml(uid).replace(/'/g, "\\'");
          const stName = r.StudentName || r.UserName || uid;
          const safeName = escapeHtml(stName).replace(/'/g, "\\'");
          const isMem = String(r.FeeType || '').toLowerCase().includes('member');
          const planLabel = r.PlanName || (isMem ? 'Member Plan' : (r.Batch || 'Batch Fee'));
          const safePlan = escapeHtml(planLabel).replace(/'/g, "\\'");
          const vDays = Number(r.ValidityDays || (isMem ? 365 : 90)) || 90;
          const instLabel = String(r.InstallmentLabel || r.InstallmentNo || 'Full Payment').trim();
          const couponCode = String(r.CouponCode || '').trim();
          const effAmt = getEffectiveFeeAmountPaid(r);
          const remBal = getEffectiveFeeRemainingBalance(r);
          const cleanRem = cleanFeeRemarksForDisplay(r.Remarks);
          const pendingIncludedBooks = normalizePlanIncludedBooks(r.IncludedBooks || r.includedBooks);
          const pendingBooksHtml = pendingIncludedBooks.length > 0
            ? `<div style="margin-top:4px; display:flex; flex-wrap:wrap; gap:4px;">${renderIncludedBooksBadgesHtml(pendingIncludedBooks)}</div>`
            : '';
          const shipAddr = String(r.ShippingAddress || r.shippingAddress || '').trim();
          const shipCity = String(r.City || r.city || '').trim();
          const shipPin = String(r.Pincode || r.pincode || '').trim();
          const hasShipInfo = (shipAddr && shipAddr !== '-') || (shipPin && shipPin !== '-');
          const shipLineHtml = hasShipInfo
            ? `<div style="font-size:10.5px; color:#b45309; margin-top:2px;"><i class="fa-solid fa-truck-fast"></i> ${escapeHtml([shipAddr !== '-' ? shipAddr : '', shipCity !== '-' ? shipCity : '', shipPin !== '-' ? shipPin : ''].filter(Boolean).join(', '))}</div>`
            : '';
          const rejectReasonId = `adm-reject-reason-${pIdx}`;

          return `
            <tr>
              <td class="mono-num" style="font-weight:700;">${escapeHtml(rid)}</td>
              <td><strong>${escapeHtml(stName)}</strong><div class="mono-num" style="font-size:11px; color:var(--text-muted);">${escapeHtml(uid)}</div></td>
              <td>
                <div style="font-weight:800; color:var(--secondary);">${escapeHtml(planLabel)}</div>
                <div style="font-size:11px; color:${isMem ? '#7c3aed' : 'var(--text-muted)'}; font-weight:700;">${isMem ? '★ Member Plan' : ('Batch: ' + escapeHtml(r.Batch || '-'))}</div>
                <div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">
                  ${escapeHtml(instLabel)}${couponCode && couponCode !== '-' ? ` · <span style="color:#047857; font-weight:700;">Coupon ${escapeHtml(couponCode)}</span>` : ''}
                </div>
                ${pendingBooksHtml}
              </td>
              <td class="mono-num">
                <div style="font-weight:800;">₹${effAmt.toLocaleString('en-IN')}</div>
                ${remBal > 0
                  ? `<div style="font-size:10.5px; color:#b45309; font-weight:700;">Bal ₹${remBal.toLocaleString('en-IN')}</div>`
                  : (effAmt === 0 ? `<div style="font-size:10.5px; color:#047857; font-weight:700;">₹0 Paid (Free / Coupon)</div>` : '')}
              </td>
              <td class="mono-num"><strong>${escapeHtml(r.UTR || '-')}</strong><div style="font-size:11px; color:var(--text-muted);">${escapeHtml(cleanRem)}</div>${shipLineHtml}</td>
              <td class="mono-num" style="font-size:11.5px;">${escapeHtml(formatReadableFeeDate(r.Timestamp || r.PaymentDate || '-'))}</td>
              <td style="min-width:190px;">
                <div style="display:flex; flex-direction:column; gap:5px;">
                  <div style="display:flex; gap:6px; flex-wrap:nowrap; align-items:center;">
                    ${isMem
                      ? `<button type="button" class="btn btn-success btn-sm" style="white-space:nowrap; flex-shrink:0;" onclick="window.adminApproveMemberFeeWithScope('${safeRid}', '${safeUid}', '${safeName}', '${safePlan}', ${vDays})"><i class="fa-solid fa-check-double"></i> Approve &amp; Set Batches</button>`
                      : `<button type="button" class="btn btn-success btn-sm" style="white-space:nowrap; flex-shrink:0;" onclick="window.adminVerifyFeePayment('${safeRid}', 'approve')"><i class="fa-solid fa-check"></i> Approve</button>`}
                    <button type="button" class="btn btn-danger btn-sm" style="white-space:nowrap; flex-shrink:0;" onclick="window.adminVerifyFeePayment('${safeRid}', 'reject', '${rejectReasonId}')"><i class="fa-solid fa-xmark"></i> Reject</button>
                  </div>
                  <input type="text" id="${rejectReasonId}" class="form-control" placeholder="Optional rejection note..." style="min-height:26px; font-size:11px; padding:3px 7px; margin:0; min-width:160px;">
                </div>
              </td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--text-muted); font-size:12.5px;">No pending student UPI verifications right now.</td></tr>`;

    const qrPreviewSrc = cfg.qrImageUrl || buildQrCodeImgSrc(cfg, buildUpiPaymentLink(cfg.upiId, cfg.payeeName, 0, 'RP Skill'));

    window.switchAdminFeeSectionTab = function (sectionKey, _bypassUnsavedGuard = false) {
      const nextKey = sectionKey || 'approvals';
      if (!_bypassUnsavedGuard && nextKey !== 'all' && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const feeSubEl = document.getElementById('admin-sub-fees');
        const willBeHiddenSelectors = [];
        if (nextKey !== 'approvals') willBeHiddenSelectors.push('admin-fee-sec-approvals');
        if (nextKey !== 'plans') willBeHiddenSelectors.push('adm-fee-member-plans-block', 'adm-fee-batch-plans-block');
        if (nextKey !== 'upi') willBeHiddenSelectors.push('adm-upi-config-mount', 'adm-fee-coupons-block');
        if (nextKey !== 'ledger') willBeHiddenSelectors.push('admin-fee-sec-ledger');
        const dirtyHidden = willBeHiddenSelectors.find((sid) => {
          const el = document.getElementById(sid);
          return el && el.style.display !== 'none' && typeof window.getDirtyScopesInside === 'function' && window.getDirtyScopesInside(el, true).length > 0;
        });
        if (dirtyHidden && feeSubEl) {
          const ok = window.confirmDiscardUnsavedChanges(document.getElementById(dirtyHidden), () => {
            window.switchAdminFeeSectionTab(sectionKey, true);
          });
          if (!ok) return;
        }
      }
      window._adminFeeActiveSubtab = nextKey;
      document.querySelectorAll('#admin-fee-inner-subtab-bar .section-subtab-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-fee-sub') === window._adminFeeActiveSubtab);
      });
      const showAll = window._adminFeeActiveSubtab === 'all';
      const map = {
        'admin-fee-sec-approvals': showAll || window._adminFeeActiveSubtab === 'approvals',
        'admin-fee-sec-directory': showAll || window._adminFeeActiveSubtab === 'approvals' || window._adminFeeActiveSubtab === 'plans',
        'admin-fee-sec-config': showAll || window._adminFeeActiveSubtab === 'plans' || window._adminFeeActiveSubtab === 'upi',
        'admin-fee-sec-ledger': showAll || window._adminFeeActiveSubtab === 'ledger'
      };
      Object.entries(map).forEach(([id, vis]) => {
        const el = document.getElementById(id);
        if (el) el.style.display = vis ? '' : 'none';
      });
      const upiBlock = document.getElementById('adm-upi-config-mount');
      const memberBlock = document.getElementById('adm-fee-member-plans-block');
      const batchBlock = document.getElementById('adm-fee-batch-plans-block');
      const couponBlock = document.getElementById('adm-fee-coupons-block');
      if (window._adminFeeActiveSubtab === 'plans') {
        if (upiBlock) upiBlock.style.display = 'none';
        if (memberBlock) memberBlock.style.display = '';
        if (batchBlock) batchBlock.style.display = '';
        if (couponBlock) couponBlock.style.display = 'none';
      } else if (window._adminFeeActiveSubtab === 'upi') {
        if (upiBlock) upiBlock.style.display = '';
        if (memberBlock) memberBlock.style.display = 'none';
        if (batchBlock) batchBlock.style.display = 'none';
        if (couponBlock) couponBlock.style.display = '';
      } else {
        if (upiBlock) upiBlock.style.display = '';
        if (memberBlock) memberBlock.style.display = '';
        if (batchBlock) batchBlock.style.display = '';
        if (couponBlock) couponBlock.style.display = '';
      }
    };
    const activeFeeTab = window._adminFeeActiveSubtab || 'approvals';
    const feeViewerRole = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase();
    const feeAdminScope = feeViewerRole === 'admin'
      ? getRestrictedAdminBatchScope(String(portalState.currentUser?.adminPermissions || portalState.currentUser?.AdminPermissions || 'ALL'))
      : { isRestricted: false, allowedBatches: [] };
    const restrictedFeeNoticeHtml = feeAdminScope.isRestricted
      ? `<div style="padding:10px 14px; border-radius:10px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); color:#b45309; font-size:12px; font-weight:700;"><i class="fa-solid fa-shield-halved"></i> Batch-Restricted Admin View: Showing payments for your assigned batch(es) only. Global UPI, Coupon, and Plan Builder edits require an Unrestricted Admin or Superadmin.</div>`
      : '';

    mount.innerHTML = `
      <div id="admin-fee-management-card" style="display:flex; flex-direction:column; gap:16px;">
        ${restrictedFeeNoticeHtml}
        <div class="card" style="margin:0; padding:16px 18px; border-top:3px solid var(--primary); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <h3 style="margin:0; font-size:18px; font-weight:900; color:var(--secondary);"><i class="fa-solid fa-indian-rupee-sign" style="color:var(--primary);"></i> Batch &amp; Member Fee Management</h3>
            <p style="margin:3px 0 0 0; font-size:12.5px; color:var(--text-muted);">Manage published Member &amp; Batch fee plans, billing cycles, UPI/QR settings, promo coupons, and student payment approvals.</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <span id="adm-payment-gateway-status-badge" style="font-size:11px; font-weight:800; padding:4px 9px; border-radius:8px; background:var(--background); border:1px solid var(--border); color:var(--text-muted); white-space:nowrap;">Checking gateway...</span>
            <button type="button" class="btn btn-secondary btn-sm" style="white-space:nowrap;" onclick="window.renderAdminFeesManager(true)"><i class="fa-solid fa-arrows-rotate"></i> Refresh Fee Data</button>
          </div>
        </div>

        <div class="rp-saas-kpi-grid rp-fee-kpi-grid-5" style="margin:0;">
          <div class="rp-saas-kpi-card" style="border-top:3px solid #2563eb;">
            <span class="rp-saas-kpi-label">Published Plans</span>
            <span id="adm-kpi-published-plans-count" class="rp-saas-kpi-val mono-num" style="color:#2563eb;">${initialPublishedPlansCount}</span>
          </div>
          <div class="rp-saas-kpi-card" style="border-top:3px solid #059669;">
            <span class="rp-saas-kpi-label">Approved Revenue</span>
            <span class="rp-saas-kpi-val mono-num" style="color:#059669;">₹${approvedTotal.toLocaleString('en-IN')}</span>
          </div>
          <div class="rp-saas-kpi-card" style="border-top:3px solid #d97706;">
            <span class="rp-saas-kpi-label">Pending Approvals</span>
            <span class="rp-saas-kpi-val mono-num" style="color:${pendingRows.length > 0 ? '#d97706' : 'var(--secondary)'};">${pendingRows.length}</span>
          </div>
          <div class="rp-saas-kpi-card" style="border-top:3px solid #7c3aed;">
            <span class="rp-saas-kpi-label">Active Members</span>
            <span class="rp-saas-kpi-val mono-num" style="color:#7c3aed;">${activeMembersCount}</span>
          </div>
          <div class="rp-saas-kpi-card" style="border-top:3px solid #0284c7;">
            <span class="rp-saas-kpi-label">Active Coupons</span>
            <span class="rp-saas-kpi-val mono-num" style="color:#0284c7;">${(cfg.coupons || []).filter(c => c.active).length}</span>
          </div>
        </div>

        <div class="section-subtab-bar rp-fee-subtabs-nowrap" id="admin-fee-inner-subtab-bar" style="margin:0;">
          <span class="subtab-title-label" style="white-space:nowrap;">💳 Fee Workspace:</span>
          <button type="button" class="section-subtab-btn ${activeFeeTab === 'approvals' ? 'active' : ''}" data-fee-sub="approvals" onclick="window.switchAdminFeeSectionTab('approvals')">⏳ Approvals &amp; Published (${pendingRows.length} pending)</button>
          <button type="button" class="section-subtab-btn ${activeFeeTab === 'plans' ? 'active' : ''}" data-fee-sub="plans" onclick="window.switchAdminFeeSectionTab('plans')">👑 Member &amp; Batch Plans</button>
          <button type="button" class="section-subtab-btn ${activeFeeTab === 'upi' ? 'active' : ''}" data-fee-sub="upi" onclick="window.switchAdminFeeSectionTab('upi')">📲 UPI QR &amp; Coupons</button>
          <button type="button" class="section-subtab-btn ${activeFeeTab === 'ledger' ? 'active' : ''}" data-fee-sub="ledger" onclick="window.switchAdminFeeSectionTab('ledger')">🧾 Complete Fee Ledger</button>
          <button type="button" class="section-subtab-btn ${activeFeeTab === 'all' ? 'active' : ''}" data-fee-sub="all" onclick="window.switchAdminFeeSectionTab('all')">🌐 Show All</button>
        </div>

        <!-- Pending Student Payment Queue -->
        <div id="admin-fee-sec-approvals" class="card" style="margin:0; border-top:3px solid #f59e0b;">
          <h4 style="margin:0 0 10px 0; font-size:15px; color:var(--secondary);"><i class="fa-solid fa-clock-rotate-left" style="color:#d97706;"></i> Pending Student Payment Approvals (${pendingRows.length})</h4>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Receipt No</th>
                  <th>Student</th>
                  <th>Plan / Batch</th>
                  <th>Amount</th>
                  <th>UTR / Remarks</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>${pendingQueueHtml}</tbody>
            </table>
          </div>
        </div>

        <!-- Uploaded / Published Plans Directory (Edit / Delete / Included Batches / Attached Cycles) -->
        <div id="admin-fee-sec-directory" class="card" style="margin:0; border-top:3px solid #7c3aed;">
          <div id="adm-published-plans-directory-mount"></div>
        </div>

        <!-- Admin Fee Management Configuration Card -->
        <div id="admin-fee-sec-config" class="card" style="margin:0; border-top:3px solid var(--primary);">
          <div id="adm-upi-config-mount">${renderAdminUpiConfigInnerHtml(cfg)}</div>

          <!-- Multi-Plan Member Tiers Builder with Attached Monthly / Quarterly / Annual Cycles & Included Batches -->
          <div id="adm-fee-member-plans-block" style="margin-top:18px; padding-top:14px; border-top:1px solid var(--border);">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
              <div>
                <div style="font-size:13.5px; font-weight:800; color:#7c3aed;"><i class="fa-solid fa-crown"></i> Member Main Plans (Attached Monthly / Quarterly / Annual Cycles &amp; Included Batches)</div>
                <div style="font-size:11.5px; color:var(--text-muted);">Each Main Member Plan can attach multiple billing cycles (Monthly, Quarterly, Half-Yearly, Annual) and explicitly map which batches it unlocks.</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" onclick="window.addAdminMemberPlanRow()"><i class="fa-solid fa-plus"></i> Add Member Plan</button>
            </div>
            <div id="adm-member-plans-list" style="display:flex; flex-direction:column; gap:10px;"></div>
          </div>

          <!-- Multi-Plan Per-Batch Pricing Builder (with Monthly/Quarterly/Annual Presets & Installments Toggle) -->
          <div id="adm-fee-batch-plans-block" style="margin-top:18px; padding-top:14px; border-top:1px solid var(--border);">
            <div style="margin-bottom:10px;">
              <div style="font-size:13.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-layer-group" style="color:var(--primary);"></i> Per-Batch Pricing Plans (Monthly / Quarterly / Annual Tiers &amp; 2-Part Installments)</div>
              <div style="font-size:11.5px; color:var(--text-muted);">Configure one or more billing cycles per batch (or set ₹0 for Free batches). Each batch plan automatically unlocks its own batch plus RP-Trial.</div>
            </div>
            <div style="padding:10px 14px; border-radius:8px; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.28); font-size:12px; margin-bottom:10px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
              <span><strong style="color:#059669;">RP-Trial</strong> (Permanent Free Batch)</span>
              <span class="mono-num" style="font-weight:800; color:#059669;">₹0 · Lifetime Free Access for Every Student</span>
            </div>
            <div id="adm-batch-plans-builder"></div>
          </div>

          <!-- Promo & Discount Coupons Builder -->
          <div id="adm-fee-coupons-block" style="margin-top:18px; padding-top:14px; border-top:1px solid var(--border);">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
              <div>
                <div style="font-size:13.5px; font-weight:800; color:#059669;"><i class="fa-solid fa-tags"></i> Promo &amp; Discount Coupons</div>
                <div style="font-size:11.5px; color:var(--text-muted);">Create limited-time flat ₹ off or percentage % off coupon codes that students can apply before generating their UPI QR amount.</div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.addAdminCouponRow()"><i class="fa-solid fa-plus"></i> Add Coupon</button>
            </div>
            <div id="adm-coupons-list" style="display:flex; flex-direction:column; gap:8px;"></div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:16px; padding-top:12px; border-top:1px dashed var(--border);">
            <span style="font-size:11.5px; color:var(--text-muted);"><i class="fa-solid fa-circle-info" style="color:var(--primary);"></i> Individual buttons above edit local drafts. Click <strong>Save UPI, Plans &amp; Coupons</strong> to publish all changes together.</span>
            <button type="button" id="adm-save-fee-config-btn" class="btn btn-primary" onclick="window.saveAdminFeeConfiguration()">
              <i class="fa-solid fa-floppy-disk"></i> Save UPI, Plans &amp; Coupons
            </button>
          </div>
        </div>

        <!-- Complete Fee Ledger -->
        <div id="admin-fee-sec-ledger" class="card" style="margin:0;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
            <h4 style="margin:0; font-size:15px; color:var(--secondary);"><i class="fa-solid fa-receipt"></i> Complete Fee Ledger</h4>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.streamAdminFeeLedgerOneByOne()"><i class="fa-solid fa-arrows-rotate"></i> Refresh Ledger</button>
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Receipt No</th>
                  <th>Student</th>
                  <th>Plan / Batch</th>
                  <th>Amount / Balance</th>
                  <th>UTR / Mode</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th>Receipt</th>
                </tr>
              </thead>
              <tbody id="admin-fee-ledger-tbody"></tbody>
            </table>
          </div>
          <div id="admin-fee-ledger-pagination-bar" class="rp-admin-pagination-bar" style="display: none; justify-content: space-between; align-items: center; gap: 8px; margin-top: 12px; padding: 0 4px;">
            <button type="button" id="admin-fee-ledger-prev-btn" class="btn btn-secondary btn-sm" onclick="window.paginateAdminFeeLedger(-1)" disabled><i class="fa-solid fa-chevron-left"></i> Previous</button>
            <span id="admin-fee-ledger-page-indicator" class="rp-admin-page-indicator" style="font-size: 12.5px; font-weight: 700; color: var(--text-muted); font-variant-numeric: tabular-nums;">Page 1 of 1</span>
            <button type="button" id="admin-fee-ledger-next-btn" class="btn btn-secondary btn-sm" onclick="window.paginateAdminFeeLedger(1)" disabled>Next <i class="fa-solid fa-chevron-right"></i></button>
          </div>
        </div>
      </div>
    `;

    renderAdminFeeBuildersOnly();
    renderAdminLedgerRowsOnly();
    window.renderStaticStreamDoneFooter('admin-fee-ledger-tbody', ledger.length, 'fee record', window.streamAdminFeeLedgerOneByOne);
    window.switchAdminFeeSectionTab(activeFeeTab);
    fetchPaymentGatewayConfig().then((gwCfg) => {
      const badge = document.getElementById('adm-payment-gateway-status-badge');
      if (!badge) return;
      if (gwCfg && gwCfg.enabled) {
        badge.textContent = gwCfg.webhookConfigured
          ? '⚡ Razorpay Gateway & Webhook Active'
          : '⚡ Razorpay Gateway Active (Manual UPI Also On)';
        badge.style.color = '#047857';
        badge.style.borderColor = 'rgba(16,185,129,0.4)';
        badge.style.background = 'rgba(16,185,129,0.1)';
      } else {
        badge.textContent = '📲 Manual UPI Checking Active (Gateway Optional)';
        badge.style.color = 'var(--text-muted)';
      }
    }).catch(() => {});
  };

window.saveAdminFeeConfiguration = async function () {
    return rpWithActionLock('fee_config_save', 'adm-save-fee-config-btn', async () => {
    readAdminFeeBuilderInputsIntoState();
    const existingCfg = getResolvedFeeConfig();
    const btn = document.getElementById('adm-save-fee-config-btn');
    const upiEl = document.getElementById('adm-fee-upi-id');
    const payeeEl = document.getElementById('adm-fee-payee-name');
    const qrEl = document.getElementById('adm-fee-qr-url');
    const instrEl = document.getElementById('adm-fee-instructions');
    const upiId = upiEl ? String(upiEl.value || '').trim() : existingCfg.upiId;
    const payeeName = payeeEl ? String(payeeEl.value || 'Ranjan Pathshala').trim() : existingCfg.payeeName;
    const qrImageUrl = qrEl ? String(qrEl.value || '').trim() : existingCfg.qrImageUrl;
    const paymentInstructions = instrEl ? String(instrEl.value || '').trim() : existingCfg.paymentInstructions;

    const rawMemberPlans = (_adminFeeBuilderState && Array.isArray(_adminFeeBuilderState.memberPlans))
      ? _adminFeeBuilderState.memberPlans.filter((p) => String(p.name || '').trim())
      : [];
    const memberPlans = rawMemberPlans.map((p, idx) => {
      const billingOptions = normalizeMemberBillingOptionsClient(p, idx);
      const primary = billingOptions[0] || {
        amount: Math.max(0, Number(p.amount) || 0),
        validityDays: Math.max(1, Number(p.validityDays) || 365),
        allowInstallments: Boolean(p.allowInstallments),
        firstInstallmentPct: Math.max(20, Math.min(80, Number(p.firstInstallmentPct) || 50))
      };
      const incList = normalizeIncludedBatchesArray(p.includedBatchesList || p.includedBatches);
      return {
        id: String(p.id || `member_plan_${idx + 1}`).trim(),
        name: String(p.name || '').trim(),
        amount: primary.amount,
        validityDays: primary.validityDays,
        description: String(p.description || '').trim(),
        accessScope: String(p.accessScope || 'ALL_PAST_CURRENT_UPCOMING').trim(),
        includedBatches: incList.join(', '),
        includedBatchesList: incList,
        includeUpcoming: Boolean(p.includeUpcoming || p.accessScope === 'ALL_PAST_CURRENT_UPCOMING' || p.accessScope === 'CURRENT_AND_UPCOMING'),
        allowedModules: Array.isArray(p.allowedModules) ? p.allowedModules : [],
        includedBooks: normalizePlanIncludedBooks(p.includedBooks),
        allowInstallments: Boolean(primary.allowInstallments),
        firstInstallmentPercent: Math.max(20, Math.min(80, Number(primary.firstInstallmentPercent ?? primary.firstInstallmentPct ?? 50) || 50)),
        billingOptions
      };
    });

    const rawBatchPlans = (_adminFeeBuilderState && _adminFeeBuilderState.batchPlans) ? _adminFeeBuilderState.batchPlans : {};
    const batchPlans = {};
    Object.keys(rawBatchPlans).forEach((bName) => {
      const cleanBatch = String(bName || '').trim();
      if (!cleanBatch || cleanBatch.toLowerCase() === 'rp-trail') return;
      const tiers = Array.isArray(rawBatchPlans[bName]) ? rawBatchPlans[bName] : [];
      const fallbackBatchMods = (_adminFeeBuilderState && _adminFeeBuilderState.batchAllowedModules && Array.isArray(_adminFeeBuilderState.batchAllowedModules[bName]))
        ? _adminFeeBuilderState.batchAllowedModules[bName]
        : (Array.isArray(tiers[0]?.allowedModules) ? tiers[0].allowedModules : []);
      const fallbackBatchBooks = (_adminFeeBuilderState && _adminFeeBuilderState.batchIncludedBooks && Array.isArray(_adminFeeBuilderState.batchIncludedBooks[bName]))
        ? _adminFeeBuilderState.batchIncludedBooks[bName]
        : normalizePlanIncludedBooks(tiers[0]?.includedBooks);
      const cleanedTiers = tiers
        .filter((t) => t && (String(t.name || '').trim() || Number(t.amount) >= 0))
        .map((t, tIdx) => {
          const effSave = resolveEffectiveBatchPlanValidity(cleanBatch, t);
          const vDays = effSave.days;
          const cycle = effSave.cycle;
          const tierMods = Array.isArray(t.allowedModules) ? t.allowedModules : fallbackBatchMods;
          const tierBooks = (Array.isArray(t.includedBooks) && t.includedBooks.length > 0) ? t.includedBooks : fallbackBatchBooks;
          return {
            id: String(t.id || `bp_${cleanBatch.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${tIdx + 1}`),
            name: String(t.name || (cycle === 'Till Batch Validity' ? 'Till Batch Validity' : `${cycle} Plan`)).trim(),
            cycle,
            amount: Math.max(0, Number(t.amount) || 0),
            validityDays: vDays,
            allowInstallments: Boolean(t.allowInstallments),
            firstInstallmentPercent: Math.max(20, Math.min(80, Number(t.firstInstallmentPercent ?? t.firstInstallmentPct ?? 50) || 50)),
            allowedModules: Array.isArray(tierMods) ? tierMods : [],
            includedBooks: normalizePlanIncludedBooks(tierBooks),
            note: String(t.note || '').trim()
          };
        });
      if (cleanedTiers.length > 0) batchPlans[cleanBatch] = cleanedTiers;
    });

    const coupons = (_adminFeeBuilderState && Array.isArray(_adminFeeBuilderState.coupons))
      ? _adminFeeBuilderState.coupons.filter((c) => String(c.code || '').trim()).map((c) => {
          const tBatches = normalizeCouponTargetBatches(c.targetBatches || c.applicableBatches);
          return {
            ...c,
            targetBatches: tBatches,
            applicableBatches: tBatches
          };
        })
      : [];
    const legacyBatchFees = {};
    Object.keys(batchPlans).forEach((b) => {
      if (Array.isArray(batchPlans[b]) && batchPlans[b][0]) {
        legacyBatchFees[b] = {
          amount: batchPlans[b][0].amount,
          validityDays: batchPlans[b][0].validityDays,
          note: batchPlans[b][0].note || '',
          allowInstallments: Boolean(batchPlans[b][0].allowInstallments)
        };
      }
    });

    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mini-spin"></span> Saving...'; }
    try {
      const payload = {
        upiId,
        payeeName,
        qrImageUrl,
        paymentInstructions,
        memberPlans,
        batchPlans,
        coupons,
        memberFee: memberPlans[0] ? memberPlans[0].amount : 0,
        memberValidityDays: memberPlans[0] ? memberPlans[0].validityDays : 365,
        memberDescription: memberPlans[0] ? memberPlans[0].description : '',
        batchFees: legacyBatchFees
      };
      const res = await apiCall('saveFeeConfig', payload);
      if (res && res.success) {
        _adminEditingFocusKey = '';
        _adminUpiConfigEditing = false;
        portalState.adminData = portalState.adminData || {};
        portalState.globalData = portalState.globalData || {};
        portalState.adminData.feeConfig = res.feeConfig || payload;
        portalState.globalData.feeConfig = portalState.adminData.feeConfig;
        if (Array.isArray(res.instituteBatches)) {
          portalState.adminData.instituteBatches = res.instituteBatches;
          portalState.globalData.instituteBatches = res.instituteBatches;
        }
        if (res.batchMetaMap && typeof res.batchMetaMap === 'object') {
          portalState.adminData.batchMetaMap = res.batchMetaMap;
          portalState.globalData.batchMetaMap = res.batchMetaMap;
        }
        const customBatchInp = document.getElementById('adm-fee-custom-batch-name-input');
        if (customBatchInp) customBatchInp.value = '';
        if (typeof applyStudentPortalTabPermissions === 'function') {
          try { applyStudentPortalTabPermissions(); } catch (_permErr) {}
        }
        safeNotify('✅ UPI/QR, Member Plans, Attached Billing Cycles, Batch Plans & Coupons saved successfully!');
        await window.renderAdminFeesManager(false);
      } else {
        safeNotify((res && res.message) || 'Failed to save fee settings.');
      }
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save UPI, Plans &amp; Coupons'; }
    }
    });
  };

window.adminApproveMemberFeeWithScope = function (receiptNo, userId, studentName, planName, validityDays) {
    if (typeof window.openAdminMemberAccessModal === 'function') {
      const cfg = getResolvedFeeConfig();
      const targetPlanLc = String(planName || '').trim().toLowerCase();
      const matched = (cfg.memberPlans || []).find((p) => {
        const nm = String(p.name || '').trim().toLowerCase();
        if (!nm) return false;
        return nm === targetPlanLc
          || targetPlanLc.startsWith(nm + ' —')
          || targetPlanLc.startsWith(nm + ' -')
          || targetPlanLc.startsWith(nm + ' (');
      });
      const matchedMods = matched && Array.isArray(matched.allowedModules) && matched.allowedModules.length > 0
        ? buildStudentTabsWithSpecialCourses(matched.allowedModules)
        : undefined;
      window.openAdminMemberAccessModal(userId, studentName, {
        pendingReceiptNo: receiptNo,
        planName: planName,
        mainPlanName: matched ? matched.name : planName,
        validityDays: validityDays || (matched ? matched.validityDays : 365),
        accessScope: matched ? matched.accessScope : 'ALL_PAST_CURRENT_UPCOMING',
        includedBatches: matched ? matched.includedBatches : '',
        includeUpcoming: matched ? matched.includeUpcoming : true,
        studentTabPermissions: matchedMods
      });
    } else {
      window.adminVerifyFeePayment(receiptNo, 'approve');
    }
  };

window.adminVerifyFeePayment = async function (receiptNo, decision, reasonInputId) {
    if (!receiptNo) return;
    return rpWithActionLock(`fee_verify_${receiptNo}`, null, async () => {
    const isApprove = decision === 'approve';
    const customReason = reasonInputId ? String(document.getElementById(reasonInputId)?.value || '').trim() : '';
    const remarks = isApprove
      ? 'Approved & Activated by Admin'
      : (customReason || 'Rejected by Admin (UTR not matched)');
    const res = await apiCall('verifyFeePayment', {
      receiptNo,
      decision: isApprove ? 'approve' : 'reject',
      remarks
    });
    if (res && res.success) {
      if (isApprove && typeof window.dispatchAutoCommunityJoinInvites === 'function') {
        try {
          const ledger = (portalState.adminData && Array.isArray(portalState.adminData.feeLedger)) ? portalState.adminData.feeLedger : [];
          const rec = ledger.find(r => String(r.ReceiptNo || r.receiptNo || '') === String(receiptNo));
          if (rec) {
            const bName = String(rec.Batch || rec.batch || '').trim();
            const uid = String(rec.UserID || rec.userId || '').trim();
            const uObj = (portalState.adminData && Array.isArray(portalState.adminData.users))
              ? portalState.adminData.users.find(u => String(u.UserID || u.userId || '') === uid)
              : null;
            if (bName && uid) {
              window.dispatchAutoCommunityJoinInvites({
                reason: 'batch_added',
                userId: uid,
                userName: String(rec.StudentName || rec.studentName || (uObj && (uObj.Name || uObj.name)) || uid),
                email: String((uObj && (uObj.Email || uObj.email)) || ''),
                mobile: String((uObj && (uObj.Mobile || uObj.mobile)) || ''),
                batches: bName.split(',').map(s => s.trim()).filter(Boolean)
              });
            }
          }
        } catch (_invErr) {}
      }
      safeNotify(res.message || (isApprove ? '✅ Payment Approved & Access Activated!' : 'Payment Marked Rejected.'));
      await window.renderAdminFeesManager(true);
      if (typeof loadAdminData === 'function') loadAdminData(true);
    } else {
      safeNotify((res && res.message) || 'Failed To Update Fee Verification Status.');
    }
    });
  };

if (typeof window.rpSanitizeUrl !== 'function') {
    window.rpSanitizeUrl = function (rawUrl) {
      const s = String(rawUrl || '').trim();
      if (!s) return '#';
      if (/^https?:\/\//i.test(s) || s.startsWith('/')) return s;
      return '#';
    };
  }



export function initRpHeaderAndSpotlightEffects() {
    if (typeof window === 'undefined' || window.__rpHeaderSpotlightBound) return;
    window.__rpHeaderSpotlightBound = true;

    const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
    if (typeof syncPublicHeaderThemeToggle === 'function') {
      syncPublicHeaderThemeToggle(currentTheme);
    }

    // Subtle pointer-tracked spotlight effect on cards (desktop pointer devices only)
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
    if (!prefersReduced && finePointer) {
      let rafPending = false;
      let lastEvent = null;
      document.addEventListener('pointermove', (e) => {
        lastEvent = e;
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          if (!lastEvent) return;
          const card = lastEvent.target && lastEvent.target.closest
            ? lastEvent.target.closest('.card, .material-card')
            : null;
          if (!card) return;
          card.classList.add('rp-spotlight-card');
          const rect = card.getBoundingClientRect();
          card.style.setProperty('--mx', (lastEvent.clientX - rect.left) + 'px');
          card.style.setProperty('--my', (lastEvent.clientY - rect.top) + 'px');
        });
      }, { passive: true });
    }

    // Keyboard Escape closes nav drawer on mobile/tablet
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const nav = document.getElementById('main-nav-tabs');
        if (nav && nav.classList.contains('menu-open') && window.innerWidth < 1024 && typeof closeAllDeviceNavMenu === 'function') {
          closeAllDeviceNavMenu(true);
        }
      }
    });
  }

onDomReady(() => {
    window.resetBannerPromoCardSelection();
    window.toggleAutoScrollBehaviorField();
    mountServerPaginationToolbar();
    window.populateMonitorCandidatesForSelectedBatch();
    initRpHeaderAndSpotlightEffects();
    setTimeout(() => {
      window.initRpScrollRevealAnimations(document);
      window.initExpandableSearchControls(document);
    }, 60);
  });
