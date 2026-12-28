// @ts-nocheck
/**
 * Student Portal UX Enhancements (Zero-HTML-Storage Module)
 * All preferences, resume positions, and reading presets live strictly in
 * JavaScript memory or localStorage — never in HTML attributes, hidden inputs,
 * or inline script blobs.
 *
 * Covers:
 *  - #1  Live connectivity banner (offline/reconnected + Retry)
 *  - #2  Stale-backend 12s timeout guard on login & test submission
 *  - #3  Weekly Accuracy & WPM sparkline chart on Dashboard
 *  - #4  Practice streak & best-streak badge (computed from real testHistory)
 *  - #6  Optional 3-2-1 soft Web Audio cue before dictation playback
 *  - #7  Remember last audio playback speed & volume
 *  - #8  Scorecard side-by-side mistake highlight filter
 *  - #10 PDF last-page resume
 *  - #11 Video lecture playback speed memory & resume timestamp
 *  - #13 CBT "Flagged Only" quick review button (cycles review/answered_review)
 *  - #14 Accessible A- / A / A+ font-size & line-spacing presets
 *  - #15 First-time 3-step onboarding checklist (auto-hides once complete)
 *
 * Explicitly skipped per user request: #5 (Audio WPM filter chips), #9 (Warm-up drill).
 */

import { portalState } from '../core/state.ts';
import { escapeHtml } from './formatting.ts';

const AUDIO_PREFS_KEY = 'rp_audio_prefs_v1';
const CUE_321_KEY = 'rp_dictation_321_cue_v1';
const PDF_PAGE_KEY = 'rp_pdf_last_page_v1';
const VIDEO_SPEED_KEY = 'rp_video_speed_pref_v1';
const VIDEO_RESUME_KEY = 'rp_video_resume_v1';
const READING_PRESET_KEY = 'rp_reading_preset_v1';
const WEAK_REVIEWED_KEY = 'rp_weak_reviewed_once_v1';
const ONBOARD_DISMISSED_KEY = 'rp_onboarding_dismissed_v1';

// Pure in-memory runtime state (never persisted to DOM/HTML)
const _runtime = {
  slowTimers: new Map(),
  cueActive: false,
  cueTimeoutIds: [],
  activeMistakeFilter: 'all',
  pdfResumeHintShownFor: new Set(),
  videoSaveTimestamps: new Map(),
  cbtFlagCursor: -1
};

function _readJson(key, fallback) {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch (_e) {
    return fallback;
  }
}

function _writeJson(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (_e) {}
}

function _getHistoryList() {
  const candidates = [
    portalState.allTestHistoryList,
    portalState.globalData?.userHistory,
    portalState.globalData?.history,
    portalState.globalData?.testHistory,
    portalState.testHistoryData
  ];
  for (let i = 0; i < candidates.length; i++) {
    if (Array.isArray(candidates[i]) && candidates[i].length > 0) {
      return candidates[i];
    }
  }
  return [];
}

function _parseHistoryDate(rec) {
  const raw = rec?.Date || rec?.date || rec?.Timestamp || rec?.timestamp || rec?.SubmittedAt || rec?.submittedAt || '';
  if (!raw) return null;
  const str = String(raw).trim();
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  const dt = new Date(ms);
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function _dayKey(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function _normalizeMediaKey(raw) {
  return String(raw || '').trim().toLowerCase().slice(0, 180);
}

/* =========================================================
 * #1 LIVE CONNECTIVITY BANNER
 * ========================================================= */
let _netHideTimer = null;

function _ensureNetBannerEl() {
  let el = document.getElementById('rp-net-status-banner');
  if (!el && typeof document !== 'undefined' && document.body) {
    el = document.createElement('div');
    el.id = 'rp-net-status-banner';
    el.className = 'rp-net-status-banner';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  return el;
}

export function updateLiveConnectivityBanner(state = null) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const el = _ensureNetBannerEl();
  if (!el) return;
  if (_netHideTimer) {
    clearTimeout(_netHideTimer);
    _netHideTimer = null;
  }
  const online = state === 'online' ? true : (state === 'offline' ? false : navigator.onLine !== false);
  if (!online) {
    el.className = 'rp-net-status-banner is-visible is-offline';
    el.innerHTML = `<span class="rp-net-msg"><i class="fa-solid fa-wifi" aria-hidden="true"></i> You are offline — typed answers stay saved locally.</span>
      <button type="button" class="rp-net-retry-btn" id="rp-net-retry-btn">Retry</button>`;
    const btn = el.querySelector('#rp-net-retry-btn');
    if (btn) {
      btn.onclick = () => {
        if (navigator.onLine === false) {
          if (typeof window.showToast === 'function') window.showToast('Still offline — please check your connection.');
          return;
        }
        updateLiveConnectivityBanner('online');
        if (typeof window.flushFailedSubmissionQueue === 'function') window.flushFailedSubmissionQueue();
        if (typeof window.retryLoadCatalogTab === 'function' && portalState.activeTab) {
          window.retryLoadCatalogTab(portalState.activeTab);
        }
      };
    }
  } else if (state === 'online') {
    el.className = 'rp-net-status-banner is-visible is-online';
    el.innerHTML = `<span class="rp-net-msg"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Back online — syncing ready.</span>`;
    _netHideTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, 2800);
  } else {
    el.classList.remove('is-visible');
  }
}

/* =========================================================
 * #2 STALE-BACKEND 12s TIMEOUT GUARD (LOGIN & TEST SUBMIT)
 * ========================================================= */
export function startSlowBackendGuard(kind, opts = {}) {
  const key = String(kind || 'generic');
  clearSlowBackendGuard(key);
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : (key === 'login' ? 20000 : 12000);
  const timerId = setTimeout(() => {
    _runtime.slowTimers.delete(key);
    let banner = document.getElementById(`rp-slow-guard-${key}`);
    if (!banner && typeof document !== 'undefined' && document.body) {
      banner = document.createElement('div');
      banner.id = `rp-slow-guard-${key}`;
      banner.className = 'rp-slow-guard-banner';
      banner.setAttribute('role', 'alert');
      document.body.appendChild(banner);
    }
    if (!banner) return;
    const msg = key === 'login'
      ? 'Still connecting to sign you in — you can keep waiting or retry.'
      : 'Server is taking longer than usual. Your typed text and result are safely queued locally.';
    banner.innerHTML = `<span class="rp-slow-guard-text"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i> ${escapeHtml(msg)}</span>
      <span class="rp-slow-guard-actions">
        <button type="button" class="rp-slow-btn is-retry" id="rp-slow-retry-${key}">Retry Now</button>
        <button type="button" class="rp-slow-btn" id="rp-slow-dismiss-${key}" aria-label="Dismiss">&times;</button>
      </span>`;
    banner.classList.add('is-visible');
    const retryBtn = banner.querySelector(`#rp-slow-retry-${key}`);
    if (retryBtn) {
      retryBtn.onclick = () => {
        clearSlowBackendGuard(key);
        if (typeof opts.onRetry === 'function') {
          opts.onRetry();
        } else if (key === 'login' && typeof window.handleLoginSubmit === 'function') {
          portalState._loginInProgress = false;
          window.handleLoginSubmit();
        } else if (typeof window.flushFailedSubmissionQueue === 'function') {
          window.flushFailedSubmissionQueue();
        }
      };
    }
    const dismissBtn = banner.querySelector(`#rp-slow-dismiss-${key}`);
    if (dismissBtn) dismissBtn.onclick = () => clearSlowBackendGuard(key);
  }, timeoutMs);
  _runtime.slowTimers.set(key, timerId);
}

export function clearSlowBackendGuard(kind) {
  const key = String(kind || 'generic');
  const existing = _runtime.slowTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    _runtime.slowTimers.delete(key);
  }
  const banner = typeof document !== 'undefined' ? document.getElementById(`rp-slow-guard-${key}`) : null;
  if (banner) banner.remove();
}

/* =========================================================
 * #3 WEEKLY ACCURACY & WPM SPARKLINE + #4 STREAK + #15 CHECKLIST
 * ========================================================= */
export function computeStudyStreaks(historyList = null) {
  const hist = Array.isArray(historyList) ? historyList : _getHistoryList();
  const daySet = new Set();
  for (let i = 0; i < hist.length; i++) {
    const dt = _parseHistoryDate(hist[i]);
    if (dt) daySet.add(_dayKey(dt));
  }
  if (daySet.size === 0) return { current: 0, best: 0, activeDays: 0 };

  const sortedDays = Array.from(daySet).sort();
  let best = 1;
  let run = 1;
  for (let i = 1; i < sortedDays.length; i++) {
    const prev = Date.parse(sortedDays[i - 1] + 'T00:00:00');
    const cur = Date.parse(sortedDays[i] + 'T00:00:00');
    const diffDays = Math.round((cur - prev) / 86400000);
    if (diffDays === 1) {
      run++;
      if (run > best) best = run;
    } else if (diffDays > 1) {
      run = 1;
    }
  }

  let current = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (!daySet.has(_dayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (daySet.has(_dayKey(cursor))) {
    current++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { current, best, activeDays: daySet.size };
}

function _buildWeeklySparklineSvg(points) {
  const w = 320;
  const h = 92;
  const padL = 24;
  const padR = 14;
  const padT = 10;
  const padB = 22;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const maxWpm = Math.max(40, ...points.map((p) => p.avgWpm || 0));
  const xFor = (i) => padL + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const yAcc = (v) => padT + innerH - (Math.max(0, Math.min(100, v)) / 100) * innerH;
  const yWpm = (v) => padT + innerH - (Math.max(0, v) / maxWpm) * innerH;

  const accPoints = points.map((p, i) => (p.count > 0 ? `${xFor(i).toFixed(1)},${yAcc(p.avgAcc).toFixed(1)}` : null)).filter(Boolean);
  const wpmPoints = points.map((p, i) => (p.count > 0 ? `${xFor(i).toFixed(1)},${yWpm(p.avgWpm).toFixed(1)}` : null)).filter(Boolean);

  const accLine = accPoints.length >= 2 ? `<polyline fill="none" stroke="#10b981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${accPoints.join(' ')}" />` : '';
  const wpmLine = wpmPoints.length >= 2 ? `<polyline fill="none" stroke="#2563eb" stroke-width="2.2" stroke-dasharray="4 2" stroke-linecap="round" stroke-linejoin="round" points="${wpmPoints.join(' ')}" />` : '';
  const dots = points.map((p, i) => {
    if (p.count === 0) return '';
    return `<circle cx="${xFor(i).toFixed(1)}" cy="${yAcc(p.avgAcc).toFixed(1)}" r="3" fill="#10b981"><title>${p.label}: ${p.avgAcc}% acc</title></circle>
      <circle cx="${xFor(i).toFixed(1)}" cy="${yWpm(p.avgWpm).toFixed(1)}" r="3" fill="#2563eb"><title>${p.label}: ${p.avgWpm} WPM</title></circle>`;
  }).join('');
  const labels = points.map((p, i) => `<text x="${xFor(i).toFixed(1)}" y="${h - 6}" text-anchor="middle" class="rp-spark-label">${escapeHtml(p.label)}</text>`).join('');

  return `<svg viewBox="0 0 ${w} ${h}" class="rp-spark-svg" role="img" aria-label="7-day accuracy and WPM trend">
    <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" class="rp-spark-grid" />
    <line x1="${padL}" y1="${padT + innerH / 2}" x2="${w - padR}" y2="${padT + innerH / 2}" class="rp-spark-grid" />
    <line x1="${padL}" y1="${padT + innerH}" x2="${w - padR}" y2="${padT + innerH}" class="rp-spark-grid" />
    ${accLine}
    ${wpmLine}
    ${dots}
    ${labels}
  </svg>`;
}

export function markWeakWordsReviewedOnce() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(WEAK_REVIEWED_KEY, '1');
  } catch (_e) {}
  renderDashboardInsightsAndChecklist();
}

export function dismissOnboardingChecklist() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(ONBOARD_DISMISSED_KEY, '1');
  } catch (_e) {}
  const el = document.getElementById('rp-onboard-checklist-card');
  if (el) el.remove();
}

export function renderDashboardInsightsAndChecklist() {
  const hub = document.getElementById('rp-dashboard-personal-hub');
  if (!hub || !hub.parentElement) return;
  const hist = _getHistoryList();
  const streaks = computeStudyStreaks(hist);

  // Keep Streak display unified on the hero #dash-welcome-streak-pill (avoid duplicate streak badges on Dashboard)
  const existingDupBadge = document.getElementById('rp-dash-streak-inline');
  if (existingDupBadge) existingDupBadge.remove();
  const heroStreakPill = document.getElementById('dash-welcome-streak-pill');
  if (heroStreakPill) {
    heroStreakPill.title = `Current Streak: ${streaks.current} day(s) · Personal Best: ${streaks.best} day(s)`;
  }

  // Create or refresh #rp-dashboard-insights-strip directly after #rp-dashboard-personal-hub
  let strip = document.getElementById('rp-dashboard-insights-strip');
  if (!strip) {
    strip = document.createElement('div');
    strip.id = 'rp-dashboard-insights-strip';
    strip.className = 'rp-dash-insights-strip';
    hub.insertAdjacentElement('afterend', strip);
  }

  // Build 7-day buckets from real testHistory
  const buckets = [];
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const bucketMap = new Map();
  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date();
    dt.setHours(0, 0, 0, 0);
    dt.setDate(dt.getDate() - offset);
    const k = _dayKey(dt);
    const b = { key: k, label: offset === 0 ? 'Today' : dayNames[dt.getDay()], accSum: 0, wpmSum: 0, accCount: 0, wpmCount: 0, count: 0 };
    buckets.push(b);
    bucketMap.set(k, b);
  }
  for (let i = 0; i < hist.length; i++) {
    const h = hist[i];
    const dt = _parseHistoryDate(h);
    if (!dt) continue;
    const b = bucketMap.get(_dayKey(dt));
    if (!b) continue;
    b.count++;
    const rawAcc = parseFloat(String(h?.AccuracyPercentage ?? h?.accuracyPercentage ?? h?.Accuracy ?? h?.accuracy ?? '').replace(/[^0-9.\-]/g, ''));
    if (Number.isFinite(rawAcc) && rawAcc >= 0 && rawAcc <= 100) { b.accSum += rawAcc; b.accCount++; }
    const rawWpm = parseFloat(String(h?.NetSpeed ?? h?.netSpeed ?? h?.NetWPM ?? h?.netWpm ?? '').replace(/[^0-9.\-]/g, ''));
    if (Number.isFinite(rawWpm) && rawWpm >= 0 && rawWpm < 300) { b.wpmSum += rawWpm; b.wpmCount++; }
  }
  const points = buckets.map((b) => ({
    label: b.label,
    count: b.count,
    avgAcc: b.accCount > 0 ? Math.round(b.accSum / b.accCount) : 0,
    avgWpm: b.wpmCount > 0 ? Math.round(b.wpmSum / b.wpmCount) : 0
  }));
  const totalWeekTests = points.reduce((s, p) => s + p.count, 0);
  const activeWeekDaysAcc = points.filter((p) => p.count > 0 && p.avgAcc > 0);
  const activeWeekDaysWpm = points.filter((p) => p.count > 0 && p.avgWpm > 0);
  const weekAvgAcc = activeWeekDaysAcc.length > 0
    ? Math.round(activeWeekDaysAcc.reduce((s, p) => s + p.avgAcc, 0) / activeWeekDaysAcc.length)
    : 0;
  const weekAvgWpm = activeWeekDaysWpm.length > 0
    ? Math.round(activeWeekDaysWpm.reduce((s, p) => s + p.avgWpm, 0) / activeWeekDaysWpm.length)
    : 0;
  const todayPt = points[points.length - 1];
  let deltaBadgeHtml = '';
  if (todayPt && todayPt.count > 0 && (weekAvgWpm > 0 || weekAvgAcc > 0)) {
    const parts = [];
    if (todayPt.avgWpm > 0 && weekAvgWpm > 0) {
      const dWpm = todayPt.avgWpm - weekAvgWpm;
      const cls = dWpm > 0 ? 'is-up' : (dWpm < 0 ? 'is-down' : 'is-flat');
      const arrow = dWpm > 0 ? '↑ +' : (dWpm < 0 ? '↓ ' : '→ ');
      parts.push(`<span class="rp-delta-pill ${cls} mono-num" title="Today avg ${todayPt.avgWpm} WPM vs 7-day avg ${weekAvgWpm} WPM">${arrow}${dWpm} WPM</span>`);
    }
    if (todayPt.avgAcc > 0 && weekAvgAcc > 0) {
      const dAcc = todayPt.avgAcc - weekAvgAcc;
      const cls = dAcc > 0 ? 'is-up' : (dAcc < 0 ? 'is-down' : 'is-flat');
      const arrow = dAcc > 0 ? '↑ +' : (dAcc < 0 ? '↓ ' : '→ ');
      parts.push(`<span class="rp-delta-pill ${cls} mono-num" title="Today avg ${todayPt.avgAcc}% vs 7-day avg ${weekAvgAcc}%">${arrow}${dAcc}% Acc</span>`);
    }
    if (parts.length > 0) {
      deltaBadgeHtml = `<div class="rp-delta-row"><span class="rp-delta-label">Today vs. 7-day avg:</span>${parts.join('')}</div>`;
    }
  }

  const trendHtml = `
    <div class="rp-hub-card rp-spark-card">
      <div class="rp-hub-head">
        <strong><i class="fa-solid fa-chart-line" aria-hidden="true"></i> 7-Day Speed &amp; Accuracy Trend</strong>
        <span class="rp-spark-legend">
          <span><i class="rp-dot-acc"></i> Accuracy %</span>
          <span><i class="rp-dot-wpm"></i> Net WPM</span>
        </span>
      </div>
      ${deltaBadgeHtml}
      ${totalWeekTests > 0
        ? _buildWeeklySparklineSvg(points)
        : '<div class="rp-hub-empty">Complete your first test this week to see your daily Accuracy &amp; WPM trend.</div>'}
    </div>
  `;

  // #15 First-time 3-step onboarding checklist (auto-hides when complete or dismissed)
  let dismissed = false;
  let weakDone = false;
  try {
    dismissed = localStorage.getItem(ONBOARD_DISMISSED_KEY) === '1';
    weakDone = localStorage.getItem(WEAK_REVIEWED_KEY) === '1';
  } catch (_e) {}
  const cu = portalState.currentUser || {};
  const hasBatch = Boolean(String(cu.batch || '').trim() && String(cu.batch || '').trim() !== '-');
  const hasTest = hist.length > 0;
  const allDone = hasBatch && hasTest && weakDone;

  const primaryOnboarding = typeof document !== 'undefined' ? document.getElementById('dash-onboarding-checklist-card') : null;
  const primaryOnboardingVisible = Boolean(
    primaryOnboarding &&
    primaryOnboarding.style.display !== 'none' &&
    primaryOnboarding.innerHTML.trim().length > 0
  );

  let checklistHtml = '';
  if (!dismissed && !allDone && hist.length < 3 && !primaryOnboardingVisible) {
    checklistHtml = `
      <div id="rp-onboard-checklist-card" class="rp-hub-card rp-onboard-card">
        <div class="rp-hub-head">
          <strong><i class="fa-solid fa-list-check" aria-hidden="true"></i> Quick Start Checklist</strong>
          <button type="button" class="rp-hub-clear-link" onclick="window.dismissOnboardingChecklist && window.dismissOnboardingChecklist()">Hide</button>
        </div>
        <div class="rp-onboard-steps">
          <button type="button" class="rp-onboard-step${hasBatch ? ' is-done' : ''}" onclick="window.navigateTo && window.navigateTo('buy-plans', true, true)">
            <i class="fa-solid ${hasBatch ? 'fa-circle-check' : 'fa-circle'}" aria-hidden="true"></i>
            <span>1. Pick a batch or explore free practice</span>
          </button>
          <button type="button" class="rp-onboard-step${hasTest ? ' is-done' : ''}" onclick="window.navigateTo && window.navigateTo('audio', true, true)">
            <i class="fa-solid ${hasTest ? 'fa-circle-check' : 'fa-circle'}" aria-hidden="true"></i>
            <span>2. Complete 1 audio dictation or typing test</span>
          </button>
          <button type="button" class="rp-onboard-step${weakDone ? ' is-done' : ''}" onclick="window.markWeakWordsReviewedOnce && window.markWeakWordsReviewedOnce(); window.navigateTo && window.navigateTo('words', true, true)">
            <i class="fa-solid ${weakDone ? 'fa-circle-check' : 'fa-circle'}" aria-hidden="true"></i>
            <span>3. Review weak words &amp; shorthand outlines</span>
          </button>
        </div>
      </div>
    `;
  }
  strip.innerHTML = trendHtml + checklistHtml;
  strip.classList.toggle('has-checklist', Boolean(checklistHtml));
}

/* =========================================================
 * #6 OPTIONAL 3-2-1 AUDIO CUE BEFORE DICTATION
 * ========================================================= */
export function isDictation321CueEnabled() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(CUE_321_KEY) === '1';
  } catch (_e) {
    return false;
  }
}

export function toggleDictation321Cue(checked) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(CUE_321_KEY, checked ? '1' : '0');
  } catch (_e) {}
  if (typeof window.showToast === 'function') {
    window.showToast(checked ? '3-2-1 start cue enabled before dictation playback.' : '3-2-1 start cue turned off.');
  }
}

export function cancel321Cue() {
  _runtime.cueActive = false;
  if (typeof window !== 'undefined') window.__rpCue321Active = false;
  while (_runtime.cueTimeoutIds.length > 0) {
    clearTimeout(_runtime.cueTimeoutIds.pop());
  }
}

function _playSoftTone(freqHz, durationSec, volume = 0.14) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = window.__rpSoftCueAudioCtx || new AudioCtx();
    window.__rpSoftCueAudioCtx = ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freqHz;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, Math.min(0.25, volume)), ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + durationSec + 0.02);
  } catch (_e) {}
}

export function runOptional321CueThen(onDone) {
  if (!isDictation321CueEnabled() || window.activeScheduledLiveTestObj || window.__rpPreBeepInProgress) {
    if (typeof onDone === 'function') onDone();
    return false;
  }
  cancel321Cue();
  _runtime.cueActive = true;
  if (typeof window !== 'undefined') window.__rpCue321Active = true;
  const statusBadge = document.getElementById('stenoshala-audio-verify-status');
  const prefs = getSavedAudioPrefs();
  const vol = Math.min(0.22, Math.max(0.05, Number(prefs.volume ?? 0.85) * 0.18));
  const steps = [
    { delay: 0, label: '3…', freq: 660 },
    { delay: 700, label: '2…', freq: 740 },
    { delay: 1400, label: '1…', freq: 820 },
    { delay: 2050, label: 'Start!', freq: 1080, done: true }
  ];
  steps.forEach((st) => {
    const id = setTimeout(() => {
      if (!_runtime.cueActive) return;
      _playSoftTone(st.freq, st.done ? 0.24 : 0.14, vol);
      if (statusBadge && !st.done) {
        statusBadge.style.color = '#d97706';
        statusBadge.textContent = '';
        const bellIcon = document.createElement('i');
        bellIcon.className = 'fa-solid fa-bell';
        bellIcon.setAttribute('aria-hidden', 'true');
        statusBadge.appendChild(bellIcon);
        statusBadge.appendChild(document.createTextNode(` Get ready: ${st.label}`));
      }
      if (st.done) {
        _runtime.cueActive = false;
        if (typeof window !== 'undefined') window.__rpCue321Active = false;
        if (typeof onDone === 'function') onDone();
      }
    }, st.delay);
    _runtime.cueTimeoutIds.push(id);
  });
  return true;
}

export function injectDictation321CueControl() {
  const host = document.getElementById('rp-dictation-speed-voice-controls');
  if (!host || document.getElementById('rp-dict-321-cue-label')) return;
  const label = document.createElement('label');
  label.id = 'rp-dict-321-cue-label';
  label.className = 'rp-audio-default-toggle rp-dict-cue-pill';
  label.title = 'Play soft 3-2-1 audio cue before dictation starts';
  label.innerHTML = `<input type="checkbox" id="rp-dict-321-cue-chk"${isDictation321CueEnabled() ? ' checked' : ''}><span>3-2-1 Cue</span>`;
  const chk = label.querySelector('input');
  if (chk) chk.onchange = () => toggleDictation321Cue(chk.checked);
  host.appendChild(label);
}

/* =========================================================
 * #7 REMEMBER LAST AUDIO PLAYBACK SPEED & VOLUME
 * ========================================================= */
export function getSavedAudioPrefs() {
  const p = _readJson(AUDIO_PREFS_KEY, {});
  return {
    volume: Number.isFinite(Number(p.volume)) ? Math.max(0, Math.min(1, Number(p.volume))) : 1,
    rate: Number.isFinite(Number(p.rate)) ? Math.max(0.5, Math.min(3.0, Number(p.rate))) : 1
  };
}

export function saveAudioPref(patch) {
  const cur = getSavedAudioPrefs();
  _writeJson(AUDIO_PREFS_KEY, { ...cur, ...patch });
  if (typeof window !== 'undefined' && typeof window.syncUserCloudStateToBackend === 'function') {
    window.syncUserCloudStateToBackend({}, false);
  }
}

export function bindAudioPrefsToElement(audioEl) {
  if (!audioEl || audioEl._rpPrefsBound) return;
  audioEl._rpPrefsBound = true;
  const prefs = getSavedAudioPrefs();
  const fxPrefs = typeof window.getAudioVoiceFxPrefs === 'function' ? window.getAudioVoiceFxPrefs() : null;
  if (!fxPrefs || fxPrefs.volumePercent <= 100) {
    try { audioEl.volume = prefs.volume; } catch (_e) {}
  } else {
    try { audioEl.volume = 1; } catch (_e) {}
  }
  audioEl.addEventListener('volumechange', () => {
    const activeFx = typeof window.getAudioVoiceFxPrefs === 'function' ? window.getAudioVoiceFxPrefs() : null;
    if (activeFx && activeFx.volumePercent > 100) return;
    saveAudioPref({ volume: Math.round(audioEl.volume * 100) / 100 });
  });
  audioEl.addEventListener('ratechange', () => {
    if (!window.activeScheduledLiveTestObj && audioEl.playbackRate >= 0.5 && audioEl.playbackRate <= 3.0) {
      saveAudioPref({ rate: Math.round(audioEl.playbackRate * 100) / 100 });
    }
  });
}

/* =========================================================
 * #8 SCORECARD SIDE-BY-SIDE MISTAKE HIGHLIGHT FILTER
 * ========================================================= */
export function applyScorecardMistakeFilter(mode = 'all') {
  _runtime.activeMistakeFilter = String(mode || 'all');
  const grid = document.getElementById('comparison-passage-grid');
  if (!grid) return;
  const buttons = document.querySelectorAll('#rp-sc-mistake-filter-bar .rp-mf-btn');
  buttons.forEach((b) => b.classList.toggle('active', b._rpFilterMode === _runtime.activeMistakeFilter));

  const spans = grid.querySelectorAll('.watermark-text-container span');
  spans.forEach((sp) => {
    const title = String(sp.getAttribute('title') || '').toLowerCase();
    const isErr = Boolean(title && (
      title.includes('error') || title.includes('mistake') || title.includes('omission') ||
      title.includes('left') || title.includes('extra') || title.includes('wrong') ||
      title.includes('punct') || title.includes('capitalization') || title.includes('verb') ||
      title.includes('singular')
    ));
    if (_runtime.activeMistakeFilter === 'all') {
      sp.classList.remove('rp-mf-dim', 'rp-mf-focus');
      return;
    }
    let matches = false;
    if (_runtime.activeMistakeFilter === 'omission') {
      matches = title.includes('left') || title.includes('omission');
    } else if (_runtime.activeMistakeFilter === 'wrong') {
      matches = title.includes('wrong word') || title.includes('extra');
    } else if (_runtime.activeMistakeFilter === 'spelling') {
      matches = title.includes('spelling');
    } else if (_runtime.activeMistakeFilter === 'grammar') {
      matches = title.includes('punct') || title.includes('capitalization') || title.includes('verb') || title.includes('singular');
    }
    sp.classList.toggle('rp-mf-dim', !matches);
    sp.classList.toggle('rp-mf-focus', matches && isErr);
  });
}

export function injectScorecardMistakeFilterBar() {
  const legend = document.getElementById('comparison-error-legend-bar');
  if (!legend || document.getElementById('rp-sc-mistake-filter-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'rp-sc-mistake-filter-bar';
  bar.className = 'rp-mf-bar';
  const defs = [
    { key: 'all', label: 'All' },
    { key: 'omission', label: 'Omissions' },
    { key: 'wrong', label: 'Substitutions / Extra' },
    { key: 'spelling', label: 'Spelling' },
    { key: 'grammar', label: 'Grammar & Punct.' }
  ];
  const lbl = document.createElement('span');
  lbl.className = 'rp-mf-label';
  lbl.innerHTML = '<i class="fa-solid fa-filter" aria-hidden="true"></i> Focus:';
  bar.appendChild(lbl);
  defs.forEach((d) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rp-mf-btn' + (d.key === 'all' ? ' active' : '');
    btn.textContent = d.label;
    btn._rpFilterMode = d.key;
    btn.onclick = () => applyScorecardMistakeFilter(d.key);
    bar.appendChild(btn);
  });
  legend.insertAdjacentElement('afterend', bar);
}

/* =========================================================
 * #10 PDF LAST-PAGE RESUME
 * ========================================================= */
function _getActivePdfKey() {
  const meta = window.__activeReaderDocMeta || {};
  return _normalizeMediaKey(meta.materialId || meta.rawUrl || document.getElementById('modal-title')?.textContent || '');
}

export function savePdfLastPage(pageNum) {
  const key = _getActivePdfKey();
  const num = Math.max(1, parseInt(String(pageNum || '1'), 10) || 1);
  if (!key) return;
  const map = _readJson(PDF_PAGE_KEY, {});
  map[key] = num;
  const entries = Object.entries(map);
  if (entries.length > 60) {
    _writeJson(PDF_PAGE_KEY, Object.fromEntries(entries.slice(-60)));
  } else {
    _writeJson(PDF_PAGE_KEY, map);
  }
  const nowMs = Date.now();
  if (!savePdfLastPage._lastCloudAt || (nowMs - savePdfLastPage._lastCloudAt) > 8000) {
    savePdfLastPage._lastCloudAt = nowMs;
    if (typeof window !== 'undefined' && typeof window.syncUserCloudStateToBackend === 'function') {
      window.syncUserCloudStateToBackend({}, false);
    }
  }
}

export function getSavedPdfResumePage(totalPages = 1) {
  const key = _getActivePdfKey();
  if (!key) return 1;
  const map = _readJson(PDF_PAGE_KEY, {});
  const saved = parseInt(String(map[key] || '1'), 10) || 1;
  if (saved >= 2 && saved <= totalPages) {
    if (!_runtime.pdfResumeHintShownFor.has(key)) {
      _runtime.pdfResumeHintShownFor.add(key);
      setTimeout(() => {
        if (typeof window.showToast === 'function') {
          window.showToast(`Resumed PDF at page ${saved} of ${totalPages}.`);
        }
      }, 300);
    }
    return saved;
  }
  return 1;
}

/* =========================================================
 * #11 VIDEO PLAYBACK SPEED MEMORY & RESUME TIMESTAMP
 * ========================================================= */
export function getSavedVideoSpeedPref() {
  try {
    const val = parseFloat(localStorage.getItem(VIDEO_SPEED_KEY) || '1');
    return Number.isFinite(val) && val >= 0.5 && val <= 4.0 ? val : 1.0;
  } catch (_e) {
    return 1.0;
  }
}

export function saveVideoSpeedPref(rate) {
  const safe = Math.max(0.5, Math.min(4.0, parseFloat(rate) || 1.0));
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(VIDEO_SPEED_KEY, String(safe));
  } catch (_e) {}
  if (typeof window !== 'undefined' && typeof window.syncUserCloudStateToBackend === 'function') {
    window.syncUserCloudStateToBackend({}, false);
  }
}

export function saveVideoResumeTimestamp(videoKey, seconds) {
  const k = _normalizeMediaKey(videoKey);
  const sec = Math.floor(Number(seconds) || 0);
  if (!k || sec < 5) return;
  const now = Date.now();
  const prevSave = _runtime.videoSaveTimestamps.get(k) || 0;
  if (now - prevSave < 3500) return;
  _runtime.videoSaveTimestamps.set(k, now);
  const map = _readJson(VIDEO_RESUME_KEY, {});
  map[k] = sec;
  const entries = Object.entries(map);
  _writeJson(VIDEO_RESUME_KEY, entries.length > 60 ? Object.fromEntries(entries.slice(-60)) : map);
  if (!saveVideoResumeTimestamp._lastCloudAt || (now - saveVideoResumeTimestamp._lastCloudAt) > 20000) {
    saveVideoResumeTimestamp._lastCloudAt = now;
    if (typeof window !== 'undefined' && typeof window.syncUserCloudStateToBackend === 'function') {
      window.syncUserCloudStateToBackend({}, false);
    }
  }
}

export function getSavedVideoResumeTimestamp(videoKey) {
  const k = _normalizeMediaKey(videoKey);
  if (!k) return 0;
  const map = _readJson(VIDEO_RESUME_KEY, {});
  return Math.max(0, Number(map[k] || 0));
}

export function attachVideoSpeedAndResume(videoEl, videoKey) {
  if (!videoEl || videoEl._rpVidEnhBound) return;
  videoEl._rpVidEnhBound = true;
  const prefSpeed = getSavedVideoSpeedPref();
  const applyPrefs = () => {
    try {
      if ('preservesPitch' in videoEl) videoEl.preservesPitch = true;
      videoEl.playbackRate = prefSpeed;
    } catch (_e) {}
    const savedSec = getSavedVideoResumeTimestamp(videoKey);
    if (savedSec > 10 && (!videoEl.duration || savedSec < videoEl.duration - 15)) {
      try {
        videoEl.currentTime = savedSec;
        if (typeof window.showToast === 'function') {
          const m = Math.floor(savedSec / 60);
          const s = String(Math.floor(savedSec % 60)).padStart(2, '0');
          window.showToast(`Resumed lecture at ${m}:${s} (${prefSpeed}x).`);
        }
      } catch (_e) {}
    }
  };
  if (videoEl.readyState >= 1) applyPrefs();
  else videoEl.addEventListener('loadedmetadata', applyPrefs, { once: true });
  videoEl.addEventListener('timeupdate', () => saveVideoResumeTimestamp(videoKey, videoEl.currentTime));
  videoEl.addEventListener('pause', () => {
    _runtime.videoSaveTimestamps.delete(_normalizeMediaKey(videoKey));
    saveVideoResumeTimestamp(videoKey, videoEl.currentTime);
  });
  videoEl.addEventListener('ratechange', () => saveVideoSpeedPref(videoEl.playbackRate));
}

/* =========================================================
 * #13 CBT "FLAGGED ONLY" QUICK REVIEW BUTTON
 * ========================================================= */
export function updateCbtFlaggedReviewButton(statusMap, curIndex, questions, strictLock, curSec) {
  const secBarEl = document.getElementById('cbt-palette-section-bar');
  if (!secBarEl || !secBarEl.parentElement) return;
  const flaggedIndices = [];
  if (Array.isArray(questions) && statusMap) {
    questions.forEach((q, idx) => {
      const qSec = String(q?.section || 'General').trim() || 'General';
      if (strictLock && curSec && qSec.toLowerCase() !== String(curSec).toLowerCase()) return;
      const st = statusMap[idx];
      if (st === 'review' || st === 'answered_review') flaggedIndices.push(idx);
    });
  }
  let btn = document.getElementById('rp-cbt-flagged-jump-btn');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'rp-cbt-flagged-jump-btn';
    btn.type = 'button';
    btn.className = 'rp-cbt-flagged-btn';
    secBarEl.insertAdjacentElement('afterend', btn);
  }
  if (flaggedIndices.length === 0) {
    btn.style.display = 'none';
    return;
  }
  btn.style.display = 'inline-flex';
  btn.innerHTML = `<i class="fa-solid fa-flag" aria-hidden="true"></i> Flagged Only (${flaggedIndices.length})`;
  btn.onclick = () => {
    const nextPos = flaggedIndices.findIndex((i) => i > curIndex);
    const targetIdx = nextPos >= 0 ? flaggedIndices[nextPos] : flaggedIndices[0];
    if (typeof window.jumpToCbtQuestion === 'function') {
      window.jumpToCbtQuestion(targetIdx);
    }
  };
}

/* =========================================================
 * #14 ACCESSIBLE FONT-SIZE & LINE-SPACING PRESETS (A- / A / A+)
 * ========================================================= */
export function getReadingPreset() {
  const p = _readJson(READING_PRESET_KEY, {});
  const size = ['sm', 'md', 'lg'].includes(p.size) ? p.size : 'md';
  const spacing = ['normal', 'relaxed'].includes(p.spacing) ? p.spacing : 'normal';
  return { size, spacing };
}

export function applyReadingPreset(patch = null) {
  const cur = getReadingPreset();
  const next = patch ? { ...cur, ...patch } : cur;
  if (patch) _writeJson(READING_PRESET_KEY, next);
  const pxMap = { sm: '13.5px', md: '15.5px', lg: '18.5px' };
  const lhMap = { normal: '1.7', relaxed: '2.05' };
  const root = document.documentElement;
  if (root && root.style) {
    root.style.setProperty('--rp-read-font-size', pxMap[next.size]);
    root.style.setProperty('--rp-read-line-height', lhMap[next.spacing]);
    root.style.setProperty('--master-passage-font-size', pxMap[next.size]);
  }
  document.querySelectorAll('.rp-read-preset-bar').forEach((bar) => {
    bar.querySelectorAll('.rp-rp-size').forEach((b) => b.classList.toggle('active', b._rpSize === next.size));
    const spBtn = bar.querySelector('.rp-rp-space');
    if (spBtn) spBtn.classList.toggle('active', next.spacing === 'relaxed');
  });
}

function _buildReadingPresetBar(id) {
  const cur = getReadingPreset();
  const bar = document.createElement('div');
  bar.id = id;
  bar.className = 'rp-read-preset-bar';
  bar.setAttribute('aria-label', 'Reading font size and line spacing');
  const sizes = [
    { k: 'sm', t: 'A-' },
    { k: 'md', t: 'A' },
    { k: 'lg', t: 'A+' }
  ];
  sizes.forEach((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rp-rp-btn rp-rp-size' + (cur.size === s.k ? ' active' : '');
    b.textContent = s.t;
    b._rpSize = s.k;
    b.title = `Text size: ${s.k.toUpperCase()}`;
    b.onclick = () => applyReadingPreset({ size: s.k });
    bar.appendChild(b);
  });
  const spBtn = document.createElement('button');
  spBtn.type = 'button';
  spBtn.className = 'rp-rp-btn rp-rp-space' + (cur.spacing === 'relaxed' ? ' active' : '');
  spBtn.innerHTML = '<i class="fa-solid fa-text-height" aria-hidden="true"></i>';
  spBtn.title = 'Toggle relaxed line spacing';
  spBtn.onclick = () => {
    const now = getReadingPreset().spacing;
    applyReadingPreset({ spacing: now === 'relaxed' ? 'normal' : 'relaxed' });
  };
  bar.appendChild(spBtn);
  return bar;
}

export function injectReadingPresetControls() {
  const targets = [
    { hostId: 'rp-sc-mistake-filter-bar', barId: 'rp-read-preset-scorecard' }
  ];
  targets.forEach((t) => {
    const el = document.getElementById(t.hostId);
    const host = t.useParent ? el?.parentElement : el;
    if (host && !document.getElementById(t.barId)) {
      host.appendChild(_buildReadingPresetBar(t.barId));
    }
  });
}

/* =========================================================
 * #14 AUTO-CLEAR STALE OFFLINE DRAFTS (>14 DAYS OLD)
 * ========================================================= */
export function pruneStaleOfflineDrafts(maxAgeDays = 14) {
  if (typeof localStorage === 'undefined') return 0;
  const maxAgeMs = Math.max(1, Number(maxAgeDays) || 14) * 86400 * 1000;
  const now = Date.now();
  const explicitDraftKeys = [
    'rp_active_cbt_autosave_v1',
    'rp_active_test_autosave_v1',
    'rp_active_cbt_offline_bundle_v1',
    'rp_active_typing_offline_bundle_v1'
  ];
  const candidateKeys = new Set(explicitDraftKeys);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (/(?:_draft|_autosave|_offline_bundle)/i.test(k) && k !== 'steno_pending_submission') {
        candidateKeys.add(k);
      }
    }
  } catch (_e) {}

  let pruned = 0;
  candidateKeys.forEach((key) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      const rawTs = parsed.savedAt ?? parsed.updatedAt ?? parsed.timestamp ?? parsed.createdAt ?? parsed.ts ?? parsed.date ?? parsed.lastModified;
      let tsMs = 0;
      if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
        tsMs = rawTs < 1e12 ? rawTs * 1000 : rawTs;
      } else if (typeof rawTs === 'string' && rawTs.trim()) {
        const pMs = Date.parse(rawTs);
        if (Number.isFinite(pMs)) tsMs = pMs;
      }
      if (tsMs > 0 && (now - tsMs) > maxAgeMs) {
        localStorage.removeItem(key);
        pruned++;
      }
    } catch (_e) {}
  });
  _runtime.lastPrunedDraftCount = pruned;
  return pruned;
}

/* =========================================================
 * BOOT & LIGHTWEIGHT OBSERVERS (ZERO HTML PERSISTENCE)
 * ========================================================= */
function _bootEnhancements() {
  pruneStaleOfflineDrafts(14);
  applyReadingPreset();
  updateLiveConnectivityBanner();
  window.addEventListener('offline', () => updateLiveConnectivityBanner('offline'));
  window.addEventListener('online', () => {
    updateLiveConnectivityBanner('online');
    if (typeof window.flushFailedSubmissionQueue === 'function') window.flushFailedSubmissionQueue();
  });

  renderDashboardInsightsAndChecklist();
  injectDictation321CueControl();
  injectScorecardMistakeFilterBar();
  injectReadingPresetControls();

  const dictAudio = document.getElementById('stenoshala-dictation-audio');
  if (dictAudio) bindAudioPrefsToElement(dictAudio);

  // Light MutationObserver watches only for newly added element nodes outside typing/table churn
  let moTimer = null;
  if (typeof MutationObserver !== 'undefined' && document.body) {
    const mo = new MutationObserver((mutations) => {
      if (moTimer) return;
      if (
        document.hidden ||
        document.body.classList.contains('immersive-fullscreen-lock') ||
        document.body.classList.contains('cbt-exam-fullscreen-lock') ||
        document.body.classList.contains('rp-learning-practice-active')
      ) {
        return;
      }
      let hasRelevantAddedEl = false;
      const skipLeaf = { SPAN: 1, I: 1, IMG: 1, STRONG: 1, B: 1, EM: 1, SMALL: 1, OPTION: 1, TD: 1, TH: 1, TR: 1, SVG: 1, PATH: 1, BR: 1 };
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (!m.addedNodes || m.addedNodes.length === 0) continue;
        const tgt = m.target;
        if (tgt && tgt.nodeType === 1 && typeof tgt.closest === 'function') {
          const hostView = tgt.closest('.app-view');
          if (hostView && !hostView.classList.contains('active') && !hostView.classList.contains('active-view')) continue;
          if (tgt.closest('#test-user-input, #leaderboard-container, tbody')) continue;
        }
        for (let j = 0; j < m.addedNodes.length; j++) {
          const n = m.addedNodes[j];
          if (n && n.nodeType === 1 && !skipLeaf[n.tagName]) {
            hasRelevantAddedEl = true;
            break;
          }
        }
        if (hasRelevantAddedEl) break;
      }
      if (!hasRelevantAddedEl) return;
      moTimer = setTimeout(() => {
        moTimer = null;
        const runChecks = () => {
          if (
            document.hidden ||
            document.body.classList.contains('immersive-fullscreen-lock') ||
            document.body.classList.contains('cbt-exam-fullscreen-lock') ||
            document.body.classList.contains('rp-learning-practice-active')
          ) {
            return;
          }
          if (document.getElementById('rp-dictation-speed-voice-controls') && !document.getElementById('rp-dict-321-cue-label')) {
            injectDictation321CueControl();
          }
          const da = document.getElementById('stenoshala-dictation-audio');
          if (da && !da._rpPrefsBound) bindAudioPrefsToElement(da);
          const ua = document.getElementById('universal-audio-player');
          if (ua && !ua._rpPrefsBound) bindAudioPrefsToElement(ua);
          if (document.getElementById('comparison-error-legend-bar') && !document.getElementById('rp-sc-mistake-filter-bar')) {
            injectScorecardMistakeFilterBar();
            injectReadingPresetControls();
          }
        };
        if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(runChecks, { timeout: 800 });
        } else {
          runChecks();
        }
      }, 420);
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }
}

if (typeof window !== 'undefined') {
  window.updateLiveConnectivityBanner = updateLiveConnectivityBanner;
  window.startSlowBackendGuard = startSlowBackendGuard;
  window.clearSlowBackendGuard = clearSlowBackendGuard;
  window.computeStudyStreaks = computeStudyStreaks;
  window.renderDashboardInsightsAndChecklist = renderDashboardInsightsAndChecklist;
  window.markWeakWordsReviewedOnce = markWeakWordsReviewedOnce;
  window.dismissOnboardingChecklist = dismissOnboardingChecklist;
  window.isDictation321CueEnabled = isDictation321CueEnabled;
  window.toggleDictation321Cue = toggleDictation321Cue;
  window.cancel321Cue = cancel321Cue;
  window.runOptional321CueThen = runOptional321CueThen;
  window.injectDictation321CueControl = injectDictation321CueControl;
  window.getSavedAudioPrefs = getSavedAudioPrefs;
  window.saveAudioPref = saveAudioPref;
  window.bindAudioPrefsToElement = bindAudioPrefsToElement;
  window.applyScorecardMistakeFilter = applyScorecardMistakeFilter;
  window.injectScorecardMistakeFilterBar = injectScorecardMistakeFilterBar;
  window.savePdfLastPage = savePdfLastPage;
  window.getSavedPdfResumePage = getSavedPdfResumePage;
  window.getSavedVideoSpeedPref = getSavedVideoSpeedPref;
  window.saveVideoSpeedPref = saveVideoSpeedPref;
  window.saveVideoResumeTimestamp = saveVideoResumeTimestamp;
  window.getSavedVideoResumeTimestamp = getSavedVideoResumeTimestamp;
  window.attachVideoSpeedAndResume = attachVideoSpeedAndResume;
  window.updateCbtFlaggedReviewButton = updateCbtFlaggedReviewButton;
  window.getReadingPreset = getReadingPreset;
  window.applyReadingPreset = applyReadingPreset;
  window.injectReadingPresetControls = injectReadingPresetControls;
  window.pruneStaleOfflineDrafts = pruneStaleOfflineDrafts;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _bootEnhancements, { once: true });
  } else {
    setTimeout(_bootEnhancements, 140);
  }
}
