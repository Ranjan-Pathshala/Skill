/**
 * RP Skill | Ranjan Pathshala — Complete Zero-Cost Ops & Student Experience Pack
 *
 * Implements all remaining approved items (excluding Referral System & Daily Owner Digest):
 *  - #2  Default PII Masking Toggle in Admin lists (Owner-controlled reveal)
 *  - #3  1-Click "Pause Duty" toggle inside Access Control modal
 *  - #4  Staff Shift Handover Checklist Template button
 *  - #5  Audit Log "Own Account" amber highlight badge
 *  - #6  Zero-cost bilingual WhatsApp (wa.me) buttons in Fees & Help Desk
 *  - #7  Courier Pincode Serviceability Zone config & live checkout warning
 *  - #8  RTO Summary strip & 1-click RTO filter above Admin Book Orders
 *  - #9  Sequential Invoice Number format preview
 *  - #10 Bulk A4 Dispatch Labels (4-up printable grid, XSS-safe)
 *  - #11 Combo / Digital eBook upsell prompt inside Book checkout
 *  - #13 Audio Dictation timestamp bookmarks (+ Mark / jump / persist)
 *  - #14 Personal Custom-Passage Typing modal (timed WPM & accuracy)
 *  - #15 EN / हिंदी UI label toggle for core navigation & practice actions
 *  - #16 Exam Countdown & Streak Recovery card on Dashboard
 *  - #17 Weak-Word Quick Recall Drill modal
 *  - #19 Auto-Sync Light / Dark / System theme button
 *  - #20 One-click Export Old Year Archive CSV helper
 *  - #21 Pre-save HTTPS & duplicate URL check on Admin Upload URL inputs
 *  - #22 "Preview as Student" modal for draft materials
 *  - #23 Free Telegram bulk-alert routing tip in Admin Alerts
 *  - #24 Before-Restore confirmation summary dialog on Trash restore actions
 *  - #25 Local browser draft auto-save (Restore / Discard pill) on long forms
 *  - #26 Offline app-shell status banner & Back Online toast
 *  - #27 Single sticky bottom CTA on mobile landing (<= 640px)
 *  - #28 Hide technical diagnostics strictly from non-Owner helpers
 *  - #29 Direct top pinned quick-jump shortcuts for Pending Fees / Book Orders / Batches / Tickets
 */

import { initMasterOpsPack } from './masterOpsPack.ts';
import {
  parseBlockedPinPrefixes,
  checkPincodeServiceability,
  computeRtoSummary,
  formatSequentialInvoiceNo,
  buildA4DispatchLabelsHtml,
  formatBookmarkTime,
  upsertAudioBookmark,
  evaluateCustomPassageTyping,
  translatePracticeLabel,
  computeExamCountdown,
  computeStreakRecoveryNote,
  resolveEffectiveTheme,
  checkUploadMaterialUrl,
  STAFF_HANDOVER_CHECKLIST_TEMPLATE,
  isOwnAccountAuditRow,
  filterRowsBeforeYear,
  rowsToCsvString,
  extractWeakWordsForQuickDrill,
  resolveLatestPracticeYmd,
  type AudioBookmarkItem,
  type ThemePreference,
  type UiLanguage,
  type DispatchLabelOrder,
} from '../utils/completeOpsPack.ts';
import {
  buildWhatsAppChatUrl,
  maskContactPhone,
  maskContactEmail,
  sanitizeHttpsProofUrl,
} from '../utils/onlineOpsHelpers.ts';
import {
  summarizeSoloPackingQueue,
  extractUnshippedPhysicalOrders,
  buildSoloPackingChecklistText,
  detectBookOrderRiskFlags,
  buildHalfPageInvoiceDispatchSheetHtml,
  buildIndiaPostManifestCsv,
  findStaleBookOrders,
  buildWeakWordsPrintSheetHtml,
  buildCourierTrackingUrl,
  parseSpeedPostReceiptPaste,
  buildShippingDelayReminderMessage,
} from '../utils/bookShipping.ts';
import { isSuperadminUser, isAdminOrAboveUser, type RbacUserLike } from '../utils/rbac.ts';
import { escapeHtmlAttr as esc } from '../utils/htmlSafe.ts';
import { portalHooks } from '../core/hooks.ts';
import { attachModalFocusTrap } from '../core/modalFocusTrap.ts';
import {
  buildCbtWrongAnswersPrintSheetHtml,
  diffBackupJsonAgainstLive,
  buildWeeklyStudyPlannerPrintSheetHtml,
  countLowStockPhysicalBooks,
  saveTabFilterPref,
  loadTabFilterPref,
  type CbtReviewPrintItem,
} from '../utils/studentOpsPolish.ts';

function getActiveUser(): (RbacUserLike & Record<string, unknown>) | null {
  const st = getState();
  if (st.currentUser && typeof st.currentUser === 'object') {
    return st.currentUser as RbacUserLike & Record<string, unknown>;
  }
  const w = window as unknown as { currentUser?: Record<string, unknown> };
  if (w.currentUser && typeof w.currentUser === 'object') return w.currentUser as RbacUserLike & Record<string, unknown>;
  try {
    const raw = window.localStorage.getItem('steno_user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as RbacUserLike & Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function getState(): Record<string, unknown> {
  return ((window as unknown as { portalState?: Record<string, unknown> }).portalState || {}) as Record<string, unknown>;
}

function triggerCsvDownload(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ==========================================================================
 * 1. #19 Auto-Sync Theme (Light / Dark / Auto) + #15 EN/HI Language Toggle
 * ========================================================================== */
const THEME_PREF_KEY = 'rp_theme_pref_v1';
const UI_LANG_KEY = 'rp_ui_lang_v1';

function applyThemePreference(pref: ThemePreference): void {
  const sysDark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const eff = resolveEffectiveTheme(pref, sysDark);
  try {
    window.localStorage.setItem(THEME_PREF_KEY, pref);
    window.localStorage.setItem('steno_theme', eff);
  } catch {
    // ignore storage errors
  }
  const w = window as unknown as {
    applyAppTheme?: (t: string) => void;
    syncPublicHeaderThemeToggle?: (t: string) => void;
  };
  if (typeof w.applyAppTheme === 'function') {
    w.applyAppTheme(eff);
  } else {
    document.documentElement.setAttribute('data-theme', eff);
    document.body.classList.toggle('dark-mode', eff === 'dark');
  }
  if (typeof w.syncPublicHeaderThemeToggle === 'function') {
    w.syncPublicHeaderThemeToggle(eff);
  }
  const autoBtn = document.getElementById('rp-auto-theme-btn');
  if (autoBtn) {
    const isAuto = pref === 'auto';
    autoBtn.classList.toggle('is-active', isAuto);
    autoBtn.setAttribute('aria-pressed', isAuto ? 'true' : 'false');
    autoBtn.textContent = isAuto ? 'Auto ✓' : 'Auto';
  }
}

function getCurrentUiLang(): UiLanguage {
  try {
    return window.localStorage.getItem(UI_LANG_KEY) === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

function applyUiLanguageLabels(lang: UiLanguage): void {
  try {
    window.localStorage.setItem(UI_LANG_KEY, lang);
  } catch {
    // ignore
  }
  document.documentElement.setAttribute('data-rp-lang', lang);
  const langBtn = document.getElementById('rp-lang-toggle-btn');
  if (langBtn) langBtn.textContent = lang === 'hi' ? 'हिंदी / EN' : 'EN / हिंदी';

  // Target real sidebar buttons via data-tab attributes in shell.html
  const tabKeyMap: Record<string, string> = {
    dashboard: 'dashboard',
    audio: 'audio_dictations',
    typingtest: 'typing_tests',
    livetests: 'live_tests',
    'batch-leaderboard': 'leaderboard',
    books: 'book_store',
    feedback: 'help_desk',
  };
  Object.entries(tabKeyMap).forEach(([tab, key]) => {
    const el = document.querySelector(`.nav-tab-btn[data-tab="${tab}"]`);
    if (!el) return;
    const lbl = el.querySelector('span:last-child');
    if (lbl && lbl.children.length === 0) {
      lbl.textContent = translatePracticeLabel(key, lang);
    }
  });

  const shortcutsBtn = document.getElementById('rp-open-shortcuts-btn');
  if (shortcutsBtn) {
    shortcutsBtn.innerHTML = `<i class="fa-solid fa-keyboard" aria-hidden="true"></i> <span>${esc(translatePracticeLabel('shortcuts', lang))} (?)</span>`;
  }
}

function injectUtilityControls(): void {
  // Bind the single inline Auto theme pill right beside #menu-theme-toggle-btn (no duplicate theme row)
  const autoBtn = document.getElementById('rp-auto-theme-btn');
  if (autoBtn && autoBtn.dataset.rpBound !== '1') {
    autoBtn.dataset.rpBound = '1';
    const saved = (() => {
      try {
        return window.localStorage.getItem(THEME_PREF_KEY) === 'auto' ? 'auto' : 'manual';
      } catch {
        return 'manual';
      }
    })();
    if (saved === 'auto') applyThemePreference('auto');
    autoBtn.addEventListener('click', () => {
      let curAuto = false;
      try {
        curAuto = window.localStorage.getItem(THEME_PREF_KEY) === 'auto';
      } catch {
        curAuto = false;
      }
      if (curAuto) {
        const eff = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        applyThemePreference(eff);
      } else {
        applyThemePreference('auto');
      }
    });
    // Clear Auto mode cleanly when the user flips the main Light/Dark switch directly
    const mainThemeSwitch = document.getElementById('menu-theme-toggle-btn');
    if (mainThemeSwitch && mainThemeSwitch.dataset.rpAutoSync !== '1') {
      mainThemeSwitch.dataset.rpAutoSync = '1';
      mainThemeSwitch.addEventListener('click', () => {
        try {
          window.localStorage.removeItem(THEME_PREF_KEY);
        } catch {
          // ignore
        }
        autoBtn.classList.remove('is-active');
        autoBtn.setAttribute('aria-pressed', 'false');
        autoBtn.textContent = 'Auto';
      });
    }
  }

  // Keep drawer footer compact: one slim 2-column row for EN/HI & Custom Typing
  const bar = document.getElementById('menu-bottom-utility-bar');
  if (bar && !document.getElementById('rp-util-compact-row')) {
    const row = document.createElement('div');
    row.id = 'rp-util-compact-row';
    row.className = 'rp-util-compact-row';
    row.innerHTML = `
      <button type="button" id="rp-lang-toggle-btn" class="btn btn-secondary btn-sm rp-util-pill-btn" title="Switch navigation labels between English and Hindi">${getCurrentUiLang() === 'hi' ? 'हिंदी / EN' : 'EN / हिंदी'}</button>
      <button type="button" id="rp-open-custom-typing-btn" class="btn btn-secondary btn-sm rp-util-pill-btn" title="Private browser-only custom passage typing drill"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> <span>Custom Type</span></button>
    `;
    const shortcutsBtn = document.getElementById('rp-open-shortcuts-btn');
    if (shortcutsBtn) bar.insertBefore(row, shortcutsBtn);
    else bar.appendChild(row);

    row.querySelector('#rp-lang-toggle-btn')?.addEventListener('click', () => {
      applyUiLanguageLabels(getCurrentUiLang() === 'hi' ? 'en' : 'hi');
    });
    row.querySelector('#rp-open-custom-typing-btn')?.addEventListener('click', openCustomTypingModal);
  }

  applyUiLanguageLabels(getCurrentUiLang());
}

/* ==========================================================================
 * 2. #14 Personal Custom-Passage Typing Modal + #17 Weak-Word Quick Drill
 * ========================================================================== */
function openCustomTypingModal(): void {
  const existing = document.getElementById('rp-custom-typing-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'rp-custom-typing-modal';
  modal.className = 'rp-re-modal-backdrop';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Personal Custom-Passage Typing Drill');
  modal.innerHTML = `
    <div class="rp-re-modal-card card-3d-studio">
      <div class="rp-re-modal-head">
        <div>
          <span class="rp-re-modal-kicker">Private Browser Drill · Zero Catalog Clutter</span>
          <h3>Personal Custom-Passage Typing</h3>
        </div>
        <button type="button" class="rp-re-modal-close" aria-label="Close">&times;</button>
      </div>
      <label class="rp-ops-label" for="rp-ct-master">Paste Passage to Practice</label>
      <textarea id="rp-ct-master" class="form-control" rows="4" placeholder="Paste any English or Hindi paragraph here for private timed practice..."></textarea>
      <div class="rp-ct-controls">
        <button type="button" class="btn btn-primary btn-sm" id="rp-ct-start">Start Timer</button>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-ct-finish" disabled>Check WPM &amp; Accuracy</button>
        <span id="rp-ct-timer" class="mono-num rp-ct-timer">00:00</span>
      </div>
      <label class="rp-ops-label" for="rp-ct-input">Type Here</label>
      <textarea id="rp-ct-input" class="form-control" rows="4" placeholder="Click Start Timer, then begin typing..." disabled></textarea>
      <div id="rp-ct-result" class="rp-ct-result" aria-live="polite"></div>
    </div>
  `;
  document.body.appendChild(modal);
  const detachTrap = attachModalFocusTrap(modal);

  let startMs = 0;
  let timerId = 0;
  const masterEl = modal.querySelector('#rp-ct-master') as HTMLTextAreaElement;
  const inputEl = modal.querySelector('#rp-ct-input') as HTMLTextAreaElement;
  const startBtn = modal.querySelector('#rp-ct-start') as HTMLButtonElement;
  const finishBtn = modal.querySelector('#rp-ct-finish') as HTMLButtonElement;
  const timerEl = modal.querySelector('#rp-ct-timer') as HTMLElement;
  const resEl = modal.querySelector('#rp-ct-result') as HTMLElement;

  const cleanup = () => {
    if (timerId) window.clearInterval(timerId);
    document.removeEventListener('keydown', onEsc);
    detachTrap();
    modal.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cleanup();
  };
  document.addEventListener('keydown', onEsc);
  modal.querySelector('.rp-re-modal-close')?.addEventListener('click', cleanup);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) cleanup();
  });

  startBtn.addEventListener('click', () => {
    if (!masterEl.value.trim()) {
      resEl.textContent = 'Please paste a practice passage first.';
      resEl.className = 'rp-ct-result is-warn';
      return;
    }
    startMs = Date.now();
    inputEl.disabled = false;
    inputEl.value = '';
    inputEl.focus();
    finishBtn.disabled = false;
    resEl.textContent = '';
    if (timerId) window.clearInterval(timerId);
    timerId = window.setInterval(() => {
      const sec = Math.floor((Date.now() - startMs) / 1000);
      timerEl.textContent = formatBookmarkTime(sec);
    }, 500);
  });

  finishBtn.addEventListener('click', () => {
    if (timerId) window.clearInterval(timerId);
    const sec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
    const r = evaluateCustomPassageTyping(masterEl.value, inputEl.value, sec);
    resEl.className = 'rp-ct-result is-good';
    resEl.innerHTML = `<strong>${r.wpm} WPM</strong> · <strong>${r.accuracy}% Accuracy</strong> · ${r.correctWords}/${r.typedWords} matched words (${r.durationSec}s)`;
    inputEl.disabled = true;
    finishBtn.disabled = true;
  });
}

function openWeakWordQuickDrillModal(): void {
  const state = getState();
  const gd = (state.globalData || {}) as Record<string, unknown>;
  const hist = [
    ...(Array.isArray(state.allTestHistoryList) ? state.allTestHistoryList : []),
    ...(Array.isArray(gd.userHistory) ? gd.userHistory : []),
  ] as Array<Record<string, unknown>>;
  const w = window as unknown as { getWeakOutlinesVault?: () => Array<Record<string, unknown>> };
  let vaultItems: Array<Record<string, unknown>> = [];
  if (typeof w.getWeakOutlinesVault === 'function') {
    try {
      const res = w.getWeakOutlinesVault();
      if (Array.isArray(res)) vaultItems = res;
    } catch {
      vaultItems = [];
    }
  } else {
    try {
      const raw = window.localStorage.getItem('steno_weak_outlines_vault_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) vaultItems = parsed as Array<Record<string, unknown>>;
    } catch {
      vaultItems = [];
    }
  }
  const words = extractWeakWordsForQuickDrill(vaultItems, hist, 12);
  const existing = document.getElementById('rp-weak-drill-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'rp-weak-drill-modal';
  modal.className = 'rp-re-modal-backdrop';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = `
    <div class="rp-re-modal-card rp-re-modal-card--sm card-3d-studio">
      <div class="rp-re-modal-head">
        <div>
          <span class="rp-re-modal-kicker">5-Minute Recall Drill</span>
          <h3>Weak-Word Replay Practice</h3>
        </div>
        <button type="button" class="rp-re-modal-close" aria-label="Close">&times;</button>
      </div>
      ${
        words.length === 0
          ? `<p class="rp-re-modal-note">Complete a dictation or typing test first — your missed words will appear here automatically for quick drills.</p>`
          : `
            <div class="rp-ww-chips">${words.map((w) => `<span class="rp-ww-chip">${esc(w)}</span>`).join('')}</div>
            <label class="rp-ops-label" for="rp-ww-inp">Retype the words above separated by spaces</label>
            <input id="rp-ww-inp" class="form-control" placeholder="${esc(words.slice(0, 3).join(' '))} ..." />
            <div class="rp-ct-controls">
              <button type="button" class="btn btn-primary btn-sm" id="rp-ww-speak">Read Aloud</button>
              <button type="button" class="btn btn-secondary btn-sm" id="rp-ww-check">Check Recall</button>
              <button type="button" class="btn btn-secondary btn-sm" id="rp-ww-print">Print Sheet (A4)</button>
            </div>
            <div id="rp-ww-res" class="rp-ct-result" aria-live="polite"></div>
          `
      }
    </div>
  `;
  document.body.appendChild(modal);
  const detachDrillTrap = attachModalFocusTrap(modal);
  const closeDrillModal = () => {
    document.removeEventListener('keydown', onDrillEsc);
    detachDrillTrap();
    modal.remove();
  };
  const onDrillEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeDrillModal();
  };
  document.addEventListener('keydown', onDrillEsc);
  modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeDrillModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeDrillModal();
  });

  modal.querySelector('#rp-ww-speak')?.addEventListener('click', () => {
    if ('speechSynthesis' in window && words.length > 0) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(words.join(', '));
      u.rate = 0.85;
      window.speechSynthesis.speak(u);
    }
  });
  modal.querySelector('#rp-ww-check')?.addEventListener('click', () => {
    const inp = (modal.querySelector('#rp-ww-inp') as HTMLInputElement | null)?.value || '';
    const r = evaluateCustomPassageTyping(words.join(' '), inp, 30);
    const out = modal.querySelector('#rp-ww-res');
    if (out) {
      out.className = 'rp-ct-result is-good';
      out.innerHTML = `Matched <strong>${r.correctWords}/${words.length}</strong> weak words (${r.accuracy}% accuracy).`;
    }
  });
  modal.querySelector('#rp-ww-print')?.addEventListener('click', () => {
    const activeUser = getActiveUser();
    const sName = String(activeUser?.name || activeUser?.Name || 'Student');
    const sheetModal = document.createElement('div');
    sheetModal.className = 'rp-re-modal-backdrop';
    sheetModal.setAttribute('role', 'dialog');
    sheetModal.setAttribute('aria-modal', 'true');
    sheetModal.setAttribute('aria-label', 'Printable Weak Words Practice Sheet');
    sheetModal.innerHTML = `
      <div class="rp-re-modal-card rp-halfpage-modal-card">
        <div class="rp-re-modal-head">
          <div><span class="rp-re-modal-kicker">Pen &amp; Paper Shorthand Drill</span><h3>Printable Weak Words Sheet</h3></div>
          <button type="button" class="rp-re-modal-close" aria-label="Close print sheet">&times;</button>
        </div>
        <div class="rp-halfpage-sheet">${buildWeakWordsPrintSheetHtml(words, sName)}</div>
        <div class="rp-re-modal-foot">
          <span class="rp-re-modal-note">Fits neatly on A4 paper for offline outline repetition.</span>
          <button type="button" class="btn btn-primary btn-sm" id="rp-ww-print-go">Print A4 Sheet</button>
        </div>
      </div>
    `;
    const closeSheet = () => {
      document.removeEventListener('keydown', onSheetEsc);
      detachSheetTrap();
      sheetModal.remove();
    };
    const onSheetEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSheet();
    };
    document.addEventListener('keydown', onSheetEsc);
    sheetModal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeSheet);
    sheetModal.querySelector('#rp-ww-print-go')?.addEventListener('click', () => window.print());
    sheetModal.addEventListener('click', (e) => {
      if (e.target === sheetModal) closeSheet();
    });
    document.body.appendChild(sheetModal);
    const detachSheetTrap = attachModalFocusTrap(sheetModal);
  });
}

/* ==========================================================================
 * 3. #16 Exam Countdown & Daily Streak Recovery Card (Dashboard)
 * ========================================================================== */
const EXAM_DATE_KEY = 'rp_target_exam_date_v1';
const EXAM_NAME_KEY = 'rp_target_exam_name_v1';

function syncDashboardExamCountdown(): void {
  const dash = document.getElementById('view-dashboard');
  if (!dash || dash.classList.contains('hidden') || (!dash.classList.contains('active-view') && dash.style.display === 'none')) return;
  const user = getActiveUser();
  if (!user) return;
  const anchor = document.getElementById('rp-dash-recommended-drill-bar') || document.querySelector('#view-dashboard .rp-saas-dash-hero');
  if (!anchor || !anchor.parentElement) return;

  let card = document.getElementById('rp-exam-countdown-card');
  if (!card) {
    card = document.createElement('div');
    card.id = 'rp-exam-countdown-card';
    card.className = 'rp-exam-countdown-card';
    anchor.insertAdjacentElement('afterend', card);
  }

  let targetDate = '';
  let examName = 'SSC Steno / High Court';
  try {
    targetDate = window.localStorage.getItem(EXAM_DATE_KEY) || '';
    examName = window.localStorage.getItem(EXAM_NAME_KEY) || examName;
  } catch {
    // ignore
  }
  const cd = computeExamCountdown(targetDate);
  const stObj = getState();
  const gdObj = (stObj.globalData || {}) as Record<string, unknown>;
  const histRows = [
    ...(Array.isArray(stObj.allTestHistoryList) ? stObj.allTestHistoryList : []),
    ...(Array.isArray(gdObj.userHistory) ? gdObj.userHistory : []),
  ] as Array<Record<string, unknown>>;
  const lastPracticeRaw = resolveLatestPracticeYmd(user, histRows);
  const rec = computeStreakRecoveryNote(lastPracticeRaw);

  card.innerHTML = `
    <div class="rp-ec-left">
      <span class="rp-ec-ico" aria-hidden="true"><i class="fa-solid fa-bullseye"></i></span>
      <div>
        <strong>${esc(examName)} · ${esc(cd.label)}</strong>
        <span class="${rec.needsRecovery ? 'is-amber' : ''}">${esc(rec.message)}</span>
      </div>
    </div>
    <div class="rp-ec-right">
      <input type="date" id="rp-ec-date-input" class="form-control rp-ec-input" value="${esc(targetDate)}" aria-label="Target Exam Date" />
      <button type="button" class="btn btn-secondary btn-sm" id="rp-ec-custom-btn">Custom Typing</button>
      <button type="button" class="btn btn-secondary btn-sm" id="rp-ec-print-plan-btn">Print Plan (A4)</button>
      <button type="button" class="btn btn-primary btn-sm" id="rp-ec-weak-btn">Weak-Word Drill</button>
    </div>
  `;

  card.querySelector('#rp-ec-date-input')?.addEventListener('change', (ev) => {
    const val = (ev.target as HTMLInputElement).value;
    try {
      window.localStorage.setItem(EXAM_DATE_KEY, val);
    } catch {
      // ignore
    }
    syncDashboardExamCountdown();
  });
  card.querySelector('#rp-ec-custom-btn')?.addEventListener('click', openCustomTypingModal);
  card.querySelector('#rp-ec-weak-btn')?.addEventListener('click', openWeakWordQuickDrillModal);
  card.querySelector('#rp-ec-print-plan-btn')?.addEventListener('click', () => {
    const sName = String(user.name || user.Name || 'Student');
    let savedWpmGoal = 0;
    try {
      savedWpmGoal = Number(window.localStorage.getItem('rp_daily_wpm_goal_v1') || 0) || 0;
    } catch {
      savedWpmGoal = 0;
    }
    const goalRaw = savedWpmGoal || Number(user.targetWpm || user.dailyWpmGoal || user.speedGoal || 100) || 100;
    const w = window as unknown as { getWeakOutlinesVault?: () => Array<Record<string, unknown>> };
    let vaultItems: Array<Record<string, unknown>> = [];
    if (typeof w.getWeakOutlinesVault === 'function') {
      try {
        const res = w.getWeakOutlinesVault();
        if (Array.isArray(res)) vaultItems = res;
      } catch {
        vaultItems = [];
      }
    }
    const weakWords = extractWeakWordsForQuickDrill(vaultItems, histRows, 10);
    const modal = document.createElement('div');
    modal.id = 'rp-study-planner-modal';
    modal.className = 'rp-re-modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Printable Weekly Study Planner');
    modal.innerHTML = `
      <div class="rp-re-modal-card rp-halfpage-modal-card">
        <div class="rp-re-modal-head">
          <div><span class="rp-re-modal-kicker">Offline 7-Day Schedule</span><h3>Printable Study Planner (A4)</h3></div>
          <button type="button" class="rp-re-modal-close" aria-label="Close planner dialog">&times;</button>
        </div>
        <div class="rp-halfpage-sheet">${buildWeeklyStudyPlannerPrintSheetHtml({
          studentName: sName,
          examName,
          countdownLabel: cd.label,
          dailyWpmGoal: goalRaw,
          weakWords,
        })}</div>
        <div class="rp-re-modal-foot">
          <span class="rp-re-modal-note">Print or save as PDF for pen-and-paper weekly tracking.</span>
          <button type="button" class="btn btn-primary btn-sm" id="rp-plan-print-go">Print A4 Sheet</button>
        </div>
      </div>
    `;
    let detachTrap: () => void = () => {};
    const closePlan = () => {
      document.removeEventListener('keydown', onPlanEsc);
      detachTrap();
      modal.remove();
    };
    const onPlanEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') closePlan(); };
    document.addEventListener('keydown', onPlanEsc);
    modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closePlan);
    modal.querySelector('#rp-plan-print-go')?.addEventListener('click', () => window.print());
    modal.addEventListener('click', (e) => { if (e.target === modal) closePlan(); });
    document.body.appendChild(modal);
    detachTrap = attachModalFocusTrap(modal);
  });
}

/* ==========================================================================
 * 4. #13 Audio Dictation Timestamp Bookmarks
 * ========================================================================== */
function attachAudioBookmarks(): void {
  const audios = document.querySelectorAll<HTMLAudioElement>('audio');
  audios.forEach((audio, idx) => {
    if (audio.dataset.rpBmBound === '1') return;
    // Skip ambient/notification/hidden audio elements (e.g. #exam-hall-audio in shell.html)
    if (audio.id === 'exam-hall-audio' || audio.hasAttribute('loop') || audio.hidden) return;
    if (!audio.hasAttribute('controls')) return;
    const hostView = audio.closest('.app-view, .modal-backdrop');
    if (!hostView || hostView.id === 'view-auth') return;
    const st = window.getComputedStyle(audio);
    if (st.display === 'none' || st.visibility === 'hidden') return;
    audio.dataset.rpBmBound = '1';
    const key = `rp_audio_bm_${(audio.currentSrc || audio.src || audio.id || `track-${idx}`).slice(-48).replace(/\W+/g, '_')}`;

    const wrap = document.createElement('div');
    wrap.className = 'rp-audio-bm-bar';
    const render = () => {
      let items: AudioBookmarkItem[] = [];
      try {
        items = JSON.parse(window.localStorage.getItem(key) || '[]');
      } catch {
        items = [];
      }
      wrap.innerHTML = `
        <button type="button" class="btn btn-secondary btn-sm rp-bm-add">+ Mark ${formatBookmarkTime(audio.currentTime || 0)}</button>
        <div class="rp-bm-chips">
          ${items.map((b) => `<button type="button" class="rp-bm-chip" data-sec="${b.seconds}" title="Jump to ${formatBookmarkTime(b.seconds)}">${esc(formatBookmarkTime(b.seconds))} · ${esc(b.label)}</button>`).join('')}
        </div>
      `;
      wrap.querySelector('.rp-bm-add')?.addEventListener('click', () => {
        const sec = Math.floor(audio.currentTime || 0);
        const next = upsertAudioBookmark(items, sec, `Para @ ${formatBookmarkTime(sec)}`);
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // ignore
        }
        render();
      });
      wrap.querySelectorAll('[data-sec]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const s = Number((chip as HTMLElement).dataset.sec || 0);
          audio.currentTime = s;
          audio.play().catch(() => {});
        });
      });
    };
    audio.insertAdjacentElement('afterend', wrap);
    audio.addEventListener('timeupdate', () => {
      const addBtn = wrap.querySelector('.rp-bm-add');
      if (addBtn) addBtn.textContent = `+ Mark ${formatBookmarkTime(audio.currentTime || 0)}`;
    });
    render();
  });
}

/* ==========================================================================
 * 5. Admin Ops Enhancements (#2,#3,#4,#5,#6,#7,#8,#9,#10,#11,#20,#21,#22,#23,#24,#25,#28,#29)
 * ========================================================================== */
const BLOCKED_PIN_KEY = 'rp_blocked_pin_prefixes_v1';
const DRAFT_PREFIX = 'rp_form_draft_v1_';

function syncAdminOpsPack(): void {
  const viewAdmin = document.getElementById('view-admin');
  if (!viewAdmin || viewAdmin.classList.contains('hidden')) return;
  const user = getActiveUser();
  if (!user || !isAdminOrAboveUser(user)) return;
  const isOwner = isSuperadminUser(user);

  // Live low-stock alert badge on Admin Books sidebar nav item
  const booksNavBtn = document.querySelector<HTMLElement>('[data-admin-subtab="books"]');
  if (booksNavBtn) {
    const stForStock = getState();
    const adForStock = (stForStock.adminData || {}) as Record<string, unknown>;
    const stockBooks = (Array.isArray(adForStock.books) && adForStock.books.length > 0
      ? adForStock.books
      : (Array.isArray(stForStock.booksCatalog) ? stForStock.booksCatalog : [])) as Array<Record<string, unknown>>;
    const lowStock = countLowStockPhysicalBooks(stockBooks, 10);
    let badge = document.getElementById('rp-admin-books-lowstock-badge');
    if (lowStock.count > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.id = 'rp-admin-books-lowstock-badge';
        badge.className = 'rp-nav-lowstock-badge mono-num';
        booksNavBtn.appendChild(badge);
      }
      badge.textContent = `${lowStock.count} low`;
      badge.title = `Low stock (<${lowStock.threshold} copies): ${lowStock.titles.slice(0, 5).join(', ')}`;
    } else if (badge) {
      badge.remove();
    }
  }

  // #28 Hide raw technical diagnostics strictly from non-Owner helpers
  if (!isOwner) {
    document.querySelectorAll<HTMLElement>(
      '[data-admin-subtab="power-suite"], #admin-email-queue-card, #admin-sheet-health-card, #as-owner-diag-backup-card, #admin-backend-version-badge'
    ).forEach((el) => el.classList.add('rp-owner-only-hidden'));
  }

  // Owner-only Diagnostics Error Viewer & Local Backup JSON Dry-Run Diff Preview
  if (isOwner) {
    const diagLoadBtn = document.getElementById('rp-diag-load-btn');
    const diagClearBtn = document.getElementById('rp-diag-clear-btn');
    const diagOut = document.getElementById('rp-diag-errors-output');
    const dryRunInput = document.getElementById('rp-backup-dryrun-file') as HTMLInputElement | null;
    const dryRunOut = document.getElementById('rp-backup-dryrun-output');
    const renderDiagRows = (errors: Array<Record<string, unknown>>) => {
      if (!diagOut) return;
      if (!errors.length) {
        diagOut.innerHTML = `<span style="color:#059669; font-weight:700;">No recorded backend errors in ring buffer.</span>`;
        return;
      }
      diagOut.innerHTML = `<div style="overflow-x:auto;"><table class="rp-diag-table"><thead><tr><th>Time</th><th>Context</th><th>Message</th></tr></thead><tbody>${
        errors.map((er) => `<tr><td class="mono-num">${esc(String(er.at || '').slice(0, 19).replace('T', ' '))}</td><td><strong>${esc(String(er.context || '-'))}</strong></td><td>${esc(String(er.message || '-'))}</td></tr>`).join('')
      }</tbody></table></div>`;
    };
    if (diagLoadBtn && diagLoadBtn.dataset.rpBound !== '1') {
      diagLoadBtn.dataset.rpBound = '1';
      diagLoadBtn.addEventListener('click', async () => {
        const apiCallFn = (window as unknown as { apiCall?: (a: string, p?: Record<string, unknown>, s?: boolean) => Promise<Record<string, unknown>> }).apiCall;
        if (typeof apiCallFn !== 'function' || !diagOut) return;
        diagOut.textContent = 'Loading diagnostic buffer...';
        try {
          const res = await apiCallFn('getBackendDiagErrors', {}, true);
          if (res && res.success && Array.isArray(res.errors)) {
            renderDiagRows(res.errors as Array<Record<string, unknown>>);
          } else {
            diagOut.textContent = String(res?.message || 'Unable to load diagnostics.');
          }
        } catch {
          diagOut.textContent = 'Could not reach backend diagnostic endpoint.';
        }
      });
    }
    if (diagClearBtn && diagClearBtn.dataset.rpBound !== '1') {
      diagClearBtn.dataset.rpBound = '1';
      diagClearBtn.addEventListener('click', async () => {
        const apiCallFn = (window as unknown as { apiCall?: (a: string, p?: Record<string, unknown>, s?: boolean) => Promise<Record<string, unknown>> }).apiCall;
        if (typeof apiCallFn !== 'function' || !diagOut) return;
        try {
          const res = await apiCallFn('clearBackendDiagErrors', {}, false);
          if (res && res.success) renderDiagRows([]);
          else diagOut.textContent = String(res?.message || 'Could not clear diagnostics.');
        } catch {
          diagOut.textContent = 'Failed to clear diagnostic buffer.';
        }
      });
    }
    if (dryRunInput && dryRunInput.dataset.rpBound !== '1') {
      dryRunInput.dataset.rpBound = '1';
      dryRunInput.addEventListener('change', () => {
        const file = dryRunInput.files?.[0];
        if (!file || !dryRunOut) return;
        const reader = new FileReader();
        reader.onload = () => {
          const st = getState();
          const ad = (st.adminData || {}) as Record<string, unknown>;
          const liveCounts: Record<string, number> = {
            USERS: Array.isArray(ad.users) ? ad.users.length : 0,
            BOOKS: Array.isArray(st.booksCatalog) ? st.booksCatalog.length : 0,
            BOOK_ORDERS: Array.isArray(ad.bookOrders) ? ad.bookOrders.length : 0,
            FEE_LEDGER: Array.isArray(ad.feeLedger) ? ad.feeLedger.length : 0,
            BOOK_COUPONS: Array.isArray(ad.bookCoupons) ? ad.bookCoupons.length : 0,
          };
          const diff = diffBackupJsonAgainstLive(String(reader.result || ''), liveCounts);
          if (!diff.ok) {
            dryRunOut.innerHTML = `<span style="color:#dc2626; font-weight:700;">${esc(diff.error || 'Could not parse backup JSON.')}</span>`;
            return;
          }
          dryRunOut.innerHTML = `
            <div style="margin-bottom:6px;"><strong>Dry-Run Preview</strong> · Exported: <span class="mono-num">${esc(diff.exportedAt)}</span> · Total backup rows: <strong class="mono-num">${diff.totalBackupRows}</strong></div>
            ${diff.warnings.length ? `<div style="color:#b45309; margin-bottom:6px;">${diff.warnings.map((wMsg) => `⚠ ${esc(wMsg)}`).join('<br>')}</div>` : ''}
            <div style="overflow-x:auto;"><table class="rp-diag-table"><thead><tr><th>Sheet</th><th>Backup Rows</th><th>Loaded Live</th><th>Delta</th></tr></thead><tbody>${
              diff.sheets.map((s) => `<tr><td><strong>${esc(s.sheetName)}</strong></td><td class="mono-num">${s.backupRows}</td><td class="mono-num">${s.liveRows === null ? '—' : s.liveRows}</td><td class="mono-num">${s.delta === null ? '—' : (s.delta >= 0 ? `+${s.delta}` : String(s.delta))}</td></tr>`).join('')
            }</tbody></table></div>
          `;
        };
        reader.readAsText(file);
        dryRunInput.value = '';
      });
    }
  }

  // Bind merged Action Inbox controls (#rp-pj-pii-toggle & #rp-pj-archive-csv) — persist state across table renders
  if (viewAdmin.dataset.rpPiiMasked === undefined) {
    viewAdmin.dataset.rpPiiMasked = !isOwner ? '1' : '0';
  }
  const applyPiiMask = () => {
    const piiMasked = viewAdmin.dataset.rpPiiMasked === '1';
    // Mask strictly explicit .rp-pii-cell elements and email addresses (never UTRs or Order IDs!)
    const cells = viewAdmin.querySelectorAll<HTMLElement>('.rp-pii-cell, td');
    cells.forEach((cell) => {
      const isMarked = cell.classList.contains('rp-pii-cell');
      const txt = (cell.dataset.rpOrigText ?? cell.textContent ?? '').trim();
      if (!txt) return;
      const looksEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(txt);
      const looksPhone = isMarked && /^(?:\+?91[\s-]?)?[6-9]\d{9}$/.test(txt.replace(/\s+/g, ''));
      if (!looksEmail && !looksPhone) return;
      if (!cell.dataset.rpOrigText) cell.dataset.rpOrigText = txt;
      cell.textContent = piiMasked ? (looksEmail ? maskContactEmail(txt) : maskContactPhone(txt)) : cell.dataset.rpOrigText;
    });
    const curBtn = document.getElementById('rp-pj-pii-toggle');
    if (curBtn) curBtn.textContent = `Mask PII: ${piiMasked ? 'ON' : 'OFF'}`;
  };
  (window as unknown as Record<string, unknown>).__rpReapplyAdminPiiMask = applyPiiMask;

  const piiBtn = document.getElementById('rp-pj-pii-toggle');
  if (piiBtn && piiBtn.dataset.rpBound !== '1') {
    piiBtn.dataset.rpBound = '1';
    piiBtn.addEventListener('click', () => {
      viewAdmin.dataset.rpPiiMasked = viewAdmin.dataset.rpPiiMasked === '1' ? '0' : '1';
      applyPiiMask();
    });
  }
  if (viewAdmin.dataset.rpPiiMasked === '1') applyPiiMask();

  const csvBtn = document.getElementById('rp-pj-archive-csv');
  if (csvBtn && csvBtn.dataset.rpBound !== '1') {
    csvBtn.dataset.rpBound = '1';
    csvBtn.addEventListener('click', () => {
      const state = getState();
      const ad = (state.adminData || {}) as Record<string, unknown>;
      const logs = (Array.isArray(ad.logs) ? ad.logs : []) as Array<Record<string, unknown>>;
      const curYr = new Date().getFullYear();
      const oldLogs = filterRowsBeforeYear(logs, curYr);
      const exportRows = oldLogs.length > 0 ? oldLogs : logs;
      if (exportRows.length === 0) {
        const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
        if (showToast) showToast('No loaded log rows available to export yet.', 'warning');
        return;
      }
      const csv = rowsToCsvString(exportRows);
      const fname = oldLogs.length > 0 ? `rp-archive-pre-${curYr}.csv` : `rp-loaded-logs-${curYr}.csv`;
      triggerCsvDownload(fname, csv);
    });
  }

  // #3 1-Click "Pause Duty" button inside Access Control expiry block
  const expWrap = document.getElementById('rp-perm-expiry-wrap');
  if (expWrap && !document.getElementById('rp-pause-duty-quick-btn')) {
    const pauseBtn = document.createElement('button');
    pauseBtn.id = 'rp-pause-duty-quick-btn';
    pauseBtn.type = 'button';
    pauseBtn.className = 'btn btn-secondary btn-sm rp-pause-duty-btn';
    const syncPauseLabel = () => {
      const chk = document.getElementById('duty-flag-paused') as HTMLInputElement | null;
      const paused = Boolean(chk?.checked);
      pauseBtn.textContent = paused ? 'Duty Paused (Resume)' : 'Pause Duty (Exams)';
      pauseBtn.classList.toggle('is-paused', paused);
    };
    pauseBtn.addEventListener('click', () => {
      const chk = document.getElementById('duty-flag-paused') as HTMLInputElement | null;
      if (chk) {
        chk.checked = !chk.checked;
        chk.dispatchEvent(new Event('change'));
      }
      syncPauseLabel();
    });
    expWrap.querySelector('.rp-pe-right')?.appendChild(pauseBtn);
    syncPauseLabel();
  }

  // #4 Staff Handover Checklist Template (real input id: #staff-handover-notes-input)
  const handoverInp = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('#staff-handover-notes-input, textarea[id*="handover" i]');
  if (handoverInp && !handoverInp.dataset.rpChecklistBound) {
    handoverInp.dataset.rpChecklistBound = '1';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm rp-checklist-btn';
    btn.textContent = 'Insert Shift Checklist';
    btn.addEventListener('click', () => {
      const isSingleLine = handoverInp.tagName === 'INPUT';
      const tpl = isSingleLine
        ? STAFF_HANDOVER_CHECKLIST_TEMPLATE.replace(/\s*\n+\s*/g, ' | ')
        : STAFF_HANDOVER_CHECKLIST_TEMPLATE;
      handoverInp.value = handoverInp.value.trim() ? `${handoverInp.value.trim()}${isSingleLine ? ' | ' : '\n\n'}${tpl}` : tpl;
      handoverInp.dispatchEvent(new Event('input'));
    });
    handoverInp.insertAdjacentElement('beforebegin', btn);
  }

  // #23 Telegram Bulk Alert Routing Tip (NO Daily Owner Digest!)
  const alertsPanel = document.getElementById('admin-sub-scheduled-alerts') || document.getElementById('admin-sub-banner');
  if (alertsPanel && !document.getElementById('rp-telegram-quota-tip')) {
    const tip = document.createElement('div');
    tip.id = 'rp-telegram-quota-tip';
    tip.className = 'rp-inline-tip-banner';
    tip.innerHTML = `<i class="fa-brands fa-telegram" aria-hidden="true"></i> <span><strong>Free-Quota Tip:</strong> Route bulk notices, live-test alerts &amp; batch reminders via free Telegram so your ~100/day Gmail stays reserved for Login OTP, fee receipts, and shipping tracking.</span>`;
    alertsPanel.prepend(tip);
  }

  // #7, #8, #9, #10 Book Orders Ops Bar (REAL tbody id: #admin-book-orders-table-body)
  const bookOrdersTable = document.getElementById('admin-book-orders-table-body');
  if (bookOrdersTable) {
    const state = getState();
    const ad = (state.adminData || {}) as Record<string, unknown>;
    const orders = (Array.isArray(ad.bookOrders) ? ad.bookOrders : []) as Array<Record<string, unknown>>;
    const queueSummary = summarizeSoloPackingQueue(orders);
    const rto = computeRtoSummary(orders);
    const riskCount = Object.keys(detectBookOrderRiskFlags(orders)).length;
    const staleSummary = findStaleBookOrders(orders);
    const nextInv = formatSequentialInvoiceNo('RPS-B', orders.length + 1);
    let blockedStr = typeof state.blockedPinPrefixes === 'string' ? state.blockedPinPrefixes : '';
    if (!blockedStr) {
      try {
        blockedStr = window.localStorage.getItem(BLOCKED_PIN_KEY) || '';
      } catch {
        blockedStr = '';
      }
    }

    let bar = document.getElementById('rp-book-ops-toolbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'rp-book-ops-toolbar';
      bar.className = 'rp-book-ops-toolbar';
      const tableWrap = bookOrdersTable.closest('table')?.parentElement || bookOrdersTable.closest('table');
      tableWrap?.insertAdjacentElement('beforebegin', bar);
    }

    const activePinEl = document.getElementById('rp-blocked-pins-inp') as HTMLInputElement | null;
    const isEditingPins = activePinEl && document.activeElement === activePinEl;
    const preservedPins = isEditingPins ? activePinEl.value : blockedStr;

    bar.innerHTML = `
      <div class="rp-bot-stats mono-num">
        <span>Verify Pending: <strong>${queueSummary.verifyPendingCount}</strong></span>
        <span class="is-ready">Ready to Pack: <strong>${queueSummary.readyToPackCount}</strong></span>
        <span>Shipped: <strong>${rto.shippedCount}</strong></span>
        <span>Delivered: <strong>${rto.deliveredCount}</strong></span>
        <span class="is-rto">RTO: <strong>${rto.rtoCount}</strong></span>
        ${riskCount > 0 ? `<span class="is-risk">Risk Flags: <strong>${riskCount}</strong></span>` : ''}
        ${staleSummary.totalStaleCount > 0 ? `<span class="is-stale" title="Unpacked >48h: ${staleSummary.unpackedOver48h.length} · In transit >7d: ${staleSummary.inTransitOver7d.length}">Stale: <strong>${staleSummary.totalStaleCount}</strong></span>` : ''}
        <span class="is-inv">Next Invoice: <strong>${esc(nextInv)}</strong></span>
      </div>
      <div class="rp-bot-actions">
        <input id="rp-blocked-pins-inp" class="form-control rp-bot-pin-inp" placeholder="Blocked PIN zones (e.g. 799, 190)" value="${esc(preservedPins)}" />
        <button type="button" class="btn btn-secondary btn-sm" id="rp-save-blocked-pins">Save Zones</button>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-copy-pack-list">Copy Pack List</button>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-download-post-manifest">India Post CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-import-post-receipts">Import Post Receipts</button>
        ${staleSummary.inTransitOver7d.length > 0 ? `<button type="button" class="btn btn-outline btn-sm rp-delay-rem-btn" id="rp-delay-reminders-btn">Delay Reminders (${staleSummary.inTransitOver7d.length})</button>` : ''}
        <button type="button" class="btn btn-secondary btn-sm" id="rp-print-half-page-sheet">Invoice+Slip (2-up)</button>
        <button type="button" class="btn btn-primary btn-sm" id="rp-print-a4-labels">Print A4 Labels (4-up)</button>
      </div>
    `;

    bar.querySelector('#rp-save-blocked-pins')?.addEventListener('click', async () => {
      const v = (bar?.querySelector('#rp-blocked-pins-inp') as HTMLInputElement | null)?.value || '';
      const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
      try {
        window.localStorage.setItem(BLOCKED_PIN_KEY, v);
      } catch {
        // ignore
      }
      const apiCallFn = (window as unknown as { apiCall?: (a: string, p?: Record<string, unknown>) => Promise<Record<string, unknown>> }).apiCall;
      if (typeof apiCallFn === 'function') {
        try {
          const res = await apiCallFn('saveBlockedPinZones', { blockedPinPrefixes: v });
          if (res && res.success) {
            const st = getState();
            st.blockedPinPrefixes = String(res.blockedPinPrefixes ?? v);
            try {
              window.localStorage.setItem(BLOCKED_PIN_KEY, String(res.blockedPinPrefixes ?? v));
            } catch {
              // ignore
            }
            if (showToast) showToast('Courier PIN zones saved to Google Sheet!', 'success');
            return;
          }
        } catch {
          // fallback toast below
        }
      }
      if (showToast) showToast('Saved locally. Redeploy backend to sync PIN zones for all students.', 'warning');
    });

    bar.querySelector('#rp-copy-pack-list')?.addEventListener('click', async () => {
      const latestAd = (getState().adminData || {}) as Record<string, unknown>;
      const latestOrders = (Array.isArray(latestAd.bookOrders) ? latestAd.bookOrders : []) as Array<Record<string, unknown>>;
      const readyCount = extractUnshippedPhysicalOrders(latestOrders, { includeShipped: false }).length;
      const text = buildSoloPackingChecklistText(latestOrders);
      const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
      try {
        await navigator.clipboard.writeText(text);
        if (showToast) showToast(readyCount > 0 ? `Copied solo packing list (${readyCount} ready parcels)!` : 'Copied packing status (0 pending boxes).', 'success');
      } catch {
        if (showToast) showToast('Could not copy packing list to clipboard.', 'warning');
      }
    });

    bar.querySelector('#rp-download-post-manifest')?.addEventListener('click', () => {
      const latestSt = getState();
      const latestAd = (latestSt.adminData || {}) as Record<string, unknown>;
      const latestOrders = (Array.isArray(latestAd.bookOrders) ? latestAd.bookOrders : []) as Array<Record<string, unknown>>;
      const catalogBooks = (Array.isArray(latestSt.booksCatalog) ? latestSt.booksCatalog : []) as Array<Record<string, unknown>>;
      const csv = buildIndiaPostManifestCsv(latestOrders, catalogBooks);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerCsvDownload(`india-post-manifest-${stamp}.csv`, csv);
      const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
      if (showToast) showToast('India Post dispatch manifest CSV downloaded!', 'success');
    });

    bar.querySelector('#rp-import-post-receipts')?.addEventListener('click', () => {
      document.getElementById('rp-post-receipts-modal')?.remove();
      const modal = document.createElement('div');
      modal.id = 'rp-post-receipts-modal';
      modal.className = 'rp-re-modal-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Import India Post Speed Post Receipts');
      modal.innerHTML = `
        <div class="rp-re-modal-card rp-halfpage-modal-card">
          <div class="rp-re-modal-head">
            <div><span class="rp-re-modal-kicker">Bulk AWB Importer · Zero Paid API</span><h3>Import India Post Receipts</h3></div>
            <button type="button" class="rp-re-modal-close" aria-label="Close receipt importer">&times;</button>
          </div>
          <div class="rp-halfpage-sheet">
            <label class="rp-ops-label" for="rp-post-paste-ta">Paste one Order ID + Speed Post AWB per line (space, tab, or comma separated)</label>
            <textarea id="rp-post-paste-ta" class="form-control" rows="6" placeholder="BKORD-101  EE123456789IN&#10;BKCRT-202, EE987654321IN"></textarea>
            <div class="rp-ct-controls" style="margin-top:8px;">
              <button type="button" class="btn btn-secondary btn-sm" id="rp-post-preview-btn">Preview Parsed Rows</button>
            </div>
            <div id="rp-post-preview-out" style="margin-top:10px; font-size:12px;"></div>
          </div>
          <div class="rp-re-modal-foot">
            <span class="rp-re-modal-note">Marks matched orders as SHIPPED with courier = India Post.</span>
            <button type="button" class="btn btn-primary btn-sm" id="rp-post-save-btn" disabled>Save Tracking Numbers</button>
          </div>
        </div>
      `;
      let detachTrap: () => void = () => {};
      let parsedEntries: Array<Record<string, unknown>> = [];
      const closeImp = () => {
        document.removeEventListener('keydown', onImpEsc);
        detachTrap();
        modal.remove();
      };
      const onImpEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeImp(); };
      document.addEventListener('keydown', onImpEsc);
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeImp);
      modal.addEventListener('click', (e) => { if (e.target === modal) closeImp(); });

      const previewOut = modal.querySelector('#rp-post-preview-out') as HTMLElement | null;
      const saveBtn = modal.querySelector('#rp-post-save-btn') as HTMLButtonElement | null;
      modal.querySelector('#rp-post-preview-btn')?.addEventListener('click', () => {
        const raw = (modal.querySelector('#rp-post-paste-ta') as HTMLTextAreaElement | null)?.value || '';
        const res = parseSpeedPostReceiptPaste(raw);
        parsedEntries = res.entries as unknown as Array<Record<string, unknown>>;
        if (!previewOut || !saveBtn) return;
        saveBtn.disabled = parsedEntries.length === 0;
        if (parsedEntries.length === 0) {
          previewOut.innerHTML = `<span style="color:#b45309; font-weight:700;">${esc(res.errors[0] || 'No valid Order ID + AWB pairs detected.')}</span>`;
          return;
        }
        previewOut.innerHTML = `
          <div style="margin-bottom:6px;"><strong>${res.entries.length}</strong> valid receipts ready${res.skipped ? ` · ${res.skipped} skipped` : ''}.</div>
          <div style="overflow-x:auto;"><table class="rp-diag-table"><thead><tr><th>Order ID</th><th>Courier</th><th>AWB</th><th>Status</th></tr></thead><tbody>${
            res.entries.map((en) => `<tr><td class="mono-num"><strong>${esc(en.orderId)}</strong></td><td>${esc(en.courierPartner)}</td><td class="mono-num">${esc(en.trackingNumber)}</td><td>${esc(en.status || 'SHIPPED')}</td></tr>`).join('')
          }</tbody></table></div>
          ${res.errors.length ? `<div style="margin-top:6px; color:#b45309;">${res.errors.slice(0, 4).map((er) => `• ${esc(er)}`).join('<br>')}</div>` : ''}
        `;
      });

      saveBtn?.addEventListener('click', async () => {
        const apiCallFn = (window as unknown as { apiCall?: (a: string, p?: Record<string, unknown>) => Promise<Record<string, unknown>> }).apiCall;
        const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
        if (typeof apiCallFn !== 'function' || parsedEntries.length === 0) return;
        saveBtn.disabled = true;
        try {
          const res = await apiCallFn('bulkSaveBookOrderTracking', { entries: parsedEntries });
          if (res && res.success) {
            if (showToast) showToast(String(res.message || `Saved ${parsedEntries.length} tracking numbers!`), 'success');
            closeImp();
          } else {
            saveBtn.disabled = false;
            if (showToast) showToast(String(res?.message || 'Could not save tracking numbers.'), 'error');
          }
        } catch {
          saveBtn.disabled = false;
          if (showToast) showToast('Network error saving tracking numbers.', 'error');
        }
      });
      document.body.appendChild(modal);
      detachTrap = attachModalFocusTrap(modal);
    });

    bar.querySelector('#rp-delay-reminders-btn')?.addEventListener('click', () => {
      const latestAd = (getState().adminData || {}) as Record<string, unknown>;
      const latestOrders = (Array.isArray(latestAd.bookOrders) ? latestAd.bookOrders : []) as Array<Record<string, unknown>>;
      const delayed = findStaleBookOrders(latestOrders).inTransitOver7d;
      document.getElementById('rp-delay-reminders-modal')?.remove();
      const modal = document.createElement('div');
      modal.id = 'rp-delay-reminders-modal';
      modal.className = 'rp-re-modal-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Delayed Parcel WhatsApp Reminders');
      modal.innerHTML = `
        <div class="rp-re-modal-card rp-halfpage-modal-card">
          <div class="rp-re-modal-head">
            <div><span class="rp-re-modal-kicker">In Transit &gt; 7 Days · Free wa.me Links</span><h3>Shipping Delay Reminders (${delayed.length})</h3></div>
            <button type="button" class="rp-re-modal-close" aria-label="Close delay reminders">&times;</button>
          </div>
          <div class="rp-halfpage-sheet">
            ${delayed.length === 0 ? `<p class="rp-re-modal-note">No parcels are currently over 7 days in transit.</p>` : delayed.map((ord, idx) => {
              const o = ord as Record<string, unknown>;
              const msg = buildShippingDelayReminderMessage(ord);
              const phone = String(o.shippingPhone || o.userMobile || o.UserMobile || '').replace(/\D/g, '');
              const baseWa = phone ? buildWhatsAppChatUrl(phone, 'ticket_reply', { name: String(o.shippingName || o.userName || 'Student') }) : '';
              const waHref = baseWa ? `${baseWa.split('?')[0]}?text=${encodeURIComponent(msg)}` : '';
              return `<div class="rp-delay-row">
                <div style="min-width:0; flex:1;">
                  <strong>${esc(String(o.orderId || o.OrderID || ''))}</strong> · ${esc(String(o.shippingName || o.userName || 'Student'))}
                  <div style="font-size:11.5px; color:var(--text-muted);">${esc(String(o.bookTitle || o.BookTitle || 'Book'))} · ${esc(String(o.courierPartner || o.courierName || 'Courier'))} ${o.trackingNumber ? `(${esc(String(o.trackingNumber))})` : ''}</div>
                </div>
                <div style="display:flex; gap:6px; flex-shrink:0; flex-wrap:wrap;">
                  ${waHref ? `<a href="${esc(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Send WA</a>` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-copy-delay="${idx}">Copy Msg</button>
                </div>
              </div>`;
            }).join('')}
          </div>
        </div>
      `;
      let detachTrap: () => void = () => {};
      const closeDelay = () => {
        document.removeEventListener('keydown', onDelayEsc);
        detachTrap();
        modal.remove();
      };
      const onDelayEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeDelay(); };
      document.addEventListener('keydown', onDelayEsc);
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeDelay);
      modal.addEventListener('click', (e) => { if (e.target === modal) closeDelay(); });
      modal.querySelectorAll('[data-copy-delay]').forEach((btn) => btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-copy-delay'));
        const target = delayed[idx];
        const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
        if (!target) return;
        try {
          await navigator.clipboard.writeText(buildShippingDelayReminderMessage(target));
          if (showToast) showToast('Delay follow-up message copied!', 'success');
        } catch {
          if (showToast) showToast('Could not copy message.', 'warning');
        }
      }));
      document.body.appendChild(modal);
      detachTrap = attachModalFocusTrap(modal);
    });

    bar.querySelector('#rp-print-a4-labels')?.addEventListener('click', () => {
      const latestAd = (getState().adminData || {}) as Record<string, unknown>;
      const latestOrders = (Array.isArray(latestAd.bookOrders) ? latestAd.bookOrders : []) as Array<Record<string, unknown>>;
      let includeShipped = false;
      const toDispatchCards = (inclShipped: boolean): DispatchLabelOrder[] =>
        extractUnshippedPhysicalOrders(latestOrders, { includeShipped: inclShipped }).map((o) => ({
          orderId: String(o.orderId ?? o.OrderID ?? ''),
          name: String(o.shippingName ?? o.userName ?? o.UserName ?? ''),
          phone: String(o.shippingPhone ?? o.userMobile ?? o.UserMobile ?? ''),
          address: String(o.shippingAddress ?? o.ShippingAddress ?? ''),
          city: String(o.city ?? o.City ?? ''),
          pincode: String(o.pincode ?? o.Pincode ?? ''),
          bookTitle: String(o.bookTitle ?? o.BookTitle ?? ''),
          format: String(o.formatChosen ?? o.formatType ?? 'physical'),
          invoiceNo: String(o.invoiceNumber ?? o.InvoiceNo ?? ''),
        }));

      const modal = document.createElement('div');
      modal.className = 'rp-re-modal-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'A4 Printable Dispatch Labels');
      const renderModalBody = () => {
        const cards = toDispatchCards(includeShipped);
        const shippedCount = extractUnshippedPhysicalOrders(latestOrders, { includeShipped: true }).length - extractUnshippedPhysicalOrders(latestOrders, { includeShipped: false }).length;
        const html = buildA4DispatchLabelsHtml(cards);
        modal.innerHTML = `
          <div class="rp-re-modal-card">
            <div class="rp-re-modal-head">
              <div><span class="rp-re-modal-kicker">Bulk Courier Labels</span><h3>A4 Dispatch Labels (${cards.length} ${includeShipped ? 'Approved + Shipped' : 'Ready to Pack'})</h3></div>
              <button type="button" class="rp-re-modal-close" aria-label="Close labels dialog">&times;</button>
            </div>
            ${cards.length === 0 ? `<p class="rp-re-modal-note">No ${includeShipped ? 'approved or shipped' : 'approved unshipped'} physical book orders right now.</p>` : html}
            <div class="rp-re-modal-foot">
              <span class="rp-re-modal-note">Fits standard A4 paper (cut along dashed borders — no thermal printer needed).</span>
              <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                ${shippedCount > 0 ? `<button type="button" class="btn btn-secondary btn-sm" id="rp-labels-toggle-shipped">${includeShipped ? 'Show Ready-to-Pack Only' : `Include Shipped (${shippedCount})`}</button>` : ''}
                <button type="button" class="btn btn-primary btn-sm" id="rp-labels-print-go">Print Sheet</button>
              </div>
            </div>
          </div>
        `;
        modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeLabels);
        modal.querySelector('#rp-labels-toggle-shipped')?.addEventListener('click', () => {
          includeShipped = !includeShipped;
          renderModalBody();
        });
        modal.querySelector('#rp-labels-print-go')?.addEventListener('click', () => window.print());
      };

      const closeLabels = () => {
        document.removeEventListener('keydown', onLabelsEsc);
        detachLabelsTrap();
        modal.remove();
      };
      const onLabelsEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') closeLabels();
      };
      document.addEventListener('keydown', onLabelsEsc);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeLabels();
      });
      renderModalBody();
      document.body.appendChild(modal);
      const detachLabelsTrap = attachModalFocusTrap(modal);
    });

    bar.querySelector('#rp-print-half-page-sheet')?.addEventListener('click', () => {
      const latestSt = getState();
      const latestAd = (latestSt.adminData || {}) as Record<string, unknown>;
      const latestOrders = (Array.isArray(latestAd.bookOrders) ? latestAd.bookOrders : []) as Array<Record<string, unknown>>;
      const pSettings = (latestSt.portalSettings || {}) as Record<string, unknown>;
      let includeShipped = false;

      const modal = document.createElement('div');
      modal.className = 'rp-re-modal-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', '2-up A4 Invoice and Dispatch Slip Sheet');

      const renderHalfPageBody = () => {
        const list = extractUnshippedPhysicalOrders(latestOrders, { includeShipped });
        const allPlusShipped = extractUnshippedPhysicalOrders(latestOrders, { includeShipped: true });
        const readyOnly = extractUnshippedPhysicalOrders(latestOrders, { includeShipped: false });
        const shippedCount = allPlusShipped.length - readyOnly.length;
        const sheetHtml = buildHalfPageInvoiceDispatchSheetHtml(list, {
          instituteName: String(pSettings.instituteName || 'RP Skill | Ranjan Pathshala'),
          dispatchLabel: 'Online Book Dispatch Desk (Prepaid · No COD)',
          supportPhone: String(pSettings.supportPhone || pSettings.contactPhone || ''),
          supportEmail: String(pSettings.supportEmail || pSettings.contactEmail || ''),
        });
        modal.innerHTML = `
          <div class="rp-re-modal-card rp-halfpage-modal-card">
            <div class="rp-re-modal-head">
              <div><span class="rp-re-modal-kicker">Solo Packing · 2 Orders / A4 Page</span><h3>Invoice + Dispatch Slip (${list.length} ${includeShipped ? 'Approved + Shipped' : 'Ready to Pack'})</h3></div>
              <button type="button" class="rp-re-modal-close" aria-label="Close invoice slip dialog">&times;</button>
            </div>
            ${sheetHtml}
            <div class="rp-re-modal-foot">
              <span class="rp-re-modal-note">Cut horizontally across the middle dashed line — slip goes outside, cash memo inside.</span>
              <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                ${shippedCount > 0 ? `<button type="button" class="btn btn-secondary btn-sm" id="rp-hp-toggle-shipped">${includeShipped ? 'Show Ready-to-Pack Only' : `Include Shipped (${shippedCount})`}</button>` : ''}
                <button type="button" class="btn btn-primary btn-sm" id="rp-hp-print-go">Print Sheet</button>
              </div>
            </div>
          </div>
        `;
        modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeHp);
        modal.querySelector('#rp-hp-toggle-shipped')?.addEventListener('click', () => {
          includeShipped = !includeShipped;
          renderHalfPageBody();
        });
        modal.querySelector('#rp-hp-print-go')?.addEventListener('click', () => window.print());
      };

      const closeHp = () => {
        document.removeEventListener('keydown', onHpEsc);
        detachHpTrap();
        modal.remove();
      };
      const onHpEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') closeHp();
      };
      document.addEventListener('keydown', onHpEsc);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeHp();
      });
      renderHalfPageBody();
      document.body.appendChild(modal);
      const detachHpTrap = attachModalFocusTrap(modal);
    });
  }

  // #21 Pre-Save Broken-Link & Duplicate URL Warning on real Upload fields (textarea #adm-upload-url + PDF/media inputs)
  const urlInputs = viewAdmin.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    '#adm-upload-url, #adm-upload-attached-pdf, #adm-upload-logo, #adm-upload-thumb'
  );
  urlInputs.forEach((inp) => {
    if (inp.dataset.rpUrlCheckBound === '1') return;
    inp.dataset.rpUrlCheckBound = '1';
    const hint = document.createElement('div');
    hint.className = 'rp-inline-ops-hint';
    inp.insertAdjacentElement('afterend', hint);
    inp.addEventListener('input', () => {
      const val = inp.value.trim();
      // Skip non-URL prose passages typed inside #adm-upload-url
      if (inp.id === 'adm-upload-url' && val && !/^https?:\/\//i.test(val) && /\s/.test(val)) {
        hint.textContent = '';
        hint.className = 'rp-inline-ops-hint';
        return;
      }
      const state = getState();
      const gd = (state.globalData || {}) as Record<string, unknown>;
      const mats = [
        ...(Array.isArray(state.materialsData) ? state.materialsData : []),
        ...(Array.isArray(gd.materials) ? gd.materials : []),
      ] as Array<Record<string, unknown>>;
      const res = checkUploadMaterialUrl(val, mats);
      hint.textContent = res.message;
      hint.className =
        res.status === 'ok'
          ? 'rp-inline-ops-hint is-good'
          : res.status === 'duplicate'
            ? 'rp-inline-ops-hint is-warn'
            : res.status === 'invalid'
              ? 'rp-inline-ops-hint is-bad'
              : 'rp-inline-ops-hint';
    });
  });

  // #22 "Preview as Student" next to real submit button #adm-upload-submit-btn
  const uploadSubmitBtn = viewAdmin.querySelector('#adm-upload-submit-btn');
  if (uploadSubmitBtn && !document.getElementById('rp-preview-as-student-btn')) {
    const prevBtn = document.createElement('button');
    prevBtn.id = 'rp-preview-as-student-btn';
    prevBtn.type = 'button';
    prevBtn.className = 'btn btn-secondary btn-sm';
    prevBtn.innerHTML = `<i class="fa-solid fa-eye" aria-hidden="true"></i> Preview as Student`;
    prevBtn.addEventListener('click', () => {
      const title = (document.getElementById('adm-upload-title') as HTMLInputElement | null)?.value || 'Untitled Material';
      const batch = (document.getElementById('adm-upload-batch') as HTMLInputElement | null)?.value || 'Selected Batch';
      const rawUrl = (document.getElementById('adm-upload-url') as HTMLTextAreaElement | null)?.value || '';
      const urlVal = sanitizeHttpsProofUrl(rawUrl);
      const modal = document.createElement('div');
      modal.className = 'rp-re-modal-backdrop';
      modal.innerHTML = `
        <div class="rp-re-modal-card rp-re-modal-card--sm card-3d-studio">
          <div class="rp-re-modal-head">
            <div><span class="rp-re-modal-kicker">Draft Student Preview</span><h3>How Students Will See This Item</h3></div>
            <button type="button" class="rp-re-modal-close">&times;</button>
          </div>
          <div class="rp-preview-student-card">
            <span class="rp-ps-batch">${esc(batch)}</span>
            <h4>${esc(title)}</h4>
            <p>${urlVal ? `Linked Resource: ${esc(urlVal)}` : (rawUrl.trim() ? 'Text passage content ready for practice.' : 'No link or content entered yet.')}</p>
            <button type="button" class="btn btn-primary btn-sm" disabled>Open / Practice</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      const closePrev = () => {
        document.removeEventListener('keydown', onPrevEsc);
        modal.remove();
      };
      const onPrevEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') closePrev();
      };
      document.addEventListener('keydown', onPrevEsc);
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closePrev);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closePrev();
      });
    });
    uploadSubmitBtn.insertAdjacentElement('afterend', prevBtn);
  }

  // #5 Highlight "Own Account" rows inside Admin Audit Log table using EXACT data-rp-actor-id
  const ownUid = String(user.userId || user.UserID || '').trim().toLowerCase();
  const auditRows = viewAdmin.querySelectorAll<HTMLTableRowElement>('#admin-logs-tbody tr');
  auditRows.forEach((tr) => {
    if (tr.dataset.rpOwnChecked === '1') return;
    tr.dataset.rpOwnChecked = '1';
    const actorId = String(tr.dataset.rpActorId || '').trim().toLowerCase();
    if (ownUid && actorId && actorId === ownUid && isOwnAccountAuditRow({ UserID: actorId, Details: tr.textContent || '' })) {
      tr.classList.add('rp-audit-own-row');
    }
  });

  // #6 Free WhatsApp (wa.me) buttons in Fee Ledger & Support Ticket rows using STRICT data-rp-phone & data-rp-name
  const feeAndTicketRows = viewAdmin.querySelectorAll<HTMLTableRowElement>('#admin-fee-ledger-tbody tr, #admin-feedback-tbody tr');
  feeAndTicketRows.forEach((tr) => {
    if (tr.dataset.rpWaInjected === '1') return;
    const explicitPhone = String(tr.dataset.rpPhone || '').trim();
    if (!explicitPhone) return;
    const studentName = String(tr.dataset.rpName || 'Student').trim() || 'Student';
    const isTicket = Boolean(tr.closest('#admin-feedback-tbody'));
    const waUrl = buildWhatsAppChatUrl(explicitPhone, isTicket ? 'ticket_reply' : 'fee_approved', { name: studentName });
    if (!waUrl) return;
    tr.dataset.rpWaInjected = '1';
    const actionCell = tr.lastElementChild;
    if (actionCell) {
      const a = document.createElement('a');
      a.href = waUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'btn btn-outline btn-sm rp-wa-chat-btn';
      a.innerHTML = `<i class="fa-brands fa-whatsapp" aria-hidden="true"></i> WA`;
      actionCell.appendChild(a);
    }
  });
}

/* ==========================================================================
 * 6. #7 Live Pincode Zone Check + #11 Combo Upsell Prompt on Checkout
 * ========================================================================== */
function attachBookCheckoutExtras(): void {
  const modal = document.querySelector('#book-order-modal .modal-content, #book-checkout-modal .modal-content');
  if (modal && !modal.querySelector('.rp-combo-upsell-banner')) {
    const up = document.createElement('div');
    up.className = 'rp-combo-upsell-banner';
    up.innerHTML = `<i class="fa-solid fa-tags" aria-hidden="true"></i> <span><strong>Tip:</strong> Choose the <em>Physical + eBook Combo</em> for instant digital reading while your printed copy is in courier transit (zero extra shipping cost).</span>`;
    const note = modal.querySelector('.rp-checkout-online-note');
    if (note) note.insertAdjacentElement('afterend', up);
  }

  // Fetch shared blocked PIN zones silently only when the checkout modal is actually open
  const modalRoot = modal ? modal.closest('.modal-backdrop, .modal') as HTMLElement | null : null;
  const isModalVisible = Boolean(
    modalRoot &&
    window.getComputedStyle(modalRoot).display !== 'none' &&
    window.getComputedStyle(modalRoot).visibility !== 'hidden'
  );
  if (modal && isModalVisible && !(modal as HTMLElement).dataset.rpPinFetched) {
    (modal as HTMLElement).dataset.rpPinFetched = '1';
    const apiCallFn = (window as unknown as { apiCall?: (a: string, p?: Record<string, unknown>, s?: boolean) => Promise<Record<string, unknown>> }).apiCall;
    if (typeof apiCallFn === 'function') {
      apiCallFn('getBlockedPinZones', {}, true).then((res) => {
        if (res && res.success && typeof res.blockedPinPrefixes === 'string') {
          getState().blockedPinPrefixes = res.blockedPinPrefixes;
          try {
            window.localStorage.setItem(BLOCKED_PIN_KEY, res.blockedPinPrefixes);
          } catch {
            // ignore
          }
        }
      }).catch(() => {});
    }
  }

  document.querySelectorAll<HTMLInputElement>('input[id*="pincode" i]').forEach((inp) => {
    if (inp.dataset.rpZoneBound === '1') return;
    inp.dataset.rpZoneBound = '1';
    inp.addEventListener('input', () => {
      let rawZones = typeof getState().blockedPinPrefixes === 'string' ? (getState().blockedPinPrefixes as string) : '';
      if (!rawZones) {
        try {
          rawZones = window.localStorage.getItem(BLOCKED_PIN_KEY) || '';
        } catch {
          rawZones = '';
        }
      }
      const blocked = parseBlockedPinPrefixes(rawZones);
      if (blocked.length === 0 || inp.value.replace(/\D/g, '').length < 6) return;
      const check = checkPincodeServiceability(inp.value, blocked);
      const nextHint = inp.nextElementSibling;
      if (nextHint && nextHint.classList.contains('rp-inline-ops-hint')) {
        nextHint.textContent = check.reason;
        nextHint.className = check.serviceable ? 'rp-inline-ops-hint is-good' : 'rp-inline-ops-hint is-bad';
      }
    });
  });
}

/* ==========================================================================
 * 7. #25 Local Browser Draft Auto-Save on Long Textareas
 * ========================================================================== */
function attachDraftAutosave(): void {
  const tas = document.querySelectorAll<HTMLTextAreaElement>(
    '#fb-message, #adm-fb-reply-textarea, #admin-feedback-reply-input, #live-test-custom-passage'
  );
  tas.forEach((ta) => {
    if (ta.dataset.rpDraftBound === '1') return;
    ta.dataset.rpDraftBound = '1';
    const key = `${DRAFT_PREFIX}${ta.id}`;
    ta.addEventListener('input', () => {
      try {
        if (ta.value.trim()) window.localStorage.setItem(key, ta.value);
        else window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
    });

    let saved = '';
    try {
      saved = window.localStorage.getItem(key) || '';
    } catch {
      saved = '';
    }
    if (saved && !ta.value.trim()) {
      const pill = document.createElement('div');
      pill.className = 'rp-draft-restore-pill';
      pill.innerHTML = `<span>Unsaved draft found.</span> <button type="button" class="rp-dr-restore">Restore</button> <button type="button" class="rp-dr-discard">Discard</button>`;
      pill.querySelector('.rp-dr-restore')?.addEventListener('click', () => {
        ta.value = saved;
        ta.dispatchEvent(new Event('input'));
        pill.remove();
      });
      pill.querySelector('.rp-dr-discard')?.addEventListener('click', () => {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // ignore
        }
        pill.remove();
      });
      ta.insertAdjacentElement('beforebegin', pill);
    }
  });
}

/* ==========================================================================
 * 8. #24 Before-Restore Confirmation Summary for Trash Actions
 * ========================================================================== */
function initTrashRestorePreviewGuard(): void {
  document.addEventListener(
    'click',
    (ev) => {
      // Strictly target genuine Trash Bin restore buttons — NEVER Exam Crash Recovery ("Resume Test Now")!
      const btn = (ev.target as HTMLElement | null)?.closest(
        'button[data-trash-restore], button[onclick*="restoreServerTrashItem"], button[onclick*="restoreTrashItem"]'
      ) as HTMLElement | null;
      if (!btn || btn.dataset.rpPreviewApproved === '1') return;
      ev.preventDefault();
      ev.stopPropagation();

      const row = btn.closest('tr, .card, .rp-trash-row');
      const summary = (row?.textContent || 'Selected deleted record').replace(/\s+/g, ' ').trim().slice(0, 180);
      const modal = document.createElement('div');
      modal.className = 'rp-re-modal-backdrop';
      modal.innerHTML = `
        <div class="rp-re-modal-card rp-re-modal-card--sm card-3d-studio">
          <div class="rp-re-modal-head">
            <div><span class="rp-re-modal-kicker">Before-Restore Preview</span><h3>Confirm Item Restoration</h3></div>
            <button type="button" class="rp-re-modal-close">&times;</button>
          </div>
          <p class="rp-re-modal-note">This will revive the record below back into live portal lists:</p>
          <div class="rp-preview-student-card">${esc(summary)}</div>
          <div class="rp-re-modal-foot">
            <button type="button" class="btn btn-secondary btn-sm rp-tr-cancel">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm rp-tr-confirm">Restore Now</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      const close = () => {
        document.removeEventListener('keydown', onTrashEsc);
        modal.remove();
      };
      const onTrashEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') close();
      };
      document.addEventListener('keydown', onTrashEsc);
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', close);
      modal.querySelector('.rp-tr-cancel')?.addEventListener('click', close);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
      });
      modal.querySelector('.rp-tr-confirm')?.addEventListener('click', () => {
        close();
        btn.dataset.rpPreviewApproved = '1';
        btn.click();
        window.setTimeout(() => delete btn.dataset.rpPreviewApproved, 500);
      });
    },
    true
  );
}

/* ==========================================================================
 * 9. #26 Offline App-Shell Banner + #27 Mobile Sticky Landing CTA
 * ========================================================================== */
function initOfflineBannerAndMobileCta(): void {
  const banner = document.createElement('div');
  banner.id = 'rp-offline-banner';
  banner.className = 'rp-offline-banner';
  banner.setAttribute('role', 'status');
  banner.hidden = navigator.onLine !== false;
  banner.innerHTML = `<i class="fa-solid fa-wifi" aria-hidden="true"></i> <span>You are offline — reconnect to submit tests, fees, or edits.</span>`;
  document.body.prepend(banner);

  window.addEventListener('offline', () => {
    banner.hidden = false;
  });
  window.addEventListener('online', () => {
    banner.hidden = true;
    const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
    if (showToast) showToast('Back online! You can submit again.', 'success');
  });

  // #27 Single Sticky Bottom CTA on Mobile Landing (<= 640px)
  const syncMobileLandingCta = () => {
    const authView = document.getElementById('view-auth');
    const isAuthVisible = Boolean(
      authView &&
      !authView.classList.contains('hidden') &&
      (authView.classList.contains('active') || authView.classList.contains('active-view') || getComputedStyle(authView).display !== 'none')
    );
    let bar = document.getElementById('rp-mobile-sticky-auth-cta');
    if (!isAuthVisible) {
      if (bar) bar.remove();
      return;
    }
    if (bar) return;
    bar = document.createElement('div');
    bar.id = 'rp-mobile-sticky-auth-cta';
    bar.className = 'rp-mobile-sticky-auth-cta';
    bar.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="rp-mcta-sample">Try Free Sample</button>
      <button type="button" class="btn btn-primary btn-sm" id="rp-mcta-login">Sign In / Free Signup</button>
    `;
    document.body.appendChild(bar);
    bar.querySelector('#rp-mcta-sample')?.addEventListener('click', () => {
      const btn = document.querySelector('[data-rp-click="open-free-sample-test"]') as HTMLElement | null;
      if (btn) btn.click();
    });
    bar.querySelector('#rp-mcta-login')?.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };
  syncMobileLandingCta();
  window.addEventListener('hashchange', () => window.setTimeout(syncMobileLandingCta, 200), { passive: true });
  (window as unknown as Record<string, unknown>).__rpSyncMobileLandingCta = syncMobileLandingCta;
}

/* ==========================================================================
 * Init Entry Point
 * ========================================================================== */
export function initCompleteOpsPack(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__rpCompleteOpsPackInit) return;
  w.__rpCompleteOpsPackInit = true;

  // Listen to OS dark/light change when in Auto mode
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', () => {
      try {
        if (window.localStorage.getItem(THEME_PREF_KEY) === 'auto') {
          applyThemePreference('auto');
        }
      } catch {
        // ignore
      }
    });
  }

  initTrashRestorePreviewGuard();
  initOfflineBannerAndMobileCta();

  const openPublicTrackModal = () => {
    document.getElementById('rp-public-track-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'rp-public-track-modal';
    modal.className = 'rp-re-modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Track Printed Book Order');
    modal.innerHTML = `
      <div class="rp-re-modal-card rp-re-modal-card--sm card-3d-studio">
        <div class="rp-re-modal-head">
          <div><span class="rp-re-modal-kicker">Zero-Login Masked Lookup</span><h3>Track Book Order</h3></div>
          <button type="button" class="rp-re-modal-close" aria-label="Close tracking dialog">&times;</button>
        </div>
        <label class="rp-ops-label" for="rp-pt-oid">Order ID</label>
        <input id="rp-pt-oid" class="form-control" placeholder="e.g. ORD-..." />
        <label class="rp-ops-label" for="rp-pt-last4">Last 4 Digits of Mobile</label>
        <input id="rp-pt-last4" class="form-control" maxlength="4" inputmode="numeric" placeholder="e.g. 3210" />
        <div class="rp-ct-controls">
          <button type="button" class="btn btn-primary btn-sm" id="rp-pt-go">Check Status</button>
        </div>
        <div id="rp-pt-res" class="rp-ct-result" aria-live="polite"></div>
      </div>
    `;
    const closeTrack = () => {
      document.removeEventListener('keydown', onTrackEsc);
      detachTrackTrap();
      modal.remove();
    };
    const onTrackEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTrack();
    };
    document.addEventListener('keydown', onTrackEsc);
    modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeTrack);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeTrack();
    });
    modal.querySelector('#rp-pt-go')?.addEventListener('click', async () => {
      const orderId = ((modal.querySelector('#rp-pt-oid') as HTMLInputElement | null)?.value || '').trim();
      const mobileLast4 = ((modal.querySelector('#rp-pt-last4') as HTMLInputElement | null)?.value || '').replace(/\D/g, '').slice(-4);
      const out = modal.querySelector('#rp-pt-res') as HTMLElement | null;
      if (!out) return;
      if (!orderId || mobileLast4.length !== 4) {
        out.className = 'rp-ct-result is-warn';
        out.textContent = 'Enter your Order ID and exact last 4 mobile digits.';
        return;
      }
      const apiCallFn = (window as unknown as { apiCall?: (a: string, p?: Record<string, unknown>, s?: boolean) => Promise<Record<string, unknown>> }).apiCall;
      if (typeof apiCallFn !== 'function') {
        out.className = 'rp-ct-result is-warn';
        out.textContent = 'Tracking service unavailable right now. Please try again.';
        return;
      }
      out.className = 'rp-ct-result';
      out.textContent = 'Checking order status...';
      try {
        const res = await apiCallFn('lookupBookOrderTrackingPublic', { orderId, mobileLast4 }, true);
        if (!res || !res.success || !res.order || typeof res.order !== 'object') {
          out.className = 'rp-ct-result is-warn';
          out.textContent = String(res?.message || 'Order ID and mobile digits did not match.');
          return;
        }
        const o = res.order as Record<string, unknown>;
        const courier = String(o.courierPartner || '');
        const awb = String(o.trackingNumber || '');
        const rawUrl = String(o.trackingUrl || (awb && awb !== 'Pending AWB' ? buildCourierTrackingUrl(courier, awb) : ''));
        const safeUrl = sanitizeHttpsProofUrl(rawUrl);
        out.className = 'rp-ct-result is-good';
        out.innerHTML = `
          <div><strong>${esc(String(o.orderId || ''))}</strong> · Status: <strong>${esc(String(o.status || ''))}</strong></div>
          <div>${esc(String(o.bookTitle || ''))} (${esc(String(o.maskedName || ''))})</div>
          <div>Courier: <strong>${esc(courier)}</strong> · AWB: <strong class="mono-num">${esc(awb)}</strong></div>
          ${safeUrl ? `<div style="margin-top:6px;"><a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Track Parcel &rarr;</a></div>` : ''}
        `;
      } catch {
        out.className = 'rp-ct-result is-warn';
        out.textContent = 'Could not reach tracking server. Please retry.';
      }
    });
    document.body.appendChild(modal);
    detachTrackTrap = attachModalFocusTrap(modal);
  };
  let detachTrackTrap: () => void = () => {};
  w.openPublicBookOrderTracker = openPublicTrackModal;

  const ensureCbtWrongPrintBtn = () => {
    const resWrap = document.getElementById('cbt-result-container');
    if (!resWrap || resWrap.style.display === 'none') return;
    const lastRec = (w._lastSubmittedCbtRecord || null) as Record<string, unknown> | null;
    const review = lastRec && Array.isArray(lastRec.cbtQuestionsReview)
      ? (lastRec.cbtQuestionsReview as Array<Record<string, unknown>>)
      : [];
    if (review.length === 0 || document.getElementById('rp-cbt-wrong-print-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'rp-cbt-wrong-print-btn';
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm rp-public-track-btn';
    btn.innerHTML = `<i class="fa-solid fa-print" aria-hidden="true"></i> Print Wrong Answers (A4)`;
    btn.addEventListener('click', () => {
      const items: CbtReviewPrintItem[] = review.map((qr) => {
        const opts = Array.isArray(qr.options) ? qr.options : [];
        const uIdx = qr.userChoice;
        const cIdx = qr.correctIndex !== undefined ? qr.correctIndex : qr.correctAnswer;
        const uNum = uIdx !== undefined && uIdx !== null && uIdx !== -1 ? Number(uIdx) : -1;
        const cNum = cIdx !== undefined && cIdx !== null ? Number(cIdx) : -1;
        const isCorrect = uNum >= 0 && uNum === cNum;
        return {
          question: String(qr.question || qr.q || qr.text || ''),
          section: String(qr.section || ''),
          yourAnswer: uNum >= 0 ? String(opts[uNum] ?? `Option ${uNum + 1}`) : 'Skipped',
          correctAnswer: cNum >= 0 ? String(opts[cNum] ?? `Option ${cNum + 1}`) : String(qr.correctAnswer || ''),
          explanation: String(qr.explanation || ''),
          isCorrect,
        };
      });
      const activeUser = getActiveUser();
      const sName = String(activeUser?.name || activeUser?.Name || 'Student');
      const m = document.createElement('div');
      m.className = 'rp-re-modal-backdrop';
      m.setAttribute('role', 'dialog');
      m.setAttribute('aria-modal', 'true');
      m.setAttribute('aria-label', 'Printable CBT Wrong Answers Sheet');
      m.innerHTML = `
        <div class="rp-re-modal-card rp-halfpage-modal-card">
          <div class="rp-re-modal-head">
            <div><span class="rp-re-modal-kicker">Offline Revision Sheet</span><h3>CBT Wrong &amp; Skipped Questions</h3></div>
            <button type="button" class="rp-re-modal-close" aria-label="Close revision sheet">&times;</button>
          </div>
          <div class="rp-halfpage-sheet">${buildCbtWrongAnswersPrintSheetHtml(items, { title: String(lastRec?.title || lastRec?.testTitle || 'CBT Mock Test'), studentName: sName })}</div>
          <div class="rp-re-modal-foot">
            <span class="rp-re-modal-note">Print or save as PDF for quick offline revision.</span>
            <button type="button" class="btn btn-primary btn-sm" id="rp-cbt-print-go">Print A4 Sheet</button>
          </div>
        </div>
      `;
      let detachCbtTrap: () => void = () => {};
      const closeM = () => {
        document.removeEventListener('keydown', onEscM);
        detachCbtTrap();
        m.remove();
      };
      const onEscM = (e: KeyboardEvent) => { if (e.key === 'Escape') closeM(); };
      document.addEventListener('keydown', onEscM);
      m.querySelector('.rp-re-modal-close')?.addEventListener('click', closeM);
      m.querySelector('#rp-cbt-print-go')?.addEventListener('click', () => window.print());
      m.addEventListener('click', (e) => { if (e.target === m) closeM(); });
      document.body.appendChild(m);
      detachCbtTrap = attachModalFocusTrap(m);
    });
    resWrap.prepend(btn);
  };

  const ensureTrackOrderBtn = () => {
    const createBtn = (id: string) => {
      const btn = document.createElement('button');
      btn.id = id;
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm rp-public-track-btn';
      btn.innerHTML = `<i class="fa-solid fa-location-dot" aria-hidden="true"></i> Track Book Order`;
      btn.addEventListener('click', openPublicTrackModal);
      return btn;
    };
    const publicActions = document.querySelector('#auth-public-contact-bar .rp-public-contact-actions');
    if (publicActions && !document.getElementById('rp-public-track-btn')) {
      publicActions.appendChild(createBtn('rp-public-track-btn'));
    }
    const booksHeroRight = document.querySelector('#view-books .rp-books-hero .rp-books-hero-right');
    if (booksHeroRight && !document.getElementById('rp-books-track-btn')) {
      booksHeroRight.insertBefore(createBtn('rp-books-track-btn'), booksHeroRight.firstChild);
    }
  };

  const syncTabFilterMemory = () => {
    const bindings: Array<{ id: string; tab: string; key: string; fallback: string }> = [
      { id: 'audio-enroll-filter-select', tab: 'audio', key: 'enroll', fallback: 'all' },
      { id: 'audio-sort-select', tab: 'audio', key: 'sort', fallback: 'latest' },
      { id: 'pdf-enroll-filter-select', tab: 'pdf', key: 'enroll', fallback: 'all' },
      { id: 'pdf-sort-select', tab: 'pdf', key: 'sort', fallback: 'latest' },
      { id: 'admin-book-orders-status-filter', tab: 'admin-book-orders', key: 'status', fallback: 'all' },
    ];
    bindings.forEach(({ id, tab, key, fallback }) => {
      const sel = document.getElementById(id) as HTMLSelectElement | null;
      if (!sel || sel.dataset.rpFilterMem === '1') return;
      sel.dataset.rpFilterMem = '1';
      const saved = loadTabFilterPref(tab, key, fallback);
      if (saved && saved !== sel.value && Array.from(sel.options).some((o) => o.value === saved)) {
        sel.value = saved;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sel.addEventListener('change', () => saveTabFilterPref(tab, key, sel.value));
    });
  };

  const ensurePublicCatalogPreviewBtn = () => {
    const card = document.querySelector('#view-auth .rp-proof-bookstore');
    if (!card || document.getElementById('rp-public-catalog-preview-btn')) return;
    const ctaBtn = card.querySelector('.rp-proof-cta-btn');
    if (!ctaBtn || !ctaBtn.parentElement) return;
    const btn = document.createElement('button');
    btn.id = 'rp-public-catalog-preview-btn';
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm rp-proof-cta-btn';
    btn.style.marginTop = '8px';
    btn.innerHTML = `<i class="fa-solid fa-eye" aria-hidden="true"></i> Preview Books &amp; Prices`;
    btn.addEventListener('click', async () => {
      document.getElementById('rp-public-catalog-modal')?.remove();
      const modal = document.createElement('div');
      modal.id = 'rp-public-catalog-modal';
      modal.className = 'rp-re-modal-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Public Book Store Catalog Preview');
      modal.innerHTML = `
        <div class="rp-re-modal-card rp-halfpage-modal-card">
          <div class="rp-re-modal-head">
            <div><span class="rp-re-modal-kicker">Read-Only Preview · Prepaid Courier Delivery</span><h3>RP Book Store Catalog</h3></div>
            <button type="button" class="rp-re-modal-close" aria-label="Close catalog preview">&times;</button>
          </div>
          <div class="rp-halfpage-sheet" id="rp-pubcat-body"><p class="rp-re-modal-note">Loading current printed books &amp; eBooks...</p></div>
          <div class="rp-re-modal-foot">
            <span class="rp-re-modal-note">Sign in to order printed copies, apply coupons, or unlock eBooks.</span>
            <button type="button" class="btn btn-primary btn-sm" id="rp-pubcat-signin">Sign In to Order</button>
          </div>
        </div>
      `;
      let detachTrap: () => void = () => {};
      const closeCat = () => {
        document.removeEventListener('keydown', onCatEsc);
        detachTrap();
        modal.remove();
      };
      const onCatEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeCat(); };
      document.addEventListener('keydown', onCatEsc);
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeCat);
      modal.querySelector('#rp-pubcat-signin')?.addEventListener('click', () => {
        closeCat();
        const signupBtn = document.querySelector('[data-rp-click="sample-go-signup"]') as HTMLElement | null;
        if (signupBtn) signupBtn.click();
      });
      modal.addEventListener('click', (e) => { if (e.target === modal) closeCat(); });
      document.body.appendChild(modal);
      detachTrap = attachModalFocusTrap(modal);

      const bodyEl = modal.querySelector('#rp-pubcat-body') as HTMLElement | null;
      const apiCallFn = (window as unknown as { apiCall?: (a: string, p?: Record<string, unknown>, s?: boolean) => Promise<Record<string, unknown>> }).apiCall;
      if (!bodyEl || typeof apiCallFn !== 'function') {
        if (bodyEl) bodyEl.innerHTML = `<p class="rp-re-modal-note">Catalog preview unavailable right now. Please sign in to browse the store.</p>`;
        return;
      }
      try {
        const res = await apiCallFn('getBooks', { includeInactive: false }, true);
        const books = (res && res.success && Array.isArray(res.books) ? res.books : []) as Array<Record<string, unknown>>;
        if (!books.length) {
          bodyEl.innerHTML = `<p class="rp-re-modal-note">No books are currently listed or the catalog server timed out. Please retry shortly or sign in.</p>`;
          return;
        }
        bodyEl.innerHTML = `<div class="rp-pubcat-grid">${books.map((b) => {
          const fmt = String(b.formatType || b.FormatType || 'both').toLowerCase().trim();
          const pp = Number(b.physicalPrice ?? b.PhysicalPrice ?? 0) || 0;
          const vp = Number(b.virtualPrice ?? b.VirtualPrice ?? 0) || 0;
          const stock = Number(b.stockQty ?? b.StockQty ?? 0) || 0;
          const weight = Number(b.weightGrams ?? b.WeightGrams ?? 0) || 0;
          const hasPhys = fmt !== 'virtual';
          const hasVirt = fmt !== 'physical';
          return `<article class="rp-pubcat-card">
            <div class="rp-pubcat-cat">${esc(String(b.category || b.Category || 'Book'))}</div>
            <strong>${esc(String(b.title || b.Title || 'Untitled Book'))}</strong>
            <div class="rp-pubcat-meta">${esc(String(b.author || b.Author || 'Ranjan Pathshala'))}${weight > 0 ? ` · ${weight}g` : ''}</div>
            <div class="rp-pubcat-prices mono-num">
              ${hasPhys ? `<span>Print: <strong>₹${pp}</strong> ${stock <= 0 ? '(Out of stock)' : ''}</span>` : ''}
              ${hasVirt ? `<span>eBook: <strong>₹${vp}</strong></span>` : ''}
            </div>
          </article>`;
        }).join('')}</div>`;
      } catch {
        bodyEl.innerHTML = `<p class="rp-re-modal-note">Could not load live catalog right now. Check your connection or sign in to browse.</p>`;
      }
    });
    let ctaRow = ctaBtn.parentElement?.classList.contains('rp-book-preview-cta-row') ? ctaBtn.parentElement : null;
    if (!ctaRow && ctaBtn.parentElement) {
      ctaRow = document.createElement('div');
      ctaRow.className = 'rp-book-preview-cta-row';
      ctaBtn.parentElement.insertBefore(ctaRow, ctaBtn);
      ctaRow.appendChild(ctaBtn);
    }
    if (ctaRow) ctaRow.appendChild(btn);
    else ctaBtn.insertAdjacentElement('afterend', btn);
  };

  const syncAll = () => {
    injectUtilityControls();
    syncDashboardExamCountdown();
    attachAudioBookmarks();
    syncAdminOpsPack();
    attachBookCheckoutExtras();
    attachDraftAutosave();
    ensureTrackOrderBtn();
    ensureCbtWrongPrintBtn();
    ensurePublicCatalogPreviewBtn();
    syncTabFilterMemory();
    if (typeof w.__rpSyncMasterOpsPack === 'function') (w.__rpSyncMasterOpsPack as () => void)();
    if (typeof w.__rpSyncMobileLandingCta === 'function') (w.__rpSyncMobileLandingCta as () => void)();
  };

  w.__rpSyncCompleteOpsPack = syncAll;
  portalHooks.on('afterAuthenticatedSetup', () => window.setTimeout(syncAll, 60));
  portalHooks.on('afterNavigate', () => window.setTimeout(syncAll, 60));
  portalHooks.on('afterAdminTabSwitch', () => window.setTimeout(syncAll, 60));
  document.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t?.closest('[data-rp-click="navigate-to"], .nav-tab-btn, [data-admin-subtab], #admin-manual-refresh-btn, [data-book-buy], [onclick*="openBookOrder"], [data-rp-click*="book-order"]')) {
      window.setTimeout(syncAll, 320);
      window.setTimeout(syncAll, 1100);
    }
  });
  window.addEventListener('hashchange', () => window.setTimeout(syncAll, 300), { passive: true });
  window.addEventListener('popstate', () => window.setTimeout(syncAll, 300), { passive: true });
  window.setTimeout(syncAll, 900);
  window.setTimeout(syncAll, 2600);
  initMasterOpsPack();
}
