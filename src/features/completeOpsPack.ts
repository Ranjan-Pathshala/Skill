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
} from '../utils/bookShipping.ts';
import { isSuperadminUser, isAdminOrAboveUser, type RbacUserLike } from '../utils/rbac.ts';
import { escapeHtmlAttr as esc } from '../utils/htmlSafe.ts';
import { portalHooks } from '../core/hooks.ts';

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
            </div>
            <div id="rp-ww-res" class="rp-ct-result" aria-live="polite"></div>
          `
      }
    </div>
  `;
  document.body.appendChild(modal);
  const closeDrillModal = () => {
    document.removeEventListener('keydown', onDrillEsc);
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

  // #28 Hide raw technical diagnostics strictly from non-Owner helpers
  if (!isOwner) {
    document.querySelectorAll<HTMLElement>(
      '[data-admin-subtab="power-suite"], #admin-email-queue-card, #admin-sheet-health-card, #admin-backend-version-badge'
    ).forEach((el) => el.classList.add('rp-owner-only-hidden'));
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
        <span class="is-inv">Next Invoice: <strong>${esc(nextInv)}</strong></span>
      </div>
      <div class="rp-bot-actions">
        <input id="rp-blocked-pins-inp" class="form-control rp-bot-pin-inp" placeholder="Blocked PIN zones (e.g. 799, 190)" value="${esc(preservedPins)}" />
        <button type="button" class="btn btn-secondary btn-sm" id="rp-save-blocked-pins">Save Zones</button>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-copy-pack-list">Copy Pack List</button>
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

  const syncAll = () => {
    injectUtilityControls();
    syncDashboardExamCountdown();
    attachAudioBookmarks();
    syncAdminOpsPack();
    attachBookCheckoutExtras();
    attachDraftAutosave();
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
}
