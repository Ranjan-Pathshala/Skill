/**
 * Universal Keyboard-Searchable Dropdown Controller
 *
 * Enables live substring keyboard search on EVERY <select> element across the portal
 * (including dynamically rendered dropdowns in tabs and modals) without altering native
 * DOM structure, IDs, or inline onchange handlers.
 */

interface OptionEntry {
  index: number;
  value: string;
  label: string;
  disabled: boolean;
}

let initialized = false;

export function initUniversalSearchableSelects(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  let activeSelect: HTMLSelectElement | null = null;
  let overlayEl: HTMLDivElement | null = null;
  let searchInputEl: HTMLInputElement | null = null;
  let listEl: HTMLDivElement | null = null;
  let filteredOptions: OptionEntry[] = [];
  let highlightedIdx = 0;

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
      entries.push({
        index: i,
        value: opt.value,
        label: String(opt.textContent || opt.label || opt.value || '').trim(),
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
      const hay = `${opt.label} ${opt.value}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });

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

  // Document-level keydown on ANY focused <select>
  document.addEventListener(
    'keydown',
    (ev: KeyboardEvent) => {
      const target = ev.target;
      if (!(target instanceof HTMLSelectElement)) return;
      if (target.disabled || target.multiple) return;

      // Trigger keyboard search on printable characters, Backspace, '/', or Ctrl+K
      const isCtrlK = (ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k';
      const isPrintable =
        ev.key.length === 1 &&
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey &&
        ev.key !== ' ';

      if (isCtrlK || ev.key === '/' || isPrintable) {
        ev.preventDefault();
        ev.stopPropagation();
        const seed = isCtrlK || ev.key === '/' ? '' : ev.key;
        openOverlayForSelect(target, seed);
      }
    },
    true,
  );

  // Subtle helper tooltip on focus so users know keyboard search is available
  document.addEventListener(
    'focusin',
    (ev: FocusEvent) => {
      const target = ev.target;
      if (target instanceof HTMLSelectElement && !target.title) {
        target.title = 'Press any letter/number key to search this dropdown';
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

  // Reposition or close on viewport scroll/resize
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
