/**
 * RP Skill | Ranjan Pathshala — Portal Power Upgrades Pack (2026)
 * Connects:
 *  - Global Ctrl+K / Cmd+K Command Palette (role-aware Student + Admin tools + Quick Actions)
 *  - One-tap `?` Keyboard Shortcuts & Display Accessibility Modal (with focus trap)
 *  - High-Contrast, Larger Reading Text & Exam-Day Focus Mode (Alt+F) via storageRegistry.ts
 *  - Accessible aria-live screen reader announcer (window.rpAnnounce)
 *  - Offline local-draft connectivity banner (zero Service Worker required)
 *  - Adaptive Daily Practice Suggestion card + 5-Min Weak Words Drill launcher
 *  - Actionable Data Health (exact duplicates, missing media, WhatsApp digest copy) & PII-scrubbed Error Diagnostics
 */

import {
  RP_STORAGE_KEYS,
  readStorageJson,
  writeStorageJson,
  clearEphemeralRegistryKeys,
} from '../core/storageRegistry.ts';
import {
  recordDiagnosticError,
  getDiagnosticErrors,
  clearDiagnosticErrors,
} from '../core/errorDiagnostics.ts';
import { attachModalFocusTrap } from '../core/modalFocusTrap.ts';
import { getSharedTimerRegistry } from '../core/timerRegistry.ts';
import { safeHtml, rawHtml } from '../utils/safeHtml.ts';
import {
  COMMAND_PALETTE_ITEMS,
  SHORTCUT_REFERENCE_ITEMS,
  filterCommandPaletteItems,
  analyzePortalDataHealth,
  computeAdaptivePracticeSuggestion,
  buildWeakVaultWarmupDrill,
  buildBatchProgressDigestText,
  buildCsvDiffPreview,
  scoreWeakDrillTyping,
  extractCsvEmails,
  buildSanitizedPortalBackup,
  computeStudentStreakAndGoalStats,
  type CommandPaletteItem,
  type PortalDataHealthReport,
} from '../utils/commandPaletteAndHealth.ts';

interface PortalWin extends Record<string, unknown> {
  portalState?: {
    activeTab?: string;
    currentUser?: Record<string, unknown> | null;
    adminData?: Record<string, unknown> | null;
    globalData?: Record<string, unknown> | null;
    history?: unknown[];
    weakVault?: unknown[];
  };
  navigateTo?: (tab: string, pushState?: boolean, scrollTop?: boolean) => void;
  switchAdminTab?: (subtab: string, btn?: HTMLElement | null) => void;
  toggleTheme?: () => void;
  __rpPowerUpgradesMounted?: boolean;
  __rpPowerHotkeysBound?: boolean;
  __rpNetworkEventsBound?: boolean;
  rpMountPowerUpgrades?: () => void;
  rpOpenCommandPalette?: () => void;
  rpCloseCommandPalette?: () => void;
  rpOpenShortcutsModal?: () => void;
  rpOpenWeakWordsDrill?: () => void;
  rpToggleFocusMode?: (force?: boolean) => void;
  rpAnnounce?: (msg: string, urgency?: 'polite' | 'assertive') => void;
  rpTimerRegistry?: ReturnType<typeof getSharedTimerRegistry>;
  rpBuildCsvDiffPreview?: typeof buildCsvDiffPreview;
  rpExtractCsvEmails?: typeof extractCsvEmails;
  rpScoreWeakDrillTyping?: typeof scoreWeakDrillTyping;
  rpDownloadJsonBackup?: () => boolean;
  loadSheetHealthMonitorUI?: () => Promise<void>;
  rpStorageRegistry?: {
    keys: typeof RP_STORAGE_KEYS;
    readJson: typeof readStorageJson;
    writeJson: typeof writeStorageJson;
    clearEphemeral: typeof clearEphemeralRegistryKeys;
  };
  rpRecordDiagnosticError?: typeof recordDiagnosticError;
  rpGetDiagnosticErrors?: typeof getDiagnosticErrors;
  rpClearDiagnosticErrors?: typeof clearDiagnosticErrors;
  rpRefreshPowerSuiteHealth?: () => void;
}

function getWin(): PortalWin {
  return window as unknown as PortalWin;
}

function isUserAdminRole(): boolean {
  const u = getWin().portalState?.currentUser;
  const role = String(u?.role ?? u?.Role ?? '').toLowerCase();
  if (role.includes('admin') || role.includes('owner') || role.includes('staff') || role.includes('moderator')) {
    return true;
  }
  const admEl = document.getElementById('view-admin');
  return Boolean(admEl && admEl.style.display && admEl.style.display !== 'none');
}

function applyAccessibilityPrefs(): void {
  const highContrast = readStorageJson<boolean>(RP_STORAGE_KEYS.HIGH_CONTRAST, false);
  const largeText = readStorageJson<boolean>(RP_STORAGE_KEYS.LARGE_TEXT, false);
  const focusMode = readStorageJson<boolean>(RP_STORAGE_KEYS.FOCUS_MODE, false);

  if (highContrast) document.documentElement.setAttribute('data-rp-high-contrast', '1');
  else document.documentElement.removeAttribute('data-rp-high-contrast');

  if (largeText) document.documentElement.setAttribute('data-rp-large-text', '1');
  else document.documentElement.removeAttribute('data-rp-large-text');

  if (focusMode) document.documentElement.setAttribute('data-rp-focus-mode', '1');
  else document.documentElement.removeAttribute('data-rp-focus-mode');

  const hcBox = document.getElementById('rp-a11y-high-contrast-toggle') as HTMLInputElement | null;
  if (hcBox) hcBox.checked = Boolean(highContrast);
  const ltBox = document.getElementById('rp-a11y-large-text-toggle') as HTMLInputElement | null;
  if (ltBox) ltBox.checked = Boolean(largeText);
  const fmBox = document.getElementById('rp-a11y-focus-mode-toggle') as HTMLInputElement | null;
  if (fmBox) fmBox.checked = Boolean(focusMode);

  syncFocusModeExitPill(Boolean(focusMode));
}

function toggleFocusMode(force?: boolean): void {
  const cur = readStorageJson<boolean>(RP_STORAGE_KEYS.FOCUS_MODE, false);
  const next = typeof force === 'boolean' ? force : !cur;
  writeStorageJson(RP_STORAGE_KEYS.FOCUS_MODE, next);
  applyAccessibilityPrefs();
  announce(`Exam Focus Mode ${next ? 'enabled' : 'disabled'}.`);
}

function syncFocusModeExitPill(active: boolean): void {
  let pill = document.getElementById('rp-focus-exit-pill') as HTMLButtonElement | null;
  if (!active) {
    if (pill) pill.hidden = true;
    return;
  }
  if (!pill) {
    pill = document.createElement('button');
    pill.type = 'button';
    pill.id = 'rp-focus-exit-pill';
    pill.className = 'rp-focus-exit-pill';
    pill.setAttribute('aria-label', 'Exit Exam Focus Mode');
    pill.innerHTML = `<i class="fa-solid fa-compress" aria-hidden="true"></i> Exit Focus <kbd>Alt+F</kbd>`;
    pill.addEventListener('click', () => toggleFocusMode(false));
    document.body.appendChild(pill);
  }
  pill.hidden = false;
}

function togglePortalTheme(): void {
  const w = getWin();
  if (typeof w.toggleTheme === 'function') {
    w.toggleTheme();
    return;
  }
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', cur);
  document.body.classList.toggle('dark-mode', cur === 'dark');
  writeStorageJson(RP_STORAGE_KEYS.THEME, cur);
  announce(`Switched to ${cur} theme.`);
}

function mountStructuredDataJsonLd(): void {
  if (document.getElementById('rp-schema-jsonld')) return;
  const s = document.createElement('script');
  s.id = 'rp-schema-jsonld';
  s.type = 'application/ld+json';
  const baseUrl = window.location.origin + window.location.pathname;
  s.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'EducationalOrganization',
        name: 'RP Skill | Ranjan Pathshala',
        url: baseUrl,
        logo: `${baseUrl}logo.png`,
        description: 'Online Stenography, Pitman Shorthand, Touch-Typing, CBT Mock Exams, and Book Store portal.',
      },
      {
        '@type': 'WebApplication',
        name: 'RP Skill | Ranjan Pathshala',
        url: baseUrl,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'All',
        description: 'Stenography, Pitman Shorthand, Keystroke Rhythm & Finger-Latency Heatmap, Touch-Typing, and CBT Examination Portal.',
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'INR',
        },
      },
    ],
  });
  document.head.appendChild(s);
}

function mountAriaLiveRegions(): void {
  if (!document.getElementById('rp-aria-live-polite')) {
    const polite = document.createElement('div');
    polite.id = 'rp-aria-live-polite';
    polite.className = 'sr-only';
    polite.setAttribute('aria-live', 'polite');
    polite.setAttribute('aria-atomic', 'true');
    document.body.appendChild(polite);
  }
  if (!document.getElementById('rp-aria-live-assertive')) {
    const assertive = document.createElement('div');
    assertive.id = 'rp-aria-live-assertive';
    assertive.className = 'sr-only';
    assertive.setAttribute('aria-live', 'assertive');
    assertive.setAttribute('aria-atomic', 'true');
    document.body.appendChild(assertive);
  }
}

function announce(msg: string, urgency: 'polite' | 'assertive' = 'polite'): void {
  const el = document.getElementById(urgency === 'assertive' ? 'rp-aria-live-assertive' : 'rp-aria-live-polite');
  if (!el) return;
  el.textContent = '';
  window.setTimeout(() => {
    el.textContent = String(msg || '');
  }, 30);
}

// ============================================================================
// Offline Draft Status Banner (zero Service Worker needed)
// ============================================================================
function syncNetworkDraftBanner(): void {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  let banner = document.getElementById('rp-network-draft-banner');
  if (!offline) {
    if (banner) banner.hidden = true;
    return;
  }
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'rp-network-draft-banner';
    banner.className = 'rp-network-draft-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'assertive');
    banner.innerHTML = `<i class="fa-solid fa-wifi" aria-hidden="true"></i><span>You are offline &mdash; your drafts stay saved locally and will sync when you reconnect.</span>`;
    document.body.appendChild(banner);
  }
  banner.hidden = false;
}

function bindNetworkListeners(): void {
  const w = getWin();
  if (w.__rpNetworkEventsBound) return;
  w.__rpNetworkEventsBound = true;
  window.addEventListener('offline', () => {
    syncNetworkDraftBanner();
    announce('You are offline. Drafts remain saved locally.', 'assertive');
  });
  window.addEventListener('online', () => {
    syncNetworkDraftBanner();
    announce('Connection restored.', 'polite');
  });
  syncNetworkDraftBanner();
}

function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopyText(text));
  }
  return Promise.resolve(fallbackCopyText(text));
}

function fallbackCopyText(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.className = 'sr-only';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

// ============================================================================
// Command Palette (Ctrl+K / Cmd+K)
// ============================================================================
let cmdActiveIdx = 0;
let cmdVisibleItems: CommandPaletteItem[] = [];
let cmdLastFocusEl: HTMLElement | null = null;

function jumpToAdminSubtab(target: string): void {
  const w = getWin();
  w.navigateTo?.('admin', true, true);
  window.setTimeout(() => {
    const sideBtn = document.querySelector<HTMLElement>(`#admin-main-subtab-bar [data-admin-subtab="${target}"]`);
    w.switchAdminTab?.(target, sideBtn);
  }, 60);
}

function executeCommandItem(item: CommandPaletteItem): void {
  closeCommandPalette();
  const w = getWin();
  if (item.actionType === 'tab') {
    w.navigateTo?.(item.target, true, true);
    announce(`Opened ${item.label}`);
    return;
  }
  if (item.actionType === 'admin-subtab') {
    jumpToAdminSubtab(item.target);
    announce(`Opened ${item.label}`);
    return;
  }
  switch (item.target) {
    case 'toggle-theme':
      togglePortalTheme();
      break;
    case 'toggle-high-contrast': {
      const next = !readStorageJson<boolean>(RP_STORAGE_KEYS.HIGH_CONTRAST, false);
      writeStorageJson(RP_STORAGE_KEYS.HIGH_CONTRAST, next);
      applyAccessibilityPrefs();
      announce(`High-contrast mode ${next ? 'enabled' : 'disabled'}.`);
      break;
    }
    case 'toggle-large-text': {
      const next = !readStorageJson<boolean>(RP_STORAGE_KEYS.LARGE_TEXT, false);
      writeStorageJson(RP_STORAGE_KEYS.LARGE_TEXT, next);
      applyAccessibilityPrefs();
      announce(`Larger reading text ${next ? 'enabled' : 'disabled'}.`);
      break;
    }
    case 'toggle-focus-mode':
      toggleFocusMode();
      break;
    case 'open-weak-drill':
      openWeakWordsDrillModal();
      break;
    case 'print-page':
      window.print();
      break;
    case 'open-shortcuts':
      openShortcutsModal();
      break;
    case 'export-json-backup':
      downloadSanitizedPortalBackup();
      break;
    case 'show-quick-guide': {
      const replay = document.getElementById('rp-dash-replay-tour-btn');
      if (replay) replay.click();
      else w.navigateTo?.('dashboard', true, true);
      break;
    }
    default:
      break;
  }
}

function renderCommandPaletteResults(query: string): void {
  const listEl = document.getElementById('rp-cmd-palette-list');
  if (!listEl) return;
  cmdVisibleItems = filterCommandPaletteItems(COMMAND_PALETTE_ITEMS, query, isUserAdminRole());
  cmdActiveIdx = 0;

  if (cmdVisibleItems.length === 0) {
    listEl.innerHTML = `<div class="rp-cmd-empty">No matching tools or actions found.</div>`;
    return;
  }

  listEl.innerHTML = cmdVisibleItems
    .map(
      (item, idx) =>
        safeHtml`<button type="button" class="${rawHtml(`rp-cmd-item${idx === cmdActiveIdx ? ' is-selected' : ''}`)}" role="option" aria-selected="${idx === cmdActiveIdx ? 'true' : 'false'}" data-cmd-idx="${idx}"><span class="rp-cmd-item-ico" aria-hidden="true"><i class="${item.icon}"></i></span><span class="rp-cmd-item-label">${item.label}</span><span class="rp-cmd-item-group">${item.group}</span></button>`
    )
    .join('');
}

function updateCommandSelection(nextIdx: number): void {
  const listEl = document.getElementById('rp-cmd-palette-list');
  if (!listEl || cmdVisibleItems.length === 0) return;
  cmdActiveIdx = (nextIdx + cmdVisibleItems.length) % cmdVisibleItems.length;
  const rows = listEl.querySelectorAll<HTMLButtonElement>('.rp-cmd-item');
  rows.forEach((row, i) => {
    const sel = i === cmdActiveIdx;
    row.classList.toggle('is-selected', sel);
    row.setAttribute('aria-selected', sel ? 'true' : 'false');
    if (sel) row.scrollIntoView({ block: 'nearest' });
  });
}

function restoreFocusSafe(el: HTMLElement | null): void {
  if (el && el.isConnected && typeof el.focus === 'function') {
    try {
      el.focus({ preventScroll: true });
    } catch {
      // ignore focus restore failure when element is hidden
    }
  }
}

function openCommandPalette(): void {
  mountCommandPaletteModal();
  const backdrop = document.getElementById('rp-cmd-palette-backdrop');
  const input = document.getElementById('rp-cmd-palette-input') as HTMLInputElement | null;
  if (!backdrop || !input) return;
  cmdLastFocusEl = document.activeElement as HTMLElement | null;
  backdrop.hidden = false;
  input.value = '';
  renderCommandPaletteResults('');
  window.requestAnimationFrame(() => input.focus({ preventScroll: true }));
}

function closeCommandPalette(): void {
  const backdrop = document.getElementById('rp-cmd-palette-backdrop');
  if (!backdrop || backdrop.hidden) return;
  backdrop.hidden = true;
  restoreFocusSafe(cmdLastFocusEl);
  cmdLastFocusEl = null;
}

function mountCommandPaletteModal(): void {
  if (document.getElementById('rp-cmd-palette-backdrop')) return;
  const backdrop = document.createElement('div');
  backdrop.id = 'rp-cmd-palette-backdrop';
  backdrop.className = 'rp-cmd-backdrop';
  backdrop.hidden = true;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Quick Jump Command Palette');

  backdrop.innerHTML =
    `<div class="rp-cmd-dialog">` +
    `<div class="rp-cmd-search-row">` +
    `<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>` +
    `<input type="text" id="rp-cmd-palette-input" class="rp-cmd-input" placeholder="Jump to any tool, view, or action..." autocomplete="off" spellcheck="false" />` +
    `<button type="button" class="rp-cmd-close-btn" aria-label="Close quick jump" data-cmd-close="1">Esc</button>` +
    `</div>` +
    `<div id="rp-cmd-palette-list" class="rp-cmd-list" role="listbox"></div>` +
    `<div class="rp-cmd-foot">` +
    `<span><kbd>&uarr;</kbd> <kbd>&darr;</kbd> Navigate</span>` +
    `<span><kbd>Enter</kbd> Open</span>` +
    `<span><kbd>Esc</kbd> Close</span>` +
    `</div>` +
    `</div>`;

  backdrop.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (!t) return;
    if (t === backdrop || t.closest('[data-cmd-close]')) {
      closeCommandPalette();
      return;
    }
    const row = t.closest<HTMLButtonElement>('[data-cmd-idx]');
    if (row) {
      const idx = Number(row.dataset.cmdIdx);
      const item = cmdVisibleItems[idx];
      if (item) executeCommandItem(item);
    }
  });

  const input = backdrop.querySelector<HTMLInputElement>('#rp-cmd-palette-input');
  input?.addEventListener('input', () => renderCommandPaletteResults(input.value));
  input?.addEventListener('keydown', (ev: KeyboardEvent) => {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      updateCommandSelection(cmdActiveIdx + 1);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      updateCommandSelection(cmdActiveIdx - 1);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const item = cmdVisibleItems[cmdActiveIdx];
      if (item) executeCommandItem(item);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      closeCommandPalette();
    }
  });

  attachModalFocusTrap(backdrop);
  document.body.appendChild(backdrop);
}

// ============================================================================
// Keyboard Shortcuts & Display Accessibility Modal (`?`)
// ============================================================================
let scLastFocusEl: HTMLElement | null = null;

function openShortcutsModal(): void {
  mountShortcutsModal();
  applyAccessibilityPrefs();
  const el = document.getElementById('rp-shortcuts-backdrop');
  if (!el) return;
  scLastFocusEl = document.activeElement as HTMLElement | null;
  el.hidden = false;
  const firstFocus = el.querySelector<HTMLElement>('#rp-a11y-high-contrast-toggle');
  window.requestAnimationFrame(() => firstFocus?.focus({ preventScroll: true }));
}

function closeShortcutsModal(): void {
  const el = document.getElementById('rp-shortcuts-backdrop');
  if (!el || el.hidden) return;
  el.hidden = true;
  restoreFocusSafe(scLastFocusEl);
  scLastFocusEl = null;
}

function mountShortcutsModal(): void {
  if (document.getElementById('rp-shortcuts-backdrop')) return;
  const backdrop = document.createElement('div');
  backdrop.id = 'rp-shortcuts-backdrop';
  backdrop.className = 'rp-cmd-backdrop';
  backdrop.hidden = true;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Keyboard Shortcuts and Display Settings');

  const rowsHtml = SHORTCUT_REFERENCE_ITEMS.map(
    (s) =>
      safeHtml`<div class="rp-kbd-row"><kbd>${s.keys}</kbd><span class="rp-kbd-desc">${s.description}</span><span class="rp-kbd-scope">${s.scope}</span></div>`
  ).join('');

  backdrop.innerHTML =
    `<div class="rp-cmd-dialog rp-shortcuts-dialog">` +
    `<div class="rp-shortcuts-head">` +
    `<h3><i class="fa-regular fa-keyboard" aria-hidden="true"></i> Shortcuts &amp; Display</h3>` +
    `<button type="button" class="rp-cmd-close-btn" aria-label="Close shortcuts dialog" data-sc-close="1">&times;</button>` +
    `</div>` +
    `<div class="rp-shortcuts-body">` +
    `<div class="rp-a11y-toggles">` +
    `<label class="rp-a11y-row"><input type="checkbox" id="rp-a11y-high-contrast-toggle" /> <span><strong>High-Contrast Mode</strong><small>Stronger borders and text contrast for bright screens</small></span></label>` +
    `<label class="rp-a11y-row"><input type="checkbox" id="rp-a11y-large-text-toggle" /> <span><strong>Larger Reading Text</strong><small>Increases comfortable reading size across portal views</small></span></label>` +
    `<label class="rp-a11y-row"><input type="checkbox" id="rp-a11y-focus-mode-toggle" /> <span><strong>Exam-Day Focus Mode (Alt+F)</strong><small>Hides distracting navigation banners during practice</small></span></label>` +
    `</div>` +
    `<div class="rp-kbd-table">${rowsHtml}</div>` +
    `<div class="rp-shortcuts-actions">` +
    `<button type="button" class="btn btn-secondary btn-sm" id="rp-sc-print-btn"><i class="fa-solid fa-print" aria-hidden="true"></i> Print Current Page</button>` +
    `<button type="button" class="btn btn-primary btn-sm" data-sc-close="1">Done</button>` +
    `</div>` +
    `</div>` +
    `</div>`;

  backdrop.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t === backdrop || t?.closest('[data-sc-close]')) closeShortcutsModal();
  });

  backdrop.querySelector('#rp-a11y-high-contrast-toggle')?.addEventListener('change', (ev) => {
    const checked = Boolean((ev.target as HTMLInputElement).checked);
    writeStorageJson(RP_STORAGE_KEYS.HIGH_CONTRAST, checked);
    applyAccessibilityPrefs();
    announce(`High-contrast mode ${checked ? 'enabled' : 'disabled'}.`);
  });

  backdrop.querySelector('#rp-a11y-large-text-toggle')?.addEventListener('change', (ev) => {
    const checked = Boolean((ev.target as HTMLInputElement).checked);
    writeStorageJson(RP_STORAGE_KEYS.LARGE_TEXT, checked);
    applyAccessibilityPrefs();
    announce(`Larger reading text ${checked ? 'enabled' : 'disabled'}.`);
  });

  backdrop.querySelector('#rp-a11y-focus-mode-toggle')?.addEventListener('change', (ev) => {
    const checked = Boolean((ev.target as HTMLInputElement).checked);
    toggleFocusMode(checked);
  });

  backdrop.querySelector('#rp-sc-print-btn')?.addEventListener('click', () => {
    closeShortcutsModal();
    window.print();
  });

  attachModalFocusTrap(backdrop);
  document.body.appendChild(backdrop);
}

// ============================================================================
// 5-Min Weak Words Custom Drill Modal (with Live WPM & Accuracy HUD)
// ============================================================================
let weakLastFocusEl: HTMLElement | null = null;
let lastWeakPassage = '';
let weakDrillStartedAt = 0;

function updateWeakDrillLiveScore(): void {
  const input = document.getElementById('rp-weak-drill-input') as HTMLTextAreaElement | null;
  const wpmEl = document.getElementById('rp-weak-stat-wpm');
  const accEl = document.getElementById('rp-weak-stat-acc');
  const progEl = document.getElementById('rp-weak-stat-prog');
  const fillEl = document.getElementById('rp-weak-progress-fill');
  const doneEl = document.getElementById('rp-weak-done-note');
  if (!input || !wpmEl || !accEl || !progEl || !fillEl) return;

  const val = input.value;
  if (val.trim().length > 0 && weakDrillStartedAt === 0) {
    weakDrillStartedAt = Date.now();
  }
  const elapsedSec = weakDrillStartedAt > 0 ? Math.max(1, (Date.now() - weakDrillStartedAt) / 1000) : 0;
  const score = scoreWeakDrillTyping(lastWeakPassage, val, elapsedSec);

  wpmEl.textContent = String(score.wpm);
  accEl.textContent = `${score.accuracy}%`;
  progEl.textContent = `${score.progressPct}%`;
  fillEl.style.width = `${score.progressPct}%`;

  if (doneEl) {
    if (score.completed) {
      doneEl.hidden = false;
      doneEl.textContent = `Warm-up complete — ${score.wpm} WPM at ${score.accuracy}% accuracy.`;
    } else {
      doneEl.hidden = true;
    }
  }
}

function resetWeakDrillPad(): void {
  weakDrillStartedAt = 0;
  const input = document.getElementById('rp-weak-drill-input') as HTMLTextAreaElement | null;
  if (input) {
    input.value = '';
    input.focus({ preventScroll: true });
  }
  updateWeakDrillLiveScore();
}

function openWeakWordsDrillModal(): void {
  mountWeakWordsDrillModal();
  const backdrop = document.getElementById('rp-weak-drill-backdrop');
  const bodyEl = document.getElementById('rp-weak-drill-body');
  if (!backdrop || !bodyEl) return;

  const drill = buildWeakVaultWarmupDrill(getWin().portalState?.weakVault, 20);
  lastWeakPassage = drill.passage;
  weakDrillStartedAt = 0;
  weakLastFocusEl = document.activeElement as HTMLElement | null;

  if (drill.words.length === 0) {
    bodyEl.innerHTML = `<div class="rp-weak-empty"><strong>No saved weak words yet</strong><p>Complete a dictation or typing test, or add tough outlines in Hard Words &amp; Outlines to build your custom warm-up drill.</p></div>`;
  } else {
    const chips = drill.words.map((w) => safeHtml`<span class="rp-weak-word-chip">${w}</span>`).join('');
    bodyEl.innerHTML =
      `<p class="rp-weak-meta">${drill.words.length} missed words selected &middot; ~${drill.estimatedMinutes} min warm-up</p>` +
      `<div class="rp-weak-chip-grid">${chips}</div>` +
      `<div class="rp-weak-hud" aria-live="polite">` +
      `<div class="rp-weak-stat"><strong id="rp-weak-stat-wpm">0</strong><span>Live WPM</span></div>` +
      `<div class="rp-weak-stat"><strong id="rp-weak-stat-acc">100%</strong><span>Accuracy</span></div>` +
      `<div class="rp-weak-stat"><strong id="rp-weak-stat-prog">0%</strong><span>Progress</span></div>` +
      `</div>` +
      `<div class="rp-weak-progress-track" aria-hidden="true"><div class="rp-weak-progress-fill" id="rp-weak-progress-fill"></div></div>` +
      `<label class="rp-weak-label" for="rp-weak-drill-passage">Practice Passage (each word repeated twice)</label>` +
      `<textarea id="rp-weak-drill-passage" class="form-control rp-weak-textarea" rows="4" readonly></textarea>` +
      `<div class="rp-weak-typing-wrap">` +
      `<label class="rp-weak-label" for="rp-weak-drill-input">Quick Warm-Up Pad</label>` +
      `<textarea id="rp-weak-drill-input" class="form-control rp-weak-textarea" rows="3" placeholder="Start typing the passage above — live WPM &amp; accuracy track automatically..."></textarea>` +
      `<div id="rp-weak-done-note" class="rp-weak-done-note" role="status" hidden></div>` +
      `</div>`;
    const ta = bodyEl.querySelector<HTMLTextAreaElement>('#rp-weak-drill-passage');
    if (ta) ta.value = drill.passage;
    const pad = bodyEl.querySelector<HTMLTextAreaElement>('#rp-weak-drill-input');
    pad?.addEventListener('input', updateWeakDrillLiveScore);
  }

  backdrop.hidden = false;
  const copyBtn = backdrop.querySelector<HTMLButtonElement>('#rp-weak-drill-copy-btn');
  if (copyBtn) copyBtn.disabled = drill.words.length === 0;
  const resetBtn = backdrop.querySelector<HTMLButtonElement>('#rp-weak-drill-reset-btn');
  if (resetBtn) resetBtn.disabled = drill.words.length === 0;
  window.requestAnimationFrame(() => {
    const focusEl =
      backdrop.querySelector<HTMLElement>('#rp-weak-drill-input') ||
      backdrop.querySelector<HTMLElement>('[data-weak-close]');
    focusEl?.focus({ preventScroll: true });
  });
}

function closeWeakWordsDrillModal(): void {
  const backdrop = document.getElementById('rp-weak-drill-backdrop');
  if (!backdrop || backdrop.hidden) return;
  backdrop.hidden = true;
  restoreFocusSafe(weakLastFocusEl);
  weakLastFocusEl = null;
}

function mountWeakWordsDrillModal(): void {
  if (document.getElementById('rp-weak-drill-backdrop')) return;
  const backdrop = document.createElement('div');
  backdrop.id = 'rp-weak-drill-backdrop';
  backdrop.className = 'rp-cmd-backdrop';
  backdrop.hidden = true;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', '5-Minute Weak Words Warm-Up Drill');

  backdrop.innerHTML =
    `<div class="rp-cmd-dialog rp-shortcuts-dialog">` +
    `<div class="rp-shortcuts-head">` +
    `<h3><i class="fa-solid fa-bolt" aria-hidden="true"></i> 5-Min Weak Words Drill</h3>` +
    `<button type="button" class="rp-cmd-close-btn" aria-label="Close weak words drill" data-weak-close="1">&times;</button>` +
    `</div>` +
    `<div class="rp-shortcuts-body">` +
    `<div id="rp-weak-drill-body"></div>` +
    `<div class="rp-shortcuts-actions">` +
    `<button type="button" class="btn btn-secondary btn-sm" id="rp-weak-drill-reset-btn"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Reset Pad</button>` +
    `<button type="button" class="btn btn-secondary btn-sm" id="rp-weak-drill-copy-btn"><i class="fa-regular fa-copy" aria-hidden="true"></i> Copy Passage</button>` +
    `<button type="button" class="btn btn-secondary btn-sm" id="rp-weak-drill-open-vault-btn">Open Hard Words</button>` +
    `<button type="button" class="btn btn-primary btn-sm" data-weak-close="1">Done</button>` +
    `</div>` +
    `</div>` +
    `</div>`;

  backdrop.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t === backdrop || t?.closest('[data-weak-close]')) closeWeakWordsDrillModal();
  });

  backdrop.querySelector('#rp-weak-drill-reset-btn')?.addEventListener('click', resetWeakDrillPad);

  backdrop.querySelector('#rp-weak-drill-copy-btn')?.addEventListener('click', async (ev) => {
    if (!lastWeakPassage) return;
    const btn = ev.currentTarget as HTMLButtonElement;
    const ok = await copyTextSafe(lastWeakPassage);
    btn.textContent = ok ? 'Copied!' : 'Copy Failed';
    announce(ok ? 'Weak words drill copied to clipboard.' : 'Could not copy drill passage.');
    window.setTimeout(() => {
      btn.innerHTML = `<i class="fa-regular fa-copy" aria-hidden="true"></i> Copy Passage`;
    }, 1800);
  });

  backdrop.querySelector('#rp-weak-drill-open-vault-btn')?.addEventListener('click', () => {
    closeWeakWordsDrillModal();
    getWin().navigateTo?.('words', true, true);
  });

  attachModalFocusTrap(backdrop);
  document.body.appendChild(backdrop);
}

// ============================================================================
// Adaptive Daily Practice Suggestion Card (Student Dashboard)
// ============================================================================
function mountAdaptivePracticeCard(): void {
  const dashView = document.getElementById('view-dashboard');
  if (!dashView) return;
  const anchor = document.getElementById('rp-student-onboarding-card') || dashView.querySelector('.rp-dash-command-grid');
  if (!anchor || !anchor.parentNode) return;

  const w = getWin();
  const suggestion = computeAdaptivePracticeSuggestion(w.portalState?.history, w.portalState?.weakVault);

  let card = document.getElementById('rp-adaptive-practice-card');
  if (!card) {
    card = document.createElement('section');
    card.id = 'rp-adaptive-practice-card';
    card.className = 'rp-adaptive-practice-card';
    card.setAttribute('aria-label', 'Recommended next practice');
    anchor.parentNode.insertBefore(card, anchor.nextSibling);
    card.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement | null;
      const btn = t?.closest<HTMLButtonElement>('[data-adaptive-tab]');
      if (btn?.dataset.adaptiveTab) {
        w.navigateTo?.(btn.dataset.adaptiveTab, true, true);
      } else if (t?.closest('[data-open-palette]')) {
        openCommandPalette();
      } else if (t?.closest('[data-open-weak-drill]')) {
        openWeakWordsDrillModal();
      } else if (t?.closest('[data-toggle-focus-mode]')) {
        toggleFocusMode();
      }
    });
  }

  const streak = computeStudentStreakAndGoalStats(w.portalState?.history);
  const streakPill =
    streak.totalAttempts > 0
      ? `<span class="rp-adaptive-streak"><i class="fa-solid fa-fire" aria-hidden="true"></i> ${streak.currentStreakDays}d Streak &middot; ${streak.attemptsLast7Days} tests (7d)</span>`
      : '';

  card.className = `rp-adaptive-practice-card is-${suggestion.accent}`;
  card.innerHTML = safeHtml`<div class="rp-adaptive-copy"><div class="rp-adaptive-meta-row"><span class="rp-adaptive-badge"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> ${suggestion.badge}</span>${rawHtml(streakPill)}</div><strong>${suggestion.title}</strong><p>${suggestion.reason}</p></div><div class="rp-adaptive-actions"><button type="button" class="btn btn-primary btn-sm" data-adaptive-tab="${suggestion.targetTab}">${suggestion.ctaLabel} &rarr;</button><button type="button" class="btn btn-secondary btn-sm" data-open-weak-drill="1"><i class="fa-solid fa-bolt" aria-hidden="true"></i> 5-Min Drill</button><button type="button" class="btn btn-secondary btn-sm rp-desktop-only-btn" data-toggle-focus-mode="1" title="Toggle Exam-Day Focus Mode (Alt+F)"><i class="fa-solid fa-crosshairs" aria-hidden="true"></i> Focus</button><button type="button" class="btn btn-secondary btn-sm rp-desktop-only-btn" data-open-palette="1" title="Open Quick Jump (Ctrl+K)"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i> Quick Jump <kbd>Ctrl+K</kbd></button></div>`;
}

// ============================================================================
// Admin Topbar `Ctrl+K` Quick Jump Pill
// ============================================================================
function mountAdminQuickJumpPill(): void {
  const actions = document.querySelector('#admin-role-permission-banner .rp-admin-topbar-actions');
  if (!actions || document.getElementById('rp-admin-cmd-trigger-btn')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'rp-admin-cmd-trigger-btn';
  btn.className = 'btn btn-secondary btn-sm rp-admin-topbar-btn rp-admin-cmd-pill';
  btn.title = 'Quick Jump to any tool (Ctrl+K)';
  btn.innerHTML = `<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><span>Jump</span><kbd>Ctrl+K</kbd>`;
  btn.addEventListener('click', openCommandPalette);
  actions.insertBefore(btn, actions.firstChild);
}

function mountHeaderQuickJumpButton(): void {
  const themeBtn = document.getElementById('nav-public-theme-toggle-btn');
  if (!themeBtn?.parentNode || document.getElementById('rp-header-cmd-btn')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'rp-header-cmd-btn';
  btn.className = 'rp-header-cmd-btn';
  btn.title = 'Quick Jump to any view or action (Ctrl+K)';
  btn.setAttribute('aria-label', 'Open Quick Jump command palette');
  btn.innerHTML = `<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><span>Jump</span><kbd>Ctrl+K</kbd>`;
  btn.addEventListener('click', openCommandPalette);
  themeBtn.parentNode.insertBefore(btn, themeBtn);
}

// ============================================================================
// Admin -> Power Suite: Actionable Data Health & Error Diagnostics Card
// ============================================================================
let lastHealthReport: PortalDataHealthReport | null = null;

function refreshPowerSuiteHealthCard(): void {
  const card = document.getElementById('rp-power-suite-health-card');
  if (!card) return;
  const w = getWin();
  const health = analyzePortalDataHealth(w.portalState?.adminData, w.portalState?.globalData);
  lastHealthReport = health;
  const errors = getDiagnosticErrors();

  const statusBadge = card.querySelector<HTMLElement>('[data-health-status]');
  if (statusBadge) {
    statusBadge.textContent = health.status === 'healthy' ? 'Healthy' : 'Needs Review';
    statusBadge.classList.toggle('is-warn', health.status !== 'healthy');
  }
  const setVal = (key: string, val: number) => {
    const node = card.querySelector<HTMLElement>(`[data-health-val="${key}"]`);
    if (node) node.textContent = String(val);
  };
  setVal('users', health.totalUsers);
  setVal('duplicates', health.duplicateEmails);
  setVal('missingMedia', health.missingMediaCount);
  setVal('errors', errors.length);

  const notesEl = card.querySelector<HTMLElement>('[data-health-notes]');
  if (notesEl) {
    notesEl.innerHTML = health.notes.map((n) => safeHtml`<li>${n}</li>`).join('');
  }

  const issuesEl = card.querySelector<HTMLElement>('[data-health-issues]');
  if (issuesEl) {
    if (health.duplicateEmailDetails.length === 0 && health.missingMediaDetails.length === 0) {
      issuesEl.hidden = true;
      issuesEl.innerHTML = '';
    } else {
      issuesEl.hidden = false;
      const dupHtml =
        health.duplicateEmailDetails.length > 0
          ? `<div class="rp-ph-issue-block"><div class="rp-ph-issue-head"><strong>Duplicate Emails (${health.duplicateEmailDetails.length})</strong><button type="button" class="btn btn-secondary btn-sm" data-health-jump="users">Open Students &rarr;</button></div><ul>${health.duplicateEmailDetails
              .slice(0, 6)
              .map((d) => safeHtml`<li><span>${d.email}</span><span class="rp-ph-issue-meta">${d.count}&times;</span></li>`)
              .join('')}</ul></div>`
          : '';
      const mediaHtml =
        health.missingMediaDetails.length > 0
          ? `<div class="rp-ph-issue-block"><div class="rp-ph-issue-head"><strong>Missing Media Links (${health.missingMediaDetails.length})</strong><button type="button" class="btn btn-secondary btn-sm" data-health-jump="content">Open Materials &rarr;</button></div><ul>${health.missingMediaDetails
              .slice(0, 6)
              .map((m) => safeHtml`<li><span>${m.title}</span><span class="rp-ph-issue-meta">${m.type}</span></li>`)
              .join('')}</ul></div>`
          : '';
      issuesEl.innerHTML = dupHtml + mediaHtml;
    }
  }

  const logEl = card.querySelector<HTMLElement>('[data-health-error-log]');
  if (logEl) {
    if (errors.length === 0) {
      logEl.innerHTML = `<div class="rp-diag-empty">Zero runtime errors recorded in this browser session.</div>`;
    } else {
      logEl.innerHTML = errors
        .slice(0, 12)
        .map(
          (e) =>
            safeHtml`<div class="rp-diag-row"><span class="${rawHtml(`rp-diag-lvl is-${e.level}`)}">${e.level}</span><span class="rp-diag-src">${e.source}</span><span class="rp-diag-msg">${e.message}</span></div>`
        )
        .join('');
    }
  }
}

function mountPowerSuiteHealthCard(): void {
  const powerSuite = document.getElementById('admin-sub-power-suite');
  if (!powerSuite || document.getElementById('rp-power-suite-health-card')) return;

  const card = document.createElement('section');
  card.id = 'rp-power-suite-health-card';
  card.className = 'card rp-power-health-card';
  card.setAttribute('aria-label', 'Portal Data Health and Error Diagnostics');

  card.innerHTML =
    `<div class="rp-ph-head">` +
    `<div>` +
    `<strong><i class="fa-solid fa-heart-pulse" aria-hidden="true"></i> Data Health &amp; Error Diagnostics</strong>` +
    `<p>Live scan of duplicate accounts, missing media links, and recent client-side errors (PII scrubbed).</p>` +
    `</div>` +
    `<div class="rp-ph-actions">` +
    `<span class="rp-ph-badge" data-health-status>Healthy</span>` +
    `<button type="button" class="btn btn-secondary btn-sm" data-health-export-backup="1"><i class="fa-solid fa-download" aria-hidden="true"></i> JSON Backup</button>` +
    `<button type="button" class="btn btn-secondary btn-sm" data-health-sheet-quota="1"><i class="fa-solid fa-database" aria-hidden="true"></i> Sheet Quota</button>` +
    `<button type="button" class="btn btn-secondary btn-sm" data-health-copy-digest="1"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Copy Digest</button>` +
    `<button type="button" class="btn btn-secondary btn-sm" data-health-refresh="1"><i class="fa-solid fa-rotate" aria-hidden="true"></i> Refresh</button>` +
    `<button type="button" class="btn btn-secondary btn-sm" data-health-clear-log="1">Clear Log</button>` +
    `</div>` +
    `</div>` +
    `<div class="rp-ph-metrics">` +
    `<div class="rp-ph-metric"><strong data-health-val="users">0</strong><span>Loaded Users</span></div>` +
    `<div class="rp-ph-metric"><strong data-health-val="duplicates">0</strong><span>Duplicate Emails</span></div>` +
    `<div class="rp-ph-metric"><strong data-health-val="missingMedia">0</strong><span>Missing Media</span></div>` +
    `<div class="rp-ph-metric"><strong data-health-val="errors">0</strong><span>Logged Errors</span></div>` +
    `</div>` +
    `<ul class="rp-ph-notes" data-health-notes></ul>` +
    `<div class="rp-ph-issues-grid" data-health-issues hidden></div>` +
    `<div class="rp-diag-log-wrap">` +
    `<div class="rp-diag-log-title">Recent Client Diagnostics (Last 50 Retained)</div>` +
    `<div class="rp-diag-log" data-health-error-log></div>` +
    `</div>`;

  card.addEventListener('click', async (ev) => {
    const t = ev.target as HTMLElement | null;
    const jumpBtn = t?.closest<HTMLButtonElement>('[data-health-jump]');
    if (jumpBtn?.dataset.healthJump) {
      jumpToAdminSubtab(jumpBtn.dataset.healthJump);
      return;
    }
    if (t?.closest('[data-health-copy-digest]')) {
      const btn = t.closest<HTMLButtonElement>('[data-health-copy-digest]')!;
      const h = lastHealthReport || analyzePortalDataHealth(getWin().portalState?.adminData, getWin().portalState?.globalData);
      const hist = Array.isArray(getWin().portalState?.history) ? (getWin().portalState!.history as Array<Record<string, unknown>>) : [];
      let wpmSum = 0, wpmN = 0, accSum = 0, accN = 0;
      for (const r of hist.slice(0, 25)) {
        if (!r || typeof r !== 'object') continue;
        const wpm = Number(r.wpm ?? r.WPM ?? r.netWpm ?? r.speed);
        const acc = Number(r.accuracy ?? r.Accuracy);
        if (Number.isFinite(wpm) && wpm > 0) { wpmSum += wpm; wpmN += 1; }
        if (Number.isFinite(acc) && acc >= 0 && acc <= 100) { accSum += acc; accN += 1; }
      }
      const text = buildBatchProgressDigestText({
        totalStudents: h.totalUsers,
        duplicateEmails: h.duplicateEmails,
        missingMediaCount: h.missingMediaCount,
        avgWpm: wpmN > 0 ? wpmSum / wpmN : undefined,
        avgAccuracy: accN > 0 ? accSum / accN : undefined,
        loggedErrors: getDiagnosticErrors().length,
      });
      const ok = await copyTextSafe(text);
      btn.textContent = ok ? 'Digest Copied' : 'Copy Failed';
      announce(ok ? 'Health digest copied for WhatsApp sharing.' : 'Could not copy digest.');
      window.setTimeout(() => {
        btn.innerHTML = `<i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Copy Digest`;
      }, 1800);
      return;
    }
    if (t?.closest('[data-health-export-backup]')) {
      const btn = t.closest<HTMLButtonElement>('[data-health-export-backup]')!;
      const ok = downloadSanitizedPortalBackup();
      btn.textContent = ok ? 'Downloaded!' : 'Export Failed';
      window.setTimeout(() => {
        btn.innerHTML = `<i class="fa-solid fa-download" aria-hidden="true"></i> JSON Backup`;
      }, 1800);
      return;
    }
    if (t?.closest('[data-health-sheet-quota]')) {
      jumpToAdminSubtab('enterprise-ops');
      window.setTimeout(() => {
        getWin().loadSheetHealthMonitorUI?.();
      }, 120);
      return;
    }
    if (t?.closest('[data-health-refresh]')) {
      refreshPowerSuiteHealthCard();
      announce('Data health diagnostics refreshed.');
    } else if (t?.closest('[data-health-clear-log]')) {
      clearDiagnosticErrors();
      refreshPowerSuiteHealthCard();
      announce('Diagnostic error log cleared.');
    }
  });

  powerSuite.insertBefore(card, powerSuite.firstChild);
  refreshPowerSuiteHealthCard();
}

function downloadSanitizedPortalBackup(): boolean {
  try {
    const w = getWin();
    const payload = buildSanitizedPortalBackup(w.portalState?.adminData, w.portalState?.globalData);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rp-skill-backup-${payload.exportedAtIso.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    announce(
      `Downloaded sanitized backup: ${payload.counts.users} users, ${payload.counts.materials} materials, ${payload.counts.bookOrders} book orders.`
    );
    return true;
  } catch {
    announce('Could not generate JSON backup.', 'assertive');
    return false;
  }
}

function getExistingAdminEmails(): string[] {
  const users = getWin().portalState?.adminData?.users;
  if (!Array.isArray(users)) return [];
  return (users as Array<Record<string, unknown>>)
    .map((u) => String(u?.email ?? u?.Email ?? '').trim().toLowerCase())
    .filter(Boolean);
}

function mountPowerSuiteCsvPreviewCard(): void {
  const powerSuite = document.getElementById('admin-sub-power-suite');
  if (!powerSuite || document.getElementById('rp-power-suite-csv-preview-card')) return;

  const card = document.createElement('section');
  card.id = 'rp-power-suite-csv-preview-card';
  card.className = 'card rp-csv-preview-card';
  card.setAttribute('aria-label', 'Bulk Student CSV Dry-Run Preview');

  card.innerHTML =
    `<div class="rp-csv-preview-head">` +
    `<div>` +
    `<strong><i class="fa-solid fa-file-csv" aria-hidden="true"></i> Bulk CSV Dry-Run Preview</strong>` +
    `<p>Paste student emails or upload a CSV to preview new, duplicate, and invalid rows locally &mdash; zero changes saved to Google Sheets.</p>` +
    `</div>` +
    `<div class="rp-csv-preview-actions">` +
    `<label class="btn btn-secondary btn-sm rp-csv-file-label"><i class="fa-solid fa-upload" aria-hidden="true"></i> Load CSV<input type="file" id="rp-csv-preview-file" accept=".csv,.txt,text/csv,text/plain" hidden /></label>` +
    `<button type="button" class="btn btn-secondary btn-sm" id="rp-csv-preview-clear-btn">Clear</button>` +
    `<button type="button" class="btn btn-primary btn-sm" id="rp-csv-preview-run-btn"><i class="fa-solid fa-magnifying-glass-chart" aria-hidden="true"></i> Preview Diff</button>` +
    `</div>` +
    `</div>` +
    `<textarea id="rp-csv-preview-input" class="form-control rp-csv-textarea" rows="4" aria-label="Paste CSV or email rows to preview" placeholder="email&#10;student1@example.com&#10;duplicate@example.com&#10;invalid-entry"></textarea>` +
    `<div id="rp-csv-preview-results" class="rp-csv-results" hidden></div>`;

  const runPreview = () => {
    const input = card.querySelector<HTMLTextAreaElement>('#rp-csv-preview-input');
    const results = card.querySelector<HTMLElement>('#rp-csv-preview-results');
    if (!input || !results) return;
    const incoming = extractCsvEmails(input.value);
    const diff = buildCsvDiffPreview(getExistingAdminEmails(), incoming);
    const renderBox = (title: string, items: string[]) => {
      if (items.length === 0) return '';
      const rows = items.slice(0, 8).map((v) => safeHtml`<li>${v}</li>`).join('');
      const more = items.length > 8 ? `<li>+${items.length - 8} more</li>` : '';
      return `<div class="rp-csv-list-box"><strong>${title} (${items.length})</strong><ul>${rows}${more}</ul></div>`;
    };
    results.hidden = false;
    results.innerHTML =
      `<div class="rp-csv-metrics">` +
      `<div class="rp-csv-metric is-add"><strong>${diff.added.length}</strong><span>New Emails</span></div>` +
      `<div class="rp-csv-metric is-dup"><strong>${diff.duplicates.length}</strong><span>Duplicates</span></div>` +
      `<div class="rp-csv-metric is-bad"><strong>${diff.invalid.length}</strong><span>Invalid Rows</span></div>` +
      `</div>` +
      `<div class="rp-csv-list-grid">` +
      renderBox('Ready to Add', diff.added) +
      renderBox('Already Exists / Repeat', diff.duplicates) +
      renderBox('Needs Fix', diff.invalid) +
      `</div>`;
    announce(`CSV preview ready: ${diff.added.length} new, ${diff.duplicates.length} duplicates, ${diff.invalid.length} invalid.`);
  };

  card.querySelector('#rp-csv-preview-run-btn')?.addEventListener('click', runPreview);
  card.querySelector('#rp-csv-preview-clear-btn')?.addEventListener('click', () => {
    const input = card.querySelector<HTMLTextAreaElement>('#rp-csv-preview-input');
    const results = card.querySelector<HTMLElement>('#rp-csv-preview-results');
    if (input) input.value = '';
    if (results) {
      results.hidden = true;
      results.innerHTML = '';
    }
  });
  card.querySelector<HTMLInputElement>('#rp-csv-preview-file')?.addEventListener('change', (ev) => {
    const file = ev.currentTarget && (ev.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      announce('CSV file is larger than 2 MB. Please paste a smaller batch.', 'assertive');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const input = card.querySelector<HTMLTextAreaElement>('#rp-csv-preview-input');
      if (input) input.value = String(reader.result || '');
      runPreview();
    };
    reader.readAsText(file);
  });

  const healthCard = document.getElementById('rp-power-suite-health-card');
  if (healthCard && healthCard.parentNode === powerSuite) {
    powerSuite.insertBefore(card, healthCard.nextSibling);
  } else {
    powerSuite.appendChild(card);
  }
}

function bindGlobalHotkeys(): void {
  const w = getWin();
  if (w.__rpPowerHotkeysBound) return;
  w.__rpPowerHotkeysBound = true;

  document.addEventListener('keydown', (ev: KeyboardEvent) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      const backdrop = document.getElementById('rp-cmd-palette-backdrop');
      if (backdrop && !backdrop.hidden) closeCommandPalette();
      else openCommandPalette();
      return;
    }
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key.toLowerCase() === 'f') {
      ev.preventDefault();
      toggleFocusMode();
      return;
    }
    const target = ev.target as HTMLElement | null;
    const isTyping =
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    if (!isTyping && ev.key === '?') {
      ev.preventDefault();
      openShortcutsModal();
      return;
    }
    if (ev.key === 'Escape') {
      const cmd = document.getElementById('rp-cmd-palette-backdrop');
      if (cmd && !cmd.hidden) {
        closeCommandPalette();
        return;
      }
      const weak = document.getElementById('rp-weak-drill-backdrop');
      if (weak && !weak.hidden) {
        closeWeakWordsDrillModal();
        return;
      }
      const sc = document.getElementById('rp-shortcuts-backdrop');
      if (sc && !sc.hidden) closeShortcutsModal();
    }
  });
}

function mountAllPowerTargets(): void {
  mountStructuredDataJsonLd();
  mountAriaLiveRegions();
  applyAccessibilityPrefs();
  bindNetworkListeners();
  mountCommandPaletteModal();
  mountShortcutsModal();
  mountWeakWordsDrillModal();
  mountAdaptivePracticeCard();
  mountHeaderQuickJumpButton();
  mountAdminQuickJumpPill();
  mountPowerSuiteHealthCard();
  mountPowerSuiteCsvPreviewCard();
  refreshPowerSuiteHealthCard();
}

export function initPortalPowerUpgrades2026(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = getWin();
  w.rpMountPowerUpgrades = mountAllPowerTargets;
  w.rpOpenCommandPalette = openCommandPalette;
  w.rpCloseCommandPalette = closeCommandPalette;
  w.rpOpenShortcutsModal = openShortcutsModal;
  w.rpOpenWeakWordsDrill = openWeakWordsDrillModal;
  w.rpToggleFocusMode = toggleFocusMode;
  w.rpAnnounce = announce;
  w.rpTimerRegistry = getSharedTimerRegistry();
  w.rpBuildCsvDiffPreview = buildCsvDiffPreview;
  w.rpExtractCsvEmails = extractCsvEmails;
  w.rpScoreWeakDrillTyping = scoreWeakDrillTyping;
  w.rpDownloadJsonBackup = downloadSanitizedPortalBackup;
  w.rpStorageRegistry = {
    keys: RP_STORAGE_KEYS,
    readJson: readStorageJson,
    writeJson: writeStorageJson,
    clearEphemeral: clearEphemeralRegistryKeys,
  };
  w.rpRecordDiagnosticError = recordDiagnosticError;
  w.rpGetDiagnosticErrors = getDiagnosticErrors;
  w.rpClearDiagnosticErrors = clearDiagnosticErrors;
  w.rpRefreshPowerSuiteHealth = refreshPowerSuiteHealthCard;

  if (!w.__rpPowerUpgradesMounted) {
    w.__rpPowerUpgradesMounted = true;
    bindGlobalHotkeys();
  }
  mountAllPowerTargets();
}
