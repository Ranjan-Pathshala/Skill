/**
 * RP Skill Portal — Global Unsaved-Edit Confirmation Guard
 *
 * Tracks user-initiated edits across all editable views, admin subtabs, inner
 * subtabs, profile panes, and edit modals. Whenever anyone modifies an editable
 * field and attempts to navigate away (tab switch, admin subtab switch, inner
 * subtab switch, profile pane switch, logout, modal close, cancel edit, or
 * browser Back / tab close) without saving, displays a styled in-app
 * confirmation modal before discarding.
 */

import { portalHooks } from './hooks.ts';

export interface DirtyScopeInfo {
  id: string;
  label: string;
  container: HTMLElement;
}

const IGNORED_WRAPPER_SELECTOR = [
  '#view-auth',
  '#active-test-modal',
  '#cbt-active-interface',
  '#learningtyping-active-workspace',
  '#typingtest-active-workspace',
  '#reader-modal',
  '#audio-player-modal',
  '#reference-video-modal',
  '#embedded-image-modal',
  '#transcribe-exam-selector-modal',
  '#learning-ephemeral-rule-modal',
  '#voice-readback-selfcheck-modal',
  '#weak-outlines-vault-modal',
  '#cbt-saved-mcqs-notebook-modal',
  '#rp-unsaved-confirm-overlay',
  '#rp-delete-confirm-overlay',
  '.rp-expand-search-wrap',
  '.rp-expand-search-box',
  '.admin-subtab-bar',
  '.profile-subtabs-bar',
  '#cbt-palette-grid',
  '[data-ignore-dirty="true"]',
  '[data-rp-ignore-dirty="1"]',
].join(', ');

const IGNORED_ID_CLASS_RE =
  /(?:^|[-_])(search|filter|sort|limit|page|per[-_]?page|zoom|font[-_]?size|speed|wpm|volume|playback|seek|rate|pitch|voice|speaker|countdown|split|heatmap|toggle[-_]?time|select[-_]?all|bulk[-_]?chk|preview[-_]?mode)(?:$|[-_])/i;

const STUDENT_NON_FORM_STUDY_VIEWS = new Set([
  'view-dashboard',
  'view-livetests',
  'view-videocourse',
  'view-pdf',
  'view-audio',
  'view-pitman',
  'view-learningtyping',
  'view-typingtest',
  'view-cbttest',
  'view-test',
  'view-batch-leaderboard',
  'view-attendance-matrix',
  'view-cbt-revision',
]);

const STUDENT_EDITABLE_ID_PREFIXES = [
  'words-tab-outline-request',
  'weak-vault-custom-',
  'fb-',
  'prof-',
  'daily-goal-',
  'planner-',
  'batch-discussion-',
  'batchhub-',
  'parent-',
  'upi-',
  'buy-plans-upi-',
  'profile-upi-',
];

const _baselineValues = new WeakMap<HTMLElement, string>();
const _dirtyElements = new Set<HTMLElement>();
const _manualDirtyScopes = new Map<string, { label: string; container: HTMLElement }>();
let _promptOpen = false;
let _guardInitialized = false;

function readElementSnapshot(el: HTMLElement): string {
  if (el instanceof HTMLInputElement) {
    const t = String(el.type || '').toLowerCase();
    if (t === 'checkbox' || t === 'radio') return el.checked ? '1' : '0';
    return String(el.value ?? '');
  }
  if (el instanceof HTMLTextAreaElement) return String(el.value ?? '');
  if (el instanceof HTMLSelectElement) {
    if (el.multiple) {
      return Array.from(el.selectedOptions)
        .map((o) => o.value)
        .join('|');
    }
    return String(el.value ?? '');
  }
  if (el.isContentEditable) return String(el.innerText ?? '');
  return String((el as HTMLInputElement).value ?? '');
}

function restoreElementSnapshot(el: HTMLElement, snap: string): void {
  try {
    if (el instanceof HTMLInputElement) {
      const t = String(el.type || '').toLowerCase();
      if (t === 'checkbox' || t === 'radio') {
        el.checked = snap === '1';
      } else if (t !== 'file') {
        el.value = snap;
      }
      return;
    }
    if (el instanceof HTMLTextAreaElement) {
      el.value = snap;
      return;
    }
    if (el instanceof HTMLSelectElement) {
      if (el.multiple) {
        const vals = new Set(snap.split('|'));
        Array.from(el.options).forEach((o) => {
          o.selected = vals.has(o.value);
        });
      } else {
        el.value = snap;
      }
      return;
    }
    if (el.isContentEditable) {
      el.innerText = snap;
    }
  } catch (_e) {
    // Ignore read-only file inputs or detached DOM nodes
  }
}

export function isElementVisible(el: HTMLElement | null): boolean {
  if (!el || !el.isConnected) return false;
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body) {
    if (cur.classList.contains('hidden')) return false;
    const inlineDisplay = cur.style?.display;
    if (inlineDisplay === 'none') return false;
    cur = cur.parentElement;
  }
  try {
    if (el.getClientRects().length > 0) return true;
    const cs = window.getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  } catch (_e) {
    return false;
  }
}

function isEditableElement(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    if (target.disabled || (target as HTMLInputElement).readOnly) return false;
    const t = target instanceof HTMLInputElement ? String(target.type || '').toLowerCase() : '';
    if (t === 'hidden' || t === 'button' || t === 'submit' || t === 'reset' || t === 'search') {
      return false;
    }
    return true;
  }
  if (target.isContentEditable) return true;
  return false;
}

function shouldIgnoreDirtyTarget(el: HTMLElement): boolean {
  if (el.closest(IGNORED_WRAPPER_SELECTOR)) return true;
  if (el.closest('#view-auth, #auth-screen, #login-form, #signup-form, #forget-password-form, #mfa-otp-modal, #auth-card')) return true;

  const idStr = String(el.id || '');
  const nameStr = String((el as HTMLInputElement).name || '');
  const clsStr = String(el.className || '');

  if (IGNORED_ID_CLASS_RE.test(idStr) || IGNORED_ID_CLASS_RE.test(nameStr)) {
    return true;
  }
  if (clsStr.includes('adm-select-all') || clsStr.includes('row-select-chk')) {
    return true;
  }
  // Ignore inline user-table quick-action dropdowns in Admin Users table that persist immediately onchange
  if (el instanceof HTMLSelectElement && el.closest('#admin-users-tbody')) {
    return true;
  }
  // Ignore material upload-type selector switching empty upload fields unless admin already modified inputs
  const uploadCard = el.closest('#admin-content-upload-card') as HTMLElement | null;
  if (idStr === 'adm-upload-type' && !uploadCard?.dataset?.rpEditingId) {
    const titleIn = document.getElementById('adm-upload-title') as HTMLInputElement | null;
    const urlIn = document.getElementById('adm-upload-url') as HTMLInputElement | null;
    if ((!titleIn || !titleIn.value.trim()) && (!urlIn || !urlIn.value.trim())) {
      return true;
    }
  }

  // Inside non-form student study views (Audio, Pitman, CBT catalog, etc.), only guard explicit request/note fields
  const appView = el.closest('.app-view') as HTMLElement | null;
  if (appView && STUDENT_NON_FORM_STUDY_VIEWS.has(appView.id)) {
    const isExplicitEditable =
      STUDENT_EDITABLE_ID_PREFIXES.some((p) => idStr.startsWith(p)) ||
      Boolean(el.closest('#words-tab-outline-request-box, .rp-editable-form'));
    if (!isExplicitEditable) return true;
  }

  if (appView && appView.id === 'view-words') {
    const isOutlineReq =
      idStr.startsWith('words-tab-outline-request') ||
      Boolean(el.closest('#words-tab-outline-request-box, .rp-editable-form'));
    if (!isOutlineReq) return true;
  }

  if (appView && appView.id === 'view-weak-vault') {
    const isAddForm =
      idStr.startsWith('weak-vault-custom') || Boolean(el.closest('.rp-editable-form'));
    if (!isAddForm) return true;
  }

  return false;
}

const SCOPE_DEFS: Array<{ selector: string; id: string; label: string }> = [
  { selector: '#admin-edit-user-modal', id: 'modal:admin-edit-user', label: 'Edit User & Parent Details' },
  { selector: '#admin-user-batch-manager-modal', id: 'modal:admin-user-batch-manager', label: 'Batch & Monitor Assignment' },
  { selector: '#admin-member-access-modal', id: 'modal:admin-member-access', label: 'Member Access Scope' },
  { selector: '#superadmin-permissions-modal', id: 'modal:superadmin-permissions', label: 'Admin Permissions Settings' },
  { selector: '#parent-weekly-summary-modal', id: 'modal:parent-weekly-summary', label: 'Parent Weekly Summary Settings' },
  { selector: '#existing-user-verify-modal', id: 'modal:existing-user-verify', label: 'Contact Verification Details' },

  { selector: '#admin-content-upload-card', id: 'admin:content:upload', label: 'Admin → Upload / Edit Material' },
  { selector: '#admin-sub-content', id: 'admin:content', label: 'Admin → Content Management' },
  { selector: '#admin-users-create-batches-card', id: 'admin:users:batches-create', label: 'Admin → Create / Manage Batches' },
  { selector: '#admin-users-assign-monitors-card', id: 'admin:users:batches-assign', label: 'Admin → Assign Batch & Monitors' },
  { selector: '#admin-validity-and-parent-report-card', id: 'admin:users:validity', label: 'Admin → Validity & Parent Reports' },
  { selector: '#admin-sub-users', id: 'admin:users', label: 'Admin → Users & Batches' },
  { selector: '#admin-eval-builder-card', id: 'admin:evaluation:builder', label: 'Admin → Evaluation Rule Builder' },
  { selector: '#admin-sub-evaluation', id: 'admin:evaluation', label: 'Admin → Evaluation Rules' },
  { selector: '#admin-banner-dashpromo-card', id: 'admin:banner:dashpromo', label: 'Admin → Dashboard Promo Banner' },
  { selector: '#admin-banner-top-card', id: 'admin:banner:topbanner', label: 'Admin → Top Website Banner' },
  { selector: '#admin-banner-maintenance-card', id: 'admin:banner:maintenance', label: 'Admin → Maintenance Mode Settings' },
  { selector: '#admin-sub-banner', id: 'admin:banner', label: 'Admin → Banners & Maintenance' },
  { selector: '#adm-fee-member-plans-block', id: 'admin:fees:plans', label: 'Admin → Member Fee Plans' },
  { selector: '#adm-fee-batch-plans-block', id: 'admin:fees:plans', label: 'Admin → Batch Fee Plans' },
  { selector: '#adm-upi-config-mount', id: 'admin:fees:upi', label: 'Admin → UPI & QR Settings' },
  { selector: '#adm-fee-coupons-block', id: 'admin:fees:upi', label: 'Admin → Promo Coupons' },
  { selector: '#admin-sub-fees', id: 'admin:fees', label: 'Admin → Fee Management' },
  { selector: '#admin-sub-livetests', id: 'admin:livetests', label: 'Admin → Live Test Scheduler' },
  { selector: '#admin-sub-subtabs', id: 'admin:subtabs', label: 'Admin → Subtab Categories' },
  { selector: '#admin-sub-batch-discussion', id: 'admin:batch-discussion', label: 'Admin → Batch Discussion' },
  { selector: '#admin-sub-feedback-admin', id: 'admin:feedback-admin', label: 'Admin → Feedback Reply' },
  { selector: '#admin-sub-outline-replies', id: 'admin:outline-replies', label: 'Admin → Word Outline Replies' },
  { selector: '#admin-enterprise-branches-panel', id: 'admin:enterprise:branches', label: 'Admin → Franchise Branches' },
  { selector: '#admin-enterprise-fee-panel', id: 'admin:enterprise:branches', label: 'Admin → Fee Ledger Entry' },
  { selector: '#admin-enterprise-onboarding-panel', id: 'admin:enterprise:onboarding', label: 'Admin → Bulk Onboarding' },
  { selector: '#admin-enterprise-webhook-panel', id: 'admin:enterprise:community', label: 'Admin → Community Channels' },
  { selector: '#admin-enterprise-archival-panel', id: 'admin:enterprise:maintenance', label: 'Admin → Archival & Reminders' },
  { selector: '#admin-sub-enterprise-ops', id: 'admin:enterprise-ops', label: 'Admin → Institute Suite' },

  { selector: '#profile-subtab-details', id: 'profile:details', label: 'My Profile & Parent Details' },
  { selector: '#profile-subtab-buy-plans', id: 'profile:buy-plans', label: 'Batch Checkout Form' },
  { selector: '#words-subpanel-dict-controls', id: 'words:dictionary', label: 'Ask Admin for Word Outline' },
  { selector: '#view-feedback', id: 'view:feedback', label: 'Student Helpdesk Form' },
  { selector: '#view-planner-goals', id: 'view:planner-goals', label: '7-Day Planner & Daily Goal' },
  { selector: '#view-weak-vault', id: 'view:weak-vault', label: 'Weak Outlines Vault' },
  { selector: '#view-batchhub', id: 'view:batchhub', label: 'Batch Monitor & Discussion' },
  { selector: '#view-profile', id: 'view:profile', label: 'My Profile' },
  { selector: '#view-admin', id: 'view:admin', label: 'Admin Control Center' },
];

export function resolveDirtyScope(el: HTMLElement | null): DirtyScopeInfo | null {
  if (!el) return null;
  for (const def of SCOPE_DEFS) {
    const match = el.closest(def.selector) as HTMLElement | null;
    if (match) {
      return { id: def.id, label: def.label, container: match };
    }
  }
  const view = el.closest('.app-view') as HTMLElement | null;
  if (view && view.id) {
    return {
      id: `view:${view.id.replace(/^view-/, '')}`,
      label: view.id.replace(/^view-/, '').toUpperCase(),
      container: view,
    };
  }
  return null;
}

function pruneStaleDirty(): void {
  for (const el of Array.from(_dirtyElements)) {
    if (!el.isConnected) {
      _dirtyElements.delete(el);
    }
  }
  for (const [id, info] of Array.from(_manualDirtyScopes.entries())) {
    if (!info.container || !info.container.isConnected) {
      _manualDirtyScopes.delete(id);
    }
  }
}

export function getDirtyScopesInside(
  containerOrSelector?: HTMLElement | string | null,
  onlyVisible = true,
): DirtyScopeInfo[] {
  pruneStaleDirty();
  const rootEl =
    typeof containerOrSelector === 'string'
      ? (document.querySelector(containerOrSelector) as HTMLElement | null)
      : containerOrSelector || document.body;

  const map = new Map<string, DirtyScopeInfo>();

  for (const el of _dirtyElements) {
    if (rootEl && rootEl !== document.body && !rootEl.contains(el)) continue;
    if (onlyVisible && !isElementVisible(el)) continue;
    const scope = resolveDirtyScope(el);
    if (scope && !map.has(scope.id)) {
      map.set(scope.id, scope);
    }
  }

  for (const [id, info] of _manualDirtyScopes.entries()) {
    if (rootEl && rootEl !== document.body && !rootEl.contains(info.container)) continue;
    if (onlyVisible && !isElementVisible(info.container)) continue;
    if (!map.has(id)) {
      map.set(id, { id, label: info.label, container: info.container });
    }
  }

  return Array.from(map.values());
}

export function markScopeClean(
  containerOrSelector?: HTMLElement | string | null,
  restoreValues = false,
): void {
  const rootEl =
    typeof containerOrSelector === 'string'
      ? (document.querySelector(containerOrSelector) as HTMLElement | null)
      : containerOrSelector || document.body;

  if (!rootEl || rootEl === document.body) {
    for (const el of Array.from(_dirtyElements)) {
      if (restoreValues && _baselineValues.has(el)) {
        restoreElementSnapshot(el, _baselineValues.get(el) || '');
      }
      _baselineValues.delete(el);
    }
    _dirtyElements.clear();
    _manualDirtyScopes.clear();
    return;
  }

  for (const el of Array.from(_dirtyElements)) {
    if (rootEl.contains(el)) {
      if (restoreValues && _baselineValues.has(el)) {
        restoreElementSnapshot(el, _baselineValues.get(el) || '');
      }
      _baselineValues.delete(el);
      _dirtyElements.delete(el);
    }
  }
  for (const [id, info] of Array.from(_manualDirtyScopes.entries())) {
    if (rootEl === info.container || rootEl.contains(info.container)) {
      _manualDirtyScopes.delete(id);
    }
  }
}

export function markPortalScopeDirty(
  containerOrSelector: HTMLElement | string | null,
  customLabel?: string,
): void {
  const el =
    typeof containerOrSelector === 'string'
      ? (document.querySelector(containerOrSelector) as HTMLElement | null)
      : containerOrSelector;
  if (!el) return;
  const scope = resolveDirtyScope(el);
  if (!scope) return;
  _manualDirtyScopes.set(scope.id, {
    label: customLabel || scope.label,
    container: scope.container,
  });
}

function showUnsavedLeavePromptModal(areaLabels: string[]): Promise<boolean> {
  if (_promptOpen) return Promise.resolve(false);
  _promptOpen = true;

  let overlay = document.getElementById('rp-unsaved-confirm-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'rp-unsaved-confirm-overlay';
    overlay.style.cssText =
      'position:fixed; inset:0; z-index:2147483645; background:rgba(15,23,42,0.68); backdrop-filter:blur(4px); display:none; align-items:center; justify-content:center; padding:16px;';
    overlay.innerHTML = `
      <div id="rp-unsaved-confirm-card" class="card" role="alertdialog" aria-modal="true" style="max-width:440px; width:100%; border-radius:16px; border:1px solid rgba(245,158,11,0.45); border-top:4px solid #f59e0b; padding:22px 24px; box-shadow:0 24px 54px rgba(15,23,42,0.4);">
        <div style="display:flex; align-items:center; gap:12px; margin-bottom:10px;">
          <span style="width:42px; height:42px; border-radius:12px; background:rgba(245,158,11,0.14); color:#d97706; display:inline-flex; align-items:center; justify-content:center; font-size:19px; flex-shrink:0;">
            <i class="fa-solid fa-pen-to-square"></i>
          </span>
          <div>
            <h4 style="margin:0; font-size:16px; font-weight:800; color:var(--secondary);">Unsaved Changes Detected</h4>
            <div style="font-size:11.5px; color:#d97706; font-weight:700;">Please Save Or Confirm Before Leaving</div>
          </div>
        </div>
        <p id="rp-unsaved-confirm-msg" style="margin:0 0 18px 0; font-size:13.5px; line-height:1.55; color:var(--text-muted);"></p>
        <div style="display:flex; justify-content:flex-end; gap:10px; flex-wrap:wrap;">
          <button type="button" id="rp-unsaved-confirm-stay" class="btn btn-primary btn-sm" style="padding:8px 16px; font-weight:700;">Stay &amp; Keep Editing</button>
          <button type="button" id="rp-unsaved-confirm-discard" class="btn btn-danger btn-sm" style="padding:8px 18px; font-weight:800; background:#dc2626; color:#fff; border:none;">
            <i class="fa-solid fa-arrow-right-from-bracket"></i> Discard &amp; Leave
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
  }

  const msgEl = document.getElementById('rp-unsaved-confirm-msg');
  const stayBtn = document.getElementById('rp-unsaved-confirm-stay') as HTMLButtonElement | null;
  const discardBtn = document.getElementById('rp-unsaved-confirm-discard') as HTMLButtonElement | null;

  const cleanArea =
    areaLabels.length > 0 ? areaLabels.slice(0, 2).join(', ') : 'Current Form / Workspace';
  if (msgEl) {
    msgEl.textContent = `You have unsaved edits in ${cleanArea}. If you switch or go back now without saving, your changes will be discarded.`;
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (discardAndLeave: boolean) => {
      if (settled) return;
      settled = true;
      _promptOpen = false;
      overlay!.style.display = 'none';
      document.removeEventListener('keydown', onEsc, true);
      overlay!.onclick = null;
      if (stayBtn) stayBtn.onclick = null;
      if (discardBtn) discardBtn.onclick = null;
      resolve(discardAndLeave);
    };
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        finish(false);
      }
    };
    document.addEventListener('keydown', onEsc, true);
    overlay!.onclick = (ev) => {
      if (ev.target === overlay) finish(false);
    };
    if (stayBtn) stayBtn.onclick = () => finish(false);
    if (discardBtn) discardBtn.onclick = () => finish(true);
    overlay!.style.display = 'flex';
    if (stayBtn) setTimeout(() => stayBtn.focus(), 20);
  });
}

/**
 * Checks if any visible field in `containerOrSelector` is unsaved (or passes a
 * custom `filterScopeFn` to exclude scopes that stay open across the switch).
 * If clean, executes `onProceed()` synchronously.
 * If dirty, opens the confirmation dialog and calls `onProceed()` only after
 * the user confirms discarding changes.
 */
export function confirmDiscardUnsavedChanges(
  containerOrSelector: HTMLElement | string | null,
  onProceed: () => void,
  options?: {
    onlyVisible?: boolean;
    restoreValuesOnDiscard?: boolean;
    keepScopeIds?: string[];
  },
): boolean {
  const onlyVisible = options?.onlyVisible !== false;
  const keepIds = new Set(options?.keepScopeIds || []);
  const scopes = getDirtyScopesInside(containerOrSelector, onlyVisible).filter(
    (s) => !keepIds.has(s.id),
  );

  if (scopes.length === 0) {
    onProceed();
    return true;
  }

  const restoreOnDiscard = options?.restoreValuesOnDiscard !== false;
  showUnsavedLeavePromptModal(scopes.map((s) => s.label)).then((confirmed) => {
    if (!confirmed) return;
    scopes.forEach((s) => markScopeClean(s.container, restoreOnDiscard));
    if (!containerOrSelector) {
      markScopeClean(null, restoreOnDiscard);
    }
    onProceed();
  });
  return false;
}

const API_ACTION_CLEAN_SELECTORS: Record<string, string[]> = {
  updateProfile: ['#profile-subtab-details', '#existing-user-verify-modal'],
  updateOwnContactBeforeVerify: ['#existing-user-verify-modal'],
  verifyOwnUpdatedContactOtp: ['#existing-user-verify-modal'],
  updateParentDetails: ['#profile-subtab-details', '#parent-weekly-summary-modal'],
  saveDailyGoalProgress: ['#view-planner-goals'],
  submitFeedback: ['#view-feedback'],
  requestWordOutline: ['#words-subpanel-dict-controls'],
  uploadMaterial: ['#admin-content-upload-card'],
  updateMaterial: ['#admin-content-upload-card'],
  saveSubtab: ['#admin-sub-subtabs'],
  saveEvaluationRules: ['#admin-eval-builder-card'],
  saveLiveTestSchedule: ['#admin-sub-livetests'],
  saveBanner: ['#admin-sub-banner'],
  saveDashboardBanner: ['#admin-banner-dashpromo-card'],
  saveMaintenanceConfig: ['#admin-banner-maintenance-card'],
  saveFeeConfig: ['#admin-sub-fees'],
  submitStudentUpiPayment: ['#profile-subtab-buy-plans'],
  verifyFeePayment: ['#admin-sub-fees', '#admin-member-access-modal'],
  updateMemberAccessScope: ['#admin-member-access-modal'],
  adminUpdateUserDetails: ['#admin-edit-user-modal'],
  updateUserPermissions: ['#superadmin-permissions-modal'],
  createBatch: ['#admin-users-create-batches-card'],
  saveUserMultipleBatches: ['#admin-user-batch-manager-modal', '#admin-users-assign-monitors-card'],
  saveBatchMonitor: ['#admin-user-batch-manager-modal', '#admin-users-assign-monitors-card'],
  saveUserValidity: ['#admin-validity-and-parent-report-card'],
  postBatchGroupMessage: ['#view-batchhub', '#admin-sub-batch-discussion'],
  replyFeedback: ['#admin-sub-feedback-admin'],
  submitAdminOutlineReply: ['#admin-sub-outline-replies'],
  saveFranchiseBranches: ['#admin-enterprise-branches-panel'],
  saveFeeInstallmentRecord: ['#admin-enterprise-fee-panel'],
  saveWhatsAppGatewayConfig: ['#admin-enterprise-webhook-panel'],
  saveAdminTelegramChannelConfig: ['#admin-enterprise-webhook-panel'],
  saveAdminBatchTelegramChannel: ['#admin-enterprise-webhook-panel'],
  savePortalAutomationConfig: ['#admin-enterprise-archival-panel'],
};

export function initGlobalUnsavedGuard(): void {
  if (_guardInitialized || typeof document === 'undefined') return;
  _guardInitialized = true;

  const captureBaseline = (rawTarget: EventTarget | null) => {
    let target = rawTarget;
    if (target instanceof HTMLLabelElement && target.control) {
      target = target.control;
    } else if (target instanceof Element) {
      const parentLabel = target.closest('label');
      if (parentLabel && parentLabel.control) {
        target = parentLabel.control;
      }
    }
    if (!isEditableElement(target) || shouldIgnoreDirtyTarget(target)) return;
    if (!_baselineValues.has(target)) {
      _baselineValues.set(target, readElementSnapshot(target));
    }
  };

  document.addEventListener('pointerdown', (ev) => captureBaseline(ev.target), true);
  document.addEventListener('focusin', (ev) => captureBaseline(ev.target), true);

  const handleFieldMutation = (ev: Event) => {
    if (!ev.isTrusted) return;
    const target = ev.target;
    if (!isEditableElement(target) || shouldIgnoreDirtyTarget(target)) return;
    if (!_baselineValues.has(target)) {
      // Radio groups start from the checked state prior to click/change or fallback ''
      if (target instanceof HTMLInputElement && target.type === 'radio') {
        _baselineValues.set(target, target.defaultChecked ? '1' : '0');
      } else if (target instanceof HTMLInputElement && target.type === 'checkbox') {
        _baselineValues.set(target, target.defaultChecked ? '1' : '0');
      } else {
        _baselineValues.set(target, '');
      }
    }
    const baseVal = _baselineValues.get(target) ?? '';
    const curVal = readElementSnapshot(target);
    if (curVal !== baseVal) {
      _dirtyElements.add(target);
    } else {
      _dirtyElements.delete(target);
    }
  };

  document.addEventListener('input', handleFieldMutation, true);
  document.addEventListener('change', handleFieldMutation, true);

  document.addEventListener(
    'reset',
    (ev) => {
      const form = ev.target;
      if (form instanceof HTMLElement) {
        setTimeout(() => markScopeClean(form, false), 0);
      }
    },
    true,
  );

  document.addEventListener(
    'submit',
    (ev) => {
      const form = ev.target;
      if (form instanceof HTMLElement) {
        markScopeClean(form, false);
      }
    },
    true,
  );

  portalHooks.on('afterApiSuccess', (action) => {
    const act = String(action || '');
    const selectors = API_ACTION_CLEAN_SELECTORS[act];
    if (selectors && selectors.length > 0) {
      selectors.forEach((sel) => markScopeClean(sel, false));
    }
  });

  window.addEventListener('beforeunload', (ev) => {
    const winRef = window as unknown as Record<string, unknown>;
    // Persist any in-progress exam draft immediately before navigation/refresh
    if (typeof winRef.captureActiveExamAutosave === 'function') {
      try {
        (winRef.captureActiveExamAutosave as (syncCloud?: boolean) => void)(false);
      } catch {
        // ignore storage errors on unload
      }
    }
    // Never warn on Login / Auth screens when user is not signed in
    const authView = document.getElementById('view-auth');
    if (authView && (authView.classList.contains('active') || window.getComputedStyle(authView).display !== 'none')) {
      return;
    }
    const isExamActive =
      typeof winRef.isAnyActiveExamRunning === 'function'
        ? Boolean((winRef.isAnyActiveExamRunning as () => boolean)())
        : false;
    const dirty = isExamActive ? [] : getDirtyScopesInside(document.body, true);
    if (isExamActive || dirty.length > 0) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  });

  const win = window as unknown as Record<string, unknown>;
  win.confirmDiscardUnsavedChanges = confirmDiscardUnsavedChanges;
  win.markPortalScopeClean = markScopeClean;
  win.markPortalScopeDirty = markPortalScopeDirty;
  win.getDirtyScopesInside = getDirtyScopesInside;
}
