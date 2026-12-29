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
import { isSuperadminUser, isAdminOrAboveUser, type RbacUserLike } from '../utils/rbac.ts';

function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getActiveUser(): (RbacUserLike & Record<string, unknown>) | null {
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
  document.documentElement.setAttribute('data-theme', eff);
  document.body.classList.toggle('dark-mode', eff === 'dark');
  const btn = document.getElementById('rp-auto-theme-btn');
  if (btn) {
    btn.textContent = pref === 'auto' ? `Auto (${eff === 'dark' ? 'Dark' : 'Light'})` : pref === 'dark' ? 'Dark' : 'Light';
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

  const map: Record<string, string> = {
    'nav-btn-dashboard': 'dashboard',
    'nav-btn-audio': 'audio_dictations',
    'nav-btn-typing': 'typing_tests',
    'nav-btn-livetests': 'live_tests',
    'nav-btn-leaderboard': 'leaderboard',
    'nav-btn-books': 'book_store',
    'nav-btn-feedback': 'help_desk',
  };
  Object.entries(map).forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const lbl = el.querySelector('.nav-label, span:last-child');
    if (lbl && lbl.children.length === 0) {
      lbl.textContent = translatePracticeLabel(key, lang);
    }
  });

  const shortcutsBtn = document.getElementById('rp-open-shortcuts-btn');
  if (shortcutsBtn) {
    shortcutsBtn.innerHTML = `<i class="fa-regular fa-keyboard" aria-hidden="true"></i> <span>${esc(translatePracticeLabel('shortcuts', lang))} (?)</span>`;
  }
}

function injectUtilityControls(): void {
  const bar = document.getElementById('menu-bottom-utility-bar');
  if (!bar) return;

  if (!document.getElementById('rp-auto-theme-btn')) {
    const btn = document.createElement('button');
    btn.id = 'rp-auto-theme-btn';
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm rp-util-pill-btn';
    btn.title = 'Cycle theme: Light / Dark / Auto (match device)';
    const saved = (() => {
      try {
        const v = window.localStorage.getItem(THEME_PREF_KEY);
        return v === 'auto' || v === 'dark' || v === 'light' ? v : 'light';
      } catch {
        return 'light';
      }
    })() as ThemePreference;
    btn.textContent = saved === 'auto' ? 'Auto' : saved === 'dark' ? 'Dark' : 'Light';
    btn.addEventListener('click', () => {
      const cur = (() => {
        try {
          const v = window.localStorage.getItem(THEME_PREF_KEY);
          return v === 'auto' || v === 'dark' || v === 'light' ? v : 'light';
        } catch {
          return 'light';
        }
      })() as ThemePreference;
      const next: ThemePreference = cur === 'light' ? 'dark' : cur === 'dark' ? 'auto' : 'light';
      applyThemePreference(next);
    });
    bar.appendChild(btn);
  }

  if (!document.getElementById('rp-lang-toggle-btn')) {
    const btn = document.createElement('button');
    btn.id = 'rp-lang-toggle-btn';
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm rp-util-pill-btn';
    btn.title = 'Switch practice UI labels between English and Hindi';
    btn.textContent = getCurrentUiLang() === 'hi' ? 'हिंदी / EN' : 'EN / हिंदी';
    btn.addEventListener('click', () => {
      applyUiLanguageLabels(getCurrentUiLang() === 'hi' ? 'en' : 'hi');
    });
    bar.appendChild(btn);
  }

  if (!document.getElementById('rp-open-custom-typing-btn')) {
    const btn = document.createElement('button');
    btn.id = 'rp-open-custom-typing-btn';
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm rp-util-pill-btn';
    btn.innerHTML = `<i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> <span>Custom Typing</span>`;
    btn.addEventListener('click', openCustomTypingModal);
    bar.appendChild(btn);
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
    modal.remove();
  };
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
  const hist = (Array.isArray(gd.userHistory) ? gd.userHistory : []) as Array<Record<string, unknown>>;
  const missed = new Set<string>();
  for (const h of hist.slice(-15)) {
    const raw = String(h.wrongWords || h.missedWords || h.WeakWords || '');
    raw
      .split(/[\s,;]+/)
      .map((w) => w.replace(/[^a-zA-Z\u0900-\u097F-]/g, '').trim())
      .filter((w) => w.length >= 3)
      .forEach((w) => missed.add(w));
    if (missed.size >= 12) break;
  }
  const words = Array.from(missed).slice(0, 12);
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
  modal.querySelector('.rp-re-modal-close')?.addEventListener('click', () => modal.remove());
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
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
  if (!dash || dash.classList.contains('hidden')) return;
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
  const lastPracticeRaw = String(user.lastPracticeDate || user.LastActive || '').slice(0, 10);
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

  // #29 Top Pinned Admin Quick-Jump Strip (Pending Fees, Book Orders, Batches, Tickets)
  const anchor = document.getElementById('rp-owner-backup-reminder') || document.getElementById('rp-admin-action-inbox') || document.getElementById('admin-role-permission-banner');
  if (anchor && anchor.parentElement && !document.getElementById('rp-admin-pinned-jumps')) {
    const strip = document.createElement('div');
    strip.id = 'rp-admin-pinned-jumps';
    strip.className = 'rp-admin-pinned-jumps';
    strip.innerHTML = `
      <span class="rp-apj-label"><i class="fa-solid fa-bolt" aria-hidden="true"></i> Quick Access:</span>
      <button type="button" data-pj="fees">Pending Fees</button>
      <button type="button" data-pj="books">Book Orders</button>
      <button type="button" data-pj="users">Batches &amp; Roles</button>
      <button type="button" data-pj="feedback-admin">Support Tickets</button>
      <button type="button" id="rp-pj-pii-toggle" class="rp-apj-toggle">Mask PII: ${isOwner ? 'OFF' : 'ON'}</button>
      ${isOwner ? `<button type="button" id="rp-pj-archive-csv" class="rp-apj-archive">Export Old-Year CSV</button>` : ''}
    `;
    anchor.insertAdjacentElement('afterend', strip);

    strip.querySelectorAll('[data-pj]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = (btn as HTMLElement).dataset.pj || '';
        const navBtn = document.querySelector(`[data-admin-subtab="${target}"]`) as HTMLElement | null;
        if (navBtn) navBtn.click();
      });
    });

    // #2 Default PII Masking Toggle
    let piiMasked = !isOwner;
    const applyPiiMask = () => {
      const cells = viewAdmin.querySelectorAll<HTMLElement>('td, .rp-pii-cell');
      cells.forEach((cell) => {
        const txt = (cell.dataset.rpOrigText ?? cell.textContent ?? '').trim();
        if (!txt) return;
        const looksEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(txt);
        const looksPhone = /^(?:\+?91[\s-]?)?[6-9]\d{9}$/.test(txt.replace(/\s+/g, ''));
        if (!looksEmail && !looksPhone) return;
        if (!cell.dataset.rpOrigText) cell.dataset.rpOrigText = txt;
        cell.textContent = piiMasked ? (looksEmail ? maskContactEmail(txt) : maskContactPhone(txt)) : cell.dataset.rpOrigText;
      });
      const tg = document.getElementById('rp-pj-pii-toggle');
      if (tg) tg.textContent = `Mask PII: ${piiMasked ? 'ON' : 'OFF'}`;
    };
    strip.querySelector('#rp-pj-pii-toggle')?.addEventListener('click', () => {
      piiMasked = !piiMasked;
      applyPiiMask();
    });
    if (piiMasked) applyPiiMask();

    // #20 One-click Export Old Year CSV Archive Helper (Owner-only)
    strip.querySelector('#rp-pj-archive-csv')?.addEventListener('click', () => {
      const state = getState();
      const ad = (state.adminData || {}) as Record<string, unknown>;
      const logs = (Array.isArray(ad.logs) ? ad.logs : []) as Array<Record<string, unknown>>;
      const curYr = new Date().getFullYear();
      const oldLogs = filterRowsBeforeYear(logs, curYr);
      const exportRows = oldLogs.length > 0 ? oldLogs : logs;
      if (exportRows.length === 0) {
        const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
        if (showToast) showToast('No log rows available in memory to export yet.', 'warning');
        return;
      }
      const csv = rowsToCsvString(exportRows);
      triggerCsvDownload(`rp-archive-pre-${curYr}.csv`, csv);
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

  // #4 Staff Handover Checklist Template
  const handoverTa = document.querySelector<HTMLTextAreaElement>('textarea[id*="handover" i], textarea[id*="shift-note" i]');
  if (handoverTa && !handoverTa.dataset.rpChecklistBound) {
    handoverTa.dataset.rpChecklistBound = '1';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm rp-checklist-btn';
    btn.textContent = 'Insert Shift Checklist';
    btn.addEventListener('click', () => {
      handoverTa.value = handoverTa.value.trim() ? `${handoverTa.value.trim()}\n\n${STAFF_HANDOVER_CHECKLIST_TEMPLATE}` : STAFF_HANDOVER_CHECKLIST_TEMPLATE;
      handoverTa.dispatchEvent(new Event('input'));
    });
    handoverTa.insertAdjacentElement('beforebegin', btn);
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

  // #7, #8, #9, #10 Book Orders Ops Bar (PIN zones, RTO count, Invoice preview, Bulk A4 labels)
  const bookOrdersTable = document.querySelector('#admin-book-orders-tbody, #admin-book-orders-table tbody');
  if (bookOrdersTable && !document.getElementById('rp-book-ops-toolbar')) {
    const state = getState();
    const ad = (state.adminData || {}) as Record<string, unknown>;
    const orders = (Array.isArray(ad.bookOrders) ? ad.bookOrders : []) as Array<Record<string, unknown>>;
    const rto = computeRtoSummary(orders);
    const nextInv = formatSequentialInvoiceNo('RPS-B', orders.length + 1);
    let blockedStr = '';
    try {
      blockedStr = window.localStorage.getItem(BLOCKED_PIN_KEY) || '';
    } catch {
      blockedStr = '';
    }

    const bar = document.createElement('div');
    bar.id = 'rp-book-ops-toolbar';
    bar.className = 'rp-book-ops-toolbar';
    bar.innerHTML = `
      <div class="rp-bot-stats mono-num">
        <span>Pending: <strong>${rto.pendingCount}</strong></span>
        <span>Shipped: <strong>${rto.shippedCount}</strong></span>
        <span>Delivered: <strong>${rto.deliveredCount}</strong></span>
        <span class="is-rto">RTO: <strong>${rto.rtoCount}</strong></span>
        <span class="is-inv">Next Invoice: <strong>${esc(nextInv)}</strong></span>
      </div>
      <div class="rp-bot-actions">
        <input id="rp-blocked-pins-inp" class="form-control rp-bot-pin-inp" placeholder="Blocked PIN zones (e.g. 799, 190)" value="${esc(blockedStr)}" />
        <button type="button" class="btn btn-secondary btn-sm" id="rp-save-blocked-pins">Save Zones</button>
        <button type="button" class="btn btn-primary btn-sm" id="rp-print-a4-labels">Print A4 Labels (4-up)</button>
      </div>
    `;
    const tableWrap = bookOrdersTable.closest('table')?.parentElement || bookOrdersTable.closest('table');
    tableWrap?.insertAdjacentElement('beforebegin', bar);

    bar.querySelector('#rp-save-blocked-pins')?.addEventListener('click', () => {
      const v = (bar.querySelector('#rp-blocked-pins-inp') as HTMLInputElement).value;
      try {
        window.localStorage.setItem(BLOCKED_PIN_KEY, v);
      } catch {
        // ignore
      }
      const showToast = (window as unknown as { showToast?: (m: string, t?: string) => void }).showToast;
      if (showToast) showToast('Courier PIN zone filter saved.', 'success');
    });

    bar.querySelector('#rp-print-a4-labels')?.addEventListener('click', () => {
      const approvedPhys: DispatchLabelOrder[] = orders
        .filter((o) => {
          const st = String(o.status ?? o.Status ?? '').toUpperCase();
          const fmt = String(o.formatChosen ?? o.formatType ?? '').toLowerCase();
          return (st === 'APPROVED' || st === 'SHIPPED') && (fmt === 'physical' || fmt === 'combo');
        })
        .map((o) => ({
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
      const html = buildA4DispatchLabelsHtml(approvedPhys);
      const modal = document.createElement('div');
      modal.className = 'rp-re-modal-backdrop';
      modal.innerHTML = `
        <div class="rp-re-modal-card">
          <div class="rp-re-modal-head">
            <div><span class="rp-re-modal-kicker">Bulk Courier Labels</span><h3>A4 Printable Dispatch Labels (${approvedPhys.length})</h3></div>
            <button type="button" class="rp-re-modal-close">&times;</button>
          </div>
          ${approvedPhys.length === 0 ? '<p class="rp-re-modal-note">No Approved physical orders ready to label yet.</p>' : html}
          <div class="rp-re-modal-foot">
            <span class="rp-re-modal-note">Fits standard A4 paper (cut along dashed borders — no thermal printer needed).</span>
            <button type="button" class="btn btn-primary btn-sm" id="rp-labels-print-go">Print Sheet</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', () => modal.remove());
      modal.querySelector('#rp-labels-print-go')?.addEventListener('click', () => window.print());
    });
  }

  // #21 Pre-Save Broken-Link & Duplicate URL Warning on Upload + #22 "Preview as Student"
  const urlInputs = viewAdmin.querySelectorAll<HTMLInputElement>('input[id*="upload" i][id*="url" i], input[id*="mat-url" i], input[id*="audio-url" i]');
  urlInputs.forEach((inp) => {
    if (inp.dataset.rpUrlCheckBound === '1') return;
    inp.dataset.rpUrlCheckBound = '1';
    const hint = document.createElement('div');
    hint.className = 'rp-inline-ops-hint';
    inp.insertAdjacentElement('afterend', hint);
    inp.addEventListener('input', () => {
      const state = getState();
      const gd = (state.globalData || {}) as Record<string, unknown>;
      const mats = (Array.isArray(gd.materials) ? gd.materials : []) as Array<{ title?: string; url?: string; audioUrl?: string }>;
      const res = checkUploadMaterialUrl(inp.value, mats);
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

  const uploadSubmitBtn = viewAdmin.querySelector('#admin-upload-btn, button[onclick*="handleUploadMaterial"]');
  if (uploadSubmitBtn && !document.getElementById('rp-preview-as-student-btn')) {
    const prevBtn = document.createElement('button');
    prevBtn.id = 'rp-preview-as-student-btn';
    prevBtn.type = 'button';
    prevBtn.className = 'btn btn-secondary btn-sm';
    prevBtn.style.marginLeft = '8px';
    prevBtn.innerHTML = `<i class="fa-regular fa-eye" aria-hidden="true"></i> Preview as Student`;
    prevBtn.addEventListener('click', () => {
      const title = (viewAdmin.querySelector('input[id*="title" i]') as HTMLInputElement | null)?.value || 'Untitled Material';
      const batch = (viewAdmin.querySelector('select[id*="batch" i], input[id*="batch" i]') as HTMLInputElement | null)?.value || 'Selected Batch';
      const urlVal = sanitizeHttpsProofUrl((viewAdmin.querySelector('input[id*="url" i]') as HTMLInputElement | null)?.value || '');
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
            <p>${urlVal ? `Linked Resource: ${esc(urlVal)}` : 'No valid HTTPS link entered yet.'}</p>
            <button type="button" class="btn btn-primary btn-sm" disabled>Open / Practice</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', () => modal.remove());
    });
    uploadSubmitBtn.insertAdjacentElement('afterend', prevBtn);
  }

  // #5 Highlight "Own Account" rows inside Admin Audit Log table
  const auditRows = viewAdmin.querySelectorAll<HTMLTableRowElement>('#admin-activity-logs-tbody tr, #admin-logs-tbody tr');
  auditRows.forEach((tr) => {
    if (tr.dataset.rpOwnChecked === '1') return;
    tr.dataset.rpOwnChecked = '1';
    const uid = String(user.userId || user.UserID || '').trim();
    if (uid && isOwnAccountAuditRow({ UserID: uid, Details: tr.textContent || '' })) {
      tr.classList.add('rp-audit-own-row');
    }
  });

  // #6 Free WhatsApp (wa.me) buttons in Fee Ledger & Support Ticket rows
  const feeAndTicketRows = viewAdmin.querySelectorAll<HTMLTableRowElement>('#admin-fee-ledger-tbody tr, #admin-feedback-tbody tr');
  feeAndTicketRows.forEach((tr) => {
    if (tr.dataset.rpWaInjected === '1') return;
    const phoneMatch = (tr.dataset.rpOrigText || tr.textContent || '').match(/(?:\+?91[\s-]?)?([6-9]\d{9})/);
    if (!phoneMatch) return;
    const isTicket = Boolean(tr.closest('#admin-feedback-tbody'));
    const waUrl = buildWhatsAppChatUrl(phoneMatch[1], isTicket ? 'ticket_reply' : 'fee_approved', { name: 'Student' });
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

  document.querySelectorAll<HTMLInputElement>('input[id*="pincode" i]').forEach((inp) => {
    if (inp.dataset.rpZoneBound === '1') return;
    inp.dataset.rpZoneBound = '1';
    inp.addEventListener('input', () => {
      let blocked: string[] = [];
      try {
        blocked = parseBlockedPinPrefixes(window.localStorage.getItem(BLOCKED_PIN_KEY) || '');
      } catch {
        blocked = [];
      }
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
      const btn = (ev.target as HTMLElement | null)?.closest('button[onclick*="restore"], button[data-trash-restore]') as HTMLElement | null;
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
      const close = () => modal.remove();
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', close);
      modal.querySelector('.rp-tr-cancel')?.addEventListener('click', close);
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
  document.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t?.closest('[data-rp-click="navigate-to"], .nav-tab-btn, [data-admin-subtab], #admin-manual-refresh-btn')) {
      window.setTimeout(syncAll, 320);
      window.setTimeout(syncAll, 1100);
    }
  });
  window.addEventListener('hashchange', () => window.setTimeout(syncAll, 300), { passive: true });
  window.setTimeout(syncAll, 900);
  window.setTimeout(syncAll, 2600);
}
