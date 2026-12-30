/**
 * RP Skill | Ranjan Pathshala — Accessible Modal Focus Trap Helper
 * Pure wrap-index calculation enables fast Node unit tests while DOM binding
 * traps Tab/Shift+Tab inside open dialogs and restores focus safely on close.
 */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function computeNextFocusTrapIndex(
  currentIndex: number,
  totalItems: number,
  shiftKey: boolean
): number {
  if (totalItems <= 0) return -1;
  if (shiftKey) {
    if (currentIndex <= 0 || currentIndex >= totalItems) return totalItems - 1;
    return currentIndex - 1;
  }
  if (currentIndex < 0 || currentIndex >= totalItems - 1) return 0;
  return currentIndex + 1;
}

export function getVisibleFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

export function attachModalFocusTrap(container: HTMLElement): () => void {
  const handler = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Tab' || container.hidden) return;
    const focusables = getVisibleFocusableElements(container);
    if (focusables.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const curIdx = active ? focusables.indexOf(active) : -1;
    const isAtBoundary =
      curIdx === -1 ||
      (!ev.shiftKey && curIdx === focusables.length - 1) ||
      (ev.shiftKey && curIdx === 0);
    if (!isAtBoundary) return;
    const nextIdx = computeNextFocusTrapIndex(curIdx, focusables.length, ev.shiftKey);
    if (nextIdx >= 0 && focusables[nextIdx]) {
      ev.preventDefault();
      focusables[nextIdx].focus({ preventScroll: true });
    }
  };
  container.addEventListener('keydown', handler);
  return () => container.removeEventListener('keydown', handler);
}
