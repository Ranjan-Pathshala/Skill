/**
 * CSP-safe declarative event delegation bridge (zero eval, zero dynamic code compilation).
 *
 * Supports:
 *  - `data-rp-click="actionName"` (optional `data-rp-arg`, `data-rp-arg2`)
 *  - `data-rp-submit="actionName"` (always calls preventDefault)
 *  - `data-rp-input="actionName"` (supports input sanitizers like lowercase/digits)
 *  - `data-rp-change="actionName"`
 *  - `data-rp-keydown="actionName"`
 *  - `data-rp-err-fallback="./pwa-192x192.png"` (capture-phase <img> fallback)
 */

export type DelegatedEventHandler = (
  el: HTMLElement,
  event: Event,
  arg1?: string,
  arg2?: string,
) => void;

const actionRegistry = new Map<string, DelegatedEventHandler>();
let isBridgeInstalled = false;

export function registerDelegatedActions(actions: Record<string, DelegatedEventHandler>): void {
  for (const [name, handler] of Object.entries(actions)) {
    if (typeof handler === 'function') {
      actionRegistry.set(name, handler);
    }
  }
}

export function getDelegatedActionCount(): number {
  return actionRegistry.size;
}

export function dispatchDelegatedAction(
  actionName: string,
  el: HTMLElement,
  event: Event,
  arg1?: string,
  arg2?: string,
): boolean {
  const fn = actionRegistry.get(String(actionName || '').trim());
  if (!fn) return false;
  fn(el, event, arg1, arg2);
  return true;
}

function callWinFn(name: string, ...args: unknown[]): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  const fn = w[name];
  if (typeof fn === 'function') {
    (fn as (...a: unknown[]) => unknown)(...args);
  }
}

export function registerDefaultShellAndAuthActions(): void {
  registerDelegatedActions({
    // Shell & navigation actions
    'cancel-global-loader': () => callWinFn('cancelGlobalLoaderAndRequests'),
    'hide-element': (_el, _ev, targetId) => {
      if (!targetId) return;
      const target = document.getElementById(targetId);
      if (target) target.style.display = 'none';
    },
    'add-class-hidden': (_el, _ev, targetId) => {
      if (!targetId) return;
      const target = document.getElementById(targetId);
      if (target) target.classList.add('hidden');
    },
    'mark-all-notifications-read': () => callWinFn('markAllNotificationsRead'),
    'toggle-notification-drawer': (_el, _ev, arg1) => {
      if (arg1 === 'false') callWinFn('toggleNotificationCenterDrawer', false);
      else if (arg1 === 'true') callWinFn('toggleNotificationCenterDrawer', true);
      else callWinFn('toggleNotificationCenterDrawer');
    },
    'close-nav-menu': (_el, _ev, arg1, arg2) => {
      if (arg1 === 'true') callWinFn('closeAllDeviceNavMenu', true, arg2 === 'true');
      else callWinFn('closeAllDeviceNavMenu');
    },
    'toggle-nav-menu': (_el, ev) => callWinFn('toggleAllDeviceNavMenu', ev),
    'navigate-to': (_el, _ev, tabId) => {
      if (tabId) callWinFn('navigateTo', tabId, true, true);
    },
    'toggle-app-theme': () => callWinFn('toggleAppTheme'),
    'toggle-profile-card': () => callWinFn('toggleProfileCard'),
    'trigger-pwa-install': () => callWinFn('triggerPwaInstall'),
    'execute-logout': () => callWinFn('executeLogout'),

    // Auth & showcase actions
    'switch-auth-tab': (_el, ev, tab) => {
      if (ev && ev.type === 'click') ev.preventDefault();
      if (tab) callWinFn('switchAuthTab', tab);
    },
    'reset-forget-and-login': () => {
      callWinFn('resetForgetPasswordFlow');
      callWinFn('switchAuthTab', 'login');
    },
    'submit-login': () => callWinFn('handleLoginSubmit'),
    'submit-signup': () => callWinFn('handleSignupSubmit'),
    'submit-forget': () => callWinFn('handleForgetPasswordSubmit'),
    'submit-mfa': () => callWinFn('handleMfaVerifySubmit'),
    'skip-mfa-to-dashboard': () => callWinFn('skipLoginEmailVerifyToDashboardLock'),
    'resend-mfa-otp': () => callWinFn('resendMfaOtpCode'),
    'mfa-edit-email': () => callWinFn('editEmailFromMfaScreen'),
    'toggle-password-visibility': (el, _ev, inputId) => {
      if (inputId) callWinFn('togglePasswordVisibility', inputId, el);
    },
    'filter-auth-showcase': (el, _ev, track) => {
      callWinFn('filterAuthShowcaseTrack', track || 'all', el);
    },
    'step-auth-marquee': (_el, _ev, delta) => {
      callWinFn('stepAuthShowcaseMarquee', Number(delta || '1'));
    },
    'toggle-auth-marquee': (el) => callWinFn('toggleAuthShowcaseAutoScroll', el),
    'scroll-to-element': (_el, _ev, targetId) => {
      if (!targetId) return;
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    'open-online-policy': (_el, _ev, section) => {
      callWinFn('openOnlinePolicyModal', section || 'terms');
    },
    'close-online-policy': (_el, ev, mode) => {
      if (mode === 'backdrop' && ev && ev.target !== _el) return;
      callWinFn('closeOnlinePolicyModal');
    },
    'open-free-sample-test': (el) => {
      callWinFn('openFreeSampleTypingModal', el);
    },
    'close-free-sample-test': (el, ev, mode) => {
      if (mode === 'backdrop' && ev && ev.target !== el) return;
      callWinFn('closeFreeSampleTypingModal');
    },
    'switch-free-sample-lang': (_el, _ev, lang) => {
      callWinFn('switchFreeSampleLanguage', lang || 'english');
    },
    'restart-free-sample': () => {
      callWinFn('restartFreeSampleTyping');
    },
    'finish-free-sample': () => {
      callWinFn('finishFreeSampleTyping');
    },
    'sample-go-signup': () => {
      callWinFn('closeFreeSampleTypingModal');
      void import('../features/freeDictationPreview.ts').then((m) => m.closeDictationPreviewModal()).catch(() => {});
      callWinFn('switchAuthTab', 'signup');
      callWinFn('__rpSyncTrialSampleBanner');
      document.getElementById('view-auth')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => {
        document.getElementById('signup-name')?.focus();
      }, 120);
    },
    'open-free-dictation-preview': (el) => {
      callWinFn('closeFreeSampleTypingModal');
      void import('../features/freeDictationPreview.ts').then((m) => m.openDictationPreviewModal(el)).catch(() => {});
    },
    'close-free-dictation-preview': (el, ev, mode) => {
      if (mode === 'backdrop' && ev && ev.target !== el) return;
      void import('../features/freeDictationPreview.ts').then((m) => m.closeDictationPreviewModal()).catch(() => {});
    },
    'switch-dictation-preview-lang': (_el, _ev, lang) => {
      void import('../features/freeDictationPreview.ts').then((m) => m.switchDictationPreviewLang(lang || 'english')).catch(() => {});
    },
    'switch-dictation-preview-speed': (_el, _ev, speed) => {
      void import('../features/freeDictationPreview.ts').then((m) => m.switchDictationPreviewSpeed(speed || '80')).catch(() => {});
    },
    'toggle-dictation-preview-play': () => {
      void import('../features/freeDictationPreview.ts').then((m) => m.toggleDictationPreviewPlay()).catch(() => {});
    },
    'reset-dictation-preview': () => {
      void import('../features/freeDictationPreview.ts').then((m) => m.resetDictationPreview()).catch(() => {});
    },
    'toggle-dictation-preview-text': () => {
      void import('../features/freeDictationPreview.ts').then((m) => m.toggleDictationPreviewText()).catch(() => {});
    },

    // Safe declarative input sanitizers (zero eval)
    'input-lowercase': (el, _ev, hideBoxId) => {
      const inp = el as HTMLInputElement;
      if (typeof inp.value === 'string') inp.value = inp.value.toLowerCase();
      if (hideBoxId) {
        const box = document.getElementById(hideBoxId);
        if (box && !box.dataset.locked) box.style.display = 'none';
      }
    },
    'input-clear-error': (_el, _ev, hideBoxId) => {
      if (!hideBoxId) return;
      const box = document.getElementById(hideBoxId);
      if (box && !box.dataset.locked) box.style.display = 'none';
    },
    'input-password-strength': (el, _ev, hideBoxId, meterId) => {
      if (hideBoxId) {
        const box = document.getElementById(hideBoxId);
        if (box && !box.dataset.locked) box.style.display = 'none';
      }
      const inp = el as HTMLInputElement;
      if (meterId) callWinFn('updatePasswordStrengthIndicator', inp.value || '', meterId);
    },
    'check-capslock': (el, ev, explicitHintId) => {
      const keyEv = ev as KeyboardEvent;
      if (!keyEv || typeof keyEv.getModifierState !== 'function') return;
      const hintId = explicitHintId || `${el.id}-capslock-hint`;
      const hintEl = document.getElementById(hintId);
      if (hintEl) {
        hintEl.style.display = keyEv.getModifierState('CapsLock') ? 'block' : 'none';
      }
    },
    'input-digits-10': (el, _ev, hideBoxId) => {
      const inp = el as HTMLInputElement;
      const d = String(inp.value || '').replace(/[^0-9]/g, '');
      inp.value = d.length > 10 ? d.slice(-10) : d;
      if (hideBoxId) {
        const box = document.getElementById(hideBoxId);
        if (box && !box.dataset.locked) box.style.display = 'none';
      }
    },
    'input-digits-6': (el) => {
      const inp = el as HTMLInputElement;
      inp.value = String(inp.value || '').replace(/[^0-9]/g, '').slice(0, 6);
    },
  });
}

export function initDelegatedEventBridge(root: Document | HTMLElement = document): void {
  registerDefaultShellAndAuthActions();
  if (isBridgeInstalled && root === document) return;
  if (root === document) isBridgeInstalled = true;

  const bindEvent = (eventType: string, attrName: string, preventDefaultOnSubmit = false) => {
    root.addEventListener(eventType, (ev: Event) => {
      const rawTarget = ev.target as HTMLElement | null;
      if (!rawTarget || typeof rawTarget.closest !== 'function') return;
      const el = rawTarget.closest(`[${attrName}]`) as HTMLElement | null;
      if (!el) return;
      const action = el.getAttribute(attrName);
      if (!action) return;
      if (preventDefaultOnSubmit) ev.preventDefault();
      const arg1 = el.getAttribute('data-rp-arg') ?? undefined;
      const arg2 = el.getAttribute('data-rp-arg2') ?? undefined;
      dispatchDelegatedAction(action, el, ev, arg1, arg2);
    });
  };

  bindEvent('click', 'data-rp-click', false);
  bindEvent('change', 'data-rp-change', false);
  bindEvent('input', 'data-rp-input', false);
  bindEvent('keydown', 'data-rp-keydown', false);
  bindEvent('submit', 'data-rp-submit', true);

  root.addEventListener(
    'error',
    (ev: Event) => {
      const img = ev.target as HTMLImageElement | null;
      if (!img || img.tagName !== 'IMG') return;
      const fallback = img.getAttribute('data-rp-err-fallback');
      if (fallback && !img.dataset.rpFbApplied) {
        img.dataset.rpFbApplied = '1';
        img.src = fallback;
      }
    },
    true,
  );
}
