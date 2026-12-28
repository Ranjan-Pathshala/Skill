/**
 * Pure helpers for evaluating server mutation responses safely and surfacing
 * background cloud-sync errors without exposing internal stack details.
 */

export interface MutationOutcome {
  ok: boolean;
  message: string;
}

export type CloudNotifyFn = (message: string, variant?: string) => void;

export function resolveMutationOutcome(
  res: unknown,
  fallbackSuccessMsg = 'Saved successfully.',
  fallbackFailMsg = 'Operation failed. Please try again.'
): MutationOutcome {
  if (!res || typeof res !== 'object') {
    return { ok: false, message: fallbackFailMsg };
  }
  const rec = res as Record<string, unknown>;
  const ok = Boolean(rec.success);
  const rawMsg =
    typeof rec.message === 'string' && rec.message.trim()
      ? rec.message.trim()
      : typeof rec.error === 'string' && rec.error.trim()
        ? rec.error.trim()
        : '';
  return {
    ok,
    message: rawMsg || (ok ? fallbackSuccessMsg : fallbackFailMsg),
  };
}

export function watchCloudSyncPromise(
  promiseOrValue: unknown,
  failureContext = 'Changes saved locally, but cloud sync failed',
  notifyFn?: CloudNotifyFn | null
): void {
  const maybeThenable = promiseOrValue as { then?: unknown } | null | undefined;
  if (!maybeThenable || typeof maybeThenable.then !== 'function') return;

  const notify: CloudNotifyFn =
    typeof notifyFn === 'function'
      ? notifyFn
      : typeof window !== 'undefined' && typeof (window as unknown as { showToast?: CloudNotifyFn }).showToast === 'function'
        ? (window as unknown as { showToast: CloudNotifyFn }).showToast
        : () => {};

  Promise.resolve(promiseOrValue)
    .then((res) => {
      if (res && typeof res === 'object' && (res as Record<string, unknown>).success === false) {
        const rec = res as Record<string, unknown>;
        const detail = typeof rec.message === 'string' && rec.message.trim() ? `: ${rec.message.trim()}` : '.';
        notify(`⚠️ ${failureContext}${detail}`, 'warning');
      }
    })
    .catch(() => {
      notify(`⚠️ ${failureContext}. Please check your connection.`, 'warning');
    });
}
