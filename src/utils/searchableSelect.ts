/**
 * Universal Hardware-Keyboard Alphabet Jump & Searchable Dropdown Controller
 *
 * - On desktop or whenever an external hardware keyboard is connected (Bluetooth/USB/OTG),
 *   pressing any letter/digit while focused on ANY <select> or custom dropdown button/menu
 *   jumps directly to (and cycles through) options starting with that alphabet/prefix —
 *   ignoring leading emojis/icons/punctuation (e.g., "🎯 SSC" matches "S").
 * - Strictly ignores mobile soft/virtual keyboard events (keyCode 229 / Unidentified /
 *   coarse-pointer without physical KeyA-Z or Digit0-9 scancode / rp-vkb-open) so tapping a dropdown
 *   on mobile NEVER pops up an unwanted on-screen keyboard.
 * - Pressing Ctrl+K or '/' on a hardware keyboard opens the full multi-word search overlay.
 */

interface OptionEntry {
  index: number;
  value: string;
  label: string;
  normLabel: string;
  disabled: boolean;
}

let initialized = false;

function normalizeAlphaLabel(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^[^a-zA-Z0-9\u0900-\u097F]+/, '')
    .trim()
    .toLowerCase();
}

function isHardwareAlphaNumKeyEvent(ev: KeyboardEvent): boolean {
  if (!ev || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  if (ev.isComposing || ev.key === 'Unidentified' || ev.key === 'Process' || ev.keyCode === 229) {
    return false;
  }
  if (typeof document !== 'undefined' && document.body?.classList.contains('rp-vkb-open')) {
    return false;
  }
  if (ev.key.length !== 1 || !/^[a-zA-Z0-9]$/.test(ev.key)) {
    return false;
  }

  const code = String(ev.code || '');
  const hasPhysicalScanCode = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/.test(code);
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  // On touch/mobile devices, REQUIRE a physical external-keyboard scancode (KeyA..Z / Digit0..9).
  // Mobile virtual keyboards omit ev.code or emit keyCode 229, so they are safely excluded.
  if (isCoarsePointer) {
    return hasPhysicalScanCode;
  }
  return true;
}

function isHardwareShortcutEvent(ev: KeyboardEvent): boolean {
  if (!ev || ev.isComposing || ev.keyCode === 229) return false;
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const hasCode = Boolean(ev.code);
  if (isCoarsePointer && !hasCode) return false;
  const isCtrlK = (ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k';
  const isSlash = !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key === '/';
  return isCtrlK || isSlash;
}

export function initUniversalSearchableSelects(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  let activeSelect: HTMLSelectElement | null = null;
  let overlayEl: HTMLDivElement | null = null;
  let searchInputEl: HTMLInputElement | null = null;
  let listEl: HTMLDivElement | null = null;
  let hudEl: HTMLDivElement | null = null;
  let hudTimer: number | null = null;
  let filteredOptions: OptionEntry[] = [];
  let highlightedIdx = 0;

  // Rolling hardware-keyboard alphabet-jump state
  let lastJumpTarget: Element | null = null;
  let lastJumpBuffer = '';
  let lastJumpChar = '';
  let lastJumpTime = 0;

  const ensureJumpHud = (): HTMLDivElement => {
    if (hudEl && document.body.contains(hudEl)) return hudEl;
    hudEl = document.createElement('div');
    hudEl.id = 'rp-dropdown-alpha-jump-hud';
    hudEl.setAttribute('aria-live', 'polite');
    hudEl.style.cssText = [
      'position: fixed',
      'z-index: 999998',
      'display: none',
      'align-items: center',
      'gap: 8px',
      'padding: 6px 11px',
      'border-radius: 9px',
      'background: var(--surface, #ffffff)',
      'color: var(--text-main, #0f172a)',
      'border: 1.5px solid var(--primary, #2563eb)',
      'box-shadow: 0 12px 28px rgba(15, 23, 42, 0.22)',
      'font-size: 12px',
      'font-weight: 700',
      'pointer-events: none',
      'max-width: 340px',
      'white-space: nowrap',
      'overflow: hidden',
      'text-overflow: ellipsis',
    ].join(';');
    document.body.appendChild(hudEl);
    return hudEl;
  };

  const showJumpHud = (anchor: Element, queryText: string, matchedLabel: string, matchPos: number, matchTotal: number): void => {
    const hud = ensureJumpHud();
    hud.innerHTML = '';

    const keyBadge = document.createElement('span');
    keyBadge.style.cssText = [
      'display: inline-flex',
      'align-items: center',
      'justify-content: center',
      'min-width: 22px',
      'padding: 1px 6px',
      'border-radius: 5px',
      'background: var(--primary, #2563eb)',
      'color: #ffffff',
      'font-family: "JetBrains Mono", monospace',
      'font-size: 11px',
      'font-weight: 800',
      'text-transform: uppercase',
      'flex-shrink: 0',
    ].join(';');
    keyBadge.textContent = queryText.toUpperCase();

    const textSpan = document.createElement('span');
    textSpan.style.cssText = 'overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0;';
    textSpan.textContent = matchedLabel;

    hud.appendChild(keyBadge);
    hud.appendChild(textSpan);

    if (matchTotal > 1) {
      const countSpan = document.createElement('span');
      countSpan.style.cssText = 'font-family: "JetBrains Mono", monospace; font-size: 10.5px; color: var(--text-muted, #64748b); flex-shrink: 0;';
      countSpan.textContent = `${matchPos}/${matchTotal}`;
      hud.appendChild(countSpan);
    }

    const rect = anchor.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const left = Math.max(8, Math.min(rect.left, vw - 350));
    const preferTop = rect.top > 48 ? rect.top - 38 : Math.min(vh - 44, rect.bottom + 6);

    hud.style.left = `${Math.round(left)}px`;
    hud.style.top = `${Math.round(preferTop)}px`;
    hud.style.display = 'inline-flex';

    if (hudTimer) window.clearTimeout(hudTimer);
    hudTimer = window.setTimeout(() => {
      if (hudEl) hudEl.style.display = 'none';
    }, 1500);
  };

  const ensureOverlay = (): void => {
    if (overlayEl && document.body.contains(overlayEl)) return;

    overlayEl = document.createElement('div');
    overlayEl.id = 'rp-universal-select-search-overlay';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-label', 'Search dropdown options');
    overlayEl.style.cssText = [
      'position: fixed',
      'z-index: 999999',
      'display: none',
      'flex-direction: column',
      'background: var(--surface, #ffffff)',
      'color: var(--text, #0f172a)',
      'border: 1.5px solid var(--primary, #2563eb)',
      'border-radius: 10px',
      'box-shadow: 0 18px 40px rgba(15, 23, 42, 0.24)',
      'overflow: hidden',
      'min-width: 240px',
      'max-width: 460px',
    ].join(';');

    const header = document.createElement('div');
    header.style.cssText = [
      'display: flex',
      'align-items: center',
      'gap: 6px',
      'padding: 7px 9px',
      'border-bottom: 1px solid var(--border, #e2e8f0)',
      'background: var(--background, #f8fafc)',
    ].join(';');

    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-magnifying-glass';
    icon.style.cssText = 'font-size: 12px; color: var(--primary, #2563eb); flex-shrink: 0;';

    searchInputEl = document.createElement('input');
    searchInputEl.type = 'text';
    searchInputEl.placeholder = 'Type to search options...';
    searchInputEl.autocomplete = 'off';
    searchInputEl.spellcheck = false;
    searchInputEl.style.cssText = [
      'flex: 1',
      'min-width: 0',
      'border: none',
      'outline: none',
      'background: transparent',
      'color: var(--text, #0f172a)',
      'font-size: 12.5px',
      'font-weight: 600',
      'padding: 2px 4px',
    ].join(';');

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.innerHTML = '&times;';
    closeBtn.title = 'Close (Esc)';
    closeBtn.style.cssText = [
      'border: none',
      'background: transparent',
      'color: var(--text-muted, #64748b)',
      'font-size: 16px',
      'line-height: 1',
      'cursor: pointer',
      'padding: 0 4px',
    ].join(';');
    closeBtn.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      closeOverlay(true);
    });

    header.appendChild(icon);
    header.appendChild(searchInputEl);
    header.appendChild(closeBtn);

    listEl = document.createElement('div');
    listEl.className = 'rp-visible-scrollbar';
    listEl.style.cssText = [
      'max-height: 240px',
      'overflow-y: auto',
      'padding: 4px',
      'display: flex',
      'flex-direction: column',
      'gap: 2px',
    ].join(';');

    const footerHint = document.createElement('div');
    footerHint.style.cssText = [
      'font-size: 10.5px',
      'color: var(--text-muted, #64748b)',
      'padding: 4px 9px',
      'border-top: 1px solid var(--border, #e2e8f0)',
      'background: var(--background, #f8fafc)',
      'display: flex',
      'justify-content: space-between',
    ].join(';');
    footerHint.innerHTML = '<span>↑↓ Navigate · Enter Select</span><span>Esc Close</span>';

    overlayEl.appendChild(header);
    overlayEl.appendChild(listEl);
    overlayEl.appendChild(footerHint);
    document.body.appendChild(overlayEl);

    searchInputEl.addEventListener('input', () => {
      renderFilteredOptions(searchInputEl?.value || '');
    });

    searchInputEl.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (filteredOptions.length > 0) {
          highlightedIdx = (highlightedIdx + 1) % filteredOptions.length;
          updateHighlightVisuals();
        }
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (filteredOptions.length > 0) {
          highlightedIdx = (highlightedIdx - 1 + filteredOptions.length) % filteredOptions.length;
          updateHighlightVisuals();
        }
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        if (filteredOptions[highlightedIdx]) {
          commitSelection(filteredOptions[highlightedIdx]);
        } else {
          closeOverlay(true);
        }
      } else if (ev.key === 'Escape' || ev.key === 'Tab') {
        if (ev.key === 'Escape') ev.preventDefault();
        closeOverlay(ev.key === 'Escape');
      }
    });
  };

  const getAllOptions = (sel: HTMLSelectElement): OptionEntry[] => {
    const entries: OptionEntry[] = [];
    for (let i = 0; i < sel.options.length; i++) {
      const opt = sel.options[i];
      if (opt.hidden) continue;
      const label = String(opt.textContent || opt.label || opt.value || '').trim();
      entries.push({
        index: i,
        value: opt.value,
        label,
        normLabel: normalizeAlphaLabel(label),
        disabled: opt.disabled,
      });
    }
    return entries;
  };

  const positionOverlay = (sel: HTMLSelectElement): void => {
    if (!overlayEl) return;
    const rect = sel.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const targetWidth = Math.min(Math.max(rect.width, 250), Math.min(460, vw - 16));
    let left = rect.left;
    if (left + targetWidth > vw - 8) {
      left = Math.max(8, vw - targetWidth - 8);
    }

    const spaceBelow = vh - rect.bottom - 10;
    const estimatedHeight = 300;
    let top = rect.bottom + 4;
    if (spaceBelow < 180 && rect.top > spaceBelow) {
      top = Math.max(8, rect.top - Math.min(estimatedHeight, rect.top - 8));
    }

    overlayEl.style.width = `${Math.round(targetWidth)}px`;
    overlayEl.style.left = `${Math.round(left)}px`;
    overlayEl.style.top = `${Math.round(top)}px`;
  };

  const updateHighlightVisuals = (): void => {
    if (!listEl) return;
    const buttons = listEl.querySelectorAll<HTMLButtonElement>('[data-rp-opt-idx]');
    buttons.forEach((btn, idx) => {
      const isHi = idx === highlightedIdx;
      btn.style.background = isHi ? 'rgba(37, 99, 235, 0.14)' : 'transparent';
      btn.style.color = isHi ? 'var(--primary, #2563eb)' : 'var(--text, #0f172a)';
      btn.style.fontWeight = isHi ? '700' : '500';
      if (isHi) {
        btn.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  const commitSelection = (entry: OptionEntry): void => {
    const sel = activeSelect;
    if (!sel || entry.disabled) return;
    const prevValue = sel.value;
    sel.selectedIndex = entry.index;
    sel.value = entry.value;
    closeOverlay(true);
    if (sel.value !== prevValue) {
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  const renderFilteredOptions = (rawQuery: string): void => {
    if (!activeSelect || !listEl) return;
    const query = rawQuery.trim().toLowerCase();
    const tokens = query ? query.split(/\s+/).filter(Boolean) : [];
    const allOpts = getAllOptions(activeSelect);

    filteredOptions = allOpts.filter((opt) => {
      if (tokens.length === 0) return true;
      if (opt.disabled) return false;
      const hay = `${opt.label} ${opt.normLabel} ${opt.value}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });

    // Prioritize options starting with the query alphabet/prefix
    if (query) {
      filteredOptions.sort((a, b) => {
        const aStarts = a.normLabel.startsWith(query) ? 0 : 1;
        const bStarts = b.normLabel.startsWith(query) ? 0 : 1;
        return aStarts - bStarts;
      });
    }

    highlightedIdx = 0;
    if (tokens.length === 0 && activeSelect.selectedIndex >= 0) {
      const curMatch = filteredOptions.findIndex((o) => o.index === activeSelect?.selectedIndex);
      if (curMatch >= 0) highlightedIdx = curMatch;
    }

    listEl.innerHTML = '';
    if (filteredOptions.length === 0) {
      const emptyEl = document.createElement('div');
      emptyEl.style.cssText = 'padding: 12px 10px; font-size: 12px; color: var(--text-muted, #64748b); text-align: center;';
      emptyEl.textContent = `No matching option for "${rawQuery.trim()}"`;
      listEl.appendChild(emptyEl);
      return;
    }

    filteredOptions.forEach((entry, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.rpOptIdx = String(idx);
      btn.disabled = entry.disabled;
      btn.style.cssText = [
        'width: 100%',
        'text-align: left',
        'border: none',
        'border-radius: 7px',
        'padding: 7px 9px',
        'font-size: 12.5px',
        'cursor: ' + (entry.disabled ? 'not-allowed' : 'pointer'),
        'opacity: ' + (entry.disabled ? '0.5' : '1'),
        'white-space: nowrap',
        'overflow: hidden',
        'text-overflow: ellipsis',
        'transition: background 0.1s ease',
      ].join(';');
      btn.textContent = entry.label;
      btn.title = entry.label;

      btn.addEventListener('mouseenter', () => {
        if (!entry.disabled) {
          highlightedIdx = idx;
          updateHighlightVisuals();
        }
      });
      btn.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        if (!entry.disabled) commitSelection(entry);
      });

      listEl!.appendChild(btn);
    });

    updateHighlightVisuals();
  };

  const openOverlayForSelect = (sel: HTMLSelectElement, initialChar = ''): void => {
    if (sel.disabled || sel.multiple || sel.options.length <= 1) return;
    ensureOverlay();
    if (!overlayEl || !searchInputEl) return;

    activeSelect = sel;
    positionOverlay(sel);
    overlayEl.style.display = 'flex';
    searchInputEl.value = initialChar;
    renderFilteredOptions(initialChar);
    searchInputEl.focus();
    const len = searchInputEl.value.length;
    searchInputEl.setSelectionRange(len, len);
  };

  const closeOverlay = (restoreFocus = false): void => {
    const prevSel = activeSelect;
    activeSelect = null;
    if (overlayEl) {
      overlayEl.style.display = 'none';
    }
    if (restoreFocus && prevSel && document.body.contains(prevSel)) {
      try {
        prevSel.focus();
      } catch {
        // ignore focus error
      }
    }
  };

  /**
   * Instant alphabet jump & cycling directly on native <select> elements
   * without opening an input box (works seamlessly with external keyboards,
   * never triggers mobile virtual keyboards).
   */
  const jumpSelectByHardwareAlphabet = (sel: HTMLSelectElement, keyChar: string): boolean => {
    const enabledOpts = getAllOptions(sel).filter((o) => !o.disabled);
    if (enabledOpts.length === 0) return false;

    const now = Date.now();
    const ch = keyChar.toLowerCase();
    const isSameTarget = lastJumpTarget === sel && now - lastJumpTime < 950;
    const isRepeatSameLetter = isSameTarget && lastJumpBuffer.length === 1 && lastJumpChar === ch;

    let query = ch;
    if (isSameTarget && !isRepeatSameLetter) {
      query = lastJumpBuffer + ch;
    }

    let matches = enabledOpts.filter((o) => o.normLabel.startsWith(query));
    // If multi-char buffer didn't match, fall back to single-letter startsWith
    if (matches.length === 0 && query.length > 1) {
      query = ch;
      matches = enabledOpts.filter((o) => o.normLabel.startsWith(ch));
    }
    // Secondary fallback: any word boundary starting with the letter (e.g. "All-India SSC" -> "S")
    if (matches.length === 0) {
      const wordRe = new RegExp(`(?:^|[\\s\\-_/\\(])${ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
      matches = enabledOpts.filter((o) => wordRe.test(o.normLabel));
    }
    if (matches.length === 0) {
      return false;
    }

    const currentIdx = sel.selectedIndex;
    let chosenPos = 0;
    if (isRepeatSameLetter || query.length === 1) {
      const curMatchPos = matches.findIndex((m) => m.index === currentIdx);
      if (curMatchPos >= 0) {
        chosenPos = (curMatchPos + 1) % matches.length;
      } else {
        // Prefer the first match AFTER the current index (standard OS combobox behavior)
        const nextAfterCur = matches.findIndex((m) => m.index > currentIdx);
        chosenPos = nextAfterCur >= 0 ? nextAfterCur : 0;
      }
    }

    const targetEntry = matches[chosenPos];
    lastJumpTarget = sel;
    lastJumpBuffer = query;
    lastJumpChar = ch;
    lastJumpTime = now;

    const prevValue = sel.value;
    sel.selectedIndex = targetEntry.index;
    sel.value = targetEntry.value;
    if (sel.value !== prevValue) {
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    showJumpHud(sel, query, targetEntry.label, chosenPos + 1, matches.length);
    return true;
  };

  /**
   * Alphabet jump for custom dropdown buttons & open custom dropdown menus
   * (e.g. [role="menu"], [role="listbox"], [aria-haspopup], #admin-validity-target-dropdown).
   */
  const jumpCustomDropdownByHardwareAlphabet = (targetEl: HTMLElement, keyChar: string): boolean => {
    // Locate the open custom dropdown menu container associated with targetEl
    let container: HTMLElement | null = targetEl.closest(
      '[role="menu"], [role="listbox"], .dropdown-menu, [id$="-dropdown"]',
    ) as HTMLElement | null;

    if (!container) {
      const controlsId = targetEl.getAttribute('aria-controls');
      if (controlsId) {
        const controlled = document.getElementById(controlsId);
        if (controlled && controlled.offsetParent !== null) {
          container = controlled;
        }
      }
    }
    if (!container && targetEl.hasAttribute('aria-haspopup')) {
      const nextSib = targetEl.nextElementSibling as HTMLElement | null;
      if (nextSib && nextSib.offsetParent !== null) {
        container = nextSib;
      }
    }
    if (!container) return false;

    const items = Array.from(
      container.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [role="option"]:not([aria-disabled="true"]), [role="menuitem"]:not([aria-disabled="true"]), a[href], [tabindex="0"]',
      ),
    ).filter((el) => el.offsetParent !== null);
    if (items.length === 0) return false;

    const now = Date.now();
    const ch = keyChar.toLowerCase();
    const isSameContainer = lastJumpTarget === container && now - lastJumpTime < 950;
    const isRepeatSame = isSameContainer && lastJumpBuffer.length === 1 && lastJumpChar === ch;
    let query = isSameContainer && !isRepeatSame ? lastJumpBuffer + ch : ch;

    const findMatches = (q: string) =>
      items.filter((el) => normalizeAlphaLabel(el.textContent || el.getAttribute('aria-label') || '').startsWith(q));

    let matches = findMatches(query);
    if (matches.length === 0 && query.length > 1) {
      query = ch;
      matches = findMatches(ch);
    }
    if (matches.length === 0) return false;

    const curIdx = matches.findIndex((el) => el === document.activeElement);
    const chosenPos = curIdx >= 0 ? (curIdx + 1) % matches.length : 0;
    const chosenEl = matches[chosenPos];

    lastJumpTarget = container;
    lastJumpBuffer = query;
    lastJumpChar = ch;
    lastJumpTime = now;

    chosenEl.focus();
    chosenEl.scrollIntoView({ block: 'nearest' });
    showJumpHud(chosenEl, query, String(chosenEl.textContent || '').trim(), chosenPos + 1, matches.length);
    return true;
  };

  // Document-level hardware-keyboard listener for ALL <select> and custom dropdown controls
  document.addEventListener(
    'keydown',
    (ev: KeyboardEvent) => {
      const target = ev.target;
      if (!(target instanceof HTMLElement)) return;

      // Never intercept typing inside text inputs, textareas, or contenteditable areas
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target.isContentEditable
      ) {
        return;
      }

      // 1. Native <select> dropdowns
      if (target instanceof HTMLSelectElement) {
        if (target.disabled || target.multiple) return;

        if (isHardwareShortcutEvent(ev)) {
          ev.preventDefault();
          ev.stopPropagation();
          openOverlayForSelect(target, '');
          return;
        }

        if (isHardwareAlphaNumKeyEvent(ev)) {
          const jumped = jumpSelectByHardwareAlphabet(target, ev.key);
          if (jumped) {
            ev.preventDefault();
            ev.stopPropagation();
          }
          return;
        }
        return;
      }

      // 2. Custom dropdown buttons & open custom dropdown menus
      if (isHardwareAlphaNumKeyEvent(ev)) {
        const isCustomDropdownTarget =
          target.hasAttribute('aria-haspopup') ||
          target.getAttribute('role') === 'combobox' ||
          Boolean(target.closest('[role="menu"], [role="listbox"], .dropdown-menu, [id$="-dropdown"]'));
        if (isCustomDropdownTarget) {
          const jumped = jumpCustomDropdownByHardwareAlphabet(target, ev.key);
          if (jumped) {
            ev.preventDefault();
            ev.stopPropagation();
          }
        }
      }
    },
    true,
  );

  // Subtle helper tooltip on focus so hardware-keyboard users know alphabet jump is available
  document.addEventListener(
    'focusin',
    (ev: FocusEvent) => {
      const target = ev.target;
      if (target instanceof HTMLSelectElement && !target.title) {
        target.title = 'Press any alphabet key to jump directly to matching options (Ctrl+K or / to search)';
      }
    },
    true,
  );

  // Close when clicking outside
  document.addEventListener(
    'mousedown',
    (ev: MouseEvent) => {
      if (!overlayEl || overlayEl.style.display === 'none') return;
      const t = ev.target as Node | null;
      if (t && (overlayEl.contains(t) || (activeSelect && activeSelect.contains(t)))) {
        return;
      }
      closeOverlay(false);
    },
    true,
  );

  // Reposition on viewport resize
  window.addEventListener(
    'resize',
    () => {
      if (activeSelect && overlayEl && overlayEl.style.display !== 'none') {
        positionOverlay(activeSelect);
      }
    },
    { passive: true },
  );
}
