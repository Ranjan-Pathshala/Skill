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
  if (role === 'superadmin') return true;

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

/**
 * Merges incoming Special Course modules into a user's existing allowedPortalTabs string.
 * Supports multi-course enrollment: if a student/member already holds Course A and buys Course B,
 * both sets of Special Courses are unioned together without losing existing permissions.
 */
export function mergeSpecialCoursePermissions(
  existingTabsRaw: unknown,
  incomingCourseKeys: readonly string[] | null | undefined,
  hadExistingPaidBatch: boolean = false,
): string {
  const rawIncomingArr = Array.isArray(incomingCourseKeys) ? incomingCourseKeys : [];
  const hasExplicitNone = rawIncomingArr.some((k) => String(k || '').trim().toLowerCase() === 'none');
  const hasExplicitAll = rawIncomingArr.some((k) => {
    const low = String(k || '').trim().toLowerCase();
    return low === 'all' || low === '*';
  });

  const cleanIncoming = Array.from(
    new Set(
      rawIncomingArr
        .map((k) => mapMaterialTypeToCourseModule(k))
        .filter((k) => SPECIAL_COURSE_MODULE_KEYS.includes(k)),
    ),
  );

  if (hasExplicitNone && cleanIncoming.length === 0) {
    const rawExistingStr = String(existingTabsRaw ?? '').trim();
    const isExistingAllLegacy =
      !rawExistingStr ||
      rawExistingStr === '-' ||
      rawExistingStr.toUpperCase() === 'ALL' ||
      rawExistingStr === '*' ||
      rawExistingStr.toUpperCase() === 'ALL_TABS';
    if (isExistingAllLegacy) {
      return hadExistingPaidBatch ? 'ALL' : [...PORTAL_NON_COURSE_HELPER_TABS].join(',');
    }
    return rawExistingStr;
  }

  if (hasExplicitAll || cleanIncoming.length === 0 || cleanIncoming.length >= SPECIAL_COURSE_MODULE_KEYS.length) {
    return 'ALL';
  }

  const rawStr = String(existingTabsRaw ?? '').trim();
  const isExistingAll =
    !rawStr ||
    rawStr === '-' ||
    rawStr.toUpperCase() === 'ALL' ||
    rawStr === '*' ||
    rawStr.toUpperCase() === 'ALL_TABS';

  if (isExistingAll) {
    return hadExistingPaidBatch ? 'ALL' : buildStudentTabsWithSpecialCourses(cleanIncoming, '');
  }

  const existingParsed = rawStr
    .split(/[,;|]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && s !== 'all' && s !== '*' && s !== '-' && s !== 'all_tabs');

  const existingCourses = existingParsed.filter((t) => SPECIAL_COURSE_MODULE_KEYS.includes(t));
  const mergedCourses = Array.from(new Set([...existingCourses, ...cleanIncoming]));

  if (mergedCourses.length >= SPECIAL_COURSE_MODULE_KEYS.length) {
    return 'ALL';
  }

  return buildStudentTabsWithSpecialCourses(mergedCourses, rawStr);
}

export interface BatchAdmissionMetaEntry {
  status?: unknown;
  enrollmentStatus?: unknown;
  Status?: unknown;
  admissionCloseDate?: unknown;
  AdmissionCloseDate?: unknown;
  enrollmentCloseDate?: unknown;
}

export interface BatchAdmissionState {
  isClosed: boolean;
  reason: 'manual' | 'date' | 'open';
  status: 'Open' | 'Closed';
  admissionCloseDate: string;
}

function getTodayIsoLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function normalizeDateYmdLocal(raw: unknown): string {
  if (!raw) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}-${String(raw.getDate()).padStart(2, '0')}`;
  }
  const s = String(raw ?? '').trim();
  if (!s || s === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(s)) {
    return s.slice(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

export function normalizeAdmissionCloseDateYmd(raw: unknown): string {
  return normalizeDateYmdLocal(raw);
}

/**
 * Resolves batch admission closure state combining manual Open/Closed status and optional admissionCloseDate.
 */
export function getBatchAdmissionStateFromMeta(
  batchName: unknown,
  batchMetaMap: Record<string, BatchAdmissionMetaEntry> | null | undefined,
  todayIsoOverride?: string,
): BatchAdmissionState {
  const clean = String(batchName || '').trim();
  if (!clean || clean.toLowerCase() === 'rp-trail' || !batchMetaMap || typeof batchMetaMap !== 'object') {
    return { isClosed: false, reason: 'open', status: 'Open', admissionCloseDate: '' };
  }
  const direct = batchMetaMap[clean];
  const entry =
    direct ??
    (() => {
      const targetLow = clean.toLowerCase();
      const matchedKey = Object.keys(batchMetaMap).find((k) => k.trim().toLowerCase() === targetLow);
      return matchedKey ? batchMetaMap[matchedKey] : undefined;
    })();
  if (!entry || typeof entry !== 'object') {
    return { isClosed: false, reason: 'open', status: 'Open', admissionCloseDate: '' };
  }
  const rawStatus = String(entry.enrollmentStatus ?? entry.status ?? entry.Status ?? 'Open').trim().toLowerCase();
  const manualClosed = rawStatus === 'closed' || rawStatus === 'enrollment_closed';
  const admissionCloseDate = normalizeAdmissionCloseDateYmd(
    entry.admissionCloseDate ?? entry.AdmissionCloseDate ?? entry.enrollmentCloseDate ?? '',
  );
  if (manualClosed) {
    return { isClosed: true, reason: 'manual', status: 'Closed', admissionCloseDate };
  }
  const todayIso =
    todayIsoOverride && /^\d{4}-\d{2}-\d{2}$/.test(todayIsoOverride)
      ? todayIsoOverride
      : getTodayIsoLocal();
  if (admissionCloseDate && todayIso > admissionCloseDate) {
    return { isClosed: true, reason: 'date', status: 'Closed', admissionCloseDate };
  }
  return { isClosed: false, reason: 'open', status: 'Open', admissionCloseDate };
}

/**
 * Resolves whether enrollment for a given batch is currently closed based on batchMetaMap.
 */
export function isBatchEnrollmentClosedFromMeta(
  batchName: unknown,
  batchMetaMap: Record<string, BatchAdmissionMetaEntry> | null | undefined,
  todayIsoOverride?: string,
): boolean {
  return getBatchAdmissionStateFromMeta(batchName, batchMetaMap, todayIsoOverride).isClosed;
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

export function computeEffectiveTabsForUserFromFeeConfig(
  userObj: StudentTabPermissionUser | null | undefined,
  feeConfigOverride?: Record<string, unknown> | null,
): unknown {
  if (!userObj) return 'ALL';
  const rawPerms =
    userObj.studentTabPermissions ??
    userObj.StudentTabPermissions ??
    userObj.preferences?.allowedPortalTabs ??
    userObj.allowedTabs ??
    '';

  const parsedRaw = Array.isArray(rawPerms)
    ? rawPerms.map((s) => String(s ?? '').trim().toLowerCase()).filter(Boolean)
    : String(rawPerms ?? '')
        .split(/[,;|]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

  const isDefaultAll =
    parsedRaw.length === 0 ||
    (parsedRaw.length === 1 && parsedRaw[0] === '-') ||
    parsedRaw.includes('all') ||
    parsedRaw.includes('*') ||
    parsedRaw.includes('all_tabs');

  if (!isDefaultAll) {
    const ensuredSet = new Set<string>(['dashboard', 'weak-vault', 'learningtyping', 'cbt-revision', 'buy-plans', ...parsedRaw]);
    return Array.isArray(rawPerms) ? Array.from(ensuredSet) : Array.from(ensuredSet).join(',');
  }

  const gState = (globalThis as unknown as {
    portalState?: {
      globalData?: { feeConfig?: Record<string, unknown> };
      adminData?: { feeConfig?: Record<string, unknown> };
    };
  })?.portalState;

  const feeCfg = (feeConfigOverride ??
    (userObj as Record<string, unknown>).feeConfig ??
    gState?.globalData?.feeConfig ??
    gState?.adminData?.feeConfig ??
    null) as {
    batchPlans?: Record<string, Array<{ allowedModules?: unknown }>>;
    batchFees?: Record<string, { allowedModules?: unknown }>;
    memberPlans?: Array<{ name?: unknown; allowedModules?: unknown }>;
  } | null;

  if (!feeCfg || typeof feeCfg !== 'object') {
    return rawPerms;
  }

  const todayIso = getTodayIsoLocal();
  const enrollValYmd = normalizeDateYmdLocal(
    (userObj as Record<string, unknown>).enrollmentValidUntil ??
      (userObj as Record<string, unknown>).EnrollmentValidUntil ??
      (userObj as Record<string, unknown>).BatchValidUntil ??
      '',
  );
  const isEnrollExpired = Boolean(enrollValYmd && todayIso > enrollValYmd);

  const rawBatchStr = isEnrollExpired
    ? 'RP-Trail'
    : ((userObj as Record<string, unknown>).batch ?? (userObj as Record<string, unknown>).Batch ?? '');
  const paidBatches = normalizeBatchList(rawBatchStr).filter((b) => {
    const low = b.toLowerCase();
    return low && !['rp-trail', 'free tier', 'free batch', 'free', 'general batch', '-', 'all', 'all_batches', 'none'].includes(low);
  });

  const roleStr = String(userObj.role ?? userObj.Role ?? 'user').toLowerCase().trim();
  const memValYmd = normalizeDateYmdLocal(
    (userObj as Record<string, unknown>).membershipValidUntil ??
      (userObj as Record<string, unknown>).MembershipValidUntil ??
      '',
  );
  const isMemberActive = roleStr === 'member' && (!memValYmd || todayIso <= memValYmd);

  if (paidBatches.length === 0 && !isMemberActive) {
    return rawPerms;
  }

  let hasConfiguredPlan = false;
  let hasUnrestrictedPlan = false;
  const unionedCourses = new Set<string>();

  const collectMods = (modsRaw: unknown) => {
    hasConfiguredPlan = true;
    const arr = Array.isArray(modsRaw)
      ? modsRaw
      : typeof modsRaw === 'string' && modsRaw.trim()
        ? modsRaw.split(/[,;|]+/)
        : [];
    if (arr.length === 0) {
      hasUnrestrictedPlan = true;
      return;
    }
    let hasNone = false;
    let validCount = 0;
    for (const item of arr) {
      const low = String(item ?? '').trim().toLowerCase();
      if (low === 'all' || low === '*') {
        hasUnrestrictedPlan = true;
        return;
      }
      if (low === 'none') {
        hasNone = true;
        continue;
      }
      const mapped = mapMaterialTypeToCourseModule(low);
      if (SPECIAL_COURSE_MODULE_KEYS.includes(mapped)) {
        validCount++;
        unionedCourses.add(mapped);
      }
    }
    if (!hasNone && validCount >= SPECIAL_COURSE_MODULE_KEYS.length) {
      hasUnrestrictedPlan = true;
    }
  };

  const hasBatchPlansObj = Boolean(feeCfg.batchPlans && typeof feeCfg.batchPlans === 'object');
  const hasBatchFeesObj = Boolean(feeCfg.batchFees && typeof feeCfg.batchFees === 'object');
  if (hasBatchPlansObj || hasBatchFeesObj) {
    for (const pb of paidBatches) {
      const targetLow = pb.toLowerCase();
      let matchedBatchPlan = false;
      if (hasBatchPlansObj && feeCfg.batchPlans) {
        const matchedKey = Object.keys(feeCfg.batchPlans).find((k) => k.trim().toLowerCase() === targetLow);
        const plansArr = matchedKey ? feeCfg.batchPlans[matchedKey] : undefined;
        if (Array.isArray(plansArr) && plansArr.length > 0) {
          const userPlanNameLow = String(
            (userObj as Record<string, unknown>).batchPlan ??
              (userObj as Record<string, unknown>).BatchPlan ??
              (userObj as Record<string, unknown>).selectedPlan ??
              userObj.preferences?.batchPlan ??
              '',
          )
            .trim()
            .toLowerCase();
          const matchedPlan = userPlanNameLow
            ? plansArr.find((pl) => {
                const nm = String((pl as Record<string, unknown>)?.name ?? '').trim().toLowerCase();
                return nm && (nm === userPlanNameLow || userPlanNameLow.startsWith(nm));
              })
            : undefined;
          if (matchedPlan) {
            collectMods(matchedPlan.allowedModules);
          } else if (plansArr.length === 1) {
            collectMods(plansArr[0]?.allowedModules);
          } else {
            // Multiple plans exist with no explicit plan name on user: union safely instead of arbitrarily locking to plansArr[0]
            for (const pl of plansArr) {
              collectMods(pl?.allowedModules);
            }
          }
          matchedBatchPlan = true;
        }
      }
      if (!matchedBatchPlan && hasBatchFeesObj && feeCfg.batchFees) {
        const bfKey = Object.keys(feeCfg.batchFees).find((k) => k.trim().toLowerCase() === targetLow);
        if (bfKey && feeCfg.batchFees[bfKey]) {
          collectMods(feeCfg.batchFees[bfKey]?.allowedModules);
        }
      }
    }
  }

  if (isMemberActive && Array.isArray(feeCfg.memberPlans) && feeCfg.memberPlans.length > 0) {
    const userMemPlanLow = String(
      (userObj as Record<string, unknown>).membershipPlan ??
        (userObj as Record<string, unknown>).MembershipPlan ??
        userObj.preferences?.membershipPlan ??
        '',
    )
      .trim()
      .toLowerCase();
    const matchedMem = userMemPlanLow
      ? feeCfg.memberPlans.find((mp) => {
          const nm = String(mp?.name ?? '').trim().toLowerCase();
          return nm && (nm === userMemPlanLow || userMemPlanLow.startsWith(nm));
        })
      : feeCfg.memberPlans[0];
    if (matchedMem) {
      collectMods(matchedMem.allowedModules);
    } else {
      // Plan was renamed or removed: do not silently grant/deny a different plan's modules
      hasConfiguredPlan = true;
    }
  }

  if (!hasConfiguredPlan || hasUnrestrictedPlan || unionedCourses.size >= SPECIAL_COURSE_MODULE_KEYS.length) {
    return rawPerms;
  }
  if (unionedCourses.size === 0) {
    return [...PORTAL_NON_COURSE_HELPER_TABS].join(',');
  }
  return buildStudentTabsWithSpecialCourses(Array.from(unionedCourses), '');
}

export function resolveAllowedStudentPortalTabs(
  userObj: StudentTabPermissionUser | null | undefined,
  allTabs: readonly string[],
): string[] {
  const allList = Array.from(allTabs);
  if (!userObj) return allList;

  const roleStr = String(userObj.role ?? userObj.Role ?? 'user').toLowerCase().trim();
  if (roleStr === 'superadmin') return allList;

  const rawPerms = computeEffectiveTabsForUserFromFeeConfig(userObj);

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
  allowed.add('weak-vault');
  allowed.add('cbt-revision');
  allowed.add('learningtyping');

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
      block: isProtectedSurface,
      triggerCurtain: isProtectedSurface,
      reason: isProtectedSurface ? 'Screenshot shortcut blocked by DRM Shield' : '',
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

export interface AdminMaterialViewScopeInput {
  matAllowFree?: boolean;
  matAllowMember?: boolean;
  matMemberSections?: 'ALL' | string[];
  matBatches?: 'ALL' | string[];
  matBlockedBatches?: string[];
}

export interface ParsedAdminPermissionConfig {
  subtabs: 'ALL' | string[];
  uploadTypes: 'ALL' | string[];
  uploadBatches: 'ALL' | string[];
  matAllowFree: boolean;
  matAllowMember: boolean;
  matMemberSections: 'ALL' | string[];
  matBatches: 'ALL' | string[];
  matBlockedBatches: string[];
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
    return {
      subtabs: 'ALL',
      uploadTypes: 'ALL',
      uploadBatches: 'ALL',
      matAllowFree: true,
      matAllowMember: true,
      matMemberSections: 'ALL',
      matBatches: 'ALL',
      matBlockedBatches: [],
    };
  }

  const segments = raw.split(';').map((s) => s.trim()).filter(Boolean);
  let subtabsSegment = '';
  let typesSegment = '';
  let batchesSegment = '';
  let matFreeSeg = '';
  let matMemberSeg = '';
  let matMemberSecsSeg = '';
  let matBatchesSeg = '';
  let matBlockedSeg = '';
  let hasDutyFlagSeg = false;

  for (const seg of segments) {
    const upper = seg.toUpperCase();
    if (upper.startsWith('TYPES=')) {
      typesSegment = seg.slice(6).trim();
    } else if (upper.startsWith('BATCHES=')) {
      batchesSegment = seg.slice(8).trim();
    } else if (upper.startsWith('MAT_FREE=')) {
      matFreeSeg = seg.slice(9).trim();
    } else if (upper.startsWith('MAT_MEMBER=')) {
      matMemberSeg = seg.slice(11).trim();
    } else if (upper.startsWith('MAT_MEMBER_SECS=')) {
      matMemberSecsSeg = seg.slice(16).trim();
    } else if (upper.startsWith('MAT_BATCHES=')) {
      matBatchesSeg = seg.slice(12).trim();
    } else if (upper.startsWith('MAT_BLOCKED=')) {
      matBlockedSeg = seg.slice(12).trim();
    } else if (
      upper.startsWith('DUTY_UPLOAD_STAFF=') ||
      upper.startsWith('DUTY_MONITOR_COPY=') ||
      upper.startsWith('REQUIRE_DRAFT_APPROVAL=') ||
      upper.startsWith('ALLOW_STUDENT_PII=') ||
      upper.startsWith('DUTY_FREE_ACCESS=') ||
      upper.startsWith('DUTY_PAUSED=')
    ) {
      hasDutyFlagSeg = true;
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

  const subtabs = !subtabsSegment && hasDutyFlagSeg
    ? []
    : parseListOrAll(subtabsSegment || 'ALL', true);
  const uploadTypesRaw = parseListOrAll(typesSegment || 'ALL', true);
  const uploadTypes =
    uploadTypesRaw === 'ALL'
      ? 'ALL'
      : uploadTypesRaw.map((t) => normalizeUploadMaterialTypeKey(t)).filter(Boolean);
  const uploadBatches = parseListOrAll(batchesSegment || 'ALL', false);

  const parseBoolPerm = (val: string): boolean => {
    const norm = String(val || '').trim().toLowerCase();
    if (!norm) return true;
    return !['0', 'no', 'false', 'off', 'blocked', 'none'].includes(norm);
  };

  const matAllowFree = parseBoolPerm(matFreeSeg);
  let matAllowMember = parseBoolPerm(matMemberSeg);
  const matMemberSecsRaw = parseListOrAll(matMemberSecsSeg || 'ALL', true);
  let matMemberSections: 'ALL' | string[] = 'ALL';
  if (!matAllowMember) {
    matMemberSections = [];
  } else if (matMemberSecsRaw !== 'ALL') {
    const mappedSecs = Array.from(
      new Set(
        matMemberSecsRaw
          .map((s) => mapMaterialTypeToCourseModule(s))
          .filter((k) => SPECIAL_COURSE_MODULE_KEYS.includes(k)),
      ),
    );
    if (mappedSecs.length === 0) {
      matMemberSections = [];
      matAllowMember = false;
    } else if (mappedSecs.length >= SPECIAL_COURSE_MODULE_KEYS.length) {
      matMemberSections = 'ALL';
    } else {
      matMemberSections = mappedSecs;
    }
  }
  const matBatches = parseListOrAll(matBatchesSeg || 'ALL', false);
  const matBlockedRaw = parseListOrAll(matBlockedSeg || 'NONE', false);
  const matBlockedBatches = matBlockedRaw === 'ALL' ? [] : matBlockedRaw;

  return {
    subtabs,
    uploadTypes,
    uploadBatches,
    matAllowFree,
    matAllowMember,
    matMemberSections,
    matBatches,
    matBlockedBatches,
  };
}

export interface RestrictedAdminBatchScope {
  isRestricted: boolean;
  isBlockedOnly: boolean;
  allowedBatches: string[];
  blockedBatches: string[];
}

export function getRestrictedAdminBatchScope(user: unknown): RestrictedAdminBatchScope {
  const isRawPermsString = typeof user === 'string';
  const u = (user && typeof user === 'object' ? user : {}) as Record<string, unknown>;
  const roleLow = isRawPermsString ? 'admin' : String(u.role ?? u.Role ?? '').toLowerCase().trim();
  if (roleLow !== 'admin') {
    return { isRestricted: false, isBlockedOnly: false, allowedBatches: [], blockedBatches: [] };
  }
  const cfg = parseAdminPermissionConfig(isRawPermsString ? user : (u.adminPermissions ?? u.AdminPermissions ?? ''));
  const hasMatAllowList = Array.isArray(cfg.matBatches);
  const hasUploadAllowList = Array.isArray(cfg.uploadBatches);
  const blocked = Array.isArray(cfg.matBlockedBatches)
    ? cfg.matBlockedBatches.map((b) => String(b || '').trim()).filter(Boolean)
    : [];

  if (!hasMatAllowList && !hasUploadAllowList && blocked.length === 0) {
    return { isRestricted: false, isBlockedOnly: false, allowedBatches: [], blockedBatches: [] };
  }

  const blockedSet = new Set(blocked.map((b) => b.toLowerCase()));
  if (!hasMatAllowList && !hasUploadAllowList) {
    return {
      isRestricted: true,
      isBlockedOnly: true,
      allowedBatches: [],
      blockedBatches: blocked,
    };
  }

  const rawAllowed = hasMatAllowList
    ? (cfg.matBatches as string[])
    : (cfg.uploadBatches as string[]);
  const allowedClean = Array.from(
    new Set(
      rawAllowed
        .map((b) => String(b || '').trim())
        .filter((b) => b && !blockedSet.has(b.toLowerCase())),
    ),
  );
  return {
    isRestricted: true,
    isBlockedOnly: false,
    allowedBatches: allowedClean,
    blockedBatches: blocked,
  };
}

export function isBatchAllowedForRestrictedAdmin(
  scope: RestrictedAdminBatchScope | null | undefined,
  batchValue: unknown,
): boolean {
  if (!scope || !scope.isRestricted) return true;
  const rawList = Array.isArray(batchValue)
    ? batchValue.map((x) => String(x || '').trim())
    : String(batchValue || '')
        .split(/[,;|]/)
        .map((s) => s.trim());
  const normBatchToken = (b: string) => {
    const c = String(b || '').trim();
    if (!c || c === '-') return '';
    const low = c.toLowerCase();
    if (low === 'general batch' || low === 'free tier' || low === 'free batch' || low === 'rp-trial') return 'RP-Trail';
    return c;
  };
  const normalized = rawList.map(normBatchToken).filter(Boolean);

  const blockedSet = new Set((scope.blockedBatches || []).map((b) => normBatchToken(b).toLowerCase()).filter(Boolean));
  if (scope.isBlockedOnly) {
    if (normalized.length === 0) return true;
    return normalized.some((b) => !blockedSet.has(b.toLowerCase()));
  }

  const allowedSet = new Set((scope.allowedBatches || []).map((b) => normBatchToken(b).toLowerCase()).filter(Boolean));
  if (allowedSet.size === 0 || normalized.length === 0) return false;
  return normalized.some((b) => allowedSet.has(b.toLowerCase()) && !blockedSet.has(b.toLowerCase()));
}

export function encodeAdminPermissionConfig(
  subtabs: 'ALL' | string[],
  uploadTypes: 'ALL' | string[] = 'ALL',
  uploadBatches: 'ALL' | string[] = 'ALL',
  materialScope?: AdminMaterialViewScopeInput,
  dutyExtraSegments?: string,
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

  const matFreePart = materialScope && materialScope.matAllowFree === false ? 'MAT_FREE=0' : '';
  const rawMemberSecs = materialScope?.matMemberSections;
  const cleanMemberSecs = Array.isArray(rawMemberSecs)
    ? Array.from(
        new Set(
          rawMemberSecs
            .map((s) => mapMaterialTypeToCourseModule(s))
            .filter((k) => SPECIAL_COURSE_MODULE_KEYS.includes(k)),
        ),
      )
    : null;
  const isMemberCompletelyOff =
    (materialScope && materialScope.matAllowMember === false) ||
    (cleanMemberSecs !== null && cleanMemberSecs.length === 0);
  const matMemberPart = isMemberCompletelyOff ? 'MAT_MEMBER=0' : '';
  const matMemberSecsPart =
    !isMemberCompletelyOff &&
    cleanMemberSecs !== null &&
    cleanMemberSecs.length > 0 &&
    cleanMemberSecs.length < SPECIAL_COURSE_MODULE_KEYS.length
      ? `MAT_MEMBER_SECS=${cleanMemberSecs.join(',')}`
      : '';
  const matBatchesVal = materialScope?.matBatches;
  const matBatchesPart =
    matBatchesVal === undefined || matBatchesVal === 'ALL'
      ? ''
      : Array.isArray(matBatchesVal) && matBatchesVal.length > 0
        ? `MAT_BATCHES=${matBatchesVal.map((b) => String(b).trim()).filter(Boolean).join(',')}`
        : 'MAT_BATCHES=NONE';
  const matBlockedArr = Array.isArray(materialScope?.matBlockedBatches)
    ? materialScope!.matBlockedBatches.map((b) => String(b).trim()).filter(Boolean)
    : [];
  const matBlockedPart = matBlockedArr.length > 0 ? `MAT_BLOCKED=${matBlockedArr.join(',')}` : '';
  const extraPart = String(dutyExtraSegments || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(';');

  return [subPart, typePart, batchPart, matFreePart, matMemberPart, matMemberSecsPart, matBatchesPart, matBlockedPart, extraPart]
    .filter(Boolean)
    .join(';');
}

export function canAdminViewMaterialScope(
  rawPermsStr: unknown,
  opts: {
    role?: unknown;
    accessLevel?: unknown;
    targetBatch?: unknown;
    materialType?: unknown;
  } = {},
): { allowed: boolean; reason: string } {
  const roleLower = String(opts.role || 'admin').toLowerCase().trim();
  if (roleLower === 'superadmin') return { allowed: true, reason: '' };
  if (roleLower !== 'admin') return { allowed: true, reason: '' };

  const parsed = parseAdminPermissionConfig(rawPermsStr);
  const access = String(opts.accessLevel || 'public').toLowerCase().trim();
  if (access === 'superadmin' || access === 'superadmin_only') {
    return { allowed: false, reason: 'Superadmin Only' };
  }

  if (access === 'member' || access === 'member_viewable') {
    if (!parsed.matAllowMember) {
      return {
        allowed: false,
        reason: 'Blocked by Superadmin: Member-Level Materials Disabled',
      };
    }
    if (parsed.matMemberSections !== 'ALL' && opts.materialType !== undefined && opts.materialType !== null && String(opts.materialType).trim() !== '') {
      const courseSec = mapMaterialTypeToCourseModule(opts.materialType);
      if (SPECIAL_COURSE_MODULE_KEYS.includes(courseSec) && !parsed.matMemberSections.includes(courseSec)) {
        return {
          allowed: false,
          reason: `Blocked by Superadmin: Member Materials Disabled for ${getSpecialCourseLabel(courseSec)}`,
        };
      }
    }
  }

  const targetBatchesList = normalizeBatchList(opts.targetBatch);
  const isAllBatches =
    targetBatchesList.length === 0 ||
    targetBatchesList.some((b) => ['all', 'all_batches', '-', 'none', 'public', 'everyone', 'global'].includes(b.toLowerCase()));
  const freeTokens = new Set(['rp-trail', 'free tier', 'free batch', 'free']);
  const isFreeTrailBatch = targetBatchesList.some((b) => freeTokens.has(b.toLowerCase()));
  const specificBatches = targetBatchesList.filter(
    (b) =>
      !freeTokens.has(b.toLowerCase()) &&
      !['all', 'all_batches', '-', 'none', 'public', 'everyone', 'global'].includes(b.toLowerCase()),
  );

  const isFreeOpenMaterial =
    isFreeTrailBatch ||
    (isAllBatches && (access === 'public' || access === 'user' || access === 'user_viewable' || access === ''));

  if (isFreeOpenMaterial && !parsed.matAllowFree && specificBatches.length === 0) {
    return {
      allowed: false,
      reason: 'Blocked by Superadmin: Free / RP-Trail Materials Disabled',
    };
  }

  if (parsed.matBatches !== 'ALL') {
    const allowedSet = new Set(parsed.matBatches.map((b) => b.toLowerCase()));
    if (specificBatches.length > 0) {
      const hasPermittedSpecific = specificBatches.some((b) => allowedSet.has(b.toLowerCase()));
      const hasPermittedFree = isFreeTrailBatch && parsed.matAllowFree;
      if (!hasPermittedSpecific && !hasPermittedFree) {
        return {
          allowed: false,
          reason: `Blocked by Superadmin: Batch Restricted (${specificBatches.join(', ')})`,
        };
      }
    } else if (allowedSet.size === 0 && !parsed.matAllowFree && access !== 'member' && access !== 'member_viewable') {
      return {
        allowed: false,
        reason: 'Blocked by Superadmin: Batch Material Access Disabled',
      };
    }
  }

  if (parsed.matBlockedBatches.length > 0 && specificBatches.length > 0) {
    const blockedSet = new Set(parsed.matBlockedBatches.map((b) => b.toLowerCase()));
    const hasNonBlockedBatch = specificBatches.some((b) => !blockedSet.has(b.toLowerCase()));
    const hasPermittedFree = isFreeTrailBatch && parsed.matAllowFree;
    if (!hasNonBlockedBatch && !hasPermittedFree) {
      return {
        allowed: false,
        reason: `Blocked by Superadmin: Batch Blocked (${specificBatches.join(', ')})`,
      };
    }
  }

  return { allowed: true, reason: '' };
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
    const normScopeBatch = (b: unknown) => {
      const low = String(b || '').trim().toLowerCase();
      if (low === 'rp-trial' || low === 'free tier' || low === 'free batch' || low === 'general batch') return 'rp-trail';
      return low;
    };
    const allowedBatchSet = new Set(parsed.uploadBatches.map(normScopeBatch).filter(Boolean));
    const requestedBatches = normalizeBatchList(targetBatches);
    const wantsAllBatches =
      requestedBatches.length === 0 ||
      requestedBatches.some((b) => ['all', 'all_batches', 'everyone', 'public', 'global', 'none', '-'].includes(b.toLowerCase()));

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
    const unauthorized = requestedBatches.filter((b) => !allowedBatchSet.has(normScopeBatch(b)));
    if (unauthorized.length > 0) {
      return {
        allowed: false,
        reason: `You are not permitted to upload into batch(es): ${unauthorized.join(', ')}.`,
      };
    }
  }

  return { allowed: true, reason: '' };
}

export function canAdminEditMaterialItem(
  rawPermsStr: unknown,
  materialItem: unknown,
  role: unknown = 'admin',
): { allowed: boolean; reason: string } {
  const roleLower = String(role || '').toLowerCase().trim();
  if (roleLower === 'superadmin') return { allowed: true, reason: '' };
  if (roleLower !== 'admin') {
    return { allowed: false, reason: 'Only Admin or Superadmin accounts can edit materials.' };
  }
  if (!materialItem || typeof materialItem !== 'object') {
    return { allowed: false, reason: 'Material record not found.' };
  }
  const m = materialItem as Record<string, unknown>;
  const access = String(m.AccessLevel ?? m.accessLevel ?? 'user').toLowerCase().trim();
  if (access === 'superadmin' || access === 'superadmin_only') {
    return { allowed: false, reason: 'Only Superadmin can edit Superadmin-only materials.' };
  }
  const matType = m.Type ?? m.type ?? m.materialType ?? 'pdf';
  let targetBatch = m.TargetBatch ?? m.targetBatch ?? m.Batch ?? m.batch ?? '';
  const targetStr = String(targetBatch ?? '').trim();
  if ((!targetStr || targetStr === '-') && m.ExtraMetaJson && m.ExtraMetaJson !== '-') {
    try {
      const parsedMeta = typeof m.ExtraMetaJson === 'string'
        ? JSON.parse(m.ExtraMetaJson)
        : (m.ExtraMetaJson as Record<string, unknown>);
      if (parsedMeta && parsedMeta.TargetBatch) targetBatch = parsedMeta.TargetBatch;
    } catch (_e) {}
  }
  if (!String(targetBatch ?? '').trim() || String(targetBatch ?? '').trim() === '-') {
    targetBatch = 'ALL';
  }
  const check = canAdminUploadMaterialScope(rawPermsStr, matType, targetBatch, roleLower);
  if (!check.allowed) {
    return {
      allowed: false,
      reason: check.reason.replace(/to upload/gi, 'to edit').replace(/your uploads/gi, 'your material edits'),
    };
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

export interface SpecialCourseModuleDef {
  key: 'audio' | 'pitman' | 'words' | 'typingtest' | 'cbttest' | 'videocourse' | 'pdf';
  label: string;
  shortLabel: string;
}

export const SPECIAL_COURSE_MODULES: readonly SpecialCourseModuleDef[] = [
  { key: 'audio', label: 'Stenography Test', shortLabel: 'Stenography Test' },
  { key: 'pitman', label: 'Pitman Book', shortLabel: 'Pitman Book' },
  { key: 'words', label: 'Words & Outlines', shortLabel: 'Words & Outlines' },
  { key: 'typingtest', label: 'Daily Typing Test', shortLabel: 'Daily Typing' },
  { key: 'cbttest', label: 'Mock Exams (CBT)', shortLabel: 'Mock Exams' },
  { key: 'videocourse', label: 'Video Courses', shortLabel: 'Video Courses' },
  { key: 'pdf', label: 'PDF Library', shortLabel: 'PDF Library' },
] as const;

export const SPECIAL_COURSE_MODULE_KEYS: readonly string[] = SPECIAL_COURSE_MODULES.map((m) => m.key);

export const PORTAL_NON_COURSE_HELPER_TABS: readonly string[] = [
  'dashboard',
  'profile',
  'buy-plans',
  'livetests',
  'test',
  'batch-leaderboard',
  'batchhub',
  'attendance-matrix',
  'planner-goals',
  'weak-vault',
  'cbt-revision',
  'learningtyping',
  'feedback',
];

export function mapMaterialTypeToCourseModule(rawType: unknown): string {
  const norm = String(rawType || '').toLowerCase().replace(/[-_\s]/g, '').trim();
  if (norm === 'audio' || norm === 'dictation' || norm === 'audiodictation') return 'audio';
  if (norm === 'pitman' || norm === 'pitmanshorthand' || norm === 'shorthand') return 'pitman';
  if (norm === 'word' || norm === 'words' || norm === 'outline' || norm === 'outlines') return 'words';
  if (norm === 'typingtest' || norm === 'learningtyping' || norm === 'typing') return 'typingtest';
  if (norm === 'cbttest' || norm === 'cbt' || norm === 'mockexam') return 'cbttest';
  if (norm === 'videocourse' || norm === 'video' || norm === 'videos') return 'videocourse';
  if (norm === 'pdf' || norm === 'editorial' || norm === 'ebook') return 'pdf';
  return norm;
}

export function getSpecialCourseLabel(moduleKey: unknown): string {
  const mapped = mapMaterialTypeToCourseModule(moduleKey);
  const found = SPECIAL_COURSE_MODULES.find((m) => m.key === mapped);
  return found ? found.label : String(moduleKey || 'Course');
}

export function isMaterialModuleAllowedForUser(
  userObj: StudentTabPermissionUser | null | undefined,
  materialTypeOrTab: unknown,
): boolean {
  if (!userObj) return true;
  const roleStr = String(userObj.role ?? userObj.Role ?? 'user').toLowerCase().trim();
  if (roleStr === 'superadmin') return true;

  const rawNorm = String(materialTypeOrTab || '').toLowerCase().replace(/[-_\s]/g, '').trim();
  if (rawNorm === 'learningtyping' || rawNorm === 'weakvault' || rawNorm === 'cbtrevision') {
    return true;
  }

  const moduleKey = mapMaterialTypeToCourseModule(materialTypeOrTab);
  if (!SPECIAL_COURSE_MODULE_KEYS.includes(moduleKey)) return true;

  const rawPerms = computeEffectiveTabsForUserFromFeeConfig(userObj);

  if (rawPerms === null || rawPerms === undefined || String(rawPerms).trim() === '' || String(rawPerms).trim() === '-') {
    return true;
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
    return true;
  }

  if (parsed.includes(moduleKey)) return true;
  return false;
}

export function buildStudentTabsWithSpecialCourses(
  selectedCourseKeys: readonly string[],
  existingTabsRaw?: unknown,
): string {
  const cleanSelected = Array.from(
    new Set(
      (selectedCourseKeys || [])
        .map((k) => mapMaterialTypeToCourseModule(k))
        .filter((k) => SPECIAL_COURSE_MODULE_KEYS.includes(k)),
    ),
  );

  // If all 7 Special Courses are selected and existing perms were ALL/blank, keep compact 'ALL'
  if (cleanSelected.length >= SPECIAL_COURSE_MODULE_KEYS.length) {
    const rawStr = String(existingTabsRaw ?? '').trim().toUpperCase();
    if (!rawStr || rawStr === 'ALL' || rawStr === '*' || rawStr === '-') {
      return 'ALL';
    }
  }

  // Preserve non-course helper tabs while replacing the 7 special-course flags
  const existingParsed = String(existingTabsRaw ?? '')
    .split(/[,;|]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && s !== 'all' && s !== '*' && s !== '-' && s !== 'all_tabs');

  const baseNonCourse = existingParsed.length > 0
    ? existingParsed.filter((t) => !SPECIAL_COURSE_MODULE_KEYS.includes(t) && t !== 'weak-vault' && t !== 'cbt-revision' && t !== 'learningtyping')
    : [...PORTAL_NON_COURSE_HELPER_TABS];

  const finalSet = new Set<string>([...PORTAL_NON_COURSE_HELPER_TABS, ...baseNonCourse, ...cleanSelected]);
  if (cleanSelected.includes('words')) finalSet.add('weak-vault');
  if (cleanSelected.includes('cbttest')) finalSet.add('cbt-revision');
  if (cleanSelected.includes('typingtest')) finalSet.add('learningtyping');

  if (cleanSelected.length >= SPECIAL_COURSE_MODULE_KEYS.length && existingParsed.length === 0) {
    return 'ALL';
  }
  return Array.from(finalSet).join(',');
}

export interface MemberScopeUserContext {
  role?: unknown;
  Role?: unknown;
  batch?: unknown;
  Batch?: unknown;
  memberAccessScope?: unknown;
  MemberAccessScope?: unknown;
  memberIncludedBatches?: unknown;
  MemberIncludedBatches?: unknown;
  memberIncludeUpcoming?: unknown;
  MemberIncludeUpcoming?: unknown;
  memberJoinDate?: unknown;
  MemberJoinDate?: unknown;
  isMemberAllAccess?: unknown;
  IsMemberAllAccess?: unknown;
  [key: string]: unknown;
}

export function isMemberAllowedForMaterialBatch(
  userObj: (MemberScopeUserContext & {
    membershipValidUntil?: unknown;
    MembershipValidUntil?: unknown;
  }) | null | undefined,
  targetBatchesRaw: unknown,
  batchCreatedAtMap?: Record<string, string> | null,
  nowMs?: number,
): boolean {
  if (!userObj) return false;
  const role = String(userObj.role ?? userObj.Role ?? '').toLowerCase().trim();
  if (role === 'superadmin') return true;
  const isStaffOrStudent = role === 'member' || role === 'admin' || role === 'monitor' || role === 'user';
  if (!isStaffOrStudent) return false;

  const targetBatches = normalizeBatchList(targetBatchesRaw);
  if (
    targetBatches.length === 0 ||
    targetBatches.some((b) => ['all', 'all_batches', 'public', 'everyone', 'global', '-', 'none', 'rp-trail'].includes(b.toLowerCase()))
  ) {
    return true;
  }

  // Enforce membershipValidUntil expiry for paid/restricted batch access
  const memValidRaw = String(userObj.membershipValidUntil ?? userObj.MembershipValidUntil ?? '').trim();
  if (memValidRaw && memValidRaw !== '-') {
    const expIso = normalizeDateYmdLocal(memValidRaw);
    const parsedExp = /^\d{4}-\d{2}-\d{2}$/.test(expIso)
      ? Date.parse(`${expIso}T23:59:59`)
      : Date.parse(memValidRaw);
    const refMs = typeof nowMs === 'number' ? nowMs : Date.now();
    if (!Number.isNaN(parsedExp) && parsedExp < refMs) {
      return false;
    }
  }

  const combinedDirect = new Set(
    [
      ...normalizeBatchList(userObj.batch ?? userObj.Batch),
      ...normalizeBatchList(userObj.memberIncludedBatches ?? userObj.MemberIncludedBatches),
    ].map((b) => b.toLowerCase()),
  );
  if (targetBatches.some((tb) => combinedDirect.has(tb.toLowerCase()))) {
    return true;
  }

  const scope = String(userObj.memberAccessScope ?? userObj.MemberAccessScope ?? '').toUpperCase().trim();
  const includeUpcoming = parseBooleanFlag(userObj.memberIncludeUpcoming ?? userObj.MemberIncludeUpcoming);
  const joinDateStr = String(userObj.memberJoinDate ?? userObj.MemberJoinDate ?? '').trim();
  const joinMs = joinDateStr ? Date.parse(`${joinDateStr}T00:00:00`) : NaN;

  if (role === 'member' && (!scope || scope === 'ALL_PAST_CURRENT_UPCOMING' || parseBooleanFlag(userObj.isMemberAllAccess ?? userObj.IsMemberAllAccess))) {
    return true;
  }
  if (role !== 'member') {
    return false;
  }

  const lookupCreatedMs = (batchName: string): number => {
    if (!batchCreatedAtMap || typeof batchCreatedAtMap !== 'object') return NaN;
    const direct = batchCreatedAtMap[batchName] ?? batchCreatedAtMap[batchName.toLowerCase()];
    if (!direct) return NaN;
    return Date.parse(String(direct));
  };

  if (scope === 'ALL_EXISTING_ONLY') {
    return targetBatches.some((tb) => {
      const cMs = lookupCreatedMs(tb);
      if (Number.isNaN(cMs) || Number.isNaN(joinMs)) return false;
      return cMs <= joinMs + 86400000;
    });
  }

  if (scope === 'CURRENT_AND_UPCOMING') {
    return targetBatches.some((tb) => {
      const cMs = lookupCreatedMs(tb);
      if (Number.isNaN(cMs) || Number.isNaN(joinMs)) return false;
      return cMs >= joinMs;
    });
  }

  if (scope === 'CUSTOM_SELECTED' && includeUpcoming) {
    return targetBatches.some((tb) => {
      const cMs = lookupCreatedMs(tb);
      if (Number.isNaN(cMs) || Number.isNaN(joinMs)) return false;
      return cMs >= joinMs;
    });
  }

  return false;
}

export function parseMaterialDownloadRolesSpec(rawSpec: unknown): {
  mode: 'NO' | 'YES' | 'ROLES' | 'UNSET';
  roles: Array<'user' | 'member' | 'admin'>;
} {
  if (rawSpec === true) {
    return { mode: 'YES', roles: ['user', 'member', 'admin'] };
  }
  if (rawSpec === false) {
    return { mode: 'NO', roles: [] };
  }
  const str = String(rawSpec ?? '').trim();
  if (!str || str === '-') {
    return { mode: 'UNSET', roles: [] };
  }
  const low = str.toLowerCase();
  if (['yes', 'true', '1', 'allow', 'allowed', 'downloadable', 'all'].includes(low)) {
    return { mode: 'YES', roles: ['user', 'member', 'admin'] };
  }
  if (['no', 'false', '0', 'deny', 'denied', 'none', 'viewonly', 'view-only', 'view_only'].includes(low)) {
    return { mode: 'NO', roles: [] };
  }
  const stripped = low.replace(/^roles:\s*/i, '');
  const roles = Array.from(
    new Set(
      stripped
        .split(/[,;|]+/)
        .map((r) => r.trim())
        .filter((r): r is 'user' | 'member' | 'admin' => r === 'user' || r === 'member' || r === 'admin'),
    ),
  );
  if (roles.length >= 3) {
    return { mode: 'YES', roles: ['user', 'member', 'admin'] };
  }
  if (roles.length > 0) {
    return { mode: 'ROLES', roles };
  }
  return { mode: 'NO', roles: [] };
}

export function resolveMaterialRoleDownloadPermission(params: {
  canView: boolean;
  role?: unknown;
  isSuperadmin?: boolean;
  pdfDownloadable?: unknown;
  fallbackCanDownload?: boolean;
}): boolean {
  if (!params || !params.canView) return false;
  const roleLow = String(params.role ?? '').toLowerCase().trim();
  if (params.isSuperadmin || roleLow === 'superadmin') return true;
  const parsed = parseMaterialDownloadRolesSpec(params.pdfDownloadable);
  if (parsed.mode === 'NO') return false;
  if (parsed.mode === 'YES') return true;
  if (parsed.mode === 'ROLES') {
    const normalizedCallerRole: 'user' | 'member' | 'admin' =
      roleLow === 'admin' ? 'admin' : (roleLow === 'member' ? 'member' : 'user');
    return parsed.roles.includes(normalizedCallerRole);
  }
  return Boolean(params.fallbackCanDownload);
}

export function resolveAttachedPdfDownloadPermission(params: {
  canView: boolean;
  role?: unknown;
  isSuperadmin?: boolean;
  pdfDownloadable?: unknown;
  fallbackCanDownload: boolean;
}): boolean {
  return resolveMaterialRoleDownloadPermission(params);
}

/**
 * Normalizes plan allowedModules consistently across Buy New Batch cards, Admin editors, and Compare matrix.
 * Supports explicit 'NONE' (0 modules), explicit subset (1..6 modules), 'ALL'/legacy empty (all 7 modules).
 */
export function resolvePlanAllowedModules(rawMods: unknown): string[] {
  const tokens = Array.isArray(rawMods)
    ? rawMods.map((m) => String(m ?? '').trim().toLowerCase()).filter(Boolean)
    : String(rawMods ?? '')
        .split(/[,;|]+/)
        .map((m) => m.trim().toLowerCase())
        .filter(Boolean);

  if (tokens.includes('none')) return [];
  if (tokens.includes('all') || tokens.includes('*') || tokens.length === 0) {
    return [...SPECIAL_COURSE_MODULE_KEYS];
  }

  const mapped = Array.from(
    new Set(
      tokens
        .map((t) => mapMaterialTypeToCourseModule(t))
        .filter((t) => SPECIAL_COURSE_MODULE_KEYS.includes(t)),
    ),
  );

  if (mapped.length >= SPECIAL_COURSE_MODULE_KEYS.length) {
    return [...SPECIAL_COURSE_MODULE_KEYS];
  }
  return mapped;
}

export const RESTRICTED_REATTEMPT_TEST_CATEGORIES = new Set([
  'cbttest',
  'typingtest',
  'pitman',
  'audio',
]);

const GENERIC_FREE_OR_ALL_BATCH_TOKENS = new Set([
  'all',
  'all_batches',
  'public',
  'everyone',
  'global',
  '-',
  'none',
  'rp-trail',
  'free tier',
  'free batch',
  'general batch',
  'free',
]);

export interface TestReattemptPermissionInput {
  userObj?: (StudentTabPermissionUser & MemberScopeUserContext & {
    validUntil?: unknown;
    ValidUntil?: unknown;
    BatchValidUntil?: unknown;
    membershipValidUntil?: unknown;
    enrollmentValidUntil?: unknown;
  }) | null;
  userAssignedBatches?: unknown;
  material?: {
    TargetBatch?: unknown;
    targetBatch?: unknown;
    Batch?: unknown;
    batch?: unknown;
    TabType?: unknown;
    tabType?: unknown;
    Type?: unknown;
    type?: unknown;
  } | null;
  materialTargetBatch?: unknown;
  moduleType?: unknown;
  hasAttempted?: boolean;
  batchCreatedAtMap?: Record<string, string> | null;
  nowMs?: number;
}

/**
 * Enforces test reattempt policy:
 * - Admin / Superadmin always allowed.
 * - First attempt (hasAttempted === false) is always allowed.
 * - Learning Touch-Typing drills allow repeat practice.
 * - For CBT, Skill Typing Test, Pitman Shorthand Book, and Audio Dictation Studio:
 *   - Reattempts are ONLY allowed in sections unlocked by the user's bought batch or Member plan.
 *   - When a user holds an active paid batch (e.g., "Steno Class") or an active Member pass where that test
 *     section is unlocked, they can reattempt Free Batch (RP-Trail), All-Batch (ALL), and their bought/covered
 *     batch tests in that opened section.
 *   - Pure Free-Tier users (RP-Trail only, no active paid batch or Member pass) get 1 attempt only.
 *   - Tests uploaded exclusively for a different unbought paid batch remain blocked.
 */
export function evaluateTestReattemptPermission(
  input: TestReattemptPermissionInput,
): { allowed: boolean; reason: string } {
  const userObj = input?.userObj || null;
  const roleStr = String(userObj?.role ?? userObj?.Role ?? 'user').toLowerCase().trim();
  if (roleStr === 'superadmin') {
    return { allowed: true, reason: '' };
  }

  if (!input?.hasAttempted) {
    return { allowed: true, reason: '' };
  }

  const rawModType = String(
    input.moduleType ?? input.material?.TabType ?? input.material?.tabType ?? input.material?.Type ?? input.material?.type ?? '',
  )
    .toLowerCase()
    .replace(/[-_\s]/g, '')
    .trim();

  if (rawModType === 'learningtyping' || rawModType === 'learning') {
    return { allowed: true, reason: '' };
  }

  const normalizedCategory = rawModType ? mapMaterialTypeToCourseModule(rawModType) : '';
  if (normalizedCategory && !RESTRICTED_REATTEMPT_TEST_CATEGORIES.has(normalizedCategory)) {
    return { allowed: true, reason: '' };
  }

  // Enforce Special Course / Module permission: reattempts are ONLY allowed in sections unlocked by the user's bought plan
  if (normalizedCategory && SPECIAL_COURSE_MODULE_KEYS.includes(normalizedCategory) && !isMaterialModuleAllowedForUser(userObj, normalizedCategory)) {
    return {
      allowed: false,
      reason: `Reattempts are only allowed in sections opened by your plan. ${getSpecialCourseLabel(normalizedCategory)} is not included in your current plan.`,
    };
  }

  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  const isDateStringExpired = (rawVal: unknown): boolean => {
    const s = String(rawVal ?? '').trim();
    if (!s || s === '-') return false;
    const expIso = normalizeDateYmdLocal(s);
    const validMs = /^\d{4}-\d{2}-\d{2}$/.test(expIso)
      ? Date.parse(`${expIso}T23:59:59`)
      : Date.parse(s);
    return !Number.isNaN(validMs) && validMs < nowMs;
  };

  const enrollExpired = Boolean(
    userObj &&
      isDateStringExpired(
        userObj.enrollmentValidUntil ??
          (userObj as Record<string, unknown>).EnrollmentValidUntil ??
          userObj.BatchValidUntil ??
          '',
      ),
  );

  const userPaidBatches = enrollExpired
    ? []
    : normalizeBatchList(
        input.userAssignedBatches !== undefined
          ? input.userAssignedBatches
          : (userObj?.batch ?? userObj?.Batch ?? ''),
      ).filter((b) => !GENERIC_FREE_OR_ALL_BATCH_TOKENS.has(b.toLowerCase()));

  const memberActive =
    roleStr === 'member' &&
    Boolean(userObj) &&
    !isDateStringExpired(
      userObj?.membershipValidUntil ??
        (userObj as Record<string, unknown> | null)?.MembershipValidUntil ??
        userObj?.validUntil ??
        userObj?.ValidUntil ??
        userObj?.BatchValidUntil ??
        '',
    );

  const rawTarget =
    input.materialTargetBatch ??
    input.material?.TargetBatch ??
    input.material?.targetBatch ??
    input.material?.Batch ??
    input.material?.batch ??
    '';

  const specificPaidBatches = normalizeBatchList(rawTarget).filter(
    (b) => !GENERIC_FREE_OR_ALL_BATCH_TOKENS.has(b.toLowerCase()),
  );

  // Uploaded for Free Batch (RP-Trail) or All Batches (ALL):
  // - Unlocked for reattempt if the user holds an active paid batch or active Member plan where this section is opened.
  // - 1 attempt only for pure Free-Tier users (RP-Trail only, no active paid batch or Member plan).
  if (specificPaidBatches.length === 0) {
    if (userPaidBatches.length > 0 || memberActive) {
      return { allowed: true, reason: '' };
    }
    return {
      allowed: false,
      reason:
        'Only 1 attempt is allowed on Free Tier. Enroll in a batch or Member plan that unlocks this section to get unlimited reattempts across your batch, Free Batch (RP-Trial), and All-Batch tests.',
    };
  }

  const userPaidSet = new Set(userPaidBatches.map((b) => b.toLowerCase()));
  const directlyContainedInBoughtBatch = specificPaidBatches.some((tb) => userPaidSet.has(tb.toLowerCase()));
  if (directlyContainedInBoughtBatch) {
    return { allowed: true, reason: '' };
  }

  // Active paid Member pass whose scope/included batches cover at least one of specificPaidBatches
  if (memberActive && userObj && isMemberAllowedForMaterialBatch(userObj, specificPaidBatches, input.batchCreatedAtMap || undefined, nowMs)) {
    return { allowed: true, reason: '' };
  }

  return {
    allowed: false,
    reason: `Reattempts are only unlocked when your bought batch includes this test (${specificPaidBatches.join(', ')}). Free Tier & outside-batch materials allow 1 attempt.`,
  };
}

export type StaffWorkMode = 'WFH' | '';

/**
 * Normalizes staff work mode values for online-only remote operations.
 * Any non-empty legacy mode alias (Online/Home/Office/Offline/Hybrid/Both) normalizes to WFH.
 */
export function normalizeStaffWorkMode(rawMode: unknown): StaffWorkMode {
  const s = String(rawMode ?? '').trim();
  if (!s || s === '-') return '';
  if (/^(wfh|home|online|work\s*from\s*home|remote|office|offline|hybrid|both)$/i.test(s)) return 'WFH';
  return '';
}






