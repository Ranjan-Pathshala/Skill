/**
 * Pure Batch Normalization, Access Control, Evaluation Rule Matching & Maintenance Logic.
 */

export function normalizeBatchList(rawBatch: unknown): string[] {
  if (!rawBatch) return [];
  const items = Array.isArray(rawBatch)
    ? rawBatch
    : String(rawBatch)
        .split(/[,;|]+/)
        .map((s) => s.trim());

  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export interface MemberBatchAccessInput {
  userRole?: string;
  userBatches?: unknown;
  materialBatch?: unknown;
  memberAccessScope?: 'all' | 'batch_only' | 'restricted';
  allowedBatchNames?: unknown;
}

export function evaluateMemberBatchAccess(input: MemberBatchAccessInput): boolean {
  const role = String(input.userRole || '').toLowerCase();
  if (role === 'admin' || role === 'superadmin') return true;

  const targetBatches = normalizeBatchList(input.materialBatch);
  // Public / All-batch content
  if (
    targetBatches.length === 0 ||
    targetBatches.some((b) => ['all', 'public', 'everyone', 'global'].includes(b.toLowerCase()))
  ) {
    return true;
  }

  const scope = input.memberAccessScope ?? 'batch_only';
  if (scope === 'all') return true;

  const userBatchSet = new Set(
    [
      ...normalizeBatchList(input.userBatches),
      ...normalizeBatchList(input.allowedBatchNames),
    ].map((b) => b.toLowerCase()),
  );

  return targetBatches.some((tb) => userBatchSet.has(tb.toLowerCase()));
}

export interface MaintenanceConfig {
  enabled?: boolean;
  siteWide?: boolean;
  lockedTabs?: string[];
  startIso?: string;
  endIso?: string;
  message?: string;
}

export function evaluateMaintenanceWindow(
  config: MaintenanceConfig | null | undefined,
  tabId: string,
  userRole: string,
  nowMs: number = Date.now(),
): { blocked: boolean; reason: string } {
  if (!config || !config.enabled) return { blocked: false, reason: '' };
  const role = String(userRole || '').toLowerCase();
  if (role === 'admin' || role === 'superadmin') return { blocked: false, reason: '' };

  if (config.startIso) {
    const start = Date.parse(config.startIso);
    if (!Number.isNaN(start) && nowMs < start) return { blocked: false, reason: '' };
  }
  if (config.endIso) {
    const end = Date.parse(config.endIso);
    if (!Number.isNaN(end) && nowMs > end) return { blocked: false, reason: '' };
  }

  const msg = config.message || 'Scheduled maintenance is in progress. Please check back shortly.';
  if (config.siteWide) return { blocked: true, reason: msg };

  const locked = Array.isArray(config.lockedTabs)
    ? config.lockedTabs.map((t) => String(t).toLowerCase())
    : [];
  if (locked.includes(String(tabId || '').toLowerCase())) {
    return { blocked: true, reason: msg };
  }
  return { blocked: false, reason: '' };
}

export function parseBooleanFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value);
  if (typeof value === 'string') {
    const norm = value.trim().toLowerCase();
    if (!norm || norm === 'false' || norm === '0' || norm === 'no' || norm === 'off' || norm === 'null' || norm === 'undefined') {
      return false;
    }
    if (norm === 'true' || norm === '1' || norm === 'yes' || norm === 'on') {
      return true;
    }
  }
  return false;
}

export interface StudentTabPermissionUser {
  role?: unknown;
  Role?: unknown;
  studentTabPermissions?: unknown;
  StudentTabPermissions?: unknown;
  allowedTabs?: unknown;
  preferences?: {
    allowedPortalTabs?: unknown;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
}

export function resolveAllowedStudentPortalTabs(
  userObj: StudentTabPermissionUser | null | undefined,
  allTabs: readonly string[],
): string[] {
  const allList = Array.from(allTabs);
  if (!userObj) return allList;

  const roleStr = String(userObj.role ?? userObj.Role ?? 'user').toLowerCase().trim();
  if (roleStr === 'superadmin') return allList;

  const rawPerms =
    userObj.studentTabPermissions ??
    userObj.StudentTabPermissions ??
    userObj.preferences?.allowedPortalTabs ??
    userObj.allowedTabs ??
    '';

  if (rawPerms === null || rawPerms === undefined || rawPerms === '') {
    return allList;
  }

  const parsed = Array.isArray(rawPerms)
    ? rawPerms.map((s) => String(s ?? '').trim().toLowerCase()).filter(Boolean)
    : String(rawPerms)
        .split(/[,;|]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

  if (
    parsed.length === 0 ||
    parsed.includes('all') ||
    parsed.includes('*') ||
    parsed.includes('all_tabs')
  ) {
    return allList;
  }

  const allowed = new Set<string>(parsed);
  allowed.add('dashboard');
  allowed.add('profile');
  allowed.add('buy-plans');

  // Keep companion dedicated views accessible when their parent feature tab is allowed
  if (allowed.has('words')) allowed.add('weak-vault');
  if (allowed.has('cbttest')) allowed.add('cbt-revision');
  if (allowed.has('batch-leaderboard')) allowed.add('batchhub');
  if (allowed.has('test') || allowed.has('dashboard')) {
    allowed.add('attendance-matrix');
    allowed.add('planner-goals');
  }

  return Array.from(allowed);
}

export interface ScreenshotShortcutContext {
  key?: string;
  keyCode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  userRole?: string;
  activeView?: string;
  inProtectedModal?: boolean;
  isEditableTarget?: boolean;
}

const DRM_PROTECTED_VIEWS = new Set([
  'audio',
  'pdf',
  'words',
  'pitman',
  'typingtest',
  'cbttest',
  'videocourse',
  'learningtyping',
  'test',
  'livetests',
]);

export function shouldTriggerAntiScreenshotCurtain(ctx: ScreenshotShortcutContext): {
  block: boolean;
  triggerCurtain: boolean;
  reason: string;
} {
  const key = String(ctx.key || '').toLowerCase();
  const isPrintScreen = key === 'printscreen' || ctx.keyCode === 44;
  const isMacShot = Boolean(ctx.metaKey && ctx.shiftKey && ['3', '4', '5', 's'].includes(key));
  const isWinSnip = Boolean((ctx.metaKey || ctx.ctrlKey) && ctx.shiftKey && key === 's');
  const isPrintOrSave = Boolean((ctx.ctrlKey || ctx.metaKey) && !ctx.shiftKey && (key === 'p' || key === 's'));

  if (!isPrintScreen && !isMacShot && !isWinSnip && !isPrintOrSave) {
    return { block: false, triggerCurtain: false, reason: '' };
  }

  const role = String(ctx.userRole || '').toLowerCase().trim();
  const view = String(ctx.activeView || '').toLowerCase().trim();
  const isStaff = role === 'admin' || role === 'superadmin';

  // Never blind Admin / Superadmin staff working in Admin or management views
  if (isStaff || view === 'admin') {
    return {
      block: Boolean(ctx.inProtectedModal && isPrintOrSave),
      triggerCurtain: false,
      reason: '',
    };
  }

  const isProtectedSurface = Boolean(ctx.inProtectedModal) || DRM_PROTECTED_VIEWS.has(view);

  if (isPrintScreen || isMacShot || isWinSnip) {
    return {
      block: true,
      triggerCurtain: isProtectedSurface || isPrintScreen || isMacShot,
      reason: 'Screenshot shortcut blocked by DRM Shield',
    };
  }

  // Ctrl+S / Ctrl+P: suppress browser Save/Print dialogs, but only blur screen on protected non-input surfaces
  return {
    block: true,
    triggerCurtain: Boolean(isProtectedSurface && !ctx.isEditableTarget),
    reason: key === 'p' ? 'Printing protected content is blocked by DRM Shield' : 'Saving protected content is blocked by DRM Shield',
  };
}

export const ALL_ADMIN_UPLOAD_TYPES = [
  'pdf',
  'word',
  'audio',
  'pitman',
  'typingtest',
  'learningtyping',
  'videocourse',
  'cbttest',
  'video',
  'homework',
  'announcement',
] as const;

export interface ParsedAdminPermissionConfig {
  subtabs: 'ALL' | string[];
  uploadTypes: 'ALL' | string[];
  uploadBatches: 'ALL' | string[];
}

export function normalizeUploadMaterialTypeKey(rawType: unknown): string {
  const norm = String(rawType || '').toLowerCase().replace(/[-_\s]/g, '').trim();
  if (norm === 'words') return 'word';
  if (norm === 'videos') return 'video';
  if (norm === 'announcements') return 'announcement';
  return norm;
}

export function parseAdminPermissionConfig(rawPermsStr: unknown): ParsedAdminPermissionConfig {
  const raw = String(rawPermsStr ?? '').trim();
  if (!raw || raw.toUpperCase() === 'ALL' || raw === '*') {
    return { subtabs: 'ALL', uploadTypes: 'ALL', uploadBatches: 'ALL' };
  }

  const segments = raw.split(';').map((s) => s.trim()).filter(Boolean);
  let subtabsSegment = '';
  let typesSegment = '';
  let batchesSegment = '';

  for (const seg of segments) {
    const upper = seg.toUpperCase();
    if (upper.startsWith('TYPES=')) {
      typesSegment = seg.slice(6).trim();
    } else if (upper.startsWith('BATCHES=')) {
      batchesSegment = seg.slice(8).trim();
    } else if (!subtabsSegment) {
      subtabsSegment = seg;
    }
  }

  const parseListOrAll = (val: string, lowerNormalize = true): 'ALL' | string[] => {
    const trimmed = String(val || '').trim();
    if (!trimmed || trimmed.toUpperCase() === 'ALL' || trimmed === '*') return 'ALL';
    if (trimmed.toUpperCase() === 'NONE') return [];
    const items = trimmed
      .split(',')
      .map((s) => (lowerNormalize ? s.trim().toLowerCase() : s.trim()))
      .filter((s) => s && s.toLowerCase() !== 'analytics');
    if (items.some((s) => s.toUpperCase() === 'ALL' || s === '*')) return 'ALL';
    return items;
  };

  const subtabs = parseListOrAll(subtabsSegment || 'ALL', true);
  const uploadTypesRaw = parseListOrAll(typesSegment || 'ALL', true);
  const uploadTypes =
    uploadTypesRaw === 'ALL'
      ? 'ALL'
      : uploadTypesRaw.map((t) => normalizeUploadMaterialTypeKey(t)).filter(Boolean);
  const uploadBatches = parseListOrAll(batchesSegment || 'ALL', false);

  return { subtabs, uploadTypes, uploadBatches };
}

export function encodeAdminPermissionConfig(
  subtabs: 'ALL' | string[],
  uploadTypes: 'ALL' | string[] = 'ALL',
  uploadBatches: 'ALL' | string[] = 'ALL',
): string {
  const subPart =
    subtabs === 'ALL'
      ? 'ALL'
      : Array.isArray(subtabs) && subtabs.length > 0
        ? subtabs.map((s) => String(s).trim().toLowerCase()).filter(Boolean).join(',')
        : 'NONE';

  const typePart =
    uploadTypes === 'ALL'
      ? ''
      : Array.isArray(uploadTypes) && uploadTypes.length > 0
        ? `TYPES=${uploadTypes.map((t) => normalizeUploadMaterialTypeKey(t)).filter(Boolean).join(',')}`
        : 'TYPES=NONE';

  const batchPart =
    uploadBatches === 'ALL'
      ? ''
      : Array.isArray(uploadBatches) && uploadBatches.length > 0
        ? `BATCHES=${uploadBatches.map((b) => String(b).trim()).filter(Boolean).join(',')}`
        : 'BATCHES=NONE';

  return [subPart, typePart, batchPart].filter(Boolean).join(';');
}

export function canAdminUploadMaterialScope(
  rawPermsStr: unknown,
  materialType: unknown,
  targetBatches: unknown,
  role: unknown = 'admin',
): { allowed: boolean; reason: string } {
  const roleLower = String(role || '').toLowerCase().trim();
  if (roleLower === 'superadmin') return { allowed: true, reason: '' };
  if (roleLower !== 'admin') {
    return { allowed: false, reason: 'Only Admin or Superadmin accounts can upload materials.' };
  }

  const parsed = parseAdminPermissionConfig(rawPermsStr);
  const normType = normalizeUploadMaterialTypeKey(materialType);

  if (parsed.uploadTypes !== 'ALL') {
    if (parsed.uploadTypes.length === 0 || !parsed.uploadTypes.includes(normType)) {
      return {
        allowed: false,
        reason: `You do not have Superadmin permission to upload "${normType.toUpperCase()}" materials.`,
      };
    }
  }

  if (parsed.uploadBatches !== 'ALL') {
    const allowedBatchSet = new Set(parsed.uploadBatches.map((b) => b.toLowerCase()));
    const requestedBatches = normalizeBatchList(targetBatches);
    const wantsAllBatches =
      requestedBatches.length === 0 ||
      requestedBatches.some((b) => ['all', 'all_batches', 'everyone', 'public'].includes(b.toLowerCase()));

    if (allowedBatchSet.size === 0) {
      return {
        allowed: false,
        reason: 'You do not have Superadmin permission to upload into any batch.',
      };
    }
    if (wantsAllBatches) {
      return {
        allowed: false,
        reason: `Superadmin restricted your uploads to specific batch(es): ${parsed.uploadBatches.join(', ')}. Please select only permitted batch(es).`,
      };
    }
    const unauthorized = requestedBatches.filter((b) => !allowedBatchSet.has(b.toLowerCase()));
    if (unauthorized.length > 0) {
      return {
        allowed: false,
        reason: `You are not permitted to upload into batch(es): ${unauthorized.join(', ')}.`,
      };
    }
  }

  return { allowed: true, reason: '' };
}

export function matchesMultiBatchTarget(userBatches: unknown, rawTargetBatch: unknown): boolean {
  const targetList = normalizeBatchList(rawTargetBatch);
  if (
    targetList.length === 0 ||
    targetList.some((b) => ['all', 'all_batches', 'public', 'everyone', 'global', '-', 'none'].includes(b.toLowerCase()))
  ) {
    return true;
  }
  const userList = normalizeBatchList(userBatches);
  if (userList.some((b) => ['all', 'all_batches'].includes(b.toLowerCase()))) {
    return true;
  }
  const userSet = new Set(userList.map((b) => b.toLowerCase()));
  return targetList.some((tb) => userSet.has(tb.toLowerCase()));
}


