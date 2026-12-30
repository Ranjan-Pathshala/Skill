/**
 * Centralized Role-Based Access Control (RBAC) & Ownership Guard
 *
 * Single source of truth for the four authenticated roles:
 *   - superadmin : Full platform authority (system settings, role promotion, backups, keys, tab permissions)
 *   - admin      : Academic & operations management (materials, live tests, batches, books, student directory)
 *   - member     : Multi-batch premium learner / monitor with configured batch scope
 *   - user       : Standard student learner (paid batch modules + 1-attempt Free/RP-Trail access across other tabs)
 *   - guest      : Unauthenticated visitor (auth screen + public stats/banners only)
 */

export type PortalRole = 'superadmin' | 'admin' | 'member' | 'user' | 'guest';

export interface RbacUserLike {
  userId?: string;
  UserID?: string;
  id?: string;
  role?: string;
  Role?: string;
  batch?: string;
  Batch?: string;
  adminPermissions?: string[] | string;
  studentTabPermissions?: string[] | string;
  isBatchMonitor?: boolean;
  preferences?: Record<string, unknown>;
}

/**
 * Superadmin-exclusive server & UI capabilities.
 * Regular admins cannot elevate roles, edit system maintenance/keys, purge data, or change student tab locks.
 */
export const SUPERADMIN_ONLY_ACTIONS: ReadonlySet<string> = new Set([
  'updateUserRoleStatus',
  'createSpreadsheetBackup',
  'saveSettings',
  'updateMaintenanceSettings',
  'saveTelegramWebhookConfig',
  'configureSystemAutomationTriggers',
  'saveContentAutoDeletePolicy',
  'archiveOldTestHistoryRows',
  'archiveOldActivityLogs',
  'setupDailyDigestTrigger',
  'setupAutoDeleteMaterialsTrigger',
  'setupMonthlyActivityArchivalTrigger',
  'updateStudentTabPermissions',
  'deleteMaterial',
  'bulkDeleteMaterials',
  'deleteBook',
  'purgeExpiredMaterials',
  'manageSubtab',
  'saveBookCoupons',
  'saveEvaluationRules',
  'saveStaffSecuritySettings',
  'revokeUnpaidStaffBatches',
  'resolveOverdueStaffShift',
  'getTeamAccountabilitySummary',
  'emptyServerTrashBin',
  'cleanupOldVerifiedProofs',
  'getBackendDiagErrors',
  'clearBackendDiagErrors',
  'getSheetCellBudget',
]);

/**
 * Actions requiring Admin or Superadmin authorization.
 */
export const ADMIN_AND_ABOVE_ACTIONS: ReadonlySet<string> = new Set([
  'getAdminData',
  'uploadMaterial',
  'bulkUpdateMaterials',
  'updateMaterial',
  'adminReplyFeedback',
  'updateMemberAccessScope',
  'updateUserBatch',
  'bulkUpdateUserBatches',
  'appointBatchMonitor',
  'updateBannerSettings',
  'updateDashboardCustomBanner',
  'updateDateSpecificBanners',
  'saveScheduledLiveTests',
  'saveInstituteBatches',
  'renameInstituteBatch',
  'toggleBatchEnrollment',
  'sendDailyCategoryTestReport',
  'saveFeeInstallmentRecord',
  'getFeeInstallmentLedger',
  'saveFeeConfig',
  'verifyFeePayment',
  'bulkOnboardStudentsCsv',
  'sendTelegramBatchWebhookAlert',
  'sendTelegramAlert',
  'lockUserDevices',
  'adminUpdateUserDetails',
  'applyEnrollmentValidity',
  'getAdminLiveTestRanks',
  'publishLiveTestRankList',
  'saveLiveRankAutoConfig',
  'sendBulkVerificationReminders',
  'uploadAudioToDrive',
  'uploadImageToDrive',
  'uploadFileToDrive',
  'saveBatchValidityMap',
  'getFreeHostHealthAndQuota',
  'getActivityArchivalStatus',
  'dispatchLiveTestAutoReminder',
  'getSystemAutomationStatus',
  'reviewShorthandPad',
  'deleteShorthandPad',
  'resolveOutlineRequest',
  'replyWordOutlineRequest',
  'saveBook',
  'updateBookOrderStatus',
  'saveBookOrderTracking',
  'bulkSaveBookOrderTracking',
  'saveBlockedPinZones',
  'reviewBookRefund',
  'saveLiveClasses',
  'bulkPromoteBatchUsers',
  'getAdminSuitePrefs',
  'saveAdminSuitePrefs',
  'getLiveTestReminders',
  'getStaffSecuritySettings',
  'sendCommunityJoinInvites',
  'sendPlanExpiryRemindersNow',
  'getSharedHolidays',
  'saveSharedHoliday',
  'deleteSharedHoliday',
  'getServerTrashBin',
  'pushServerTrashItem',
  'restoreServerTrashItem',
  'getSharedQuickReplies',
  'saveSharedQuickReplies',
  'getPeriodicEmailSettings',
  'savePeriodicEmailSettings',
  'queuePeriodicStudentReports',
  'processEmailQueueBatch',
  'getEmailQueueStatus',
  'getSheetHealthStats',
  'checkMediaLinksHealth',
  'saveShiftHandoverNote',
  'getShiftHandoverNotes',
  'getAdmissionLeads',
  'updateAdmissionLeadStatus',
  'getBackendDiagErrors',
  'clearBackendDiagErrors',
  'saveDispatchPauseNotice',
  'getSheetCellBudget',
  'getBookRestockInterest',
]);

export const ALL_PORTAL_ROUTE_TABS: ReadonlySet<string> = new Set([
  'auth',
  'dashboard',
  'batchhub',
  'batch-leaderboard',
  'attendance-matrix',
  'planner-goals',
  'livetests',
  'books',
  'videocourse',
  'words',
  'weak-vault',
  'pdf',
  'audio',
  'pitman',
  'learningtyping',
  'typingtest',
  'cbttest',
  'cbt-revision',
  'test',
  'feedback',
  'buy-plans',
  'profile',
  'admin',
]);

export const PUBLIC_ROUTE_TABS: ReadonlySet<string> = new Set([
  'auth',
]);

export const ADMIN_ROUTE_TABS: ReadonlySet<string> = new Set([
  'admin',
]);

export function normalizePortalRole(rawRole: unknown): PortalRole {
  const r = String(rawRole || '').trim().toLowerCase();
  if (r === 'superadmin') return 'superadmin';
  if (r === 'admin') return 'admin';
  if (r === 'member') return 'member';
  if (r === 'user' || r === 'student' || r === 'monitor' || r === 'batch_monitor') return 'user';
  return 'guest';
}

export function getUserRole(user: RbacUserLike | null | undefined): PortalRole {
  if (!user) return 'guest';
  return normalizePortalRole(user.role || user.Role);
}

export function isSuperadminUser(user: RbacUserLike | null | undefined): boolean {
  return getUserRole(user) === 'superadmin';
}

export function isAdminOrAboveUser(user: RbacUserLike | null | undefined): boolean {
  const role = getUserRole(user);
  return role === 'admin' || role === 'superadmin';
}


export function isAuthenticatedPortalUser(user: RbacUserLike | null | undefined): boolean {
  if (!user) return false;
  const uid = String(user.userId || user.UserID || user.id || '').trim();
  const role = getUserRole(user);
  return Boolean(uid && uid.toUpperCase() !== 'GUEST' && role !== 'guest');
}

/**
 * Checks whether a user can perform a given action on the portal.
 */
export function canUserPerformAction(user: RbacUserLike | null | undefined, actionName: string): boolean {
  const cleanAction = String(actionName || '').trim();
  if (!cleanAction) return false;
  const role = getUserRole(user);
  if (SUPERADMIN_ONLY_ACTIONS.has(cleanAction)) {
    return role === 'superadmin';
  }
  if (ADMIN_AND_ABOVE_ACTIONS.has(cleanAction)) {
    if (role === 'admin' || role === 'superadmin') return true;
    if (
      (cleanAction === 'resolveOutlineRequest' || cleanAction === 'replyWordOutlineRequest') &&
      isAuthenticatedPortalUser(user) &&
      Boolean(user?.isBatchMonitor || user?.preferences?.isBatchMonitor)
    ) {
      return true;
    }
    return false;
  }
  return isAuthenticatedPortalUser(user);
}

/**
 * Strict ownership check: users/members may ONLY access their own records;
 * admins & superadmins may inspect across their authorized scope.
 */
export function canUserAccessOwnedRecord(
  user: RbacUserLike | null | undefined,
  recordOwnerId: unknown,
): boolean {
  if (!isAuthenticatedPortalUser(user)) return false;
  if (isAdminOrAboveUser(user)) return true;
  const callerId = String(user?.userId || user?.UserID || user?.id || '').trim().toLowerCase();
  const targetId = String(recordOwnerId || '').trim().toLowerCase();
  if (!callerId || !targetId) return false;
  return callerId === targetId;
}

/**
 * Route-level authorization guard for SPA views.
 */
export function canUserAccessRouteTab(
  user: RbacUserLike | null | undefined,
  tabId: string,
): { allowed: boolean; redirectTo: string; reason: string } {
  const cleanTab = String(tabId || 'dashboard').trim().toLowerCase();
  if (!ALL_PORTAL_ROUTE_TABS.has(cleanTab)) {
    return {
      allowed: false,
      redirectTo: isAuthenticatedPortalUser(user) ? 'dashboard' : 'auth',
      reason: 'Unknown route requested.',
    };
  }

  if (PUBLIC_ROUTE_TABS.has(cleanTab)) {
    return { allowed: true, redirectTo: cleanTab, reason: '' };
  }

  if (!isAuthenticatedPortalUser(user)) {
    return {
      allowed: false,
      redirectTo: 'auth',
      reason: 'Please sign in to access this section.',
    };
  }

  if (ADMIN_ROUTE_TABS.has(cleanTab)) {
    if (!isAdminOrAboveUser(user)) {
      return {
        allowed: false,
        redirectTo: 'dashboard',
        reason: 'Administrator access is required for Admin Panel.',
      };
    }
    return { allowed: true, redirectTo: cleanTab, reason: '' };
  }

  return { allowed: true, redirectTo: cleanTab, reason: '' };
}

/**
 * Determines whether a material's TargetBatch / AccessLevel qualifies as Free / RP-Trail / Public open material.
 * Used so students enrolled in a partial paid batch (e.g., CBT-only) can still access Free/RP-Trail materials
 * in other tabs for 1 attempt until they enroll in a batch covering that tab.
 */
export function isFreeTrailOpenMaterial(mat: Record<string, unknown> | null | undefined): boolean {
  if (!mat || typeof mat !== 'object') return false;
  const access = String(mat.AccessLevel || mat.accessLevel || 'public').trim().toLowerCase();
  if (
    access === 'admin' ||
    access === 'superadmin' ||
    access === 'superadmin_only' ||
    access === 'member' ||
    access === 'paid' ||
    access === 'paid_only'
  ) {
    return false;
  }

  const rawBatch = String(mat.TargetBatch || mat.targetBatch || mat.Batch || mat.batch || '').trim();
  if (!rawBatch || rawBatch === '-' || rawBatch.toLowerCase() === 'none') {
    return true;
  }
  const tokens = rawBatch
    .split(/[,;|]+/)
    .map((b) => b.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;

  return tokens.some(
    (tb) =>
      tb === 'all' ||
      tb === 'all_batches' ||
      tb === 'public' ||
      tb === 'everyone' ||
      tb === 'global' ||
      tb === 'rp-trail' ||
      tb === 'rp trail' ||
      tb === 'free' ||
      tb === 'free tier' ||
      tb === 'free batch' ||
      tb === 'trial',
  );
}
