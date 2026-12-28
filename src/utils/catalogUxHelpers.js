// @ts-nocheck
/**
 * Shared Student-Portal UX Helpers:
 *  - #1 Unattempted-only filter toggle state
 *  - #3 Continue-where-you-left-off recent items strip (localStorage)
 *  - #4 Bookmark / "Practice Later" pins (localStorage)
 *  - #5 Unified catalog sort helper (Newest / Oldest / Title A-Z / Shortest / Longest)
 *  - #6 Removable active filter chips when mobile Filters drawer is collapsed
 *  - #9 Audio dictation "Best Score" chip builder
 *  - #10 Low-bandwidth / Audio-only default preference for Video Courses (localStorage)
 *  - #11 Daily Study Goal SVG progress ring + streak tracker (localStorage)
 *  - #14 Offline / failed load retry banner helper
 *  - #15 Unobtrusive Back-to-Top floating button on long catalogs
 */

import { portalState } from '../core/state.ts';
import { escapeHtml } from '../utils/formatting.ts';

const RECENT_KEY = 'rp_recent_items_v1';
const SAVED_KEY = 'rp_saved_bookmarks_v1';
const GOAL_KEY = 'rp_daily_goal_v1';
const AUDIO_DEFAULT_KEY = 'rp_vc_audio_only_default_v1';
const UNATTEMPTED_KEY = 'rp_unattempted_only_v1';
const SAVED_FILTER_KEY = 'rp_saved_only_v1';

function _safeReadJson(key, fallback) {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch (_e) {
    return fallback;
  }
}

function _safeReadObject(key) {
  const parsed = _safeReadJson(key, {});
  return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
}

function _safeWriteJson(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (_e) {}
}

/* =========================================================
 * #10 LOW-BANDWIDTH / AUDIO-ONLY DEFAULT (VIDEO COURSES)
 * ========================================================= */
export function isVideoAudioOnlyDefault() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(AUDIO_DEFAULT_KEY) === '1';
  } catch (_e) {
    return false;
  }
}

export function toggleVideoAudioOnlyDefault(checked) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUDIO_DEFAULT_KEY, checked ? '1' : '0');
    }
  } catch (_e) {}
  syncVideoAudioOnlyDefaultUI();
  if (typeof window !== 'undefined' && typeof window.syncUserCloudStateToBackend === 'function') {
    window.syncUserCloudStateToBackend({}, false);
  }
  if (typeof window.showToast === 'function') {
    window.showToast(checked ? 'Audio-only mode set as default for video lectures.' : 'Standard video playback restored as default.');
  }
}

export function syncVideoAudioOnlyDefaultUI() {
  const chk = document.getElementById('videocourse-audio-only-default-chk');
  if (chk) chk.checked = isVideoAudioOnlyDefault();
}

/* =========================================================
 * #4 BOOKMARK / "PRACTICE LATER" SHORTLIST
 * ========================================================= */
function _bookmarkKey(tabKey, itemId) {
  return `${String(tabKey || '').toLowerCase().trim()}::${String(itemId || '').trim()}`;
}

export function getSavedBookmarksSet() {
  const arr = _safeReadJson(SAVED_KEY, []);
  return new Set(Array.isArray(arr) ? arr.map(String) : []);
}

export function isCatalogItemSaved(tabKey, itemId) {
  if (!itemId) return false;
  return getSavedBookmarksSet().has(_bookmarkKey(tabKey, itemId));
}

export function toggleCatalogItemSaved(tabKey, itemId, btnEl) {
  const k = _bookmarkKey(tabKey, itemId);
  if (!itemId) return false;
  const set = getSavedBookmarksSet();
  let nowSaved = false;
  if (set.has(k)) {
    set.delete(k);
  } else {
    set.add(k);
    nowSaved = true;
  }
  _safeWriteJson(SAVED_KEY, Array.from(set).slice(-300));
  if (typeof window !== 'undefined' && typeof window.syncUserCloudStateToBackend === 'function') {
    window.syncUserCloudStateToBackend({}, false);
  }
  if (btnEl) {
    btnEl.classList.toggle('is-saved', nowSaved);
    btnEl.setAttribute('aria-pressed', nowSaved ? 'true' : 'false');
    btnEl.title = nowSaved ? 'Remove from Practice Later' : 'Save for Practice Later';
    btnEl.setAttribute('aria-label', btnEl.title);
    const ico = btnEl.querySelector('i');
    if (ico) ico.className = nowSaved ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark';
  }
  if (typeof window.showToast === 'function') {
    window.showToast(nowSaved ? 'Saved to Practice Later shortlist.' : 'Removed from Practice Later.');
  }
  // If student is actively viewing the Saved-only list, re-render immediately
  if (!nowSaved && isSavedOnlyFilterActive(tabKey)) {
    _rerenderTab(tabKey);
  } else if (typeof window.renderMobileActiveFilterChips === 'function') {
    window.renderMobileActiveFilterChips(tabKey);
  }
  if (String(tabKey || '').toLowerCase().trim() === 'words') {
    const wordsSavedBtn = document.getElementById('words-saved-toggle-btn');
    if (wordsSavedBtn) {
      const savedArr = _safeReadJson(SAVED_KEY, []);
      const savedCnt = Array.isArray(savedArr) ? savedArr.filter((k) => String(k || '').startsWith('words::')).length : 0;
      wordsSavedBtn.innerHTML = `<i class="fa-solid fa-bookmark"></i> Saved${savedCnt > 0 ? ` (${savedCnt})` : ''}`;
    }
  }
  return nowSaved;
}

export function renderSaveBookmarkButtonHtml(tabKey, itemId) {
  const cleanId = String(itemId || '').trim();
  if (!cleanId) return '';
  const saved = isCatalogItemSaved(tabKey, cleanId);
  const safeTab = String(tabKey || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const safeIdJs = cleanId.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  const title = saved ? 'Remove from Practice Later' : 'Save for Practice Later';
  return `<button type="button" class="rp-save-pin-btn${saved ? ' is-saved' : ''}" aria-pressed="${saved ? 'true' : 'false'}" title="${title}" aria-label="${title}" onclick="event.stopPropagation(); window.toggleCatalogItemSaved && window.toggleCatalogItemSaved('${safeTab}', '${safeIdJs}', this)"><i class="${saved ? 'fa-solid' : 'fa-regular'} fa-bookmark" aria-hidden="true"></i></button>`;
}

export function isSavedOnlyFilterActive(tabKey) {
  const map = _safeReadObject(SAVED_FILTER_KEY);
  return Boolean(map[String(tabKey || '').toLowerCase().trim()]);
}

export function toggleSavedOnlyFilter(tabKey, btnEl) {
  const key = String(tabKey || '').toLowerCase().trim();
  const map = _safeReadObject(SAVED_FILTER_KEY);
  const next = !Boolean(map[key]);
  map[key] = next;
  _safeWriteJson(SAVED_FILTER_KEY, map);
  if (btnEl) {
    btnEl.classList.toggle('active', next);
    btnEl.setAttribute('aria-pressed', next ? 'true' : 'false');
  }
  _rerenderTab(key);
}

/* =========================================================
 * #1 UNATTEMPTED-ONLY FILTER TOGGLE
 * ========================================================= */
export function isUnattemptedOnlyFilterActive(tabKey) {
  const map = _safeReadObject(UNATTEMPTED_KEY);
  return Boolean(map[String(tabKey || '').toLowerCase().trim()]);
}

export function toggleUnattemptedOnlyFilter(tabKey, btnEl) {
  const key = String(tabKey || '').toLowerCase().trim();
  const map = _safeReadObject(UNATTEMPTED_KEY);
  const next = !Boolean(map[key]);
  map[key] = next;
  _safeWriteJson(UNATTEMPTED_KEY, map);
  if (btnEl) {
    btnEl.classList.toggle('active', next);
    btnEl.setAttribute('aria-pressed', next ? 'true' : 'false');
  }
  _rerenderTab(key);
}

export function clearExtraCatalogToggleFilters(tabKey) {
  const key = String(tabKey || '').toLowerCase().trim();
  const uMap = _safeReadObject(UNATTEMPTED_KEY);
  if (uMap[key]) { uMap[key] = false; _safeWriteJson(UNATTEMPTED_KEY, uMap); }
  const sMap = _safeReadObject(SAVED_FILTER_KEY);
  if (sMap[key]) { sMap[key] = false; _safeWriteJson(SAVED_FILTER_KEY, sMap); }
  syncExtraFilterButtonsUI(key);
}

export function syncExtraFilterButtonsUI(tabKey) {
  const key = String(tabKey || '').toLowerCase().trim();
  const uBtn = document.getElementById(`${key}-unattempted-toggle-btn`);
  if (uBtn) {
    const active = isUnattemptedOnlyFilterActive(key);
    uBtn.classList.toggle('active', active);
    uBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  const sBtn = document.getElementById(`${key}-saved-toggle-btn`);
  if (sBtn) {
    const active = isSavedOnlyFilterActive(key);
    sBtn.classList.toggle('active', active);
    sBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}

export function applyCatalogExtraFiltersAndSort(tabKey, list, opts = {}) {
  const key = String(tabKey || '').toLowerCase().trim();
  syncExtraFilterButtonsUI(key);
  let out = Array.isArray(list) ? list.slice() : [];
  if (isSavedOnlyFilterActive(key)) {
    out = out.filter((item) => isCatalogItemSaved(key, item && (item.ID || item.id)));
  }
  if (isUnattemptedOnlyFilterActive(key) && typeof window.getAttemptSummaryForItem === 'function') {
    out = out.filter((item) => !window.getAttemptSummaryForItem(item));
  }
  const sortEl = opts.sortSelectId ? document.getElementById(opts.sortSelectId) : null;
  const sortVal = sortEl ? String(sortEl.value || '').toLowerCase().trim() : '';
  if (sortVal === 'title_asc' || sortVal === 'az') {
    out.sort((a, b) => String(a?.Title || a?.title || a?.Name || a?.Word || '').localeCompare(String(b?.Title || b?.title || b?.Name || b?.Word || ''), undefined, { numeric: true, sensitivity: 'base' }));
  } else if (sortVal === 'oldest') {
    out.reverse();
  } else if (sortVal === 'shortest' && typeof opts.getLengthFn === 'function') {
    out.sort((a, b) => (Number(opts.getLengthFn(a)) || 0) - (Number(opts.getLengthFn(b)) || 0));
  } else if (sortVal === 'longest' && typeof opts.getLengthFn === 'function') {
    out.sort((a, b) => (Number(opts.getLengthFn(b)) || 0) - (Number(opts.getLengthFn(a)) || 0));
  }
  return out;
}

function _rerenderTab(tabKey) {
  const key = String(tabKey || '').toLowerCase().trim();
  if ((key === 'audio' || key === 'pdf') && typeof window.renderMaterialsList === 'function') {
    const sub = (portalState.currentSubtabFilter && portalState.currentSubtabFilter[key]) || 'ALL';
    window.renderMaterialsList(key, sub);
  } else if (key === 'pitman' && typeof window.renderPitmanList === 'function') {
    const sub = (portalState.currentSubtabFilter && portalState.currentSubtabFilter.pitman) || 'ALL';
    window.renderPitmanList(sub);
  } else if (key === 'words' && typeof window.renderWords === 'function') {
    window.renderWords(false, false);
  } else if (key === 'videocourse' && typeof window.renderVideoCourseList === 'function') {
    const sub = (portalState.currentSubtabFilter && portalState.currentSubtabFilter.videocourse) || 'ALL';
    window.renderVideoCourseList(sub);
  } else if (key === 'learningtyping' && typeof window.renderLearningUploadedExercisesGrid === 'function') {
    window.renderLearningUploadedExercisesGrid();
  } else if (key === 'cbttest' && typeof window.renderCbtTestCatalog === 'function') {
    window.renderCbtTestCatalog();
  }
  if (typeof window.updateCatalogMobileFilterCount === 'function') {
    window.updateCatalogMobileFilterCount(key);
  }
}

/* =========================================================
 * #6 ACTIVE FILTER CHIPS ROW ON MOBILE
 * ========================================================= */
const _SEARCH_IDS = {
  audio: 'audio-search-input',
  pdf: 'pdf-search-input',
  pitman: 'pitman-search-input',
  words: 'words-search',
  learningtyping: 'learning-passages-search-input',
  cbttest: 'cbttest-search-input',
  videocourse: 'videocourse-search-input'
};

export function renderMobileActiveFilterChips(tabKey) {
  const key = String(tabKey || '').toLowerCase().trim();
  const host = document.getElementById(`${key}-mobile-active-chips`);
  if (!host) return;
  const chips = [];
  const searchEl = _SEARCH_IDS[key] ? document.getElementById(_SEARCH_IDS[key]) : null;
  const q = searchEl ? String(searchEl.value || '').trim() : '';
  if (q) {
    chips.push({ label: `"${q.length > 16 ? q.slice(0, 15) + '…' : q}"`, action: `window.clearCatalogSearch('${_SEARCH_IDS[key]}','${key}')` });
  }
  const enrollVal = (typeof window.getCatalogEnrollmentFilter === 'function') ? window.getCatalogEnrollmentFilter(key) : 'ALL';
  if (enrollVal && enrollVal !== 'ALL') {
    const lblMap = { ENROLLED: 'Enrolled', FREE: 'Free', NOT_ENROLLED: 'Not Enrolled' };
    chips.push({ label: lblMap[enrollVal] || enrollVal, action: `window.setCatalogEnrollmentFilter('${key}','ALL')` });
  }
  if (isUnattemptedOnlyFilterActive(key)) {
    chips.push({ label: 'Unattempted', action: `window.toggleUnattemptedOnlyFilter('${key}')` });
  }
  if (isSavedOnlyFilterActive(key)) {
    chips.push({ label: 'Saved', action: `window.toggleSavedOnlyFilter('${key}')` });
  }
  let subVal = 'ALL';
  if (key === 'words') {
    subVal = document.getElementById('words-category-filter')?.value || 'ALL';
    if (subVal && subVal !== 'ALL') {
      chips.push({ label: subVal, action: `var c=document.getElementById('words-category-filter');if(c){c.value='ALL';}if(window.portalState){window.portalState.selectedCategoryFilter='ALL';}window.renderWords&&window.renderWords();` });
    }
    if (portalState.selectedAlphabet && portalState.selectedAlphabet !== 'ALL') {
      chips.push({ label: `Letter: ${portalState.selectedAlphabet}`, action: `if(window.portalState){window.portalState.selectedAlphabet='ALL';}document.querySelectorAll('#alphabet-bar .alpha-btn').forEach(function(b){b.classList.toggle('active',(b.textContent||'').trim().toUpperCase()==='ALL');});window.renderWords&&window.renderWords();` });
    }
  } else if (key === 'learningtyping') {
    subVal = String(window.__activeLearningPassagesSubtab || 'ALL');
    if (subVal !== 'ALL') {
      chips.push({ label: subVal, action: `window.__activeLearningPassagesSubtab='ALL';document.querySelectorAll('#learning-passages-subtabs .subtab-pill').forEach(function(b){b.classList.toggle('active',(b.textContent||'').trim().toUpperCase()==='ALL');});window.renderLearningUploadedExercisesGrid&&window.renderLearningUploadedExercisesGrid();` });
    }
  } else if (key === 'cbttest') {
    subVal = String(window.__activeCbtCategoryFilter || portalState.currentSubtabFilter?.cbttest || 'ALL');
    if (subVal !== 'ALL') {
      chips.push({ label: subVal, action: `window.filterCbtCatalogByCategory&&window.filterCbtCatalogByCategory('ALL');` });
    }
  } else if (portalState.currentSubtabFilter && portalState.currentSubtabFilter[key] && String(portalState.currentSubtabFilter[key]).toUpperCase() !== 'ALL') {
    const lbl = String(portalState.currentSubtabFilter[key]);
    chips.push({ label: lbl, action: `window.activateAllSubtabs&&window.activateAllSubtabs('${key}');` });
  }

  if (chips.length === 0) {
    host.innerHTML = '';
    host.style.display = 'none';
    return;
  }
  host.style.display = '';
  host.innerHTML = chips.map((c) => (
    `<button type="button" class="rp-active-filter-chip" onclick="${escapeHtml(c.action)}" aria-label="Remove filter ${escapeHtml(c.label)}"><span>${escapeHtml(c.label)}</span><span aria-hidden="true">&times;</span></button>`
  )).join('') + (chips.length >= 2 ? `<button type="button" class="rp-active-filter-chip is-clear-all" onclick="window.resetCatalogFilters&&window.resetCatalogFilters('${escapeHtml(key)}')">Clear all</button>` : '');
}

/* =========================================================
 * #3 CONTINUE WHERE YOU LEFT OFF (RECENTLY OPENED)
 * ========================================================= */
export function recordRecentOpenedItem(entry) {
  if (!entry || !entry.id || !entry.type) return;
  const clean = {
    type: String(entry.type).toLowerCase(),
    id: String(entry.id),
    title: String(entry.title || 'Untitled').slice(0, 90),
    url: String(entry.url || ''),
    accessLevel: String(entry.accessLevel || 'public'),
    targetBatch: String(entry.targetBatch || ''),
    pdfUrl: String(entry.pdfUrl || ''),
    at: Date.now()
  };
  const prev = _safeReadJson(RECENT_KEY, []);
  const arr = Array.isArray(prev) ? prev.filter((x) => !(x && x.type === clean.type && x.id === clean.id)) : [];
  arr.unshift(clean);
  _safeWriteJson(RECENT_KEY, arr.slice(0, 3));
  renderDashboardContinueStrip();
}

export function resumeRecentOpenedItem(index) {
  const arr = _safeReadJson(RECENT_KEY, []);
  const item = Array.isArray(arr) ? arr[index] : null;
  if (!item) return;
  if (item.type === 'video') {
    if (isVideoAudioOnlyDefault() && typeof window.openUniversalMediaViewer === 'function') {
      window.openUniversalMediaViewer(item.url, item.title, true, item.id);
    } else if (typeof window.openReferenceVideoModal === 'function') {
      window.openReferenceVideoModal(item.url, item.title, item.pdfUrl || '', item.id);
    }
  } else if (item.type === 'pdf') {
    if (typeof window.openPdfModal === 'function') {
      window.openPdfModal(item.url, item.title, item.accessLevel || 'public', item.targetBatch || '', { materialId: item.id });
    }
  } else if (item.type === 'audio') {
    if (typeof window.startAudioDictationTestById === 'function') {
      window.startAudioDictationTestById(item.id);
    }
  } else if (item.type === 'pitman') {
    if (typeof window.startPitmanTestById === 'function') {
      window.startPitmanTestById(item.id);
    }
  }
}

export function clearRecentOpenedItems() {
  _safeWriteJson(RECENT_KEY, []);
  renderDashboardContinueStrip();
}

export function renderDashboardContinueStrip() {
  const box = document.getElementById('rp-dashboard-continue-body');
  if (!box) return;
  const arr = _safeReadJson(RECENT_KEY, []);
  if (!Array.isArray(arr) || arr.length === 0) {
    box.innerHTML = '<div class="rp-hub-empty">Open any video lecture, PDF, or audio dictation and it will appear here for one-tap resume.</div>';
    return;
  }
  const iconMap = {
    video: { icon: 'fa-circle-play', label: 'Video' },
    pdf: { icon: 'fa-file-pdf', label: 'PDF' },
    audio: { icon: 'fa-headphones', label: 'Audio' },
    pitman: { icon: 'fa-book-open', label: 'Pitman' }
  };
  box.innerHTML = arr.slice(0, 3).map((item, idx) => {
    const meta = iconMap[item.type] || { icon: 'fa-clock-rotate-left', label: 'Item' };
    return `<button type="button" class="rp-resume-item-btn" onclick="window.resumeRecentOpenedItem && window.resumeRecentOpenedItem(${idx})">
      <span class="rp-resume-ico is-${escapeHtml(item.type)}"><i class="fa-solid ${meta.icon}" aria-hidden="true"></i></span>
      <span class="rp-resume-text">
        <strong>${escapeHtml(item.title)}</strong>
        <small>${meta.label} · Resume</small>
      </span>
      <i class="fa-solid fa-chevron-right rp-resume-arrow" aria-hidden="true"></i>
    </button>`;
  }).join('');
}

/* =========================================================
 * #11 DAILY STUDY GOAL RING (DASHBOARD)
 * ========================================================= */
export function getDailyStudyGoalTarget() {
  const saved = Number(_safeReadJson(GOAL_KEY, 2));
  return [1, 2, 3, 5, 10].includes(saved) ? saved : 2;
}

export function setDailyStudyGoalTarget(val) {
  const num = Number(val) || 2;
  const target = [1, 2, 3, 5, 10].includes(num) ? num : 2;
  _safeWriteJson(GOAL_KEY, target);
  renderDashboardDailyGoalRing();
}

export function renderDashboardDailyGoalRing() {
  const container = document.getElementById('rp-dashboard-goal-body');
  if (!container) return;
  const target = getDailyStudyGoalTarget();
  const histCandidates = [
    portalState.allTestHistoryList,
    portalState.globalData?.userHistory,
    portalState.globalData?.history,
    portalState.globalData?.testHistory,
    portalState.testHistoryData
  ];
  const hist = histCandidates.find((a) => Array.isArray(a) && a.length > 0) || [];
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  let doneToday = 0;
  for (let i = 0; i < hist.length; i++) {
    const h = hist[i];
    const dRaw = String(h?.Date || h?.date || h?.Timestamp || h?.SubmittedAt || '');
    if (!dRaw) continue;
    if (dRaw.includes(todayKey)) {
      doneToday++;
    } else {
      const parsed = Date.parse(dRaw);
      if (Number.isFinite(parsed)) {
        const dt = new Date(parsed);
        if (dt.getFullYear() === today.getFullYear() && dt.getMonth() === today.getMonth() && dt.getDate() === today.getDate()) {
          doneToday++;
        }
      }
    }
  }
  const pct = Math.min(100, Math.round((doneToday / target) * 100));
  const r = 24;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;
  const remaining = Math.max(0, target - doneToday);
  const msg = remaining === 0 ? 'Daily goal complete!' : `${remaining} more test${remaining === 1 ? '' : 's'} to hit today's goal`;

  container.innerHTML = `
    <div class="rp-goal-ring-wrap">
      <svg class="rp-goal-svg" viewBox="0 0 60 60" width="60" height="60" aria-hidden="true">
        <circle class="rp-goal-track" cx="30" cy="30" r="${r}" />
        <circle class="rp-goal-fill" cx="30" cy="30" r="${r}" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" />
      </svg>
      <div class="rp-goal-pct mono-num">${pct}%</div>
    </div>
    <div class="rp-goal-copy">
      <div class="rp-goal-count"><strong class="mono-num">${doneToday}</strong> / ${target} tests today</div>
      <div class="rp-goal-sub">${escapeHtml(msg)}</div>
      <label class="rp-goal-target-row">
        <span>Target:</span>
        <select id="rp-daily-goal-select" class="form-control" aria-label="Daily study goal target" onchange="window.setDailyStudyGoalTarget && window.setDailyStudyGoalTarget(this.value)">
          ${[1, 2, 3, 5, 10].map((n) => `<option value="${n}"${n === target ? ' selected' : ''}>${n} test${n === 1 ? '' : 's'}/day</option>`).join('')}
        </select>
      </label>
    </div>
  `;
  if (typeof window.renderDashboardInsightsAndChecklist === 'function') {
    window.renderDashboardInsightsAndChecklist();
  }
}

/* =========================================================
 * #9 AUDIO DICTATION "BEST SCORE" CHIP IN PLAYER SETUP
 * ========================================================= */
export function renderAudioBestScoreChipInPlayer(item) {
  const modal = document.getElementById('audio-dictation-modal') || document.getElementById('active-dictation-bar') || document.getElementById('transcribe-rule-modal') || document.getElementById('active-test-modal');
  let chip = document.getElementById('rp-audio-best-score-chip');
  if (!item || typeof window.getAttemptSummaryForItem !== 'function') {
    if (chip) chip.remove();
    return;
  }
  const summary = window.getAttemptSummaryForItem(item);
  if (!summary) {
    if (chip) chip.remove();
    return;
  }
  const text = summary.bestAccuracy !== null && summary.bestSpeed !== null
    ? `Best: ${summary.bestAccuracy}% · ${summary.bestSpeed} WPM`
    : (summary.bestAccuracy !== null ? `Best Accuracy: ${summary.bestAccuracy}%` : `Attempts: ${summary.count}`);
  const host = document.getElementById('transcribe-rule-passage-stats')?.parentElement || modal;
  if (!host) return;
  if (!chip) {
    chip = document.createElement('span');
    chip.id = 'rp-audio-best-score-chip';
    chip.className = 'rp-best-score-chip mono-num';
    host.appendChild(chip);
  }
  chip.innerHTML = `<i class="fa-solid fa-trophy" aria-hidden="true"></i> ${escapeHtml(text)}`;
  chip.style.display = 'inline-flex';
}

/* =========================================================
 * #14 OFFLINE / FAILED LOAD RETRY EMPTY BANNER
 * ========================================================= */
export function renderCatalogRetryState(tabKey, messageText = '') {
  const key = String(tabKey || '').toLowerCase().trim();
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const title = isOffline ? 'You appear to be offline' : 'Could not load content';
  const sub = messageText || (isOffline ? 'Check your internet connection and tap Retry.' : 'The server took too long to respond. Tap Retry to try again.');
  const safeKey = key.replace(/[^a-z0-9_-]/g, '');
  return `<div class="card rp-catalog-retry-card" style="grid-column:1/-1; text-align:center; padding:28px 18px; border:1.5px dashed rgba(245,158,11,0.55); background:rgba(245,158,11,0.06);">
    <div style="font-size:20px; color:#d97706; margin-bottom:6px;"><i class="fa-solid ${isOffline ? 'fa-wifi' : 'fa-triangle-exclamation'}" aria-hidden="true"></i></div>
    <div style="font-size:14.5px; font-weight:800; color:var(--secondary); margin-bottom:4px;">${escapeHtml(title)}</div>
    <div style="font-size:12px; color:var(--text-muted); margin-bottom:12px;">${escapeHtml(sub)}</div>
    <button type="button" class="btn btn-primary btn-sm" style="font-weight:800;" onclick="window.retryLoadCatalogTab && window.retryLoadCatalogTab('${safeKey}')">
      <i class="fa-solid fa-rotate" aria-hidden="true"></i> Retry
    </button>
  </div>`;
}

export function retryLoadCatalogTab(tabKey) {
  const key = String(tabKey || '').toLowerCase().trim();
  if (key === 'cbttest' && typeof window.renderCbtTestCatalog === 'function') {
    window.renderCbtTestCatalog();
  } else if (key === 'learningtyping' && typeof window.renderLearningUploadedExercisesGrid === 'function') {
    window.renderLearningUploadedExercisesGrid();
  } else if (typeof window.loadMaterials === 'function') {
    const loadKey = key === 'words' ? 'word' : key;
    window.loadMaterials(loadKey, true);
  } else {
    _rerenderTab(key);
  }
}

/* =========================================================
 * #15 UNOBTRUSIVE BACK-TO-TOP FLOATING BUTTON
 * ========================================================= */
function initBackToTopButton() {
  if (typeof document === 'undefined' || document.getElementById('rp-back-to-top-btn')) return;
  const btn = document.createElement('button');
  btn.id = 'rp-back-to-top-btn';
  btn.type = 'button';
  btn.className = 'rp-back-to-top-btn';
  btn.setAttribute('aria-label', 'Back to top');
  btn.title = 'Back to top';
  btn.innerHTML = '<i class="fa-solid fa-arrow-up" aria-hidden="true"></i>';
  btn.onclick = () => {
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_e) { window.scrollTo(0, 0); }
  };
  document.body.appendChild(btn);

  let ticking = false;
  const sync = () => {
    ticking = false;
    const hideInExam = document.body.classList.contains('immersive-fullscreen-lock') ||
      document.body.classList.contains('cbt-exam-fullscreen-lock') ||
      document.body.classList.contains('rp-modal-scroll-locked');
    const authView = document.getElementById('view-auth');
    const onAuthPage = Boolean(
      authView &&
      !authView.classList.contains('hidden') &&
      window.getComputedStyle(authView).display !== 'none'
    );
    const longTab = !onAuthPage && ['audio', 'pdf', 'pitman', 'words', 'learningtyping', 'cbttest', 'videocourse', 'dashboard'].includes(String(portalState.activeTab || '').toLowerCase());
    const threshold = Math.max(520, (window.innerHeight || 700) * 1.4);
    const show = !hideInExam && longTab && (window.scrollY || 0) > threshold;
    btn.classList.toggle('is-visible', show);
    if (show) {
      const footer = document.querySelector('footer');
      const fRect = footer ? footer.getBoundingClientRect() : null;
      const overlap = fRect ? Math.max(0, (window.innerHeight || 0) - fRect.top) : 0;
      btn.style.bottom = overlap > 0 ? `${Math.round(overlap + 14)}px` : '';
    } else if (btn.style.bottom) {
      btn.style.bottom = '';
    }
  };
  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(sync);
    }
  }, { passive: true });
}

if (typeof window !== 'undefined') {
  window.isVideoAudioOnlyDefault = isVideoAudioOnlyDefault;
  window.toggleVideoAudioOnlyDefault = toggleVideoAudioOnlyDefault;
  window.syncVideoAudioOnlyDefaultUI = syncVideoAudioOnlyDefaultUI;
  window.toggleCatalogItemSaved = toggleCatalogItemSaved;
  window.isCatalogItemSaved = isCatalogItemSaved;
  window.renderSaveBookmarkButtonHtml = renderSaveBookmarkButtonHtml;
  window.isSavedOnlyFilterActive = isSavedOnlyFilterActive;
  window.toggleSavedOnlyFilter = toggleSavedOnlyFilter;
  window.isUnattemptedOnlyFilterActive = isUnattemptedOnlyFilterActive;
  window.toggleUnattemptedOnlyFilter = toggleUnattemptedOnlyFilter;
  window.clearExtraCatalogToggleFilters = clearExtraCatalogToggleFilters;
  window.syncExtraFilterButtonsUI = syncExtraFilterButtonsUI;
  window.applyCatalogExtraFiltersAndSort = applyCatalogExtraFiltersAndSort;
  window.renderMobileActiveFilterChips = renderMobileActiveFilterChips;
  window.recordRecentOpenedItem = recordRecentOpenedItem;
  window.resumeRecentOpenedItem = resumeRecentOpenedItem;
  window.clearRecentOpenedItems = clearRecentOpenedItems;
  window.renderDashboardContinueStrip = renderDashboardContinueStrip;
  window.getDailyStudyGoalTarget = getDailyStudyGoalTarget;
  window.setDailyStudyGoalTarget = setDailyStudyGoalTarget;
  window.renderDashboardDailyGoalRing = renderDashboardDailyGoalRing;
  window.renderAudioBestScoreChipInPlayer = renderAudioBestScoreChipInPlayer;
  window.renderCatalogRetryState = renderCatalogRetryState;
  window.retryLoadCatalogTab = retryLoadCatalogTab;

  const boot = () => {
    initBackToTopButton();
    syncVideoAudioOnlyDefaultUI();
    renderDashboardContinueStrip();
    renderDashboardDailyGoalRing();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    setTimeout(boot, 120);
  }
}
