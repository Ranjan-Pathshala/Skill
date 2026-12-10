function authorizeAllPortalPermissions() {
  // Trigger consent prompts for every Google Apps Script OAuth scope required by the portal backend
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  DriveApp.getRootFolder();
  MailApp.getRemainingDailyQuota();
  UrlFetchApp.fetch("https://api.telegram.org");
  ScriptApp.getProjectTriggers();
  Session.getEffectiveUser().getEmail();
  PropertiesService.getScriptProperties();
  CacheService.getScriptCache();
  HtmlService.createHtmlOutput("OK");
  LockService.getScriptLock();
  Utilities.newBlob("<html><body>OK</body></html>", "text/html", "perm_check.html").getAs("application/pdf");

  // Immediately create all required database sheets so the spreadsheet does not stay empty with only Sheet1
  if (!ss) {
    var fallbackId = '';
    try { fallbackId = String(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '').trim(); } catch (_pErr) {}
    if (fallbackId) {
      ss = SpreadsheetApp.openById(fallbackId);
    }
  }
  if (!ss) {
    throw new Error('No active Google Sheet found. Open your Google Sheet -> Extensions -> Apps Script, paste Code.gs there, and run authorizeAllPortalPermissions() again (or set SPREADSHEET_ID in Script Properties).');
  }
  DbConnectionManager.open();
  try {
    DbConnectionManager._ssHandle = ss;
    initSheets();
    SpreadsheetApp.flush();
  } finally {
    DbConnectionManager.close();
  }
  return 'Authorized and initialized all portal sheets successfully.';
}

function authorizeTelegram() {
  return authorizeAllPortalPermissions();
}
/**
 * Ranjan Pathshala Skill BACKEND ENGINE (Google Apps Script)
 * High-Speed API Version 3.9 (Pooled DbConnectionManager + Instant CacheService RAM Layer + Lock-Free Concurrent Reads)
 * Includes: Multi-Monitor Support (up to 3/batch), Multi-Banner Single-Line Logged-In & Logged-Out Scrolling Banners,
 * ₹0 Free / 100%-Coupon Batch Approval & Receipts, Keystroke Rhythm & Latency Heatmap Persistence,
 * Guaranteed Google Drive & Sheet Shorthand Pad Photo Storage, Content Auto-Delete Policy Sheet Persistence,
 * Lossless Fee Plans JSON Persistence with Attached Monthly/Quarterly/Annual Billing Cycles & Included Batches,
 * and Automated 90-Day Activity Logs Archival & Trigger Management.
 */

/**
 * Request-Scoped Database & Cache Connection Handle Manager
 * Prevents repeated SpreadsheetApp.getActiveSpreadsheet() & getDataRange() calls within a request,
 * tracks dirty writes, flushes pending sheet mutations before lock release, and deterministically
 * closes all handles in the `finally` block to prevent memory/handle leaks.
 */
var DbConnectionManager = {
  _ssHandle: null,
  _cacheHandle: null,
  _tz: null,
  _sheetHandles: {},
  _requestDataCache: {},
  _sheetHeaders: {},
  _isWriteLocked: false,
  _visitsCountCache: null,
  _hasDirtyWrites: false,
  _openedAt: 0,

  open: function() {
    this._openedAt = Date.now();
    this._hasDirtyWrites = false;
    this._isWriteLocked = false;
    this._visitsCountCache = null;
    this._sheetHandles = {};
    this._requestDataCache = {};
    this._sheetHeaders = {};
  },

  setWriteLocked: function(flag) {
    this._isWriteLocked = Boolean(flag);
    if (this._isWriteLocked) {
      // Clear any pre-lock cached rows so writes always read fresh live sheet data
      this._requestDataCache = {};
      this._sheetHeaders = {};
    }
  },

  isWriteLocked: function() {
    return Boolean(this._isWriteLocked);
  },

  getSpreadsheet: function() {
    if (!this._ssHandle) {
      this._ssHandle = SpreadsheetApp.getActiveSpreadsheet();
      if (!this._ssHandle) {
        try {
          var propId = String(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '').trim();
          if (propId) {
            this._ssHandle = SpreadsheetApp.openById(propId);
          }
        } catch (_spErr) {}
      }
    }
    return this._ssHandle;
  },

  getCache: function() {
    if (!this._cacheHandle) {
      try {
        this._cacheHandle = CacheService.getScriptCache();
      } catch (e) {
        this._cacheHandle = null;
      }
    }
    return this._cacheHandle;
  },

  getTimeZone: function() {
    if (!this._tz) {
      this._tz = Session.getScriptTimeZone();
    }
    return this._tz;
  },

  getSheet: function(sheetName) {
    if (!this._sheetHandles[sheetName]) {
      var ss = this.getSpreadsheet();
      this._sheetHandles[sheetName] = ss ? ss.getSheetByName(sheetName) : null;
    }
    return this._sheetHandles[sheetName];
  },

  setSheet: function(sheetName, sheetObj) {
    this._sheetHandles[sheetName] = sheetObj;
    return sheetObj;
  },

  getSheetHeaders: function(sheetName) {
    return this._sheetHeaders.hasOwnProperty(sheetName) ? this._sheetHeaders[sheetName] : null;
  },

  setSheetHeaders: function(sheetName, headers) {
    this._sheetHeaders[sheetName] = headers;
  },

  getRequestRows: function(sheetName) {
    return this._requestDataCache.hasOwnProperty(sheetName) ? this._requestDataCache[sheetName] : null;
  },

  setRequestRows: function(sheetName, rows) {
    this._requestDataCache[sheetName] = rows;
  },

  getVisitsCountCache: function() {
    return this._visitsCountCache;
  },

  setVisitsCountCache: function(val) {
    this._visitsCountCache = val;
  },

  markDirty: function(sheetName) {
    this._hasDirtyWrites = true;
    if (sheetName) {
      if (this._requestDataCache.hasOwnProperty(sheetName)) {
        delete this._requestDataCache[sheetName];
      }
      if (this._sheetHeaders.hasOwnProperty(sheetName)) {
        delete this._sheetHeaders[sheetName];
      }
      if (sheetName === 'ACTIVITY_LOGS' || sheetName === 'ACTIVITY_LOGS_ARCHIVE') {
        this._visitsCountCache = null;
      }
    }
  },

  close: function() {
    try {
      if (this._hasDirtyWrites && this._ssHandle) {
        SpreadsheetApp.flush();
      }
    } catch (flushErr) {}
    this._sheetHandles = {};
    this._requestDataCache = {};
    this._sheetHeaders = {};
    this._visitsCountCache = null;
    this._ssHandle = null;
    this._cacheHandle = null;
    this._hasDirtyWrites = false;
    this._isWriteLocked = false;
    this._openedAt = 0;
  }
};

function runWithScriptLockAndDb_(lockTimeoutMs, fn) {
  var isDirectRun = !DbConnectionManager._openedAt;
  var alreadyLocked = DbConnectionManager.isWriteLocked();
  var localLock = null;
  if (isDirectRun) {
    DbConnectionManager.open();
  }
  try {
    if (!alreadyLocked) {
      localLock = LockService.getScriptLock();
      if (!localLock.tryLock(lockTimeoutMs || 25000)) {
        return { skipped: true, reason: 'Could not acquire script lock before timeout.' };
      }
      DbConnectionManager.setWriteLocked(true);
    }
    return fn();
  } finally {
    if (localLock) {
      try {
        if (DbConnectionManager._hasDirtyWrites) SpreadsheetApp.flush();
      } catch (_fErr) {}
      DbConnectionManager.setWriteLocked(false);
    }
    if (isDirectRun) {
      try { DbConnectionManager.close(); } catch (_cErr) {}
    }
    if (localLock) {
      try { localLock.releaseLock(); } catch (_rErr) {}
    }
  }
}

function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var wantsStatus = String(params.status || params.mode || '').toLowerCase() === 'status' || String(params.status || '') === '1';
  if (!wantsStatus) {
    var htmlNames = ['Indexa', 'index', 'Index', 'portal'];
    for (var i = 0; i < htmlNames.length; i++) {
      try {
        return HtmlService.createHtmlOutputFromFile(htmlNames[i])
          .setTitle('RP Skill | Ranjan Pathshala — Stenography, Typing & CBT Portal')
          .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
          .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
      } catch (htmlNotFoundErr) {}
    }
  }
  return ContentService.createTextOutput("Ranjan Pathshala Skill Backend Running API Version 3.9 (Pooled DB Connection Handles & High-Speed Cache Enabled)");
}

// Direct server bridge for Google Apps Script HtmlService Preview / Web App deployments (google.script.run)
function rpClientApiBridge(action, payload) {
  return dispatchPortalAction(action, payload || {});
}

// Write mutations acquire a script lock; read requests run lock-free in parallel!
var WRITE_ACTIONS = {
  'login': true,
  'logActivity': true,
  'sendCommunityJoinInvites': true,
  'signup': true,
  'logout': true,
  'forgetPassword': true,
  'verifyMfaOtp': true,
  'verifyWhatsAppOtp': true,
  'updateProfile': true,
  'uploadMaterial': true,
  'deleteMaterial': true,
  'updateMaterial': true,
  'submitFeedback': true,
  'adminReplyFeedback': true,
  'updateUserRoleStatus': true,
  'updateUserBatch': true,
  'bulkUpdateUserBatches': true,
  'appointBatchMonitor': true,
  'saveBatchGroupMessage': true,
  'replyBatchGroupMessage': true,
  'deleteBatchGroupMessage': true,
  'manageSubtab': true,
  'updateBannerSettings': true,
  'updateDashboardCustomBanner': true,
  'updateDateSpecificBanners': true,
  'saveScheduledLiveTests': true,
  'saveInstituteBatches': true,
  'updateMaintenanceSettings': true,
  'saveTestHistory': true,
  'saveEvaluationRules': true,
  'saveDailyGoalProgress': true,
  'saveUserEngagementSession': true,
  'syncUserCloudState': true,
  'createSpreadsheetBackup': true,
  'sendBatchDigestEmail': true,
  'sendDailyCategoryTestReport': true,
  'setupDailyDigestTrigger': true,
  'archiveOldTestHistoryRows': true,
  'saveFeeInstallmentRecord': true,
  'recordGranularAuditDiff': true,
  'bulkOnboardStudentsCsv': true,
  'sendTelegramBatchWebhookAlert': true,
  'saveTelegramWebhookConfig': true,
  'saveFranchiseBranches': true,
  'saveSettings': true,
  'voteBatchPoll': true,
  'lockUserDevices': true,
  'submitOutlineRequest': true,
  'applyEnrollmentValidity': true,
  'sendBulkVerificationReminders': true,
  'updateOwnContactBeforeVerify': true,
  'sendMobileVerificationOtp': true,
  'verifyMobileOtp': true,
  'resolveOutlineRequest': true,
  'replyWordOutlineRequest': true,
  'saveWhatsAppGatewayConfig': true,
  'uploadAudioToDrive': true,
  'uploadImageToDrive': true,
  'uploadFileToDrive': true,
  'uploadShorthandPad': true,
  'reviewShorthandPad': true,
  'deleteShorthandPad': true,
  'saveShorthandPadAnnotation': true,
  'saveBatchValidityMap': true,
  'saveParentDetails': true,
  'saveFeeConfig': true,
  'submitStudentFeePayment': true,
  'verifyFeePayment': true,
  'updateMemberAccessScope': true,
  'adminUpdateUserDetails': true,
  'bulkDeleteMaterials': true,
  'purgeExpiredMaterials': true,
  'saveContentAutoDeletePolicy': true,
  'setupAutoDeleteMaterialsTrigger': true,
  'sendWeeklyReportToAll': true,
  'archiveOldActivityLogs': true,
  'setupMonthlyActivityArchivalTrigger': true,
  'renameInstituteBatch': true,
  'toggleBatchEnrollment': true,
  'saveWeeklyStudyPlanner': true,
  'dispatchLiveTestAutoReminder': true,
  'publishLiveTestRankList': true,
  'saveWeeklyErrorTrend': true,
  'sendScorecardPdf': true,
  'configureSystemAutomationTriggers': true,
  'saveLiveRankAutoConfig': true,
  'saveExamDraft': true,
  'clearExamDraft': true,
  'saveMandatoryMobileVerificationSetting': true,
  'saveBook': true,
  'deleteBook': true,
  'submitBookOrder': true,
  'updateBookOrderStatus': true
};

function formatAlertTitleCase_(rawText) {
  var raw = String(rawText === undefined || rawText === null ? '' : rawText);
  if (!raw.trim()) return raw;
  var parts = raw.split(/(\s+)/);
  for (var i = 0; i < parts.length; i++) {
    var seg = parts[i];
    if (!seg || /^\s+$/.test(seg)) continue;
    if (/^(https?:\/\/|www\.|mailto:|tel:|upi:\/\/)/i.test(seg) || /[^\s@]+@[^\s@]+\.[^\s@]+/.test(seg)) {
      continue;
    }
    if (/^[^a-zA-Z]*\d+(?:[.,:]\d+)*(?:s|ms|m|h|d|w|px|x|st|nd|rd|th|%)?[^a-zA-Z]*$/i.test(seg)) {
      continue;
    }
    seg = seg.replace(/(^|[/(\[{"'—–-])([a-z])/g, function(_m, lead, ch) {
      return lead + ch.toUpperCase();
    });
    seg = seg.replace(/^([^a-zA-Z\d]*?)([a-z])/, function(_m, lead, ch) {
      return lead + ch.toUpperCase();
    });
    parts[i] = seg;
  }
  return parts.join('');
}

function normalizeResponseAlertStrings_(resp) {
  if (!resp || typeof resp !== 'object') return resp;
  if (typeof resp.message === 'string' && resp.message.trim()) {
    resp.message = formatAlertTitleCase_(resp.message);
  }
  if (typeof resp.error === 'string' && resp.error.trim()) {
    resp.error = formatAlertTitleCase_(resp.error);
  }
  return resp;
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return ContentService.createTextOutput(JSON.stringify(normalizeResponseAlertStrings_({ success: false, message: 'Invalid Payload Received.' })))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var requestData = JSON.parse(e.postData.contents);
    var response = normalizeResponseAlertStrings_(dispatchPortalAction(requestData.action, requestData.payload || {}));
    return ContentService.createTextOutput(JSON.stringify(response))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify(normalizeResponseAlertStrings_({ success: false, message: 'Server Exception: ' + error.toString() })))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function dispatchPortalAction(action, payload) {
  var lock = null;
  DbConnectionManager.open();
  try {
    action = String(action || '').trim();
    payload = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
    var response = {};

    // Deduplicate non-read, non-auth actions carrying a client _requestId.
    // NEVER deduplicate authentication/OTP actions and NEVER pre-cache { success: true } before handler execution!
    var NO_DEDUP_ACTIONS = {
      'login': true,
      'signup': true,
      'logout': true,
      'verifyMfaOtp': true,
      'verifyMobileOtp': true,
      'verifyWhatsAppOtp': true,
      'forgetPassword': true,
      'updateProfile': true,
      'sendMfaOtp': true,
      'sendMobileVerificationOtp': true,
      'sendWhatsAppOtp': true
    };
    var reqDedupId = String((payload && payload._requestId) || '').trim();
    var dedupCacheKey = (reqDedupId && WRITE_ACTIONS[action] && !NO_DEDUP_ACTIONS[action])
      ? ('REQ_DEDUP_' + action + '_' + reqDedupId.slice(0, 64))
      : '';
    var inProgCacheKey = dedupCacheKey ? ('REQ_INPROG_' + action + '_' + reqDedupId.slice(0, 64)) : '';
    if (dedupCacheKey) {
      try {
        var dedupCache = DbConnectionManager.getCache();
        if (dedupCache) {
          var prevCachedReply = dedupCache.get(dedupCacheKey);
          if (prevCachedReply) {
            try {
              var parsedDup = JSON.parse(prevCachedReply);
              if (parsedDup && parsedDup.success === true) {
                parsedDup.deduplicated = true;
                return parsedDup;
              }
            } catch (_dpErr) {}
          }
          if (inProgCacheKey && dedupCache.get(inProgCacheKey) === '1') {
            return { success: false, inProgress: true, deduplicated: true, message: 'Previous request is still processing. Please wait a moment.' };
          }
          if (inProgCacheKey) dedupCache.put(inProgCacheKey, '1', 35);
        }
      } catch (_dcErr) {}
    }

    // Acquire lock ONLY for write operations so concurrent student reads never block or timeout
    if (WRITE_ACTIONS[action]) {
      lock = LockService.getScriptLock();
      if (!lock.tryLock(12000)) {
        return { success: false, message: 'Server Busy Now... Please Try Again Shortly.' };
      }
      DbConnectionManager.setWriteLocked(true);
    }

    if (!DbConnectionManager.getSpreadsheet()) {
      return { success: false, message: 'Google Sheet not linked to Apps Script. Open Extensions -> Apps Script from inside your Google Sheet (or set SPREADSHEET_ID in Script Properties) and redeploy.' };
    }

    initSheetsOnce();

    // Enforce strict server-side session authentication & RBAC on all protected actions
    var PUBLIC_OR_AUTH_ACTIONS = {
      'login': true,
      'signup': true,
      'logout': true,
      'forgetPassword': true,
      'sendMfaOtp': true,
      'verifyMfaOtp': true,
      'sendWhatsAppOtp': true,
      'verifyWhatsAppOtp': true,
      'getPublicStats': true,
      'getHelpContacts': true,
      'getEvaluationRules': true,
      'getFranchiseBranches': true,
      'getFeeConfig': true,
      'getMaterials': true,
      'verifySession': true,
      'verifySessionToken': true,
      'getMandatoryMobileVerificationSetting': true,
      'getBooks': true
    };
    var ADMIN_ONLY_ACTIONS = {
      'getAdminData': true,
      'uploadMaterial': true,
      'deleteMaterial': true,
      'updateMaterial': true,
      'adminReplyFeedback': true,
      'updateUserRoleStatus': true,
      'updateMemberAccessScope': true,
      'updateUserBatch': true,
      'bulkUpdateUserBatches': true,
      'appointBatchMonitor': true,
      'manageSubtab': true,
      'updateBannerSettings': true,
      'updateDashboardCustomBanner': true,
      'updateDateSpecificBanners': true,
      'saveScheduledLiveTests': true,
      'saveInstituteBatches': true,
      'updateMaintenanceSettings': true,
      'saveEvaluationRules': true,
      'createSpreadsheetBackup': true,
      'setupDailyDigestTrigger': true,
      'sendDailyCategoryTestReport': true,
      'sendWeeklyReportToAll': true,
      'archiveOldTestHistoryRows': true,
      'saveFeeInstallmentRecord': true,
      'getFeeInstallmentLedger': true,
      'saveFeeConfig': true,
      'verifyFeePayment': true,
      'recordGranularAuditDiff': true,
      'getGranularAuditDiffs': true,
      'bulkOnboardStudentsCsv': true,
      'sendTelegramBatchWebhookAlert': true,
      'saveTelegramWebhookConfig': true,
      'saveFranchiseBranches': true,
      'saveSettings': true,
      'lockUserDevices': true,
      'bulkDeleteMaterials': true,
      'purgeExpiredMaterials': true,
      'saveContentAutoDeletePolicy': true,
      'setupAutoDeleteMaterialsTrigger': true,
      'adminUpdateUserDetails': true,
      'applyEnrollmentValidity': true,
      'getAdminLiveTestRanks': true,
      'sendBulkVerificationReminders': true,
      'uploadAudioToDrive': true,
      'uploadImageToDrive': true,
      'uploadFileToDrive': true,
      'saveBatchValidityMap': true,
      'saveWhatsAppGatewayConfig': true,
      'getWhatsAppGatewayConfig': true,
      'archiveOldActivityLogs': true,
      'getActivityArchivalStatus': true,
      'setupMonthlyActivityArchivalTrigger': true,
      'renameInstituteBatch': true,
      'toggleBatchEnrollment': true,
      'dispatchLiveTestAutoReminder': true,
      'getSystemAutomationStatus': true,
      'configureSystemAutomationTriggers': true,
      'publishLiveTestRankList': true,
      'saveLiveRankAutoConfig': true,
      'saveMandatoryMobileVerificationSetting': true,
      'reviewShorthandPad': true,
      'deleteShorthandPad': true,
      'resolveOutlineRequest': true,
      'replyWordOutlineRequest': true,
      'sendCommunityJoinInvites': true,
      'saveBook': true,
      'deleteBook': true,
      'getBookOrders': true,
      'updateBookOrderStatus': true
    };
    var SUPERADMIN_ONLY_ACTIONS = {
      'createSpreadsheetBackup': true,
      'saveSettings': true,
      'updateMaintenanceSettings': true,
      'saveTelegramWebhookConfig': true,
      'saveWhatsAppGatewayConfig': true,
      'saveFranchiseBranches': true,
      'configureSystemAutomationTriggers': true,
      'saveContentAutoDeletePolicy': true,
      'purgeExpiredMaterials': true,
      'saveMandatoryMobileVerificationSetting': true,
      'archiveOldTestHistoryRows': true,
      'archiveOldActivityLogs': true,
      'setupDailyDigestTrigger': true,
      'setupAutoDeleteMaterialsTrigger': true,
      'setupMonthlyActivityArchivalTrigger': true
    };
    var SELF_SCOPED_USER_ACTIONS = {
      'updateProfile': true,
      'logActivity': true,
      'syncUserCloudState': true,
      'saveWeeklyStudyPlanner': true,
      'saveDailyGoalProgress': true,
      'getDailyGoalProgress': true,
      'saveTestHistory': true,
      'sendScorecardPdf': true,
      'getTestHistory': true,
      'getUserHistory': true,
      'getTestHistoryDetail': true,
      'getFeedbackHistory': true,
      'saveUserEngagementSession': true,
      'uploadShorthandPad': true,
      'updateOwnContactBeforeVerify': true,
      'sendMobileVerificationOtp': true,
      'verifyMobileOtp': true,
      'saveParentDetails': true,
      'submitStudentFeePayment': true,
      'validateFeeCoupon': true,
      'getFeeLedger': true,
      'getStreamRecord': true,
      'submitFeedback': true,
      'voteBatchPoll': true,
      'getLiveTestReminders': true,
      'saveWeeklyErrorTrend': true,
      'getWeeklyErrorTrend': true,
      'saveExamDraft': true,
      'getExamDraft': true,
      'clearExamDraft': true,
      'submitBookOrder': true,
      'getBookOrders': true
    };

    var isGuestSafeStream = (action === 'getStreamRecord' && String((payload && payload.collection) || '').toLowerCase().trim() === 'materials');
    if (!PUBLIC_OR_AUTH_ACTIONS[action] && !isGuestSafeStream) {
      var checkUid = String((payload && (payload.authUserId || payload.requesterId || payload.userId)) || '').trim();
      var checkTok = String((payload && (payload.authSessionToken || payload.sessionToken)) || '').trim();
      if (!checkUid || !checkTok || checkUid === 'GUEST' || checkUid === 'ADMIN' || checkUid === 'SUPERADMIN') {
        return {
          success: false,
          valid: false,
          sessionInvalid: true,
          unauthorized: true,
          message: 'Authentication Required. Please Sign In To Access This Feature.'
        };
      }
      var lockCheck = handleVerifySessionToken({
        userId: checkUid,
        sessionToken: checkTok,
        deviceId: payload.deviceId || payload.authDeviceId || '',
        strictAuth: true
      });
      if (!lockCheck || lockCheck.valid !== true) {
        return lockCheck || {
          success: false,
          valid: false,
          sessionInvalid: true,
          message: 'Invalid Or Expired Session. Please Sign In Again.'
        };
      }
      var verifiedRole = String(lockCheck.userRole || 'user').toLowerCase().trim();
      var isVerifiedSuperadmin = (verifiedRole === 'superadmin');
      var isVerifiedAdmin = (verifiedRole === 'admin' || isVerifiedSuperadmin);
      payload._verifiedUserId = checkUid;
      payload._verifiedRole = verifiedRole;
      payload.requesterId = checkUid;
      payload.authUserId = checkUid;
      if (SUPERADMIN_ONLY_ACTIONS[action] && !isVerifiedSuperadmin) {
        handleLogActivity({
          userId: checkUid,
          userName: String(payload.requesterName || checkUid),
          activityType: 'SECURITY_VIOLATION',
          details: 'Blocked unauthorized attempt to call superadmin action [' + action + '] by role [' + verifiedRole + '].'
        });
        return {
          success: false,
          unauthorized: true,
          message: 'Forbidden: Superadmin Authorization Is Required For This Operation.'
        };
      }
      var requiresAdmin = Boolean(ADMIN_ONLY_ACTIONS[action] && action !== 'getBookOrders') || (action === 'sendBatchDigestEmail' && !(payload && payload.parentEmail));
      if (requiresAdmin && !isVerifiedAdmin) {
        handleLogActivity({
          userId: checkUid,
          userName: String(payload.requesterName || checkUid),
          activityType: 'SECURITY_VIOLATION',
          details: 'Blocked unauthorized attempt to call admin action [' + action + '] by role [' + verifiedRole + '].'
        });
        return {
          success: false,
          unauthorized: true,
          message: 'Forbidden: Administrator Authorization Is Required For This Operation.'
        };
      }

      // Prevent horizontal privilege escalation (IDOR) on self-scoped user actions
      if (SELF_SCOPED_USER_ACTIONS[action] && !isVerifiedAdmin) {
        payload.userId = checkUid;
      }
    }

    switch (action) {
      case 'saveExamDraft':
        response = handleSaveExamDraft(payload);
        break;
      case 'getExamDraft':
        response = handleGetExamDraft(payload);
        break;
      case 'clearExamDraft':
        response = handleClearExamDraft(payload);
        break;
      case 'getMandatoryMobileVerificationSetting':
        response = handleGetMandatoryMobileVerificationSetting(payload);
        break;
      case 'saveMandatoryMobileVerificationSetting':
        response = handleSaveMandatoryMobileVerificationSetting(payload);
        break;
      case 'signup':
        response = handleSignup(payload);
        break;
      case 'login':
        response = handleLogin(payload);
        break;
      case 'logout':
        response = handleLogout(payload);
        break;
      case 'forgetPassword':
        response = handleForgetPassword(payload);
        break;
      case 'updateProfile':
        response = handleUpdateProfile(payload);
        break;
      case 'getDashboardData':
        response = handleGetDashboardData(payload);
        break;
      case 'getPublicStats':
        response = handleGetPublicStats(payload);
        break;
      case 'getMaterials':
        response = handleGetMaterials(payload);
        break;
      case 'uploadMaterial':
        response = handleUploadMaterial(payload);
        break;
      case 'deleteMaterial':
        response = handleDeleteMaterial(payload);
        break;
      case 'bulkDeleteMaterials':
        response = handleBulkDeleteMaterials(payload);
        break;
      case 'purgeExpiredMaterials':
        response = handlePurgeExpiredMaterials(payload);
        break;
      case 'saveContentAutoDeletePolicy':
        response = handleSaveContentAutoDeletePolicy(payload);
        break;
      case 'setupAutoDeleteMaterialsTrigger':
        response = handleSetupAutoDeleteMaterialsTrigger(payload);
        break;
      case 'updateMaterial':
        response = handleUpdateMaterial(payload);
        break;
      case 'logActivity':
        response = handleLogActivity(payload);
        break;
      case 'submitFeedback':
        response = handleSubmitFeedback(payload);
        break;
      case 'getFeedbackHistory':
        response = handleGetFeedbackHistory(payload);
        break;
      case 'adminReplyFeedback':
        response = handleAdminReplyFeedback(payload);
        break;
      case 'getAdminData':
        response = handleGetAdminData(payload);
        break;
      case 'adminUpdateUserDetails':
        response = handleAdminUpdateUserDetails(payload);
        break;
      case 'updateUserRoleStatus':
      case 'updateUserBatch':
        response = handleUpdateUserRoleStatus(payload);
        break;
      case 'bulkUpdateUserBatches':
        response = handleBulkUpdateUserBatches(payload);
        break;
      case 'appointBatchMonitor':
        response = handleAppointBatchMonitor(payload);
        break;
      case 'saveBatchGroupMessage':
        response = handleSaveBatchGroupMessage(payload);
        break;
      case 'replyBatchGroupMessage':
        response = handleReplyBatchGroupMessage(payload);
        break;
      case 'getBatchGroupMessages':
        response = handleGetBatchGroupMessages(payload);
        break;
      case 'deleteBatchGroupMessage':
        response = handleDeleteBatchGroupMessage(payload);
        break;
      case 'voteBatchPoll':
        response = handleVoteBatchPoll(payload);
        break;
      case 'lockUserDevices':
        response = handleLockUserDevices(payload);
        break;
      case 'submitOutlineRequest':
        response = handleSubmitOutlineRequest(payload);
        break;
      case 'getOutlineRequests':
      case 'getWordOutlineRequests':
        response = handleGetOutlineRequests(payload);
        break;
      case 'resolveOutlineRequest':
      case 'replyWordOutlineRequest':
        response = handleResolveOutlineRequest(payload);
        break;
      case 'saveWhatsAppGatewayConfig':
        response = handleSaveWhatsAppGatewayConfig(payload);
        break;
      case 'getWhatsAppGatewayConfig':
        response = handleGetWhatsAppGatewayConfig(payload);
        break;
      case 'manageSubtab':
        response = handleManageSubtab(payload);
        break;
      case 'updateBannerSettings':
        response = handleUpdateBannerSettings(payload);
        break;
      case 'updateDashboardCustomBanner':
        response = handleUpdateDashboardCustomBanner(payload);
        break;
      case 'updateDateSpecificBanners':
        response = handleUpdateDateSpecificBanners(payload);
        break;
      case 'saveScheduledLiveTests':
        response = handleSaveScheduledLiveTests(payload);
        break;
      case 'saveInstituteBatches':
        response = handleSaveInstituteBatches(payload);
        break;
      case 'renameInstituteBatch':
        response = handleRenameInstituteBatch(payload);
        break;
      case 'toggleBatchEnrollment':
        response = handleToggleBatchEnrollment(payload);
        break;
      case 'saveWeeklyStudyPlanner':
        response = handleSaveWeeklyStudyPlanner(payload);
        break;
      case 'dispatchLiveTestAutoReminder':
        response = handleDispatchLiveTestAutoReminder(payload);
        break;
      case 'getLiveTestReminders':
        response = handleGetLiveTestReminders(payload);
        break;
      case 'saveWeeklyErrorTrend':
        response = handleSaveWeeklyErrorTrend(payload);
        break;
      case 'getWeeklyErrorTrend':
        response = handleGetWeeklyErrorTrend(payload);
        break;
      case 'updateMaintenanceSettings':
        response = handleUpdateMaintenanceSettings(payload);
        break;
      case 'saveTestHistory':
        response = handleSaveTestHistory(payload);
        break;
      case 'getTestHistory':
        response = handleGetTestHistory(payload);
        break;
      case 'saveEvaluationRules':
        response = handleSaveEvaluationRules(payload);
        break;
      case 'getEvaluationRules':
        response = handleGetEvaluationRules(payload);
        break;
      case 'getDriveFileBase64':
        response = handleGetDriveFileBase64(payload);
        break;
      case 'getHelpContacts':
        response = handleGetHelpContacts(payload);
        break;
      case 'verifySession':
      case 'verifySessionToken':
        response = handleVerifySessionToken(payload);
        break;
      case 'saveDailyGoalProgress':
        response = handleSaveDailyGoalProgress(payload);
        break;
      case 'getDailyGoalProgress':
        response = handleGetDailyGoalProgress(payload);
        break;
      case 'sendMfaOtp':
        response = handleSendMfaOtp(payload);
        break;
      case 'verifyMfaOtp':
        response = handleVerifyMfaOtp(payload);
        break;
      case 'sendWhatsAppOtp':
        response = handleSendWhatsAppOtp(payload);
        break;
      case 'verifyWhatsAppOtp':
        response = handleVerifyWhatsAppOtp(payload);
        break;
      case 'syncUserCloudState':
        response = handleSyncUserCloudState(payload);
        break;
      case 'createSpreadsheetBackup':
        response = handleCreateSpreadsheetBackup(payload);
        break;
      case 'sendBatchDigestEmail':
        response = handleSendBatchDigestEmail(payload);
        break;
      case 'sendDailyCategoryTestReport':
        response = handleSendDailyCategoryTestReport(payload);
        break;
      case 'setupDailyDigestTrigger':
        response = handleSetupDailyDigestTrigger(payload);
        break;
      case 'sendWeeklyReportToAll':
        response = handleSendWeeklyReportToAll(payload);
        break;
      case 'archiveOldTestHistoryRows':
        response = handleArchiveOldTestHistoryRows(payload);
        break;
      case 'saveFeeInstallmentRecord':
        response = handleSaveFeeInstallmentRecord(payload);
        break;
      case 'getFeeInstallmentLedger':
        response = handleGetFeeInstallmentLedger(payload);
        break;
      case 'getGranularAuditDiffs':
        response = handleGetGranularAuditDiffs(payload);
        break;
      case 'bulkOnboardStudentsCsv':
        response = handleBulkOnboardStudentsCsv(payload);
        break;
      case 'sendTelegramBatchWebhookAlert':
        response = handleSendTelegramBatchWebhookAlert(payload);
        break;
      case 'sendScorecardPdf':
        response = handleSendScorecardPdf(payload);
        break;
      case 'saveTelegramWebhookConfig':
        response = handleSaveTelegramWebhookConfig(payload);
        break;
      case 'saveLiveRankAutoConfig':
        response = handleSaveLiveRankAutoConfig(payload);
        break;
      case 'saveFranchiseBranches':
        response = handleSaveFranchiseBranches(payload);
        break;
      case 'getFranchiseBranches':
        response = handleGetFranchiseBranches(payload);
        break;
      case 'saveSettings':
        response = handleSaveSettings(payload);
        break;
      case 'uploadShorthandPad':
        response = handleUploadShorthandPad(payload);
        break;
      case 'getShorthandPads':
        response = handleGetShorthandPads(payload);
        break;
      case 'reviewShorthandPad':
        response = handleReviewShorthandPad(payload);
        break;
      case 'deleteShorthandPad':
        response = handleDeleteShorthandPad(payload);
        break;
      case 'applyEnrollmentValidity':
        response = handleApplyEnrollmentValidity(payload);
        break;
      case 'getAdminLiveTestRanks':
        response = handleGetAdminLiveTestRanks(payload);
        break;
      case 'publishLiveTestRankList':
        response = handlePublishLiveTestRankList(payload);
        break;
      case 'updateOwnContactBeforeVerify':
        response = handleUpdateOwnContactBeforeVerify(payload);
        break;
      case 'sendMobileVerificationOtp':
        response = handleSendMobileVerificationOtp(payload);
        break;
      case 'verifyMobileOtp':
        response = handleVerifyMobileOtp(payload);
        break;
      case 'sendBulkVerificationReminders':
        response = handleSendBulkVerificationReminders(payload);
        break;
      case 'getBatchLeaderboard':
        response = handleGetBatchLeaderboard(payload);
        break;
      case 'uploadAudioToDrive':
        response = handleUploadAudioToDrive(payload);
        break;
      case 'uploadImageToDrive':
        response = handleUploadImageToDrive(payload);
        break;
      case 'uploadFileToDrive':
        response = handleUploadFileToDrive(payload);
        break;
      case 'saveShorthandPadAnnotation':
        response = handleSaveShorthandPadAnnotation(payload);
        break;
      case 'getShorthandPadAnnotations':
        response = handleGetShorthandPadAnnotations(payload);
        break;
      case 'saveBatchValidityMap':
        response = handleSaveBatchValidityMap(payload);
        break;
      case 'saveParentDetails':
        response = handleSaveParentDetails(payload);
        break;
      case 'saveFeeConfig':
        response = handleSaveFeeConfig(payload);
        break;
      case 'getFeeConfig':
        response = handleGetFeeConfig(payload);
        break;
      case 'submitStudentFeePayment':
        response = handleSubmitStudentFeePayment(payload);
        break;
      case 'validateFeeCoupon':
        response = handleValidateFeeCoupon(payload);
        break;
      case 'verifyFeePayment':
        response = handleVerifyFeePayment(payload);
        break;
      case 'getFeeLedger':
        response = handleGetFeeLedger(payload);
        break;
      case 'getTestHistoryDetail':
        response = handleGetTestHistoryDetail(payload);
        break;
      case 'getStreamRecord':
        response = handleGetStreamRecord(payload);
        break;
      case 'updateMemberAccessScope':
        response = handleUpdateMemberAccessScope(payload);
        break;
      case 'getUserHistory':
        response = handleGetTestHistory(payload);
        break;
      case 'archiveOldActivityLogs':
        response = handleArchiveOldActivityLogs(payload);
        break;
      case 'getActivityArchivalStatus':
        response = handleGetActivityArchivalStatus(payload);
        break;
      case 'setupMonthlyActivityArchivalTrigger':
        response = handleSetupMonthlyActivityArchivalTrigger(payload);
        break;
      case 'getSystemAutomationStatus':
        response = handleGetSystemAutomationStatus(payload);
        break;
      case 'configureSystemAutomationTriggers':
        response = handleConfigureSystemAutomationTriggers(payload);
        break;
      case 'sendCommunityJoinInvites':
        response = handleSendCommunityJoinInvites(payload);
        break;
      case 'getBooks':
        response = handleGetBooks(payload);
        break;
      case 'saveBook':
        response = handleSaveBook(payload);
        break;
      case 'deleteBook':
        response = handleDeleteBook(payload);
        break;
      case 'submitBookOrder':
        response = handleSubmitBookOrder(payload);
        break;
      case 'getBookOrders':
        response = handleGetBookOrders(payload);
        break;
      case 'updateBookOrderStatus':
        response = handleUpdateBookOrderStatus(payload);
        break;
      default:
        response = { success: false, message: 'Invalid Server Action.' };
    }

    if (dedupCacheKey && response && response.success === true) {
      try {
        var doneCache = DbConnectionManager.getCache();
        if (doneCache) {
          var serializedResp = JSON.stringify(response);
          if (serializedResp && serializedResp.length < 85000) {
            doneCache.put(dedupCacheKey, serializedResp, 90);
          }
        }
      } catch (_saveDedupErr) {}
    }

    return response;

  } catch (error) {
    return { success: false, message: 'Server Exception: ' + error.toString() };
  } finally {
    if (inProgCacheKey) {
      try {
        var finCache = DbConnectionManager.getCache();
        if (finCache) finCache.remove(inProgCacheKey);
      } catch (_clrInProgErr) {}
    }
    // Always flush pending writes and close pooled database/cache handles before releasing script lock
    try { DbConnectionManager.close(); } catch (closeErr) {}
    if (lock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

function isValidMobile(mobile) {
  return /^[0-9]{10}$/.test(String(mobile || '').trim());
}

function isValidPassword(password) {
  return String(password || '').trim().length >= 4;
}

// =========================================================================
// SECURITY HARDENING HELPERS (SCRIPT PROPERTIES, SALTED SHA-256 HASHING)
// =========================================================================

function getPrimarySuperadminEmail() {
  try {
    var propEmail = PropertiesService.getScriptProperties().getProperty('PRIMARY_SUPERADMIN_EMAIL');
    if (propEmail && String(propEmail).trim().indexOf('@') !== -1) {
      return String(propEmail).toLowerCase().trim();
    }
  } catch (e) {}
  return '2003aranjan@gmail.com';
}

function isPrimarySuperadminEmail(email) {
  var clean = String(email || '').toLowerCase().trim();
  return Boolean(clean && clean === getPrimarySuperadminEmail());
}

function getWhatsAppGatewayWebhookUrl() {
  try {
    var propUrl = PropertiesService.getScriptProperties().getProperty('FREE_WHATSAPP_WEBHOOK_URL');
    if (propUrl && String(propUrl).trim().indexOf('http') === 0) {
      return String(propUrl).trim();
    }
  } catch (e) {}
  try {
    var settings = getSheetData('SETTINGS');
    for (var i = 0; i < settings.length; i++) {
      var k = String(settings[i].Key || '').toUpperCase().trim();
      if (k === 'WHATSAPP_GATEWAY_WEBHOOK_URL' || k === 'FREE_WHATSAPP_WEBHOOK_URL') {
        var val = String(settings[i].Value || '').trim();
        if (val && val.indexOf('http') === 0) return val;
      }
    }
  } catch (e2) {}
  return '';
}

function isWhatsAppWebhookConfigured() {
  return Boolean(getWhatsAppGatewayWebhookUrl());
}

function isMandatoryMobileVerificationEnabled() {
  try {
    var settings = getSheetData('SETTINGS');
    for (var i = 0; i < settings.length; i++) {
      var k = String(settings[i].Key || '').toUpperCase().trim();
      if (k === 'MANDATORY_MOBILE_VERIFICATION') {
        var v = String(settings[i].Value || '').toLowerCase().trim();
        return v === 'true' || v === 'yes' || v === '1' || v === 'on';
      }
    }
  } catch (e) {}
  return false;
}

function handleGetMandatoryMobileVerificationSetting(payload) {
  return {
    success: true,
    enabled: isMandatoryMobileVerificationEnabled(),
    whatsappConfigured: isWhatsAppWebhookConfigured()
  };
}

function handleSaveMandatoryMobileVerificationSetting(payload) {
  var enabled = payload && (payload.enabled === true || String(payload.enabled).toLowerCase() === 'true' || String(payload.enabled) === '1' || String(payload.enabled).toLowerCase() === 'yes');
  upsertSettingScalar('MANDATORY_MOBILE_VERIFICATION', enabled ? 'true' : 'false');
  upsertSettingScalar('REQUIRE_WHATSAPP_OTP_ON_SIGNUP', enabled ? 'true' : 'false');
  try {
    PropertiesService.getScriptProperties().setProperty('REQUIRE_WHATSAPP_OTP_ON_SIGNUP', enabled ? 'true' : 'false');
  } catch (_pe) {}
  handleLogActivity({
    userId: payload._verifiedUserId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'MOBILE_VERIFY_TOGGLE',
    details: 'Mandatory Mobile Verification turned ' + (enabled ? 'ON' : 'OFF')
  });
  return {
    success: true,
    enabled: enabled,
    message: 'Mandatory Mobile Verification is now ' + (enabled ? 'ENABLED' : 'DISABLED') + ' across Login, Sign-Up, and Profile.'
  };
}

function mapMaterialTypeToSpecialCourseModule_(rawType) {
  var t = String(rawType || '').toLowerCase().replace(/[-_\s]/g, '').trim();
  if (t === 'audio' || t === 'dictation' || t === 'audiodictation') return 'audio';
  if (t === 'pitman' || t === 'pitmanshorthand' || t === 'shorthand') return 'pitman';
  if (t === 'word' || t === 'words' || t === 'outline' || t === 'outlines') return 'words';
  if (t === 'typingtest' || t === 'learningtyping' || t === 'typing') return 'typingtest';
  if (t === 'cbttest' || t === 'cbt' || t === 'mockexam') return 'cbttest';
  if (t === 'videocourse' || t === 'video' || t === 'videos') return 'videocourse';
  if (t === 'pdf' || t === 'editorial' || t === 'ebook') return 'pdf';
  return t;
}

function resolveCallerContextForMaterials_(payload) {
  var role = String((payload && payload._verifiedRole) || '').toLowerCase().trim();
  var uid = String((payload && payload._verifiedUserId) || '').trim();
  if (!uid && payload && (payload.authUserId || payload.requesterId) && (payload.authSessionToken || payload.sessionToken)) {
    try {
      var checkUid = String(payload.authUserId || payload.requesterId || '').trim();
      var checkTok = String(payload.authSessionToken || payload.sessionToken || '').trim();
      if (checkUid && checkTok && checkUid !== 'GUEST') {
        var ver = handleVerifySessionToken({ userId: checkUid, sessionToken: checkTok, strictAuth: false });
        if (ver && ver.valid === true) {
          uid = checkUid;
          role = String(ver.userRole || 'user').toLowerCase().trim();
        }
      }
    } catch (_vErr) {}
  }
  if (!role) role = 'guest';
  var todayIsoCtx = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  var batchesLower = [];
  var memberAccessScope = '';
  var memberIncludeUpcoming = false;
  var memberJoinDate = '';
  var allowedModulesLower = [];
  var hasAllModules = true;
  if (uid && role !== 'superadmin' && role !== 'admin') {
    try {
      var users = getSheetData('USERS');
      for (var i = 0; i < users.length; i++) {
        if (String(users[i].UserID || '').trim() === uid) {
          var prefs = readUserSettingsFromRow(users[i], false);
          if (role === 'member' && !isMemberAllAccessActive(role, prefs, users[i])) {
            role = 'user';
          }
          var bStr = normalizeUserBatchesWithFreeTier(users[i].Batch || 'RP-Trail');
          var enrollValYmd = normalizeSheetDateYmd_((prefs && prefs.enrollmentValidUntil) || (users[i].BatchValidUntil && users[i].BatchValidUntil !== '-' ? users[i].BatchValidUntil : '') || '');
          var isEnrollExpired = Boolean(enrollValYmd && enrollValYmd !== '-' && /^\d{4}-\d{2}-\d{2}$/.test(enrollValYmd) && todayIsoCtx > enrollValYmd);
          if (isEnrollExpired) {
            batchesLower = ['rp-trail'];
          } else {
            batchesLower = bStr.split(/[,;|]+/).map(function(b) { return b.trim().toLowerCase(); }).filter(Boolean);
            if (batchesLower.indexOf('rp-trail') === -1) batchesLower.push('rp-trail');
          }
          if (prefs && role === 'member') {
            memberAccessScope = String(prefs.memberAccessScope || '').toUpperCase().trim();
            memberIncludeUpcoming = Boolean(prefs.memberIncludeUpcoming === true || String(prefs.memberIncludeUpcoming || '').toLowerCase() === 'yes' || String(prefs.memberIncludeUpcoming || '').toLowerCase() === 'true');
            memberJoinDate = String(prefs.memberJoinDate || '').trim();
            if (prefs.memberIncludedBatches) {
              String(prefs.memberIncludedBatches).split(/[,;|]+/).forEach(function(mb) {
                var low = mb.trim().toLowerCase();
                if (low && batchesLower.indexOf(low) === -1) batchesLower.push(low);
              });
            }
          }
          var rawPerms = String(users[i].StudentTabPermissions || (prefs && prefs.allowedPortalTabs) || '').trim();
          if (!rawPerms || rawPerms === '-' || rawPerms.toUpperCase() === 'ALL' || rawPerms === '*') {
            try {
              var feeCfgCtx = parseFeeConfigSettings(getSheetData('SETTINGS'));
              rawPerms = computeUserAllowedTabsFromBatchesServer_(
                isEnrollExpired ? 'RP-Trail' : users[i].Batch,
                feeCfgCtx,
                rawPerms,
                role,
                prefs && prefs.membershipPlan
              );
            } catch (_fcErr) {}
          }
          if (rawPerms && rawPerms !== '-') {
            var parsedPerms = rawPerms.split(/[,;|]+/).map(function(p) { return p.trim().toLowerCase(); }).filter(Boolean);
            if (parsedPerms.length > 0 && parsedPerms.indexOf('all') === -1 && parsedPerms.indexOf('*') === -1 && parsedPerms.indexOf('all_tabs') === -1) {
              hasAllModules = false;
              allowedModulesLower = parsedPerms;
            }
          }
          break;
        }
      }
    } catch (_bErr) {}
  }
  var batchCreatedAtMap = {};
  if (role === 'member' && (memberAccessScope === 'ALL_EXISTING_ONLY' || memberAccessScope === 'CURRENT_AND_UPCOMING' || memberIncludeUpcoming)) {
    try {
      var bRows = getSheetData('INSTITUTE_BATCHES') || [];
      for (var bi = 0; bi < bRows.length; bi++) {
        var bn = String(bRows[bi].BatchName || '').trim().toLowerCase();
        if (bn) batchCreatedAtMap[bn] = String(bRows[bi].CreatedAt || '').trim();
      }
    } catch (_bmErr) {}
  }
  return {
    uid: uid,
    role: role,
    batchesLower: batchesLower,
    memberAccessScope: memberAccessScope,
    memberIncludeUpcoming: memberIncludeUpcoming,
    memberJoinDate: memberJoinDate,
    batchCreatedAtMap: batchCreatedAtMap,
    hasAllModules: hasAllModules,
    allowedModulesLower: allowedModulesLower
  };
}

function canCallerViewMaterial_(mat, ctx) {
  if (!mat || !ctx) return false;
  var role = String(ctx.role || 'guest').toLowerCase().trim();
  if (role === 'superadmin') return true;
  var access = String(mat.AccessLevel || 'public').toLowerCase().trim();
  if (access === 'superadmin' || access === 'superadmin_only') return false;
  if (role === 'admin') return true;

  var rawBatch = String(mat.TargetBatch || mat.Batch || '').trim();
  var targetBatches = rawBatch ? rawBatch.split(/[,;|]+/).map(function(b) { return b.trim().toLowerCase(); }).filter(Boolean) : [];
  var isAllBatches = targetBatches.length === 0 || targetBatches.some(function(b) {
    return b === 'all' || b === 'all_batches' || b === '-' || b === 'none' || b === 'public' || b === 'everyone' || b === 'global';
  });
  var isFreeTrailTarget = Boolean(ctx.uid && role !== 'guest' && targetBatches.some(function(tb) {
    return tb === 'rp-trail' || tb === 'free tier' || tb === 'free batch' || tb === 'free';
  }));
  var isOpenFreeTrailMaterial = Boolean(
    ctx.uid &&
    role !== 'guest' &&
    (access === 'public' || access === 'user' || access === 'user_viewable') &&
    (isAllBatches || isFreeTrailTarget)
  );

  // Enforce Special Course / Module permissions for Students & Members on paid-batch materials.
  // Free / RP-Trail / ALL public-or-user materials remain viewable so partial paid-batch students
  // can access Free/RP-Trail content in other tabs for 1 attempt until they enroll for that tab.
  if (!isOpenFreeTrailMaterial && ctx.hasAllModules === false && Array.isArray(ctx.allowedModulesLower) && ctx.allowedModulesLower.length > 0) {
    var matModule = mapMaterialTypeToSpecialCourseModule_(mat.Type || mat.materialType || '');
    var specialCourseKeys = ['audio', 'pitman', 'words', 'typingtest', 'cbttest', 'videocourse', 'pdf'];
    if (specialCourseKeys.indexOf(matModule) !== -1) {
      var moduleAllowed = ctx.allowedModulesLower.indexOf(matModule) !== -1 ||
        (matModule === 'typingtest' && ctx.allowedModulesLower.indexOf('learningtyping') !== -1);
      if (!moduleAllowed) return false;
    }
  }

  var inBatch = isAllBatches || isFreeTrailTarget || targetBatches.some(function(tb) { return (ctx.batchesLower || []).indexOf(tb) !== -1; });

  // Evaluate Member Multi-Batch Access Scope (supports 2+ selected batches, All-Access, Existing-Only, Current+Upcoming)
  if (!inBatch && role === 'member') {
    var mScope = String(ctx.memberAccessScope || '').toUpperCase().trim();
    var joinMs = ctx.memberJoinDate ? new Date(ctx.memberJoinDate + 'T00:00:00').getTime() : 0;
    if (!mScope || mScope === 'ALL_PAST_CURRENT_UPCOMING') {
      inBatch = true;
    } else if (mScope === 'ALL_EXISTING_ONLY') {
      inBatch = targetBatches.some(function(tb) {
        var createdStr = (ctx.batchCreatedAtMap && ctx.batchCreatedAtMap[tb]) || '';
        if (!createdStr || !joinMs || isNaN(joinMs)) return true;
        var cMs = new Date(createdStr).getTime();
        return isNaN(cMs) || cMs <= (joinMs + 86400000);
      });
    } else if (mScope === 'CURRENT_AND_UPCOMING') {
      inBatch = targetBatches.some(function(tb) {
        var createdStr = (ctx.batchCreatedAtMap && ctx.batchCreatedAtMap[tb]) || '';
        if (!createdStr || !joinMs || isNaN(joinMs)) return true;
        var cMs = new Date(createdStr).getTime();
        return isNaN(cMs) || cMs >= joinMs;
      });
    } else if (mScope === 'CUSTOM_SELECTED' && ctx.memberIncludeUpcoming) {
      inBatch = targetBatches.some(function(tb) {
        var createdStr = (ctx.batchCreatedAtMap && ctx.batchCreatedAtMap[tb]) || '';
        if (!createdStr || !joinMs || isNaN(joinMs)) return false;
        var cMs = new Date(createdStr).getTime();
        return !isNaN(cMs) && cMs >= joinMs;
      });
    }
  }

  if (access === 'public') return isAllBatches || inBatch;
  if (role === 'guest') return false;
  if (access === 'user' || access === 'user_viewable') return isAllBatches || inBatch;
  if (access === 'member' || access === 'member_viewable') return (role === 'member' && (isAllBatches || inBatch)) || (!isAllBatches && !isFreeTrailTarget && inBatch);
  if (access === 'admin' || access === 'admin_only') return !isAllBatches && inBatch;
  return isAllBatches || inBatch;
}

// Preserve full card metadata for locked materials so UI always renders Locked Cards, while stripping sensitive URLs/passages/CBT questions!
function redactLockedMaterialForCaller_(mat, ctx) {
  if (!mat || typeof mat !== 'object') return mat;
  if (canCallerViewMaterial_(mat, ctx)) return mat;
  var rawThumb = String(mat.ThumbnailUrl || '').trim();
  var thumbIsImageUrl = /^https?:\/\//i.test(rawThumb) || rawThumb.indexOf('data:image/') === 0;
  var rawAttachedPdf = String(mat.AttachedPdfUrl || '').trim();
  var hasAttachedPdf = Boolean(rawAttachedPdf && rawAttachedPdf !== '-');
  return {
    ID: mat.ID,
    Type: mat.Type,
    Subtab: mat.Subtab,
    Category: mat.Category,
    Title: mat.Title,
    ContentOrUrl: '',
    AttachedPdfUrl: '',
    HasAttachedPdf: hasAttachedPdf,
    PdfDownloadable: 'No',
    ThumbnailUrl: thumbIsImageUrl ? rawThumb : '-',
    LogoUrl: mat.LogoUrl || '-',
    AccessLevel: mat.AccessLevel || 'member',
    UploadedDate: mat.UploadedDate || '-',
    Medium: mat.Medium || '-',
    Difficulty: mat.Difficulty || '-',
    ExamDate: mat.ExamDate || '-',
    TimeLimit: mat.TimeLimit || '-',
    TargetBatch: mat.TargetBatch || '-',
    Description: mat.Description || '-',
    CbtEvalRule: mat.CbtEvalRule || '-',
    QuestionsCount: mat.QuestionsCount || 0,
    Locked: true
  };
}

function handleSaveExamDraft(payload) {
  var uid = String(payload._verifiedUserId || payload.userId || '').trim();
  var examKey = sanitizeInput(String(payload.examKey || payload.draftType || '').trim()).slice(0, 120);
  if (!uid || !examKey) return { success: false, message: 'User ID and examKey are required.' };
  var draftType = sanitizeInput(String(payload.draftType || 'typing').trim()).slice(0, 32);
  var title = sanitizeInput(String(payload.title || 'Paused Exam').trim()).slice(0, 180);
  var draftJson = safeSheetCellValue(JSON.stringify(payload.draftData || payload.draft || {}), 45000);
  var nowIso = new Date().toISOString();
  var sheet = getOrCreateSheet('EXAM_DRAFTS');
  ensureSheetHeadersCached(sheet, 'EXAM_DRAFTS');
  var data = sheet.getDataRange().getValues();
  var updated = false;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === uid && String(data[i][1] || '').trim() === examKey) {
      sheet.getRange(i + 1, 1, 1, 6).setValues([[uid, examKey, draftType, title, draftJson, nowIso]]);
      updated = true;
      break;
    }
  }
  if (!updated) {
    sheet.appendRow([uid, examKey, draftType, title, draftJson, nowIso]);
  }
  invalidateSheetCache('EXAM_DRAFTS');
  return { success: true, examKey: examKey, updatedAt: nowIso, message: 'Exam draft synced to cloud.' };
}

function handleGetExamDraft(payload) {
  var uid = String(payload._verifiedUserId || payload.userId || '').trim();
  if (!uid) return { success: false, drafts: [] };
  var examKey = String(payload.examKey || '').trim();
  var rows = getSheetData('EXAM_DRAFTS');
  var drafts = [];
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].UserID || '').trim() !== uid) continue;
    if (examKey && String(rows[i].ExamKey || '').trim() !== examKey) continue;
    var parsed = null;
    try { parsed = JSON.parse(String(rows[i].DraftJson || '{}')); } catch (_e) { parsed = null; }
    if (parsed) {
      drafts.push({
        examKey: String(rows[i].ExamKey || ''),
        draftType: String(rows[i].DraftType || 'typing'),
        title: String(rows[i].Title || 'Paused Exam'),
        draftData: parsed,
        updatedAt: String(rows[i].UpdatedAt || '')
      });
    }
  }
  return { success: true, drafts: drafts, draft: drafts.length > 0 ? drafts[0] : null };
}

function handleClearExamDraft(payload) {
  var uid = String(payload._verifiedUserId || payload.userId || '').trim();
  var examKey = String(payload.examKey || '').trim();
  if (!uid) return { success: false };
  var sheet = DbConnectionManager.getSheet('EXAM_DRAFTS');
  if (sheet) {
    var data = sheet.getDataRange().getValues();
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][0] || '').trim() === uid && (!examKey || String(data[i][1] || '').trim() === examKey)) {
        sheet.deleteRow(i + 1);
      }
    }
    invalidateSheetCache('EXAM_DRAFTS');
  }
  return { success: true };
}

function isStrictWhatsAppOtpRequiredOnSignup() {
  if (!isMandatoryMobileVerificationEnabled()) return false;
  try {
    var propStrict = PropertiesService.getScriptProperties().getProperty('REQUIRE_WHATSAPP_OTP_ON_SIGNUP');
    if (String(propStrict || '').toLowerCase() === 'true') return true;
  } catch (e) {}
  try {
    var settings = getSheetData('SETTINGS');
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key || '').toUpperCase().trim() === 'REQUIRE_WHATSAPP_OTP_ON_SIGNUP') {
        return String(settings[i].Value || '').toLowerCase().trim() === 'true';
      }
    }
  } catch (e2) {}
  return false;
}

function handleGetWhatsAppGatewayConfig(payload) {
  var url = getWhatsAppGatewayWebhookUrl();
  var strictReq = isStrictWhatsAppOtpRequiredOnSignup();
  var mandatoryMobile = isMandatoryMobileVerificationEnabled();
  return {
    success: true,
    configured: Boolean(url),
    webhookUrl: url || '',
    webhookUrlMasked: url ? (url.slice(0, 28) + (url.length > 28 ? '...' : '')) : '',
    requireOnSignup: strictReq,
    requireWhatsAppOnSignup: strictReq,
    mandatoryMobileVerification: mandatoryMobile
  };
}

function isSafeExternalFetchUrl(rawUrl) {
  var u = String(rawUrl || '').trim();
  if (!u || !/^https?:\/\//i.test(u)) return false;
  var hostMatch = u.match(/^https?:\/\/(?:[^\/@?#]+@)?(\[[^\]]+\]|[^\/:?#]+)/i);
  if (!hostMatch || !hostMatch[1]) return false;
  var host = hostMatch[1].toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    /\.localhost$/i.test(host) ||
    /\.local$/i.test(host) ||
    /\.internal$/i.test(host) ||
    /^0\./.test(host) ||
    /^10\./.test(host) ||
    /^127\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^(22[4-9]|23\d|24\d|25[0-5])\./.test(host) ||
    /^::ffff:/i.test(host) ||
    /^fe[89ab][0-9a-f]:/i.test(host) ||
    /^f[cd][0-9a-f]{2}:/i.test(host) ||
    /^ff[0-9a-f]{2}:/i.test(host) ||
    /^\d+$/.test(host) ||
    /^0x[0-9a-f]+$/i.test(host) ||
    /^0[0-7]+(\.[0-7]+){1,3}$/.test(host) ||
    /^\d+\.\d+(\.\d+)?$/.test(host)
  ) {
    return false;
  }
  return true;
}

function handleSaveWhatsAppGatewayConfig(payload) {
  var webhookUrl = String(payload.webhookUrl || '').trim();
  var requireOnSignup = payload.requireWhatsAppOnSignup !== undefined
    ? Boolean(payload.requireWhatsAppOnSignup)
    : Boolean(payload.requireOnSignup);
  var hasMandatoryFlag = payload.mandatoryMobileVerification !== undefined;
  var mandatoryMobileFlag = hasMandatoryFlag ? Boolean(payload.mandatoryMobileVerification) : null;
  if (webhookUrl && !isSafeExternalFetchUrl(webhookUrl)) {
    return { success: false, message: 'WhatsApp Gateway Webhook URL must be a valid public https:// or http:// endpoint.' };
  }
  try {
    if (webhookUrl) {
      PropertiesService.getScriptProperties().setProperty('FREE_WHATSAPP_WEBHOOK_URL', webhookUrl);
    } else {
      PropertiesService.getScriptProperties().deleteProperty('FREE_WHATSAPP_WEBHOOK_URL');
    }
    PropertiesService.getScriptProperties().setProperty('REQUIRE_WHATSAPP_OTP_ON_SIGNUP', requireOnSignup ? 'true' : 'false');
    if (hasMandatoryFlag) {
      PropertiesService.getScriptProperties().setProperty('MANDATORY_MOBILE_VERIFICATION', mandatoryMobileFlag ? 'true' : 'false');
    }
  } catch (e) {}
  try {
    var sheet = getOrCreateSheet('SETTINGS');
    var data = sheet.getDataRange().getValues();
    var upsert = function(keyName, valStr) {
      var foundRow = 0;
      for (var r = 1; r < data.length; r++) {
        if (String(data[r][0] || '').toUpperCase().trim() === keyName) {
          foundRow = r + 1;
          break;
        }
      }
      if (foundRow > 0) {
        sheet.getRange(foundRow, 2).setValue(valStr);
      } else {
        sheet.appendRow([keyName, valStr]);
      }
    };
    upsert('WHATSAPP_GATEWAY_WEBHOOK_URL', webhookUrl);
    upsert('REQUIRE_WHATSAPP_OTP_ON_SIGNUP', requireOnSignup ? 'true' : 'false');
    if (hasMandatoryFlag) {
      upsert('MANDATORY_MOBILE_VERIFICATION', mandatoryMobileFlag ? 'true' : 'false');
    }
    invalidateSheetCache('SETTINGS');
  } catch (e2) {}
  return {
    success: true,
    configured: Boolean(webhookUrl),
    webhookUrl: webhookUrl,
    requireOnSignup: requireOnSignup,
    requireWhatsAppOnSignup: requireOnSignup,
    mandatoryMobileVerification: hasMandatoryFlag ? mandatoryMobileFlag : isMandatoryMobileVerificationEnabled(),
    message: webhookUrl
      ? 'WhatsApp OTP Gateway Webhook saved! Live WhatsApp OTP delivery is now active.'
      : 'WhatsApp Gateway cleared. Sign-up will verify via Email OTP and mark mobile numbers as Pending Verification.'
  };
}

function isHashedPassword(storedPassword) {
  return String(storedPassword || '').indexOf('sha256$') === 0;
}

function computeSha256Hex(inputStr) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(inputStr || ''), Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function hashPasswordWithSalt(plainPassword, existingSalt) {
  var raw = String(plainPassword || '').trim();
  if (!raw) return '';
  if (isHashedPassword(raw)) return raw;
  var salt = existingSalt || (Utilities.getUuid().replace(/-/g, '').substring(0, 16));
  // Iterative SHA-256 stretching (250 rounds) fast enough for Apps Script quotas while resisting rainbow tables
  var digest = computeSha256Hex(salt + ':' + raw + ':rp_skill_v1');
  for (var r = 0; r < 249; r++) {
    digest = computeSha256Hex(digest + ':' + salt);
  }
  return 'sha256$' + salt + '$' + digest;
}

function verifyUserPassword(plainPassword, storedPassword) {
  var raw = String(plainPassword || '').trim();
  var stored = String(storedPassword || '').trim();
  if (!raw || !stored) return false;
  if (isHashedPassword(stored)) {
    var parts = stored.split('$');
    if (parts.length !== 3) return false;
    var expected = hashPasswordWithSalt(raw, parts[1]);
    return expected === stored;
  }
  // Legacy plaintext compatibility (upgraded transparently on login)
  return raw === stored;
}

function getSecureTelegramBotToken() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty('TELEGRAM_BOT_TOKEN') || '').trim();
  } catch (e) {
    return '';
  }
}

function saveSecureTelegramBotToken(token, clearIfEmpty) {
  var clean = String(token || '').trim();
  try {
    var props = PropertiesService.getScriptProperties();
    if (clean) {
      props.setProperty('TELEGRAM_BOT_TOKEN', clean);
    } else if (clearIfEmpty === true) {
      props.deleteProperty('TELEGRAM_BOT_TOKEN');
    }
  } catch (e) {}
}

function normalizeTelegramChatId(rawChatId, fallbackLink) {
  var s = String(rawChatId || '').trim();
  if (!s || s === '-') s = String(fallbackLink || '').trim();
  if (!s || s === '-') return '';
  // Handle private supergroup/channel invite-style numeric URLs like https://t.me/c/1234567890/12
  var privMatch = s.match(/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/c\/(\d+)(?:\/.*)?$/i);
  if (privMatch && privMatch[1]) {
    return '-100' + privMatch[1];
  }
  // Ignore private invite links (+hash or joinchat/hash) — cannot be used as chat_id directly
  if (/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(?:\+|joinchat\/)/i.test(s)) {
    return '';
  }
  var tmeMatch = s.match(/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,})(?:\/.*)?$/i);
  if (tmeMatch && tmeMatch[1]) {
    return '@' + tmeMatch[1];
  }
  if (/^-\d{5,}$/.test(s)) return s;
  if (/^100\d{7,}$/.test(s)) return '-' + s;
  if (/^[A-Za-z][A-Za-z0-9_]{2,}$/.test(s)) return '@' + s;
  return s;
}

function normalizeTelegramChannelLink(rawLink, rawChatId) {
  var link = String(rawLink || '').trim();
  var chat = normalizeTelegramChatId(rawChatId);
  if (link === '-') link = '';
  if (!link && chat && chat.charAt(0) === '@') {
    return 'https://t.me/' + chat.slice(1);
  }
  if (!link) return '';
  if (link.charAt(0) === '@') {
    return 'https://t.me/' + link.slice(1);
  }
  if (/^(?:t\.me|telegram\.me)\//i.test(link)) {
    return 'https://' + link;
  }
  return link;
}

function escapeTelegramHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function readTelegramBatchChannelsTabular_() {
  var rows = [];
  try { rows = getSheetData('TELEGRAM_CHANNELS') || []; } catch (e) { return []; }
  var list = [];
  var seen = {};
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i] || {};
    var batchName = String(r.BatchName || '').trim();
    if (!batchName || batchName === '-') continue;
    var link = normalizeTelegramChannelLink(r.ChannelLink || '', r.ChatID || '');
    var chatId = normalizeTelegramChatId(r.ChatID || '', link);
    if (!link && !chatId) continue;
    var id = String(r.ChannelID || '').trim();
    if (!id || id === '-') id = 'TGCH-' + (i + 1);
    var dedupeKey = batchName.toLowerCase() + '::' + (chatId || link).toLowerCase();
    if (seen[dedupeKey]) continue;
    seen[dedupeKey] = true;
    var enStr = String(r.Enabled === undefined ? 'Yes' : r.Enabled).toLowerCase().trim();
    list.push({
      id: id,
      batchName: batchName,
      label: String(r.ChannelLabel || '').trim() === '-' ? '' : String(r.ChannelLabel || '').trim(),
      channelLink: link,
      chatId: chatId,
      enabled: !(enStr === 'no' || enStr === 'false' || enStr === '0'),
      updatedAt: String(r.UpdatedAt || '').trim() === '-' ? '' : String(r.UpdatedAt || '').trim()
    });
  }
  return list;
}

function writeTelegramBatchChannelsTabular_(channelsList) {
  var arr = Array.isArray(channelsList) ? channelsList : [];
  var nowIso = new Date().toISOString();
  var out = [];
  var seen = {};
  for (var i = 0; i < arr.length; i++) {
    var c = arr[i] || {};
    var batchName = sanitizeInput(String(c.batchName || c.BatchName || '').trim());
    if (!batchName || batchName === '-') continue;
    var link = normalizeTelegramChannelLink(c.channelLink || c.ChannelLink || '', c.chatId || c.ChatID || '');
    var chatId = normalizeTelegramChatId(c.chatId || c.ChatID || '', link);
    if (!link && !chatId) continue;
    var dedupeKey = batchName.toLowerCase();
    if (seen[dedupeKey]) continue;
    seen[dedupeKey] = true;
    out.push({
      'ChannelID': String(c.id || c.ChannelID || ('TGCH-' + Date.now() + '-' + (i + 1))).trim(),
      'BatchName': batchName,
      'ChannelLabel': sanitizeInput(String(c.label || c.ChannelLabel || (batchName + ' Channel')).trim()),
      'ChannelLink': link || '-',
      'ChatID': chatId || '-',
      'Enabled': c.enabled === false ? 'No' : 'Yes',
      'UpdatedAt': nowIso
    });
  }
  replaceSheetTabularRows('TELEGRAM_CHANNELS', out);
  return readTelegramBatchChannelsTabular_();
}

function parseTelegramConfigSettings(settingsData) {
  var rows = Array.isArray(settingsData) ? settingsData : getSheetData('SETTINGS');
  var kv = {};
  var legacyCfg = null;
  for (var s = 0; s < rows.length; s++) {
    var k = String(rows[s].Key || '').toUpperCase().trim();
    var v = rows[s].Value;
    if (k === 'TELEGRAM_CHANNEL_LINK' || k === 'TELEGRAM_CHAT_ID' || k === 'TELEGRAM_ENABLED' ||
        k === 'TELEGRAM_AUTO_SEND' || k === 'TELEGRAM_AUTO_TIME' ||
        k === 'EMAIL_AUTO_SEND_ENABLED' || k === 'EMAIL_AUTO_TIME' ||
        k === 'TELEGRAM_AUTO_PING_HOMEWORK' ||
        k === 'TELEGRAM_AUTO_PING_LIVETESTS' || k === 'TELEGRAM_UPDATED_AT') {
      kv[k] = v;
    } else if (k === 'TELEGRAM_WEBHOOK_CONFIG_JSON' && v && v !== '-') {
      legacyCfg = parseReadableSheetData(v, {}) || {};
    }
  }
  var hasScalar = kv.hasOwnProperty('TELEGRAM_CHANNEL_LINK') || kv.hasOwnProperty('TELEGRAM_CHAT_ID') || kv.hasOwnProperty('TELEGRAM_ENABLED') || kv.hasOwnProperty('TELEGRAM_AUTO_TIME') || kv.hasOwnProperty('EMAIL_AUTO_SEND_ENABLED') || kv.hasOwnProperty('EMAIL_AUTO_TIME');
  var rawCfg = legacyCfg || {};
  var secureTok = getSecureTelegramBotToken();
  if (!secureTok && rawCfg && rawCfg.botToken) {
    saveSecureTelegramBotToken(rawCfg.botToken, false);
    secureTok = getSecureTelegramBotToken();
  }
  var cleanScalar = function(v) {
    var st = String(v === undefined || v === null ? '' : v).trim();
    return st === '-' ? '' : st;
  };
  var toBoolScalar = function(v, defVal) {
    if (v === undefined || v === null || v === '' || v === '-') return defVal;
    if (v === true) return true;
    if (v === false) return false;
    var low = String(v).toLowerCase().trim();
    if (low === 'true' || low === 'yes' || low === '1') return true;
    if (low === 'false' || low === 'no' || low === '0') return false;
    return defVal;
  };
  var rawLinkVal = hasScalar ? cleanScalar(kv.TELEGRAM_CHANNEL_LINK) : (rawCfg.channelLink || '');
  var rawChatVal = hasScalar ? cleanScalar(kv.TELEGRAM_CHAT_ID) : (rawCfg.chatId || '');
  var chatId = normalizeTelegramChatId(rawChatVal, rawLinkVal);
  var channelLink = normalizeTelegramChannelLink(rawLinkVal, chatId);
  var batchChannels = readTelegramBatchChannelsTabular_();
  var hasTok = Boolean(secureTok);
  var hasTarget = Boolean(chatId || channelLink || batchChannels.length > 0);
  return {
    hasBotToken: hasTok,
    chatId: chatId,
    channelLink: channelLink,
    batchChannels: batchChannels,
    enabled: hasScalar ? toBoolScalar(kv.TELEGRAM_ENABLED, hasTarget) : (rawCfg.enabled !== undefined ? Boolean(rawCfg.enabled) : hasTarget),
    autoSendEnabled: hasScalar ? toBoolScalar(kv.TELEGRAM_AUTO_SEND, true) : (rawCfg.autoSendEnabled !== undefined ? Boolean(rawCfg.autoSendEnabled) : true),
    telegramAutoTime: extractHhMmFromSheetValue_(kv.TELEGRAM_AUTO_TIME) || extractHhMmFromSheetValue_(rawCfg.telegramAutoTime) || '',
    emailAutoSendEnabled: kv.hasOwnProperty('EMAIL_AUTO_SEND_ENABLED') ? toBoolScalar(kv.EMAIL_AUTO_SEND_ENABLED, true) : (rawCfg.emailAutoSendEnabled !== undefined ? Boolean(rawCfg.emailAutoSendEnabled) : true),
    emailAutoTime: extractHhMmFromSheetValue_(kv.EMAIL_AUTO_TIME) || extractHhMmFromSheetValue_(rawCfg.emailAutoTime) || '',
    autoPingHomework: hasScalar ? toBoolScalar(kv.TELEGRAM_AUTO_PING_HOMEWORK, true) : (rawCfg.autoPingHomework !== undefined ? Boolean(rawCfg.autoPingHomework) : true),
    autoPingLiveTests: hasScalar ? toBoolScalar(kv.TELEGRAM_AUTO_PING_LIVETESTS, true) : (rawCfg.autoPingLiveTests !== undefined ? Boolean(rawCfg.autoPingLiveTests) : true),
    updatedAt: hasScalar ? cleanScalar(kv.TELEGRAM_UPDATED_AT) : String(rawCfg.updatedAt || '')
  };
}

function resolveTelegramTargetsForBatch_(tgCfg, targetBatchRaw, strictBatchOnly) {
  var targets = [];
  var seenChat = {};
  var addTarget = function(chatId, link, label) {
    var cid = normalizeTelegramChatId(chatId, link);
    if (!cid) return;
    var key = cid.toLowerCase();
    if (seenChat[key]) return;
    seenChat[key] = true;
    targets.push({ chatId: cid, channelLink: normalizeTelegramChannelLink(link, cid), label: label || 'Common Channel' });
  };

  var rawBatch = String(targetBatchRaw || '').trim();
  var lowBatch = rawBatch.toLowerCase();
  var isCommonOrAll = (!rawBatch || rawBatch === '-' || lowBatch === 'all' || lowBatch === 'all_batches' || lowBatch === 'common' || lowBatch === 'announcement' || lowBatch === 'everyone' || lowBatch === 'public');
  var batchChannels = Array.isArray(tgCfg.batchChannels) ? tgCfg.batchChannels : [];

  if (isCommonOrAll) {
    if (tgCfg.chatId || tgCfg.channelLink) {
      addTarget(tgCfg.chatId, tgCfg.channelLink, 'Common Channel');
    }
    if (!strictBatchOnly && (lowBatch === 'all_with_batches' || (!targets.length && batchChannels.length > 0))) {
      for (var i = 0; i < batchChannels.length; i++) {
        if (batchChannels[i].enabled !== false) {
          addTarget(batchChannels[i].chatId, batchChannels[i].channelLink, batchChannels[i].batchName);
        }
      }
    }
  } else {
    var reqBatches = rawBatch.split(/[,;|]+/).map(function(b) { return b.trim().toLowerCase(); }).filter(Boolean);
    for (var j = 0; j < batchChannels.length; j++) {
      var bc = batchChannels[j];
      if (!bc || bc.enabled === false) continue;
      var bcLow = String(bc.batchName || '').trim().toLowerCase();
      if (reqBatches.indexOf(bcLow) !== -1) {
        addTarget(bc.chatId, bc.channelLink, bc.batchName);
      }
    }
    // Only fall back to Common Channel when strictBatchOnly is NOT requested
    if (!strictBatchOnly && targets.length === 0 && (tgCfg.chatId || tgCfg.channelLink)) {
      addTarget(tgCfg.chatId, tgCfg.channelLink, 'Common Channel');
    }
  }
  return targets;
}

function dispatchServerTelegramNotificationSafe(title, bodyText, tagLabel, targetBatch) {
  try {
    var settings = getSheetData('SETTINGS');
    var tgCfg = parseTelegramConfigSettings(settings);
    if (!tgCfg.autoSendEnabled) {
      return { skipped: true, reason: 'Telegram auto-send disabled.' };
    }
    var botToken = getSecureTelegramBotToken();
    if (!botToken) {
      return { skipped: true, reason: 'Telegram bot token missing.' };
    }
    var effectiveBatch = targetBatch !== undefined ? targetBatch : tagLabel;
    var targets = resolveTelegramTargetsForBatch_(tgCfg, effectiveBatch);
    if (!targets.length) {
      return { skipped: true, reason: 'No Telegram channel chat ID configured for target batch.' };
    }
    var cleanTitle = String(title || 'RP Skill Portal Update').trim();
    var cleanBody = String(bodyText || '').trim();
    if (cleanBody.length > 700) cleanBody = cleanBody.slice(0, 700) + '...';
    var cleanTag = String(tagLabel || '').trim();
    var tgUrl = 'https://api.telegram.org/bot' + botToken + '/sendMessage';
    var requests = [];
    for (var t = 0; t < targets.length; t++) {
      var tgt = targets[t];
      if (!tgt || !tgt.chatId) continue;
      var msgParts = [];
      if (cleanTag) msgParts.push('<b>[' + escapeTelegramHtml(cleanTag) + ']</b>');
      msgParts.push('<b>' + escapeTelegramHtml(cleanTitle) + '</b>');
      if (cleanBody && cleanBody !== '-') msgParts.push(escapeTelegramHtml(cleanBody));
      if (tgt.channelLink) msgParts.push('🔗 <a href="' + escapeTelegramHtml(tgt.channelLink) + '">Join ' + escapeTelegramHtml(tgt.label || 'Official Channel') + '</a>');
      requests.push({
        url: tgUrl,
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({
          chat_id: String(tgt.chatId).trim(),
          text: msgParts.join('\n\n'),
          parse_mode: 'HTML',
          disable_web_page_preview: true
        }),
        muteHttpExceptions: true
      });
    }
    if (!requests.length) {
      return { skipped: true, reason: 'No valid Telegram chat targets.' };
    }
    var responses = UrlFetchApp.fetchAll(requests);
    var sentCount = 0;
    for (var rIdx = 0; rIdx < responses.length; rIdx++) {
      try {
        var rCode = responses[rIdx].getResponseCode();
        if (rCode >= 200 && rCode < 300) sentCount++;
      } catch (_rErr) {}
    }
    return {
      success: sentCount > 0,
      sentCount: sentCount,
      totalTargets: requests.length,
      message: sentCount > 0 ? ('Delivered to ' + sentCount + '/' + requests.length + ' Telegram channel(s).') : 'Telegram dispatch failed.'
    };
  } catch (tgErr) {
    return { success: false, message: 'Telegram auto-dispatch error: ' + tgErr.toString() };
  }
}

function formatAudioMmSsValue(val) {
  if (val === undefined || val === null || val === '') return '-';
  function formatTimePartsFromDate(d) {
    var hh = d.getHours();
    var mm = d.getMinutes();
    var ss = d.getSeconds();
    if (ss === 0) {
      return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    }
    if (hh === 0) {
      return (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss;
    }
    var totalMins = (hh * 60) + mm;
    return (totalMins < 10 ? '0' : '') + totalMins + ':' + (ss < 10 ? '0' : '') + ss;
  }
  if (val instanceof Date && !isNaN(val.getTime())) {
    return formatTimePartsFromDate(val);
  }
  var s = String(val).trim();
  if (!s || s === '-') return '-';
  if (s.charAt(0) === "'") s = s.slice(1).trim();
  if (/1899-12-2[89]|1899-12-3[01]|^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}|GMT|UTC|\b1899\b/i.test(s)) {
    var isUtcIso = /T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/i.test(s);
    var explicitTimeMatch = !isUtcIso ? s.match(/\b(\d{1,2}):(\d{2}):(\d{2})\b/) : null;
    if (explicitTimeMatch) {
      var eh = parseInt(explicitTimeMatch[1], 10);
      var em = parseInt(explicitTimeMatch[2], 10);
      var es = parseInt(explicitTimeMatch[3], 10);
      if (es === 0) {
        return (eh < 10 ? '0' : '') + eh + ':' + (em < 10 ? '0' : '') + em;
      }
      if (eh === 0) {
        return (em < 10 ? '0' : '') + em + ':' + (es < 10 ? '0' : '') + es;
      }
      var eTotalMins = (eh * 60) + em;
      return (eTotalMins < 10 ? '0' : '') + eTotalMins + ':' + (es < 10 ? '0' : '') + es;
    }
    var parsedDt = new Date(s);
    if (!isNaN(parsedDt.getTime())) {
      return formatTimePartsFromDate(parsedDt);
    }
  }
  var numOnly = Number(s);
  if (/^\d+(?:\.\d+)?$/.test(s) && !isNaN(numOnly) && numOnly >= 0) {
    var whole = Math.floor(numOnly);
    var mPart = Math.floor(whole / 60);
    var sPart = whole % 60;
    return (mPart < 10 ? '0' : '') + mPart + ':' + (sPart < 10 ? '0' : '') + sPart;
  }
  return s;
}

function formatAudioMmSsForSheetWrite(val) {
  var formatted = formatAudioMmSsValue(val);
  if (!formatted || formatted === '-') return '-';
  return /^\d{1,3}:\d{2}(:\d{2})?$/.test(formatted) ? ("'" + formatted) : formatted;
}

function appendApprovedManualZeroFeeInvoiceServer(opts) {
  opts = opts || {};
  var uid = String(opts.userId || '').trim();
  var targetBatchRaw = String(opts.batch || opts.planName || '').trim();
  var feeType = String(opts.feeType || 'Batch').trim() === 'Member' ? 'Member' : 'Batch';
  if (!uid || !targetBatchRaw) return null;
  var lowB = targetBatchRaw.toLowerCase();
  if (feeType === 'Batch' && (lowB === 'rp-trail' || lowB === 'free tier' || lowB === 'general batch' || lowB === '-')) {
    return null;
  }
  try {
    var existingLedger = getSheetData('FEE_LEDGER');
    var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
    var normTarget = (feeType === 'Member' && targetBatchRaw.indexOf('Member') === -1)
      ? ('Member Tier: ' + targetBatchRaw)
      : targetBatchRaw;
    for (var i = existingLedger.length - 1; i >= 0; i--) {
      var row = existingLedger[i];
      if (String(row.UserID || '').trim() === uid &&
          String(row.Batch || '').trim().toLowerCase() === normTarget.toLowerCase() &&
          normalizeFeeStatusLabel(row.Status) === 'Approved') {
        var rowTs = String(row.Timestamp || row.ReviewedAt || '').slice(0, 10);
        if (rowTs === todayIso) {
          return { receiptNo: String(row.ReceiptNo || ''), duplicateSkipped: true };
        }
      }
    }
    var studentName = String(opts.studentName || '').trim();
    if (!studentName || studentName === uid) {
      var allUsers = getSheetData('USERS');
      for (var u = 0; u < allUsers.length; u++) {
        if (String(allUsers[u].UserID || '').trim() === uid) {
          studentName = String(allUsers[u].Name || uid);
          break;
        }
      }
    }
    var sheet = getOrCreateSheet('FEE_LEDGER');
    ensureSheetHeadersCached(sheet, 'FEE_LEDGER');
    var receiptNo = 'RPS-' + (feeType === 'Member' ? 'MEM-' : 'BAT-') + Date.now().toString().slice(-6) + '-' + Math.floor(10 + Math.random() * 89);
    var nowIso = new Date().toISOString();
    var actor = sanitizeInput(String(opts.actorName || 'Superadmin').trim() || 'Superadmin');
    var planName = sanitizeInput(String(opts.planName || targetBatchRaw).trim()).slice(0, 90);
    var validityUntil = sanitizeInput(String(opts.validityDate || opts.validityUntil || 'Active (Assigned)').trim());
    var utr = 'MANUAL-0-' + Date.now().toString().slice(-6) + '-' + Math.floor(100 + Math.random() * 899);
    var remarks = sanitizeInput(String(opts.remarks || ('Manual ' + feeType + ' allocation by ' + actor + ' without fee request [₹0 Official Invoice]')).trim()).slice(0, 300);

    var ledgerHeaders = sheet.getLastColumn() > 0
      ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
      : SHEET_SCHEMAS['FEE_LEDGER'];
    var rowMap = {
      'ReceiptNo': receiptNo,
      'UserID': uid,
      'StudentName': sanitizeInput(studentName || uid),
      'Batch': sanitizeInput(normTarget),
      'Branch': 'Admin Allocation',
      'AmountPaid': 0,
      'PaymentMode': 'Manual Assignment (₹0 Invoice)',
      'ValidityUntil': validityUntil,
      'IssuedBy': 'Superadmin / Admin Direct Assignment',
      'Timestamp': nowIso,
      'FeeType': feeType,
      'PlanName': planName,
      'ValidityDays': opts.validityDays || 365,
      'UTR': utr,
      'Status': 'Approved',
      'Remarks': remarks,
      'ReviewedBy': actor,
      'ReviewedAt': nowIso,
      'CouponCode': '-',
      'DiscountAmount': 0,
      'TotalPlanFee': 0,
      'InstallmentLabel': 'Official ₹0 Allocation',
      'RemainingBalance': 0
    };
    var rowArr = [];
    for (var h = 0; h < ledgerHeaders.length; h++) {
      var col = String(ledgerHeaders[h] || '').trim();
      rowArr.push(rowMap[col] !== undefined ? rowMap[col] : '-');
    }
    sheet.appendRow(rowArr);
    invalidateSheetCache('FEE_LEDGER');
    return {
      ReceiptNo: receiptNo,
      receiptNo: receiptNo,
      UserID: uid,
      userId: uid,
      StudentName: studentName || uid,
      Batch: normTarget,
      FeeType: feeType,
      PlanName: planName,
      AmountPaid: 0,
      TotalPlanFee: 0,
      RemainingBalance: 0,
      PaymentMode: 'Manual Assignment (₹0 Invoice)',
      ValidityUntil: validityUntil,
      UTR: utr,
      Status: 'Approved',
      Remarks: remarks,
      ReviewedBy: actor,
      ReviewedAt: nowIso,
      Timestamp: nowIso
    };
  } catch (invErr) {
    return null;
  }
}

function safeSheetCellValue(val, maxChars) {
  var limit = maxChars || 48500;
  if (val === undefined || val === null) return '-';
  if (typeof val !== 'string') return val;
  var cleaned = val.replace(/\t+/g, ' ');
  if (cleaned.length > limit) {
    cleaned = cleaned.substring(0, limit);
  }
  var trimmedLead = cleaned.replace(/^\s+/, '');
  if (trimmedLead && trimmedLead !== '-') {
    var firstCh = trimmedLead.charAt(0);
    if (firstCh === '=' || firstCh === '+' || firstCh === '@' || (firstCh === '-' && !/^-\d+(\.\d+)?$/.test(trimmedLead))) {
      return "'" + cleaned;
    }
  }
  return cleaned;
}

function sanitizeInput(str) {
  if (str === undefined || str === null || String(str).trim() === '') return '-';
  if (typeof str !== 'string') return str;
  var trimmed = str.replace(/\t+/g, ' ').trim();
  if (trimmed.length > 48500) {
    trimmed = trimmed.substring(0, 48500);
  }
  if (/^[=+\-@]/.test(trimmed) && trimmed !== '-') {
    return "'" + trimmed;
  }
  return trimmed;
}

function defaultDash(val) {
  if (val === undefined || val === null || String(val).trim() === '') return '-';
  if (typeof val === 'string') {
    var cleaned = val.replace(/\t+/g, ' ');
    if (cleaned.length > 48500) return cleaned.substring(0, 48500);
    return cleaned;
  }
  return val;
}

function getScriptLocalDate() {
  return Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
}

function formatDriveUrl(url) {
  if (!url || String(url).trim() === '' || String(url).trim() === '-') return '-';
  var strUrl = String(url).trim();
  
  if (strUrl.indexOf('drive.google.com') !== -1 && strUrl.indexOf('/folders/') === -1) {
    var openMatch = strUrl.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
    if (openMatch && openMatch[1]) {
      strUrl = 'https://drive.google.com/file/d/' + openMatch[1] + '/preview';
    } else if (strUrl.indexOf('/file/d/') !== -1) {
      strUrl = strUrl.replace(/\/view.*$/, '/preview');
      strUrl = strUrl.replace(/\/edit.*$/, '/preview');
      if (strUrl.indexOf('/preview') === -1) {
        strUrl = strUrl.replace(/\?usp=sharing.*$/, '').replace(/\/usp=sharing.*$/, '');
        if (!strUrl.endsWith('/preview')) {
          strUrl += '/preview';
        }
      }
    }
  }

  if (strUrl.indexOf('github.com') !== -1 && strUrl.indexOf('/blob/') !== -1) {
    strUrl = strUrl.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
  }

  return strUrl;
}

function initSheetsOnce() {
  var cache = DbConnectionManager.getCache();
  if (cache && cache.get('RP_SHEETS_INIT_V45') === '1') {
    return;
  }
  var needsLocalLock = !DbConnectionManager.isWriteLocked();
  var initLock = null;
  if (needsLocalLock) {
    initLock = LockService.getScriptLock();
    if (!initLock.tryLock(10000)) {
      // Another concurrent execution is initializing sheets right now; skip duplicate init to avoid conflicts
      return;
    }
    DbConnectionManager.setWriteLocked(true);
  }
  try {
    if (cache && cache.get('RP_SHEETS_INIT_V45') === '1') {
      return;
    }
    initSheets();
    try {
      migrateLegacyJsonToTabularSheetsOnce_(false);
    } catch (migErr) {}
    if (cache) {
      cache.put('RP_SHEETS_INIT_V45', '1', 21600);
    }
  } finally {
    if (initLock) {
      try {
        if (DbConnectionManager._hasDirtyWrites) SpreadsheetApp.flush();
      } catch (_ifErr) {}
      DbConnectionManager.setWriteLocked(false);
      try { initLock.releaseLock(); } catch (_irErr) {}
    }
  }
}

var SHEET_SCHEMAS = {
  'USERS': [
    'UserID', 'Name', 'Email', 'Mobile', 'Password', 'Role', 'Status', 'SessionToken',
    'CreatedDate', 'AdminPermissions', 'Batch',
    'EmailVerified', 'MobileVerified', 'ParentName', 'ParentMobile',
    'ParentEmail', 'BatchValidUntil', 'MembershipPlan', 'MembershipValidUntil',
    'MemberAccessScope', 'MemberIncludedBatches', 'MemberIncludeUpcoming', 'MemberJoinDate',
    'FeeStatus', 'StudentTabPermissions', 'Theme', 'HeatmapEnabled', 'MfaPin',
    'AllDevicesLocked', 'DeviceBindingStrict', 'BoundDeviceId', 'ActiveDeviceId',
    'PreviousBatch', 'AutoSwitchedToFreeTier', 'LastLoginAt', 'OtherNotes',
    'DailyGoalTarget', 'BestStreak'
  ],
  'USER_CLOUD_STATE': [
    'UserID', 'Theme', 'HeatmapEnabled', 'DailyGoalTarget', 'BestStreak', 'StudyPlannerTrack', 'UpdatedAt'
  ],
  'USER_STUDY_PLANNER': [
    'RowID', 'UserID', 'Track', 'PresetLoaded', 'SelectedDayIdx', 'DayIndex', 'TaskID',
    'TaskTitle', 'ActionView', 'IsCustom', 'IsCompleted', 'UpdatedAt'
  ],
  'USER_WEAK_VAULT': [
    'RowID', 'UserID', 'Word', 'TypedWord', 'MistakeCount', 'CorrectCount', 'Category', 'LastSeenAt', 'Mastered', 'Notes', 'UpdatedAt'
  ],
  'USER_CBT_SAVED_MCQS': [
    'RowID', 'UserID', 'McqID', 'ExamTitle', 'Section', 'SubTopic', 'QuestionText', 'OptionA', 'OptionB', 'OptionC',
    'OptionD', 'CorrectOption', 'Explanation', 'SavedAt'
  ],
  'USER_CBT_MISTAKES': [
    'RowID', 'UserID', 'McqID', 'ExamTitle', 'Section', 'SubTopic', 'MistakeType', 'QuestionText',
    'OptionA', 'OptionB', 'OptionC', 'OptionD', 'SelectedOption', 'CorrectOption',
    'Explanation', 'MistakeCount', 'UpdatedAt'
  ],
  'USER_PREFERENCES': [
    'UserID', 'PrefKey', 'PrefValue', 'UpdatedAt'
  ],
  'INSTITUTE_BATCHES': [
    'BatchName', 'CreatedAt', 'ValidityDate', 'Status', 'AdmissionCloseDate', 'UpdatedAt'
  ],
  'BATCH_MONITORS': [
    'BatchName', 'UserID', 'UserName', 'Email', 'Mobile', 'Designation', 'AppointedBy', 'AppointedAt'
  ],
  'DATE_BANNERS': [
    'Date', 'Enabled', 'Mode', 'Title', 'Text', 'ImageUrl', 'CtaText', 'CtaLink', 'UpdatedAt'
  ],
  'DASHBOARD_BANNERS': [
    'SlideIndex', 'Mode', 'ScheduleType', 'TargetDate', 'AutoScrollSec',
    'Title', 'Text', 'ImageUrl', 'CtaText', 'CtaLink', 'UpdatedAt'
  ],
  'SCHEDULED_LIVE_TESTS': [
    'TestID', 'Title', 'Category', 'Type', 'MaterialID', 'EvalRuleKey', 'TargetBatch',
    'StartTime', 'EndTime', 'DurationMins', 'ResultDisplayMode', 'ResultPublishTime',
    'DisappearAfterMinutes', 'AutoReminderMinutes', 'ResultAnnounced', 'AllowReattempt',
    'VoiceMode', 'SpeedWpm', 'FluctuationMode', 'ReadingTimeMins',
    'WordFrom', 'WordTo', 'PitmanImageUrl', 'CustomPassage', 'CustomOverridesJson',
    'Status', 'CreatedAt', 'UpdatedAt'
  ],
  'EXAM_DRAFTS': [
    'UserID', 'ExamKey', 'DraftType', 'Title', 'DraftJson', 'UpdatedAt'
  ],
  'BOOKS': [
    'BookID', 'Title', 'Author', 'Category', 'Description', 'CoverUrl',
    'FormatType', 'PhysicalPrice', 'VirtualPrice', 'VirtualPdfUrl',
    'StockQty', 'Active', 'CreatedAt', 'UpdatedAt'
  ],
  'BOOK_ORDERS': [
    'OrderID', 'UserID', 'UserName', 'UserEmail', 'UserMobile', 'BookID', 'BookTitle',
    'FormatChosen', 'AmountPaid', 'PaymentRef', 'ShippingAddress', 'City', 'Pincode',
    'Status', 'AdminNote', 'CreatedAt', 'UpdatedAt'
  ],
  'FEE_PLANS': [
    'PlanID', 'PlanCategory', 'BatchOrPlanName', 'OptionID', 'Cycle', 'OptionLabel',
    'Amount', 'ValidityDays', 'AllowInstallments', 'InstallmentCount', 'FirstInstallmentPercent',
    'AccessScope', 'IncludedBatches', 'IncludeUpcoming', 'AllowedModules', 'Description', 'UpdatedAt'
  ],
  'FEE_COUPONS': [
    'Code', 'DiscountType', 'Value', 'AppliesTo', 'ApplicableBatches',
    'MinAmount', 'MaxUses', 'UsedCount', 'ValidUntil', 'Active', 'Note', 'UpdatedAt'
  ],
  'FRANCHISE_BRANCHES': [
    'BranchCode', 'BranchName', 'City', 'ManagerName', 'Contact', 'ActiveStudents', 'AssignedBatches', 'Address', 'Status', 'CreatedAt'
  ],
  'BATCH_MESSAGE_REPLIES': [
    'ReplyID', 'MessageID', 'BatchName', 'AuthorID', 'AuthorName', 'AuthorRole', 'Text', 'Timestamp'
  ],
  'BATCH_POLL_OPTIONS': [
    'OptionID', 'MessageID', 'OptionText', 'SortOrder'
  ],
  'BATCH_POLL_VOTES': [
    'VoteID', 'MessageID', 'OptionID', 'VoterID', 'VoterName', 'VotedAt'
  ],
  'MATERIAL_AUDIO_TRACKS': [
    'TrackID', 'MaterialID', 'TrackOrder', 'Title', 'Url', 'StartTime', 'EndTime'
  ],
  'SHORTHAND_ANNOTATIONS': [
    'PadKey', 'PadID', 'TestID', 'StudentID', 'ReviewerID', 'ReviewerName', 'ReviewerRole',
    'OverlayUrl', 'Remarks', 'StrokesCount', 'AnnotationSummary', 'UpdatedAt', 'StrokesJson'
  ],
  'MATERIALS': [
    'ID', 'Type', 'Subtab', 'Category', 'Title', 'ContentOrUrl', 'ThumbnailUrl', 'LogoUrl',
    'AccessLevel', 'UploadedDate', 'Medium', 'Difficulty', 'ExamDate', 'TimeLimit',
    'TargetBatch', 'Description', 'CbtEvalRule', 'QuestionsCount', 'AudioStartTime',
    'AudioEndTime', 'MergedTracks', 'PublishAt', 'ExpireAt', 'AutoDeleteDays', 'AutoDeleteAt', 'AdditionalNotes',
    'AttachedPdfUrl', 'PdfDownloadable'
  ],
  'SUBTABS': ['ID', 'Type', 'SubtabName'],
  'HOMEWORK': ['ID', 'TargetDate', 'Title', 'Details', 'CreatedDate', 'TargetBatch'],
  'ANNOUNCEMENTS': ['ID', 'Title', 'Content', 'PostedDate'],
  'FEEDBACK': ['ID', 'UserID', 'UserName', 'Category', 'Message', 'SubmittedDate', 'AdminResponse'],
  'ACTIVITY_LOGS': ['LogID', 'UserID', 'UserName', 'ActivityType', 'Details', 'Timestamp'],
  'ACTIVITY_LOGS_ARCHIVE': ['LogID', 'UserID', 'UserName', 'ActivityType', 'Details', 'Timestamp', 'ArchivedAt'],
  'TEST_HISTORY': [
    'HistoryID', 'UserID', 'UserName', 'ExamName', 'PassageTitle', 'TimeDuration',
    'ErrorRelaxed', 'PenaltyWord', 'Date', 'GrossSpeed',
    'NetSpeed', 'TotalWord', 'TotalCharacter', 'TotalTypedCharacter', 'TotalTypedWords',
    'TotalBackspace', 'AccuracyPercentage', 'ErrorPercentage', 'MarksObtained', 'TotalMarks',
    'WrongTyped', 'WordLeft', 'ExtraTyped', 'ParaNotChanged', 'PunctuationError', 'CapitalError',
    'Status', 'TimeUsed', 'UserTranscription', 'ReferenceText', 'Timestamp', 'CorrectWords', 'ExtraMetaJson',
    'Batch', 'ExamRule', 'ExamCategory', 'FullMistakes', 'HalfMistakes', 'SpeedUnit', 'ResultGrade', 'AdditionalNotes',
    'IsCbtExam', 'LiveTestID', 'ProctoringScore', 'ProctoringViolations', 'LineSkipCount', 'UserTimeNetSpeed'
  ],
  'SETTINGS': ['Key', 'Value'],
  'EVALUATION_RULES': ['RuleKey', 'RuleJson'],
  'DAILY_GOALS': ['GoalID', 'UserID', 'UserName', 'Date', 'TargetWords', 'WordsCompleted', 'StrokesCompleted', 'TestsCount', 'Status', 'UpdatedAt'],
  'BATCH_MESSAGES': ['MessageID', 'BatchName', 'AuthorID', 'AuthorName', 'AuthorRole', 'Visibility', 'RecipientMonitorID', 'StudentUserID', 'StudentUserName', 'Tag', 'Pinned', 'Message', 'TargetWPM', 'TargetAcc', 'TargetDeadline', 'Status', 'Timestamp', 'PollStartTime', 'PollEndTime', 'AllowMultiple'],
  'TEST_HISTORY_ARCHIVE': [
    'HistoryID', 'UserID', 'UserName', 'ExamName', 'PassageTitle', 'TimeDuration',
    'ErrorRelaxed', 'PenaltyWord', 'Date', 'GrossSpeed',
    'NetSpeed', 'TotalWord', 'TotalCharacter', 'TotalTypedCharacter', 'TotalTypedWords',
    'TotalBackspace', 'AccuracyPercentage', 'ErrorPercentage', 'MarksObtained', 'TotalMarks',
    'WrongTyped', 'WordLeft', 'ExtraTyped', 'ParaNotChanged', 'PunctuationError', 'CapitalError',
    'Status', 'TimeUsed', 'UserTranscription', 'ReferenceText', 'Timestamp', 'CorrectWords', 'ExtraMetaJson',
    'Batch', 'ExamRule', 'ExamCategory', 'FullMistakes', 'HalfMistakes', 'SpeedUnit', 'ResultGrade', 'AdditionalNotes',
    'IsCbtExam', 'LiveTestID', 'ProctoringScore', 'ProctoringViolations', 'LineSkipCount', 'UserTimeNetSpeed', 'ArchivedAt'
  ],
  'FEE_LEDGER': [
    'ReceiptNo', 'UserID', 'StudentName', 'Batch', 'Branch',
    'AmountPaid', 'PaymentMode', 'ValidityUntil', 'IssuedBy', 'Timestamp',
    'FeeType', 'PlanName', 'ValidityDays', 'UTR', 'Status', 'Remarks', 'ReviewedBy', 'ReviewedAt',
    'CouponCode', 'DiscountAmount', 'TotalPlanFee', 'InstallmentLabel', 'RemainingBalance'
  ],
  'AUDIT_DIFF_LOGS': ['AuditID', 'ActorID', 'ActorName', 'TargetType', 'TargetKey', 'BeforeJson', 'AfterJson', 'Summary', 'Timestamp'],
  'SHORTHAND_PADS': ['PadID', 'UserID', 'UserName', 'Batch', 'MaterialID', 'MaterialTitle', 'DiagnosisTag', 'Notes', 'ImageDataOrUrl', 'SubmittedAt', 'ReviewStatus', 'ReviewedBy', 'ReviewerRole', 'ReviewerRemarks', 'ReviewedAt'],
  'TELEGRAM_CHANNELS': ['ChannelID', 'BatchName', 'ChannelLabel', 'ChannelLink', 'ChatID', 'Enabled', 'UpdatedAt'],
  'CBT_QUESTIONS': ['MaterialID', 'QuestionNo', 'Section', 'SubTopic', 'QuestionEn', 'QuestionHi', 'OptionA_En', 'OptionB_En', 'OptionC_En', 'OptionD_En', 'OptionA_Hi', 'OptionB_Hi', 'OptionC_Hi', 'OptionD_Hi', 'CorrectIndex', 'Explanation', 'ShortcutTrick'],
  'CBT_REVIEW_LOG': ['HistoryID', 'QuestionNo', 'Section', 'SubTopic', 'QuestionText', 'OptionA', 'OptionB', 'OptionC', 'OptionD', 'CorrectIndex', 'UserChoice', 'TimeSpentSec', 'ConfidenceTag', 'Explanation']
};

// Recover HH:mm cleanly even if Google Sheets previously coerced a cell into a 1899 Date/Time object or ISO timestamp
function extractHhMmFromSheetValue_(rawVal, tzOverride) {
  if (rawVal === undefined || rawVal === null || rawVal === '' || rawVal === '-') return '';
  var tz = tzOverride || DbConnectionManager.getTimeZone();
  if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
    return Utilities.formatDate(rawVal, tz, 'HH:mm');
  }
  var s = String(rawVal).trim();
  if (!s || s === '-') return '';
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) {
    var parts = s.split(':');
    var hh = parseInt(parts[0], 10);
    var mm = parseInt(parts[1], 10);
    if (!isNaN(hh) && !isNaN(mm) && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    }
  }
  // Recover ISO string (e.g. from CacheService JSON.stringify of a Sheets Date object like 1899-12-30T12:30:00.000Z) or Date.toString()
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) || /GMT|UTC|1899|1900/.test(s)) {
    var parsedDt = new Date(s);
    if (!isNaN(parsedDt.getTime())) {
      return Utilities.formatDate(parsedDt, tz, 'HH:mm');
    }
  }
  return '';
}

function extractDateTimeLocalFromSheetValue_(rawVal, tzOverride) {
  if (rawVal === undefined || rawVal === null || rawVal === '' || rawVal === '-') return '';
  var tz = tzOverride || DbConnectionManager.getTimeZone();
  if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
    return Utilities.formatDate(rawVal, tz, "yyyy-MM-dd'T'HH:mm");
  }
  var s = String(rawVal).trim();
  if (!s || s === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s)) return s.replace(/\s+/, 'T').slice(0, 16);
  var parsedDt = new Date(s);
  if (!isNaN(parsedDt.getTime())) {
    return Utilities.formatDate(parsedDt, tz, "yyyy-MM-dd'T'HH:mm");
  }
  return '';
}

function parseAutoSendScheduleSettings_(settings) {
  var tz = DbConnectionManager.getTimeZone();
  var list = Array.isArray(settings) ? settings : [];
  var autoWeeklyReportAll = true;
  var autoWeeklyReportTime = '18:00';
  var autoWeeklyReportTgEnabled = true;
  var autoWeeklyReportTgTime = '18:15';
  var dailyDigestTime = '23:50';
  var dailyDigestEmailTime = '23:55';
  var dailyDigestChannel = 'both';
  var dailyDigestTgEnabled = null;
  var dailyDigestEmailEnabled = null;
  var liveRankTgEnabled = true;
  var liveRankEmailEnabled = true;
  var liveRankTgTime = '';
  var liveRankEmailTime = '';
  for (var swi = 0; swi < list.length; swi++) {
    var swKey = String(list[swi].Key || '').toUpperCase().trim();
    var rawVal = list[swi].Value;
    var swVal = String(rawVal === undefined || rawVal === null ? '' : rawVal).trim();
    var swLow = swVal.toLowerCase();
    var isFalseSw = (swLow === 'false' || swLow === 'no' || swLow === '0');
    if (swKey === 'AUTO_WEEKLY_REPORT_TO_ALL') {
      autoWeeklyReportAll = !isFalseSw;
    } else if (swKey === 'AUTO_WEEKLY_REPORT_TIME') {
      var parsedWkEm = extractHhMmFromSheetValue_(rawVal, tz);
      if (parsedWkEm) autoWeeklyReportTime = parsedWkEm;
    } else if (swKey === 'AUTO_WEEKLY_REPORT_TELEGRAM') {
      autoWeeklyReportTgEnabled = !isFalseSw;
    } else if (swKey === 'AUTO_WEEKLY_REPORT_TG_TIME') {
      var parsedWkTg = extractHhMmFromSheetValue_(rawVal, tz);
      if (parsedWkTg) autoWeeklyReportTgTime = parsedWkTg;
    } else if (swKey === 'DAILY_DIGEST_TIME' || swKey === 'DAILY_DIGEST_TG_TIME') {
      var parsedDayTg = extractHhMmFromSheetValue_(rawVal, tz);
      if (parsedDayTg) dailyDigestTime = parsedDayTg;
    } else if (swKey === 'DAILY_DIGEST_EMAIL_TIME') {
      var parsedDayEm = extractHhMmFromSheetValue_(rawVal, tz);
      if (parsedDayEm) dailyDigestEmailTime = parsedDayEm;
    } else if (swKey === 'DAILY_DIGEST_CHANNEL' && (swLow === 'both' || swLow === 'telegram' || swLow === 'email')) {
      dailyDigestChannel = swLow;
    } else if (swKey === 'DAILY_DIGEST_TG_ENABLED') {
      dailyDigestTgEnabled = !isFalseSw;
    } else if (swKey === 'DAILY_DIGEST_EMAIL_ENABLED') {
      dailyDigestEmailEnabled = !isFalseSw;
    } else if (swKey === 'AUTO_SEND_LIVETEST_RANK_TELEGRAM') {
      liveRankTgEnabled = !isFalseSw;
    } else if (swKey === 'AUTO_SEND_LIVETEST_RANK_EMAIL') {
      liveRankEmailEnabled = !isFalseSw;
    } else if (swKey === 'LIVETEST_RANK_TELEGRAM_TIME') {
      var parsedLrTg = extractHhMmFromSheetValue_(rawVal, tz);
      if (parsedLrTg) liveRankTgTime = parsedLrTg;
    } else if (swKey === 'LIVETEST_RANK_EMAIL_TIME') {
      var parsedLrEm = extractHhMmFromSheetValue_(rawVal, tz);
      if (parsedLrEm) liveRankEmailTime = parsedLrEm;
    }
  }
  if (dailyDigestTgEnabled === null) dailyDigestTgEnabled = (dailyDigestChannel !== 'email');
  if (dailyDigestEmailEnabled === null) dailyDigestEmailEnabled = (dailyDigestChannel !== 'telegram');
  return {
    autoWeeklyReportAll: autoWeeklyReportAll,
    autoWeeklyReportTime: autoWeeklyReportTime,
    autoWeeklyReportTgEnabled: autoWeeklyReportTgEnabled,
    autoWeeklyReportTgTime: autoWeeklyReportTgTime,
    dailyDigestTime: dailyDigestTime,
    dailyDigestEmailTime: dailyDigestEmailTime,
    dailyDigestChannel: dailyDigestChannel,
    dailyDigestTgEnabled: dailyDigestTgEnabled,
    dailyDigestEmailEnabled: dailyDigestEmailEnabled,
    liveRankTgEnabled: liveRankTgEnabled,
    liveRankEmailEnabled: liveRankEmailEnabled,
    liveRankTgTime: liveRankTgTime,
    liveRankEmailTime: liveRankEmailTime,
    weeklyAutoConfig: {
      emailEnabled: autoWeeklyReportAll,
      emailTime: autoWeeklyReportTime,
      telegramEnabled: autoWeeklyReportTgEnabled,
      telegramTime: autoWeeklyReportTgTime
    },
    dailyAutoConfig: {
      telegramEnabled: dailyDigestTgEnabled,
      telegramTime: dailyDigestTime,
      emailEnabled: dailyDigestEmailEnabled,
      emailTime: dailyDigestEmailTime,
      channel: dailyDigestChannel
    },
    liveRankAutoConfig: {
      telegramEnabled: liveRankTgEnabled,
      telegramTime: liveRankTgTime,
      emailEnabled: liveRankEmailEnabled,
      emailTime: liveRankEmailTime
    }
  };
}

// Clean 1-Value-Per-Cell Tabular Storage Helpers (Zero JSON in cells except EVALUATION_RULES)
function upsertSettingScalar(keyName, scalarValue) {
  var sheet = getOrCreateSheet('SETTINGS');
  var data = sheet.getDataRange().getValues();
  var upperKey = String(keyName || '').toUpperCase().trim();
  if (!upperKey) return;
  var cleanVal = (scalarValue === undefined || scalarValue === null || scalarValue === '') ? '-' : scalarValue;
  if (typeof cleanVal === 'boolean') cleanVal = cleanVal ? 'Yes' : 'No';
  else if (typeof cleanVal === 'object') cleanVal = String(cleanVal);
  else cleanVal = safeSheetCellValue(String(cleanVal), 48000);
  var matchingRows = [];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').toUpperCase().trim() === upperKey) {
      matchingRows.push(i + 1);
    }
  }
  if (matchingRows.length > 0) {
    var valRange = sheet.getRange(matchingRows[0], 2);
    try { valRange.setNumberFormat('@'); } catch (_nfErr) {}
    valRange.setValue(cleanVal);
    // Clean any duplicate key rows bottom-up so SETTINGS stays 100% deduplicated
    for (var d = matchingRows.length - 1; d >= 1; d--) {
      sheet.deleteRow(matchingRows[d]);
    }
  } else {
    var nextRow = sheet.getLastRow() + 1;
    var rowRange = sheet.getRange(nextRow, 1, 1, 2);
    try { sheet.getRange(nextRow, 2).setNumberFormat('@'); } catch (_nfErr2) {}
    rowRange.setValues([[upperKey, cleanVal]]);
  }
  DbConnectionManager.markDirty('SETTINGS');
  invalidateSheetCache('SETTINGS');
}

function upsertSettingsScalarMap(kvMap) {
  if (!kvMap || typeof kvMap !== 'object') return;
  var sheet = getOrCreateSheet('SETTINGS');
  var data = sheet.getDataRange().getValues();
  var rowLookup = {};
  var dupRowsToDelete = [];
  for (var i = 1; i < data.length; i++) {
    var ek = String(data[i][0] || '').toUpperCase().trim();
    if (!ek) continue;
    if (!rowLookup[ek]) {
      rowLookup[ek] = i + 1;
    } else {
      dupRowsToDelete.push(i + 1);
    }
  }
  var toAppend = [];
  for (var k in kvMap) {
    if (!kvMap.hasOwnProperty(k)) continue;
    var uk = String(k || '').toUpperCase().trim();
    if (!uk) continue;
    var val = kvMap[k];
    if (val === undefined || val === null || val === '') val = '-';
    else if (typeof val === 'boolean') val = val ? 'Yes' : 'No';
    else val = safeSheetCellValue(String(val), 48000);
    if (rowLookup[uk]) {
      var cellRng = sheet.getRange(rowLookup[uk], 2);
      try { cellRng.setNumberFormat('@'); } catch (_nfErr3) {}
      cellRng.setValue(val);
    } else {
      toAppend.push([uk, val]);
    }
  }
  if (toAppend.length > 0) {
    var startRow = sheet.getLastRow() + 1;
    try { sheet.getRange(startRow, 2, toAppend.length, 1).setNumberFormat('@'); } catch (_nfErr4) {}
    sheet.getRange(startRow, 1, toAppend.length, 2).setValues(toAppend);
  }
  for (var dr = dupRowsToDelete.length - 1; dr >= 0; dr--) {
    sheet.deleteRow(dupRowsToDelete[dr]);
  }
  DbConnectionManager.markDirty('SETTINGS');
  invalidateSheetCache('SETTINGS');
}

function removeSettingsKey(keyName) {
  var sheet = DbConnectionManager.getSheet('SETTINGS');
  if (!sheet) return;
  var upperKey = String(keyName || '').toUpperCase().trim();
  var data = sheet.getDataRange().getValues();
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][0] || '').toUpperCase().trim() === upperKey) {
      sheet.deleteRow(i + 1);
      DbConnectionManager.markDirty('SETTINGS');
      invalidateSheetCache('SETTINGS');
    }
  }
}

function enforceCleanSheetCellFormatting_(range) {
  if (!range) return;
  try {
    if (typeof range.isPartOfMerge === 'function' && range.isPartOfMerge()) {
      range.breakApart();
    }
  } catch (mergeErr) {}
  try {
    if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp.WrapStrategy && typeof range.setWrapStrategy === 'function') {
      range.setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
    }
  } catch (wrapErr) {}
}

function writeTabularMatrixSafely_(sheet, sheetName, matrix) {
  if (!sheet || !Array.isArray(matrix) || matrix.length === 0) return;
  var numCols = Array.isArray(matrix[0]) ? matrix[0].length : 0;
  if (numCols <= 0) return;
  var normalized = [];
  for (var r = 0; r < matrix.length; r++) {
    var srcRow = Array.isArray(matrix[r]) ? matrix[r] : [];
    var fixedRow = new Array(numCols);
    for (var c = 0; c < numCols; c++) {
      var cellVal = c < srcRow.length ? srcRow[c] : '-';
      if (cellVal === undefined || cellVal === null || cellVal === '') cellVal = '-';
      else if (typeof cellVal === 'string') cellVal = safeSheetCellValue(cellVal, 48000);
      fixedRow[c] = cellVal;
    }
    normalized.push(fixedRow);
  }
  var prevLastRow = sheet.getLastRow();
  var prevLastCol = sheet.getLastColumn();
  var targetRange = sheet.getRange(1, 1, normalized.length, numCols);
  enforceCleanSheetCellFormatting_(targetRange);
  // Write the complete replacement matrix FIRST so an exception never leaves the sheet wiped empty
  targetRange.setValues(normalized);
  if (prevLastRow > normalized.length) {
    var clearCols = Math.max(prevLastCol, numCols);
    if (clearCols > 0) {
      sheet.getRange(normalized.length + 1, 1, prevLastRow - normalized.length, clearCols).clearContent();
    }
  }
  if (prevLastCol > numCols && normalized.length > 0) {
    sheet.getRange(1, numCols + 1, normalized.length, prevLastCol - numCols).clearContent();
  }
  DbConnectionManager.markDirty(sheetName);
  invalidateSheetCache(sheetName);
}

function replaceSheetTabularRows(sheetName, rowObjects) {
  var sheet = getOrCreateSheet(sheetName);
  var headers = ensureSheetHeadersCached(sheet, sheetName);
  var outRows = [headers];
  var list = Array.isArray(rowObjects) ? rowObjects : [];
  for (var r = 0; r < list.length; r++) {
    var obj = list[r] || {};
    var lowerObj = {};
    for (var ok in obj) {
      if (obj.hasOwnProperty(ok)) lowerObj[String(ok || '').trim().toLowerCase()] = obj[ok];
    }
    var rowArr = [];
    for (var c = 0; c < headers.length; c++) {
      var col = String(headers[c] || '').trim();
      var v = obj.hasOwnProperty(col) ? obj[col] : lowerObj[col.toLowerCase()];
      if (v === undefined || v === null || v === '') v = '-';
      else if (typeof v === 'boolean') v = v ? 'Yes' : 'No';
      else if (typeof v === 'number') v = isNaN(v) ? 0 : v;
      else v = safeSheetCellValue(String(v), 48000);
      rowArr.push(v);
    }
    outRows.push(rowArr);
  }
  writeTabularMatrixSafely_(sheet, sheetName, outRows);
}

function replaceUserScopedRows(sheetName, userId, rowObjects) {
  var uid = String(userId || '').trim();
  if (!uid) return;
  var sheet = getOrCreateSheet(sheetName);
  var headers = ensureSheetHeadersCached(sheet, sheetName);
  var existingData = sheet.getDataRange().getValues();
  var rawHeaders = existingData.length > 0 ? existingData[0] : headers;
  var rawHeaderIdxByLower = {};
  for (var rh = 0; rh < rawHeaders.length; rh++) {
    var rk = String(rawHeaders[rh] || '').trim().toLowerCase();
    if (rk && rawHeaderIdxByLower[rk] === undefined) rawHeaderIdxByLower[rk] = rh;
  }
  var uidColIdx = rawHeaderIdxByLower['userid'] !== undefined ? rawHeaderIdxByLower['userid'] : headers.indexOf('UserID');
  if (uidColIdx === -1) uidColIdx = 0;
  var keptRows = [headers];
  for (var i = 1; i < existingData.length; i++) {
    if (String(existingData[i][uidColIdx] || '').trim() !== uid) {
      var mappedRow = [];
      for (var hc = 0; hc < headers.length; hc++) {
        var colLow = String(headers[hc] || '').trim().toLowerCase();
        var srcIdx = rawHeaderIdxByLower[colLow];
        var existingCell = (srcIdx !== undefined && srcIdx < existingData[i].length) ? existingData[i][srcIdx] : '-';
        mappedRow.push(existingCell === undefined || existingCell === null || existingCell === '' ? '-' : existingCell);
      }
      keptRows.push(mappedRow);
    }
  }
  var list = Array.isArray(rowObjects) ? rowObjects : [];
  for (var r = 0; r < list.length; r++) {
    var obj = list[r] || {};
    var lowerObj = {};
    for (var ok in obj) {
      if (obj.hasOwnProperty(ok)) lowerObj[String(ok || '').trim().toLowerCase()] = obj[ok];
    }
    var rowArr = [];
    for (var c = 0; c < headers.length; c++) {
      var col = String(headers[c] || '').trim();
      var v = obj.hasOwnProperty(col) ? obj[col] : lowerObj[col.toLowerCase()];
      if (v === undefined || v === null || v === '') v = '-';
      else if (typeof v === 'boolean') v = v ? 'Yes' : 'No';
      else if (typeof v === 'number') v = isNaN(v) ? 0 : v;
      else v = safeSheetCellValue(String(v), 48000);
      rowArr.push(v);
    }
    keptRows.push(rowArr);
  }
  writeTabularMatrixSafely_(sheet, sheetName, keptRows);
}

// Canonical Batch Helper: Always retains RP-Trail while keeping custom assigned batch(es) FIRST & strictly deduplicated
function normalizeUserBatchesWithFreeTier(rawVal) {
  var items = [];
  if (Array.isArray(rawVal)) {
    items = rawVal;
  } else {
    var s = String(rawVal || '').trim();
    if (s && s !== '-') {
      if (s.charAt(0) === '[') {
        try {
          var parsedArr = JSON.parse(s);
          if (Array.isArray(parsedArr)) items = parsedArr;
        } catch (_parseBatchErr) {
          items = s.split(/[,;|]+/);
        }
      } else {
        items = s.split(/[,;|]+/);
      }
    }
  }
  var custom = [];
  var seen = {};
  for (var i = 0; i < items.length; i++) {
    var b = String(items[i] || '').replace(/^[\[\]"'\s]+|[\[\]"'\s]+$/g, '').replace(/\s+/g, ' ').trim();
    if (!b || b === '-') continue;
    var low = b.toLowerCase();
    if (low === 'general batch' || low === 'free tier' || low === 'rp-trail') continue;
    if (!seen[low]) {
      seen[low] = true;
      custom.push(b);
    }
  }
  custom.push('RP-Trail');
  return custom.join(', ');
}

function ensureSheetHeadersCached(sheet, sheetName) {
  var expectedHeaders = SHEET_SCHEMAS[sheetName] || null;
  if (!sheet || !expectedHeaders || !expectedHeaders.length) return [];
  var reqHdrs = DbConnectionManager.getSheetHeaders(sheetName);
  if (Array.isArray(reqHdrs) && reqHdrs.length >= expectedHeaders.length) {
    return reqHdrs.slice();
  }
  var lastCol = sheet.getLastColumn();
  if (lastCol === 0) {
    var initRange = sheet.getRange(1, 1, 1, expectedHeaders.length);
    enforceCleanSheetCellFormatting_(initRange);
    initRange.setValues([expectedHeaders]);
    DbConnectionManager.markDirty(sheetName);
    DbConnectionManager.setSheetHeaders(sheetName, expectedHeaders.slice());
    return expectedHeaders.slice();
  }
  var existingHeadersRaw = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var existingHeaders = [];
  var existingLowerMap = {};
  for (var eh = 0; eh < existingHeadersRaw.length; eh++) {
    var cleanH = String(existingHeadersRaw[eh] || '').trim();
    existingHeaders.push(cleanH);
    if (cleanH) existingLowerMap[cleanH.toLowerCase()] = true;
  }
  var missing = [];
  for (var h = 0; h < expectedHeaders.length; h++) {
    var expH = String(expectedHeaders[h] || '').trim();
    if (expH && !existingLowerMap[expH.toLowerCase()]) {
      missing.push(expH);
      existingLowerMap[expH.toLowerCase()] = true;
    }
  }
  if (missing.length > 0) {
    var newHdrRange = sheet.getRange(1, lastCol + 1, 1, missing.length);
    enforceCleanSheetCellFormatting_(newHdrRange);
    newHdrRange.setValues([missing]);
    existingHeaders = existingHeaders.concat(missing);
    DbConnectionManager.markDirty(sheetName);
  }
  DbConnectionManager.setSheetHeaders(sheetName, existingHeaders.slice());
  return existingHeaders;
}

function setRowNamedColumns(sheet, sheetName, rowIndex, colMap) {
  if (!sheet || !rowIndex || rowIndex < 2 || !colMap) return;
  var headers = ensureSheetHeadersCached(sheet, sheetName);
  var headersLower = headers.map(function(h) { return String(h || '').trim().toLowerCase(); });
  var newColsToAdd = [];
  var colUpdates = [];
  for (var colName in colMap) {
    if (!colMap.hasOwnProperty(colName)) continue;
    var cleanName = String(colName || '').trim();
    if (!cleanName) continue;
    var idx = headersLower.indexOf(cleanName.toLowerCase());
    if (idx === -1) {
      headers.push(cleanName);
      headersLower.push(cleanName.toLowerCase());
      newColsToAdd.push(cleanName);
      idx = headers.length - 1;
    }
    var v = colMap[colName];
    colUpdates.push({ idx: idx, val: typeof v === 'string' ? safeSheetCellValue(v, 48500) : v });
  }
  if (!colUpdates.length) return;
  if (newColsToAdd.length > 0) {
    var startHdrCol = headers.length - newColsToAdd.length + 1;
    var newHdrRange = sheet.getRange(1, startHdrCol, 1, newColsToAdd.length);
    enforceCleanSheetCellFormatting_(newHdrRange);
    newHdrRange.setValues([newColsToAdd]);
    DbConnectionManager.setSheetHeaders(sheetName, headers.slice());
  }
  if (colUpdates.length === 1) {
    var singleCell = sheet.getRange(rowIndex, colUpdates[0].idx + 1);
    enforceCleanSheetCellFormatting_(singleCell);
    singleCell.setValue(colUpdates[0].val);
  } else {
    var rowRange = sheet.getRange(rowIndex, 1, 1, headers.length);
    var rowVals = rowRange.getValues()[0];
    for (var u = 0; u < colUpdates.length; u++) {
      rowVals[colUpdates[u].idx] = colUpdates[u].val;
    }
    enforceCleanSheetCellFormatting_(rowRange);
    rowRange.setValues([rowVals]);
  }
  DbConnectionManager.markDirty(sheetName);
}

function appendMappedSheetRow(sheet, sheetName, colMap) {
  if (!sheet || !colMap) return;
  var headers = ensureSheetHeadersCached(sheet, sheetName);
  var lowerMap = {};
  for (var k in colMap) {
    if (colMap.hasOwnProperty(k)) lowerMap[String(k || '').trim().toLowerCase()] = colMap[k];
  }
  var rowArr = [];
  for (var h = 0; h < headers.length; h++) {
    var col = String(headers[h] || '').trim();
    var val = colMap.hasOwnProperty(col) ? colMap[col] : lowerMap[col.toLowerCase()];
    if (val === undefined || val === null || val === '') val = '-';
    else if (typeof val === 'string') val = safeSheetCellValue(val, 48500);
    rowArr.push(val);
  }
  var nextRowIdx = Math.max(2, sheet.getLastRow() + 1);
  var rowRange = sheet.getRange(nextRowIdx, 1, 1, headers.length);
  enforceCleanSheetCellFormatting_(rowRange);
  rowRange.setValues([rowArr]);
  DbConnectionManager.markDirty(sheetName);
}

// Auto-offload any incoming data:image/... base64 string to Google Drive so ZERO base64 is ever stored in Sheets
function offloadBase64ImageToDrive_(rawVal, subFolderName, filePrefix) {
  var s = String(rawVal || '').trim();
  if (!s || s.indexOf('data:image/') !== 0) return s;
  if (typeof DriveApp === 'undefined') return '';
  try {
    var match = s.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return '';
    var mimeType = match[1] || 'image/jpeg';
    var ext = mimeType.indexOf('png') !== -1 ? 'png' : (mimeType.indexOf('webp') !== -1 ? 'webp' : (mimeType.indexOf('gif') !== -1 ? 'gif' : 'jpg'));
    var bytes = Utilities.base64Decode(match[2]);
    var safePrefix = String(filePrefix || 'Image').replace(/[^a-zA-Z0-9_-]/g, '_');
    var fileName = safePrefix + '_' + Date.now() + '.' + ext;
    var blob = Utilities.newBlob(bytes, mimeType, fileName);
    var folder = getOrCreateDriveMediaSubfolder(subFolderName || 'Portal_Images');
    var file = folder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {}
    var fileId = file.getId();
    return 'https://lh3.googleusercontent.com/d/' + fileId + '=s1600';
  } catch (err) {
    return '';
  }
}

// Clean Tabular Storage for CBT Questions (Zero JSON stored inside MATERIALS sheet)
function parseIncomingCbtQuestionsArray_(rawContent) {
  var str = String(rawContent || '').trim();
  if (!str) return null;
  if (str.charAt(0) !== '[' && str.charAt(0) !== '{') return null;
  try {
    var parsed = JSON.parse(str);
    var arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.questions) ? parsed.questions : null);
    if (!arr || !arr.length) return null;
    return arr;
  } catch (e) {
    return null;
  }
}

function saveCbtQuestionsTabular_(materialId, questionsArr) {
  var mid = String(materialId || '').trim();
  if (!mid || !Array.isArray(questionsArr) || !questionsArr.length) return 0;
  var sheet = getOrCreateSheet('CBT_QUESTIONS');
  var headers = ensureSheetHeadersCached(sheet, 'CBT_QUESTIONS');
  var existing = getSheetData('CBT_QUESTIONS');
  var kept = [];
  for (var i = 0; i < existing.length; i++) {
    if (String(existing[i].MaterialID || '').trim() !== mid) {
      kept.push(existing[i]);
    }
  }
  for (var qIdx = 0; qIdx < questionsArr.length; qIdx++) {
    var q = questionsArr[qIdx] || {};
    var optsEn = Array.isArray(q.optionsEn) ? q.optionsEn : (Array.isArray(q.options) ? q.options : []);
    var optsHi = Array.isArray(q.optionsHi) ? q.optionsHi : optsEn;
    var ansIdx = q.correctIndex !== undefined ? Number(q.correctIndex) : (q.answer !== undefined ? Number(q.answer) : 0);
    if (isNaN(ansIdx)) ansIdx = 0;
    kept.push({
      'MaterialID': mid,
      'QuestionNo': qIdx + 1,
      'Section': sanitizeInput(String(q.section || 'General').trim()),
      'SubTopic': sanitizeInput(String(q.subTopic || q.section || 'General').trim()),
      'QuestionEn': sanitizeInput(String(q.qEn || q.q || q.question || '').trim()),
      'QuestionHi': sanitizeInput(String(q.qHi || q.qEn || q.q || '').trim()),
      'OptionA_En': sanitizeInput(String(optsEn[0] !== undefined ? optsEn[0] : '').trim()),
      'OptionB_En': sanitizeInput(String(optsEn[1] !== undefined ? optsEn[1] : '').trim()),
      'OptionC_En': sanitizeInput(String(optsEn[2] !== undefined ? optsEn[2] : '').trim()),
      'OptionD_En': sanitizeInput(String(optsEn[3] !== undefined ? optsEn[3] : '').trim()),
      'OptionA_Hi': sanitizeInput(String(optsHi[0] !== undefined ? optsHi[0] : (optsEn[0] || '')).trim()),
      'OptionB_Hi': sanitizeInput(String(optsHi[1] !== undefined ? optsHi[1] : (optsEn[1] || '')).trim()),
      'OptionC_Hi': sanitizeInput(String(optsHi[2] !== undefined ? optsHi[2] : (optsEn[2] || '')).trim()),
      'OptionD_Hi': sanitizeInput(String(optsHi[3] !== undefined ? optsHi[3] : (optsEn[3] || '')).trim()),
      'CorrectIndex': ansIdx,
      'Explanation': sanitizeInput(String(q.explanation || '').trim()),
      'ShortcutTrick': sanitizeInput(String(q.shortcutTrick || '').trim())
    });
  }
  replaceSheetTabularRows('CBT_QUESTIONS', kept);
  return questionsArr.length;
}

function hydrateCbtMaterialsWithQuestions_(materialsList) {
  if (!Array.isArray(materialsList) || !materialsList.length) return materialsList;
  var needsHydrate = false;
  for (var i = 0; i < materialsList.length; i++) {
    var cu = String((materialsList[i] && materialsList[i].ContentOrUrl) || '').trim();
    if (cu.indexOf('CBT_SHEET:') === 0) {
      needsHydrate = true;
      break;
    }
  }
  if (!needsHydrate) return materialsList;
  var qRows = [];
  try { qRows = getSheetData('CBT_QUESTIONS') || []; } catch (e) { return materialsList; }
  var byMat = {};
  for (var r = 0; r < qRows.length; r++) {
    var row = qRows[r];
    var mid = String(row.MaterialID || '').trim();
    if (!mid || mid === '-') continue;
    if (!byMat[mid]) byMat[mid] = [];
    var cleanCell = function(v) { var s = String(v === undefined || v === null ? '' : v).trim(); return s === '-' ? '' : s; };
    var oEn = [cleanCell(row.OptionA_En), cleanCell(row.OptionB_En), cleanCell(row.OptionC_En), cleanCell(row.OptionD_En)];
    var oHi = [cleanCell(row.OptionA_Hi) || oEn[0], cleanCell(row.OptionB_Hi) || oEn[1], cleanCell(row.OptionC_Hi) || oEn[2], cleanCell(row.OptionD_Hi) || oEn[3]];
    byMat[mid].push({
      qNo: Number(row.QuestionNo) || (byMat[mid].length + 1),
      section: cleanCell(row.Section) || 'General',
      subTopic: cleanCell(row.SubTopic) || cleanCell(row.Section) || 'General',
      qEn: cleanCell(row.QuestionEn),
      qHi: cleanCell(row.QuestionHi) || cleanCell(row.QuestionEn),
      optionsEn: oEn,
      optionsHi: oHi,
      correctIndex: Number(row.CorrectIndex) || 0,
      explanation: cleanCell(row.Explanation),
      shortcutTrick: cleanCell(row.ShortcutTrick)
    });
  }
  return materialsList.map(function(m) {
    if (!m) return m;
    var cu = String(m.ContentOrUrl || '').trim();
    if (cu.indexOf('CBT_SHEET:') !== 0) return m;
    var keyId = cu.slice(10).trim() || String(m.ID || '').trim();
    var qList = byMat[keyId];
    if (!qList || !qList.length) return m;
    qList.sort(function(a, b) { return (a.qNo || 0) - (b.qNo || 0); });
    var clone = {};
    for (var k in m) clone[k] = m[k];
    clone.ContentOrUrl = JSON.stringify(qList);
    clone.QuestionsCount = qList.length;
    return clone;
  });
}

function saveCbtReviewLogTabular_(historyId, reviewArr) {
  var hid = String(historyId || '').trim();
  if (!hid || !Array.isArray(reviewArr) || !reviewArr.length) return;
  var sheet = getOrCreateSheet('CBT_REVIEW_LOG');
  var headers = ensureSheetHeadersCached(sheet, 'CBT_REVIEW_LOG');
  var rowsToAppend = [];
  for (var i = 0; i < reviewArr.length; i++) {
    var q = reviewArr[i] || {};
    var opts = Array.isArray(q.options) ? q.options : [];
    rowsToAppend.push([
      hid,
      i + 1,
      sanitizeInput(String(q.section || 'General').trim()),
      sanitizeInput(String(q.subTopic || q.section || 'General').trim()),
      safeSheetCellValue(sanitizeInput(String(q.q || q.qEn || '').trim()), 2000),
      safeSheetCellValue(sanitizeInput(String(opts[0] !== undefined ? opts[0] : '-').trim()), 800),
      safeSheetCellValue(sanitizeInput(String(opts[1] !== undefined ? opts[1] : '-').trim()), 800),
      safeSheetCellValue(sanitizeInput(String(opts[2] !== undefined ? opts[2] : '-').trim()), 800),
      safeSheetCellValue(sanitizeInput(String(opts[3] !== undefined ? opts[3] : '-').trim()), 800),
      q.correctAnswer !== undefined ? Number(q.correctAnswer) : 0,
      q.userChoice !== undefined ? Number(q.userChoice) : -1,
      q.timeSpentSec !== undefined ? Number(q.timeSpentSec) : 0,
      sanitizeInput(String(q.confidenceTag || 'none').trim()),
      safeSheetCellValue(sanitizeInput(String(q.explanation || '-').trim()), 1500)
    ]);
  }
  if (rowsToAppend.length > 0) {
    var startRow = sheet.getLastRow() + 1;
    sheet.getRange(startRow, 1, rowsToAppend.length, headers.length).setValues(rowsToAppend);
    DbConnectionManager.markDirty('CBT_REVIEW_LOG');
    invalidateSheetCache('CBT_REVIEW_LOG');
  }
}

function readCbtReviewLogForHistoryId_(historyId) {
  var hid = String(historyId || '').trim();
  if (!hid) return [];
  var rows = [];
  try { rows = getSheetData('CBT_REVIEW_LOG') || []; } catch (e) { return []; }
  var out = [];
  var cleanCell = function(v) { var s = String(v === undefined || v === null ? '' : v).trim(); return s === '-' ? '' : s; };
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (String(r.HistoryID || '').trim() !== hid) continue;
    out.push({
      qNo: Number(r.QuestionNo) || (out.length + 1),
      section: cleanCell(r.Section) || 'General',
      subTopic: cleanCell(r.SubTopic) || cleanCell(r.Section) || 'General',
      q: cleanCell(r.QuestionText),
      options: [cleanCell(r.OptionA), cleanCell(r.OptionB), cleanCell(r.OptionC), cleanCell(r.OptionD)],
      correctAnswer: Number(r.CorrectIndex) || 0,
      userChoice: r.UserChoice !== undefined && r.UserChoice !== '' && r.UserChoice !== '-' ? Number(r.UserChoice) : -1,
      timeSpentSec: Number(r.TimeSpentSec) || 0,
      confidenceTag: cleanCell(r.ConfidenceTag) || 'none',
      explanation: cleanCell(r.Explanation)
    });
  }
  out.sort(function(a, b) { return (a.qNo || 0) - (b.qNo || 0); });
  return out;
}

function normalizeFeeStatusLabel(rawStatus) {
  var s = String(rawStatus || 'Pending').trim().toLowerCase();
  if (s === 'verified' || s === 'approved' || s === 'paid') return 'Approved';
  if (s === 'rejected' || s === 'declined' || s === 'failed') return 'Rejected';
  return 'Pending';
}

function readUserStudyPlannerTabular(userId) {
  var uid = String(userId || '').trim();
  if (!uid) return null;
  try {
    var rows = getSheetData('USER_STUDY_PLANNER');
    var userRows = [];
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].UserID || '').trim() === uid) userRows.push(rows[i]);
    }
    if (!userRows.length) return null;
    var plan = {
      track: 'ssc_80',
      presetLoaded: false,
      selectedDayIdx: 0,
      customTasksByDay: {},
      completedMap: {},
      updatedAt: 0
    };
    for (var r = 0; r < userRows.length; r++) {
      var row = userRows[r];
      if (row.Track && row.Track !== '-') plan.track = String(row.Track).trim();
      var plLow = String(row.PresetLoaded || '').toLowerCase().trim();
      if (plLow === 'yes' || plLow === 'true' || plLow === '1') plan.presetLoaded = true;
      var sDay = parseInt(row.SelectedDayIdx, 10);
      if (!isNaN(sDay)) plan.selectedDayIdx = sDay;
      var updMs = Date.parse(String(row.UpdatedAt || ''));
      if (!isNaN(updMs) && updMs > plan.updatedAt) plan.updatedAt = updMs;
      var taskId = String(row.TaskID || '').trim();
      if (!taskId || taskId === '-' || taskId === '__META__') continue;
      var dayIdx = parseInt(row.DayIndex, 10);
      var dayKey = isNaN(dayIdx) ? '0' : String(dayIdx);
      var isCustom = String(row.IsCustom || '').toLowerCase().trim() === 'yes';
      var isCompleted = String(row.IsCompleted || '').toLowerCase().trim() === 'yes';
      if (isCustom) {
        if (!Array.isArray(plan.customTasksByDay[dayKey])) plan.customTasksByDay[dayKey] = [];
        plan.customTasksByDay[dayKey].push({
          id: taskId,
          icon: 'fa-check-circle',
          color: '#4f46e5',
          title: String(row.TaskTitle || 'Custom Task'),
          actionView: (row.ActionView && row.ActionView !== '-') ? String(row.ActionView) : 'audio',
          isCustom: true
        });
      }
      if (isCompleted) {
        var compKey = (taskId.indexOf('_d') !== -1) ? taskId : (plan.track + '_d' + dayKey + '_' + taskId);
        plan.completedMap[compKey] = true;
      }
    }
    return plan;
  } catch (e) {
    return null;
  }
}

function writeUserStudyPlannerTabular(userId, plannerObj) {
  var uid = String(userId || '').trim();
  if (!uid || !plannerObj || typeof plannerObj !== 'object') return;
  var track = String(plannerObj.track || 'ssc_80').trim();
  var presetLoaded = Boolean(plannerObj.presetLoaded) ? 'Yes' : 'No';
  var selectedDayIdx = isNaN(parseInt(plannerObj.selectedDayIdx, 10)) ? 0 : parseInt(plannerObj.selectedDayIdx, 10);
  var nowIso = new Date().toISOString();
  var rowsToWrite = [];

  // Always write 1 clean metadata row so Track / PresetLoaded / SelectedDayIdx persist even with 0 custom tasks
  rowsToWrite.push({
    'RowID': 'SP-META-' + uid,
    'UserID': uid,
    'Track': track,
    'PresetLoaded': presetLoaded,
    'SelectedDayIdx': selectedDayIdx,
    'DayIndex': selectedDayIdx,
    'TaskID': '__META__',
    'TaskTitle': 'Planner Settings',
    'ActionView': '-',
    'IsCustom': 'No',
    'IsCompleted': 'No',
    'UpdatedAt': nowIso
  });

  var compMap = (plannerObj.completedMap && typeof plannerObj.completedMap === 'object') ? plannerObj.completedMap : {};
  var writtenCompKeys = {};
  var customByDay = (plannerObj.customTasksByDay && typeof plannerObj.customTasksByDay === 'object') ? plannerObj.customTasksByDay : {};
  for (var dKey in customByDay) {
    if (!customByDay.hasOwnProperty(dKey) || !Array.isArray(customByDay[dKey])) continue;
    for (var ti = 0; ti < customByDay[dKey].length; ti++) {
      var task = customByDay[dKey][ti];
      if (!task || !task.title) continue;
      var tId = String(task.id || ('custom_' + dKey + '_' + ti));
      var cKey = track + '_d' + dKey + '_' + tId;
      var doneFlag = Boolean(compMap[cKey]);
      if (doneFlag) writtenCompKeys[cKey] = true;
      rowsToWrite.push({
        'RowID': 'SP-C-' + uid + '-' + dKey + '-' + ti,
        'UserID': uid,
        'Track': track,
        'PresetLoaded': presetLoaded,
        'SelectedDayIdx': selectedDayIdx,
        'DayIndex': parseInt(dKey, 10) || 0,
        'TaskID': tId,
        'TaskTitle': sanitizeInput(String(task.title)).slice(0, 300),
        'ActionView': String(task.actionView || 'audio'),
        'IsCustom': 'Yes',
        'IsCompleted': doneFlag ? 'Yes' : 'No',
        'UpdatedAt': nowIso
      });
    }
  }
  var compIdx = 0;
  for (var ck in compMap) {
    if (!compMap.hasOwnProperty(ck) || !compMap[ck] || writtenCompKeys[ck]) continue;
    var dayMatch = ck.match(/_d(\d+)_/);
    var parsedDay = dayMatch ? parseInt(dayMatch[1], 10) : 0;
    rowsToWrite.push({
      'RowID': 'SP-D-' + uid + '-' + (compIdx++),
      'UserID': uid,
      'Track': track,
      'PresetLoaded': presetLoaded,
      'SelectedDayIdx': selectedDayIdx,
      'DayIndex': parsedDay,
      'TaskID': ck,
      'TaskTitle': 'Completed Template Task',
      'ActionView': '-',
      'IsCustom': 'No',
      'IsCompleted': 'Yes',
      'UpdatedAt': nowIso
    });
  }
  replaceUserScopedRows('USER_STUDY_PLANNER', uid, rowsToWrite);
}

function handleSaveWeeklyStudyPlanner(payload) {
  var actorRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  var uid = String(isStaff ? (payload.userId || payload._verifiedUserId || '') : (payload._verifiedUserId || payload.userId || '')).trim();
  if (!uid || uid === 'GUEST') {
    return { success: false, message: 'Valid userId required to save study planner.' };
  }
  var planner = (payload.planner && typeof payload.planner === 'object') ? payload.planner : null;
  if (!planner) {
    return { success: false, message: 'Planner payload is required.' };
  }
  writeUserStudyPlannerTabular(uid, planner);
  return {
    success: true,
    weeklyStudyPlanner: readUserStudyPlannerTabular(uid) || planner,
    message: 'Weekly study planner saved successfully.'
  };
}

function readUserCloudStateRow(userId) {
  var uid = String(userId || '').trim();
  if (!uid) return {};
  var out = {};
  try {
    // 1. Read clean scalar USER_CLOUD_STATE summary row (with legacy fallback)
    var rows = getSheetData('USER_CLOUD_STATE');
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].UserID || '').trim() === uid) {
        if (rows[i].Theme && rows[i].Theme !== '-') out.theme = String(rows[i].Theme);
        if (rows[i].HeatmapEnabled && rows[i].HeatmapEnabled !== '-') out.heatmapOn = (String(rows[i].HeatmapEnabled).toLowerCase() !== 'no');
        if (rows[i].DailyGoalTarget && rows[i].DailyGoalTarget !== '-') {
          var dg = parseInt(rows[i].DailyGoalTarget, 10);
          if (!isNaN(dg) && dg >= 50) out.dailyGoalTarget = dg;
        }
        if (rows[i].BestStreak && rows[i].BestStreak !== '-') {
          var bs = parseInt(rows[i].BestStreak, 10);
          if (!isNaN(bs) && bs > 0) out.bestStreak = bs;
        }
        // Backward-compat fallback if legacy row hasn't migrated yet
        if (rows[i].WeakOutlines && rows[i].WeakOutlines !== '-') out.weakOutlinesVault = parseReadableSheetData(rows[i].WeakOutlines, []);
        if (rows[i].SavedMcqs && rows[i].SavedMcqs !== '-') out.cbtBookmarkedMcqs = parseReadableSheetData(rows[i].SavedMcqs, []);
        if (rows[i].StudyPlanner && rows[i].StudyPlanner !== '-') out.weeklyStudyPlanner = parseReadableSheetData(rows[i].StudyPlanner, {});
        if (rows[i].ExtraCloudState && rows[i].ExtraCloudState !== '-') {
          var extra = parseReadableSheetData(rows[i].ExtraCloudState, {});
          if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
            for (var k in extra) {
              if (extra.hasOwnProperty(k)) out[k] = extra[k];
            }
          }
        }
        break;
      }
    }

    // 2. Read normalized tabular USER_STUDY_PLANNER (authoritative over legacy)
    var tabPlanner = readUserStudyPlannerTabular(uid);
    if (tabPlanner) out.weeklyStudyPlanner = tabPlanner;

    // 3. Read normalized tabular USER_WEAK_VAULT
    var weakRows = getSheetData('USER_WEAK_VAULT');
    var weakList = [];
    for (var w = 0; w < weakRows.length; w++) {
      if (String(weakRows[w].UserID || '').trim() === uid && weakRows[w].Word && weakRows[w].Word !== '-') {
        var wWrong = parseInt(weakRows[w].MistakeCount || 1, 10) || 1;
        var wCorrect = parseInt(weakRows[w].CorrectCount || 0, 10) || 0;
        var wLast = (weakRows[w].LastSeenAt && weakRows[w].LastSeenAt !== '-') ? String(weakRows[w].LastSeenAt) : '';
        weakList.push({
          word: String(weakRows[w].Word),
          typed: (weakRows[w].TypedWord && weakRows[w].TypedWord !== '-') ? String(weakRows[w].TypedWord) : 'Omitted',
          count: wWrong,
          wrongCount: wWrong,
          correctCount: wCorrect,
          category: (weakRows[w].Category && weakRows[w].Category !== '-') ? String(weakRows[w].Category) : 'General',
          lastSeen: wLast,
          lastSeenAt: wLast,
          mastered: String(weakRows[w].Mastered || '').toLowerCase().trim() === 'yes',
          notes: (weakRows[w].Notes && weakRows[w].Notes !== '-') ? String(weakRows[w].Notes) : '',
          ownerUserId: uid.toLowerCase()
        });
      }
    }
    if (weakList.length > 0) out.weakOutlinesVault = weakList;

    // 4. Read normalized tabular USER_CBT_SAVED_MCQS
    var bmRows = getSheetData('USER_CBT_SAVED_MCQS');
    var bmList = [];
    for (var b = 0; b < bmRows.length; b++) {
      if (String(bmRows[b].UserID || '').trim() === uid && bmRows[b].QuestionText && bmRows[b].QuestionText !== '-') {
        var bmQ = String(bmRows[b].QuestionText);
        var bmExam = (bmRows[b].ExamTitle && bmRows[b].ExamTitle !== '-') ? String(bmRows[b].ExamTitle) : 'CBT Mock';
        var bmRawAns = bmRows[b].CorrectOption;
        var bmAnsIdx = (bmRawAns !== undefined && bmRawAns !== null && bmRawAns !== '' && bmRawAns !== '-' && !isNaN(Number(bmRawAns))) ? Number(bmRawAns) : 0;
        var bmOpts = [
          bmRows[b].OptionA && bmRows[b].OptionA !== '-' ? String(bmRows[b].OptionA) : '',
          bmRows[b].OptionB && bmRows[b].OptionB !== '-' ? String(bmRows[b].OptionB) : '',
          bmRows[b].OptionC && bmRows[b].OptionC !== '-' ? String(bmRows[b].OptionC) : '',
          bmRows[b].OptionD && bmRows[b].OptionD !== '-' ? String(bmRows[b].OptionD) : ''
        ].filter(Boolean);
        bmList.push({
          id: (bmRows[b].McqID && bmRows[b].McqID !== '-') ? String(bmRows[b].McqID) : ('bm_' + (b + 1)),
          q: bmQ,
          qEn: bmQ,
          question: bmQ,
          testTitle: bmExam,
          examTitle: bmExam,
          section: (bmRows[b].Section && bmRows[b].Section !== '-') ? String(bmRows[b].Section) : 'General',
          subTopic: (bmRows[b].SubTopic && bmRows[b].SubTopic !== '-') ? String(bmRows[b].SubTopic) : 'General',
          options: bmOpts,
          optionsEn: bmOpts,
          answer: bmAnsIdx,
          correctIndex: bmAnsIdx,
          correctOption: String(bmAnsIdx),
          explanation: (bmRows[b].Explanation && bmRows[b].Explanation !== '-') ? String(bmRows[b].Explanation) : '',
          savedAt: (bmRows[b].SavedAt && bmRows[b].SavedAt !== '-') ? String(bmRows[b].SavedAt) : '',
          ownerUserId: uid.toLowerCase()
        });
      }
    }
    if (bmList.length > 0) out.cbtBookmarkedMcqs = bmList;

    // 5. Read normalized tabular USER_CBT_MISTAKES
    var mbRows = getSheetData('USER_CBT_MISTAKES');
    var mbList = [];
    for (var m = 0; m < mbRows.length; m++) {
      if (String(mbRows[m].UserID || '').trim() === uid && mbRows[m].QuestionText && mbRows[m].QuestionText !== '-') {
        var mbQ = String(mbRows[m].QuestionText);
        var mbExam = (mbRows[m].ExamTitle && mbRows[m].ExamTitle !== '-') ? String(mbRows[m].ExamTitle) : 'CBT Mock';
        var mbRawAns = mbRows[m].CorrectOption;
        var mbAnsIdx = (mbRawAns !== undefined && mbRawAns !== null && mbRawAns !== '' && mbRawAns !== '-' && !isNaN(Number(mbRawAns))) ? Number(mbRawAns) : 0;
        var mbRawPicked = mbRows[m].SelectedOption;
        var mbPicked = (mbRawPicked !== undefined && mbRawPicked !== null && mbRawPicked !== '' && mbRawPicked !== '-' && !isNaN(Number(mbRawPicked))) ? Number(mbRawPicked) : -1;
        var mbWrongCnt = parseInt(mbRows[m].MistakeCount || 1, 10) || 1;
        var mbOpts = [
          mbRows[m].OptionA && mbRows[m].OptionA !== '-' ? String(mbRows[m].OptionA) : '',
          mbRows[m].OptionB && mbRows[m].OptionB !== '-' ? String(mbRows[m].OptionB) : '',
          mbRows[m].OptionC && mbRows[m].OptionC !== '-' ? String(mbRows[m].OptionC) : '',
          mbRows[m].OptionD && mbRows[m].OptionD !== '-' ? String(mbRows[m].OptionD) : ''
        ].filter(Boolean);
        mbList.push({
          id: (mbRows[m].McqID && mbRows[m].McqID !== '-') ? String(mbRows[m].McqID) : ('mb_' + (m + 1)),
          q: mbQ,
          qEn: mbQ,
          question: mbQ,
          testTitle: mbExam,
          examTitle: mbExam,
          section: (mbRows[m].Section && mbRows[m].Section !== '-') ? String(mbRows[m].Section) : 'General',
          subTopic: (mbRows[m].SubTopic && mbRows[m].SubTopic !== '-') ? String(mbRows[m].SubTopic) : 'General',
          mistakeType: (mbRows[m].MistakeType && mbRows[m].MistakeType !== '-') ? String(mbRows[m].MistakeType) : 'wrong',
          options: mbOpts,
          optionsEn: mbOpts,
          userPicked: mbPicked,
          selectedOption: mbPicked >= 0 ? String(mbPicked) : '',
          answer: mbAnsIdx,
          correctIndex: mbAnsIdx,
          correctOption: String(mbAnsIdx),
          explanation: (mbRows[m].Explanation && mbRows[m].Explanation !== '-') ? String(mbRows[m].Explanation) : '',
          count: mbWrongCnt,
          wrongCount: mbWrongCnt,
          ownerUserId: uid.toLowerCase()
        });
      }
    }
    if (mbList.length > 0) out.cbtMistakeBank = mbList;

    // 6. Read normalized tabular USER_PREFERENCES (1 key & 1 scalar value per row)
    var prefRows = getSheetData('USER_PREFERENCES');
    var customPrefs = {};
    var pinnedRules = [];
    for (var p = 0; p < prefRows.length; p++) {
      if (String(prefRows[p].UserID || '').trim() !== uid) continue;
      var pk = String(prefRows[p].PrefKey || '').trim();
      var pv = prefRows[p].PrefValue;
      if (!pk || pk === '-' || pv === undefined || pv === null || pv === '-') continue;
      if (pk === 'dailyGoalTarget') {
        var gNum = parseInt(pv, 10);
        if (!isNaN(gNum) && gNum >= 50) out.dailyGoalTarget = gNum;
      } else if (pk === 'bestStreak') {
        var sNum = parseInt(pv, 10);
        if (!isNaN(sNum) && sNum > 0) out.bestStreak = sNum;
      } else if (pk === 'pinnedRule' || pk.indexOf('pinnedRule::') === 0) {
        pinnedRules.push(String(pv));
      } else if (pk.indexOf('customPref::') === 0) {
        var subKey = pk.slice(12);
        if (pv === 'Yes') customPrefs[subKey] = true;
        else if (pv === 'No') customPrefs[subKey] = false;
        else customPrefs[subKey] = pv;
      } else {
        out[pk] = (pv === 'Yes') ? true : ((pv === 'No') ? false : pv);
      }
    }
    if (Object.keys(customPrefs).length > 0) {
      out.customPrefs = Object.assign(out.customPrefs || {}, customPrefs);
    }
    if (pinnedRules.length > 0) {
      out.pinnedRules = pinnedRules;
    }
  } catch (e) {}
  return out;
}

function writeUserCloudStateRow(userId, cloudObj) {
  var uid = String(userId || '').trim();
  if (!uid || !cloudObj || typeof cloudObj !== 'object') return;
  try {
    var nowIso = new Date().toISOString();

    // 1. Write clean tabular USER_STUDY_PLANNER rows
    if (cloudObj.weeklyStudyPlanner && typeof cloudObj.weeklyStudyPlanner === 'object') {
      writeUserStudyPlannerTabular(uid, cloudObj.weeklyStudyPlanner);
    }

    // 2. Write clean tabular USER_WEAK_VAULT rows
    if (Array.isArray(cloudObj.weakOutlinesVault)) {
      var wRows = [];
      for (var w = 0; w < Math.min(cloudObj.weakOutlinesVault.length, 250); w++) {
        var item = cloudObj.weakOutlinesVault[w];
        if (!item || !item.word) continue;
        wRows.push({
          'RowID': 'WV-' + uid + '-' + (w + 1),
          'UserID': uid,
          'Word': sanitizeInput(String(item.word)).slice(0, 120),
          'TypedWord': sanitizeInput(String(item.typed || 'Omitted')).slice(0, 120),
          'MistakeCount': parseInt(item.wrongCount !== undefined ? item.wrongCount : (item.count || item.mistakes || 1), 10) || 1,
          'CorrectCount': parseInt(item.correctCount || 0, 10) || 0,
          'Category': sanitizeInput(String(item.category || 'General')).slice(0, 80),
          'LastSeenAt': String(item.lastSeen || item.lastSeenAt || item.updatedAt || nowIso),
          'Mastered': item.mastered ? 'Yes' : 'No',
          'Notes': sanitizeInput(String(item.notes || '-')).slice(0, 300),
          'UpdatedAt': nowIso
        });
      }
      replaceUserScopedRows('USER_WEAK_VAULT', uid, wRows);
    }

    // 3. Write clean tabular USER_CBT_SAVED_MCQS rows
    if (Array.isArray(cloudObj.cbtBookmarkedMcqs)) {
      var bRows = [];
      for (var b = 0; b < Math.min(cloudObj.cbtBookmarkedMcqs.length, 250); b++) {
        var bm = cloudObj.cbtBookmarkedMcqs[b];
        if (!bm || typeof bm !== 'object') continue;
        var bmQText = String(bm.q || bm.qEn || bm.question || bm.text || '').trim();
        if (!bmQText && !bm.id) continue;
        var opts = Array.isArray(bm.options) ? bm.options : (Array.isArray(bm.optionsEn) ? bm.optionsEn : []);
        var bmCorrectVal = (bm.answer !== undefined && bm.answer !== null && bm.answer !== '')
          ? String(bm.answer)
          : ((bm.correctIndex !== undefined && bm.correctIndex !== null && bm.correctIndex !== '')
            ? String(bm.correctIndex)
            : ((bm.correctOption !== undefined && bm.correctOption !== null && bm.correctOption !== '') ? String(bm.correctOption) : '0'));
        bRows.push({
          'RowID': 'BM-' + uid + '-' + (b + 1),
          'UserID': uid,
          'McqID': String(bm.id || ('BM-' + (b + 1))),
          'ExamTitle': sanitizeInput(String(bm.testTitle || bm.examTitle || 'CBT Mock')).slice(0, 200),
          'Section': sanitizeInput(String(bm.section || 'General')).slice(0, 120),
          'SubTopic': sanitizeInput(String(bm.subTopic || 'General')).slice(0, 120),
          'QuestionText': sanitizeInput(bmQText || '-').slice(0, 1000),
          'OptionA': sanitizeInput(String(opts[0] !== undefined ? opts[0] : (bm.optionA || '-'))).slice(0, 300),
          'OptionB': sanitizeInput(String(opts[1] !== undefined ? opts[1] : (bm.optionB || '-'))).slice(0, 300),
          'OptionC': sanitizeInput(String(opts[2] !== undefined ? opts[2] : (bm.optionC || '-'))).slice(0, 300),
          'OptionD': sanitizeInput(String(opts[3] !== undefined ? opts[3] : (bm.optionD || '-'))).slice(0, 300),
          'CorrectOption': sanitizeInput(bmCorrectVal).slice(0, 120),
          'Explanation': sanitizeInput(String(bm.explanation || '-')).slice(0, 1000),
          'SavedAt': String(bm.savedAt || nowIso)
        });
      }
      replaceUserScopedRows('USER_CBT_SAVED_MCQS', uid, bRows);
    }

    // 4. Write clean tabular USER_CBT_MISTAKES rows
    if (Array.isArray(cloudObj.cbtMistakeBank)) {
      var mRows = [];
      for (var m = 0; m < Math.min(cloudObj.cbtMistakeBank.length, 250); m++) {
        var mb = cloudObj.cbtMistakeBank[m];
        if (!mb || typeof mb !== 'object') continue;
        var mbQText = String(mb.q || mb.qEn || mb.question || mb.text || '').trim();
        if (!mbQText && !mb.id) continue;
        var mbOpts = Array.isArray(mb.options) ? mb.options : (Array.isArray(mb.optionsEn) ? mb.optionsEn : []);
        var mbPickedVal = (mb.userPicked !== undefined && mb.userPicked !== null && mb.userPicked !== '')
          ? String(mb.userPicked)
          : ((mb.selectedOption !== undefined && mb.selectedOption !== null && mb.selectedOption !== '') ? String(mb.selectedOption) : '-');
        var mbCorrectVal = (mb.answer !== undefined && mb.answer !== null && mb.answer !== '')
          ? String(mb.answer)
          : ((mb.correctIndex !== undefined && mb.correctIndex !== null && mb.correctIndex !== '')
            ? String(mb.correctIndex)
            : ((mb.correctOption !== undefined && mb.correctOption !== null && mb.correctOption !== '') ? String(mb.correctOption) : '0'));
        mRows.push({
          'RowID': 'MB-' + uid + '-' + (m + 1),
          'UserID': uid,
          'McqID': String(mb.id || ('MB-' + (m + 1))),
          'ExamTitle': sanitizeInput(String(mb.testTitle || mb.examTitle || 'CBT Mock')).slice(0, 200),
          'Section': sanitizeInput(String(mb.section || 'General')).slice(0, 120),
          'SubTopic': sanitizeInput(String(mb.subTopic || 'General')).slice(0, 120),
          'MistakeType': sanitizeInput(String(mb.mistakeType || 'wrong')).slice(0, 40),
          'QuestionText': sanitizeInput(mbQText || '-').slice(0, 1000),
          'OptionA': sanitizeInput(String(mbOpts[0] !== undefined ? mbOpts[0] : (mb.optionA || '-'))).slice(0, 300),
          'OptionB': sanitizeInput(String(mbOpts[1] !== undefined ? mbOpts[1] : (mb.optionB || '-'))).slice(0, 300),
          'OptionC': sanitizeInput(String(mbOpts[2] !== undefined ? mbOpts[2] : (mb.optionC || '-'))).slice(0, 300),
          'OptionD': sanitizeInput(String(mbOpts[3] !== undefined ? mbOpts[3] : (mb.optionD || '-'))).slice(0, 300),
          'SelectedOption': sanitizeInput(mbPickedVal).slice(0, 200),
          'CorrectOption': sanitizeInput(mbCorrectVal).slice(0, 200),
          'Explanation': sanitizeInput(String(mb.explanation || '-')).slice(0, 1000),
          'MistakeCount': parseInt(mb.wrongCount !== undefined ? mb.wrongCount : (mb.count || 1), 10) || 1,
          'UpdatedAt': nowIso
        });
      }
      replaceUserScopedRows('USER_CBT_MISTAKES', uid, mRows);
    }

    // 5. Write clean scalar key-value USER_PREFERENCES rows (1 key & 1 scalar value per row!)
    var prefRows = [];
    var skipPrefKeys = {
      emailVerified: true, mobileVerified: true, adminVisiblePassword: true, parentName: true,
      parentMobile: true, parentEmail: true, enrollmentValidUntil: true, membershipPlan: true,
      membershipValidUntil: true, memberAccessScope: true, memberIncludedBatches: true,
      memberIncludeUpcoming: true, memberJoinDate: true, feeStatus: true, allowedPortalTabs: true,
      theme: true, heatmapEnabled: true, heatmapOn: true, mfaPin: true, allDevicesLocked: true,
      deviceBindingStrict: true, boundDeviceId: true, activeDeviceId: true, activeSessionToken: true,
      previousBatch: true, autoSwitchedToFreeTier: true, lastLoginAt: true,
      weakOutlinesVault: true, cbtBookmarkedMcqs: true, cbtMistakeBank: true,
      weeklyStudyPlanner: true, customPrefs: true, pinnedRules: true, ownerUserId: true,
      updatedAtMs: true, cloudSyncedAt: true
    };
    if (cloudObj.dailyGoalTarget && parseInt(cloudObj.dailyGoalTarget, 10) >= 50) {
      prefRows.push({ 'UserID': uid, 'PrefKey': 'dailyGoalTarget', 'PrefValue': parseInt(cloudObj.dailyGoalTarget, 10), 'UpdatedAt': nowIso });
    }
    if (cloudObj.bestStreak && parseInt(cloudObj.bestStreak, 10) > 0) {
      prefRows.push({ 'UserID': uid, 'PrefKey': 'bestStreak', 'PrefValue': parseInt(cloudObj.bestStreak, 10), 'UpdatedAt': nowIso });
    }
    if (cloudObj.customPrefs && typeof cloudObj.customPrefs === 'object') {
      for (var cpk in cloudObj.customPrefs) {
        if (!cloudObj.customPrefs.hasOwnProperty(cpk)) continue;
        var cpv = cloudObj.customPrefs[cpk];
        if (cpv === undefined || cpv === null || typeof cpv === 'object') continue;
        prefRows.push({ 'UserID': uid, 'PrefKey': 'customPref::' + cpk, 'PrefValue': typeof cpv === 'boolean' ? (cpv ? 'Yes' : 'No') : String(cpv), 'UpdatedAt': nowIso });
      }
    }
    if (Array.isArray(cloudObj.pinnedRules)) {
      for (var pr = 0; pr < cloudObj.pinnedRules.length; pr++) {
        if (cloudObj.pinnedRules[pr]) {
          prefRows.push({ 'UserID': uid, 'PrefKey': 'pinnedRule::' + pr, 'PrefValue': String(cloudObj.pinnedRules[pr]), 'UpdatedAt': nowIso });
        }
      }
    }
    for (var mk in cloudObj) {
      if (!cloudObj.hasOwnProperty(mk) || skipPrefKeys[mk]) continue;
      if (mk === 'dailyGoalTarget' || mk === 'bestStreak') continue;
      var mv = cloudObj[mk];
      if (mv === undefined || mv === null || typeof mv === 'object') continue;
      prefRows.push({ 'UserID': uid, 'PrefKey': mk, 'PrefValue': typeof mv === 'boolean' ? (mv ? 'Yes' : 'No') : String(mv), 'UpdatedAt': nowIso });
    }
    if (prefRows.length > 0) {
      replaceUserScopedRows('USER_PREFERENCES', uid, prefRows);
    }

    // 6. Update clean scalar summary row in USER_CLOUD_STATE (zero JSON/blob columns)
    var sheet = getOrCreateSheet('USER_CLOUD_STATE');
    var rows = getSheetData('USER_CLOUD_STATE');
    var targetRowIdx = -1;
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].UserID || '').trim() === uid) {
        targetRowIdx = i + 2;
        break;
      }
    }
    var summaryCols = {
      'UserID': uid,
      'Theme': cloudObj.theme ? String(cloudObj.theme) : '-',
      'HeatmapEnabled': (cloudObj.heatmapEnabled === false || cloudObj.heatmapOn === false) ? 'No' : 'Yes',
      'DailyGoalTarget': (cloudObj.dailyGoalTarget && parseInt(cloudObj.dailyGoalTarget, 10) >= 50) ? parseInt(cloudObj.dailyGoalTarget, 10) : '-',
      'BestStreak': (cloudObj.bestStreak && parseInt(cloudObj.bestStreak, 10) > 0) ? parseInt(cloudObj.bestStreak, 10) : '-',
      'StudyPlannerTrack': (cloudObj.weeklyStudyPlanner && cloudObj.weeklyStudyPlanner.track) ? String(cloudObj.weeklyStudyPlanner.track) : '-',
      'UpdatedAt': nowIso
    };
    if (targetRowIdx >= 2) {
      // Clear legacy blob columns if they still exist on older sheets
      var headers = ensureSheetHeadersCached(sheet, 'USER_CLOUD_STATE');
      if (headers.indexOf('WeakOutlines') !== -1) summaryCols['WeakOutlines'] = '-';
      if (headers.indexOf('SavedMcqs') !== -1) summaryCols['SavedMcqs'] = '-';
      if (headers.indexOf('StudyPlanner') !== -1) summaryCols['StudyPlanner'] = '-';
      if (headers.indexOf('ExtraCloudState') !== -1) summaryCols['ExtraCloudState'] = '-';
      setRowNamedColumns(sheet, 'USER_CLOUD_STATE', targetRowIdx, summaryCols);
    } else {
      appendMappedSheetRow(sheet, 'USER_CLOUD_STATE', summaryCols);
    }
    DbConnectionManager.markDirty('USER_CLOUD_STATE');
    invalidateSheetCache('USER_CLOUD_STATE');
  } catch (e) {}
}

function readUserSettingsFromRow(userObj, includeCloudState) {
  var u = userObj || {};
  var legacy = {};
  if (u.UserPreferencesJson && u.UserPreferencesJson !== '-') {
    legacy = parseReadableSheetData(u.UserPreferencesJson, {});
    if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) legacy = {};
  }
  var prefs = {};
  for (var lk in legacy) {
    if (legacy.hasOwnProperty(lk)) prefs[lk] = legacy[lk];
  }
  function isYesVal(v) {
    var s = String(v || '').toLowerCase().trim();
    return s === 'yes' || s === 'true' || s === '1';
  }
  function cleanStr(v) {
    var s = String(v === undefined || v === null ? '' : v).trim();
    return (s === '-' ? '' : s);
  }
  if (u.EmailVerified !== undefined && u.EmailVerified !== '' && u.EmailVerified !== '-') prefs.emailVerified = isYesVal(u.EmailVerified);
  if (u.MobileVerified !== undefined && u.MobileVerified !== '' && u.MobileVerified !== '-') prefs.mobileVerified = isYesVal(u.MobileVerified);
  // Never load plaintext passwords into preferences (all passwords are one-way hashed)
  if (prefs.adminVisiblePassword) delete prefs.adminVisiblePassword;
  if (cleanStr(u.ParentName)) prefs.parentName = cleanStr(u.ParentName);
  if (cleanStr(u.ParentMobile)) prefs.parentMobile = cleanStr(u.ParentMobile);
  if (cleanStr(u.ParentEmail)) prefs.parentEmail = cleanStr(u.ParentEmail);
  if (cleanStr(u.BatchValidUntil)) prefs.enrollmentValidUntil = cleanStr(u.BatchValidUntil);
  if (cleanStr(u.MembershipPlan)) prefs.membershipPlan = cleanStr(u.MembershipPlan);
  if (cleanStr(u.MembershipValidUntil)) prefs.membershipValidUntil = cleanStr(u.MembershipValidUntil);
  if (cleanStr(u.MemberAccessScope)) prefs.memberAccessScope = cleanStr(u.MemberAccessScope);
  if (cleanStr(u.MemberIncludedBatches)) prefs.memberIncludedBatches = cleanStr(u.MemberIncludedBatches);
  if (u.MemberIncludeUpcoming !== undefined && u.MemberIncludeUpcoming !== '' && u.MemberIncludeUpcoming !== '-') prefs.memberIncludeUpcoming = isYesVal(u.MemberIncludeUpcoming);
  if (cleanStr(u.MemberJoinDate)) prefs.memberJoinDate = cleanStr(u.MemberJoinDate);
  if (cleanStr(u.FeeStatus)) prefs.feeStatus = cleanStr(u.FeeStatus);
  if (cleanStr(u.StudentTabPermissions)) prefs.allowedPortalTabs = cleanStr(u.StudentTabPermissions);
  if (cleanStr(u.Theme)) prefs.theme = cleanStr(u.Theme);
  if (u.HeatmapEnabled !== undefined && u.HeatmapEnabled !== '' && u.HeatmapEnabled !== '-') prefs.heatmapEnabled = isYesVal(u.HeatmapEnabled);
  if (cleanStr(u.MfaPin)) prefs.mfaPin = cleanStr(u.MfaPin);
  if (u.AllDevicesLocked !== undefined && u.AllDevicesLocked !== '' && u.AllDevicesLocked !== '-') prefs.allDevicesLocked = isYesVal(u.AllDevicesLocked);
  if (u.DeviceBindingStrict !== undefined && u.DeviceBindingStrict !== '' && u.DeviceBindingStrict !== '-') prefs.deviceBindingStrict = isYesVal(u.DeviceBindingStrict);
  if (cleanStr(u.BoundDeviceId)) prefs.boundDeviceId = cleanStr(u.BoundDeviceId);
  if (cleanStr(u.ActiveDeviceId)) prefs.activeDeviceId = cleanStr(u.ActiveDeviceId);
  if (cleanStr(u.PreviousBatch)) prefs.previousBatch = cleanStr(u.PreviousBatch);
  if (u.AutoSwitchedToFreeTier !== undefined && u.AutoSwitchedToFreeTier !== '' && u.AutoSwitchedToFreeTier !== '-') prefs.autoSwitchedToFreeTier = isYesVal(u.AutoSwitchedToFreeTier);
  if (cleanStr(u.LastLoginAt)) prefs.lastLoginAt = cleanStr(u.LastLoginAt);
  if (u.DailyGoalTarget !== undefined && u.DailyGoalTarget !== '' && u.DailyGoalTarget !== '-') {
    var uGoal = parseInt(u.DailyGoalTarget, 10);
    if (!isNaN(uGoal) && uGoal >= 50) prefs.dailyGoalTarget = uGoal;
  }
  if (u.BestStreak !== undefined && u.BestStreak !== '' && u.BestStreak !== '-') {
    var uStreak = parseInt(u.BestStreak, 10);
    if (!isNaN(uStreak) && uStreak > 0) prefs.bestStreak = uStreak;
  }

  if (includeCloudState && u.UserID) {
    var cloud = readUserCloudStateRow(u.UserID);
    for (var ck in cloud) {
      if (cloud.hasOwnProperty(ck) && cloud[ck] !== undefined) prefs[ck] = cloud[ck];
    }
  }
  return prefs;
}

function syncUserReadableColumns(sheet, rowIndex, userObj, prefs, skipCloudStateWrite, extraCols) {
  try {
    if (!sheet || !rowIndex) return;
    var p = (prefs && typeof prefs === 'object' && !Array.isArray(prefs)) ? prefs : {};
    var u = userObj || {};
    var roleLow = String(u.Role || '').toLowerCase().trim();
    var emailVer = Boolean(p.emailVerified === true || String(u.EmailVerified || '').toLowerCase() === 'yes' || String(u.EmailVerified || '').toLowerCase() === 'true');
    var mobVer = Boolean(p.mobileVerified === true || String(u.MobileVerified || '').toLowerCase() === 'yes' || String(u.MobileVerified || '').toLowerCase() === 'true');
    if (p.adminVisiblePassword) delete p.adminVisiblePassword;
    var pName = String(p.parentName || (u.ParentName && u.ParentName !== '-' ? u.ParentName : '') || u.Name || '-').trim() || '-';
    var pMob = String(p.parentMobile || (u.ParentMobile && u.ParentMobile !== '-' ? u.ParentMobile : '') || u.Mobile || '-').trim() || '-';
    var pEmail = String(p.parentEmail || (u.ParentEmail && u.ParentEmail !== '-' ? u.ParentEmail : '') || u.Email || '-').trim() || '-';
    var validUntil = String(p.enrollmentValidUntil || (u.BatchValidUntil && u.BatchValidUntil !== '-' ? u.BatchValidUntil : '') || '-').trim() || '-';
    var memPlan = String(p.membershipPlan || (u.MembershipPlan && u.MembershipPlan !== '-' ? u.MembershipPlan : '') || (roleLow === 'member' ? 'Member All-Access Pass' : 'Standard')).trim();
    var memValid = String(p.membershipValidUntil || (u.MembershipValidUntil && u.MembershipValidUntil !== '-' ? u.MembershipValidUntil : '') || '-').trim() || '-';
    var memScope = String(p.memberAccessScope || (u.MemberAccessScope && u.MemberAccessScope !== '-' ? u.MemberAccessScope : '') || (roleLow === 'member' ? 'ALL_PAST_CURRENT_UPCOMING' : '-')).trim() || '-';
    var memBatchesRaw = p.memberIncludedBatches !== undefined ? p.memberIncludedBatches : (u.MemberIncludedBatches || '');
    var memBatchesStr = Array.isArray(memBatchesRaw)
      ? memBatchesRaw.map(function(x) { return String(x || '').trim(); }).filter(Boolean).join(', ')
      : String(memBatchesRaw || '').trim();
    if (!memBatchesStr) memBatchesStr = '-';
    var memIncludeUpc = (p.memberIncludeUpcoming !== undefined)
      ? Boolean(p.memberIncludeUpcoming)
      : (String(u.MemberIncludeUpcoming || '').toLowerCase() === 'yes' || memScope === 'ALL_PAST_CURRENT_UPCOMING' || memScope === 'CURRENT_AND_UPCOMING');
    var memJoin = String(p.memberJoinDate || (u.MemberJoinDate && u.MemberJoinDate !== '-' ? u.MemberJoinDate : '') || (roleLow === 'member' ? getScriptLocalDate() : '-')).trim() || '-';
    var feeSt = String(p.feeStatus || (u.FeeStatus && u.FeeStatus !== '-' ? u.FeeStatus : '') || 'Free (RP-Trail)').trim();
    var tabPerms = String(p.allowedPortalTabs || (u.StudentTabPermissions && u.StudentTabPermissions !== '-' ? u.StudentTabPermissions : '') || 'ALL').trim();
    var themeVal = String(p.theme || (u.Theme && u.Theme !== '-' ? u.Theme : '') || 'light').trim();
    var heatVal = (p.heatmapEnabled === false || String(u.HeatmapEnabled || '').toLowerCase() === 'no') ? 'No' : 'Yes';
    var mfaPinVal = String(p.mfaPin || (u.MfaPin && u.MfaPin !== '-' ? u.MfaPin : '') || '-').trim() || '-';
    var devLockAll = Boolean(p.allDevicesLocked === true || String(u.AllDevicesLocked || '').toLowerCase() === 'yes');
    var devStrict = Boolean(p.deviceBindingStrict === true || String(u.DeviceBindingStrict || '').toLowerCase() === 'yes');
    var boundDev = String(p.boundDeviceId !== undefined ? p.boundDeviceId : (u.BoundDeviceId || '')).trim() || '-';
    var actDev = String(p.activeDeviceId !== undefined ? p.activeDeviceId : (u.ActiveDeviceId || '')).trim() || '-';
    var prevBatch = String(p.previousBatch || (u.PreviousBatch && u.PreviousBatch !== '-' ? u.PreviousBatch : '') || '-').trim() || '-';
    var autoSw = Boolean(p.autoSwitchedToFreeTier === true || String(u.AutoSwitchedToFreeTier || '').toLowerCase() === 'yes');
    var lastLog = String(p.lastLoginAt || (u.LastLoginAt && u.LastLoginAt !== '-' ? u.LastLoginAt : '') || '-').trim() || '-';

    var noteParts = [];
    if (p.onboardedViaCsv) noteParts.push('CSV Onboarded: Yes');
    if (p.requiresContactVerification) noteParts.push('Contact Verification Pending');
    if (p.branch) noteParts.push('Branch: ' + p.branch);
    var notesStr = noteParts.length ? noteParts.join(' | ') : '-';

    var colPayload = {
      'EmailVerified': emailVer ? 'Yes' : 'No',
      'MobileVerified': mobVer ? 'Yes' : 'No',
      'ParentName': pName,
      'ParentMobile': pMob,
      'ParentEmail': pEmail,
      'BatchValidUntil': validUntil,
      'MembershipPlan': memPlan,
      'MembershipValidUntil': memValid,
      'MemberAccessScope': memScope,
      'MemberIncludedBatches': memBatchesStr,
      'MemberIncludeUpcoming': memIncludeUpc ? 'Yes' : 'No',
      'MemberJoinDate': memJoin,
      'FeeStatus': feeSt,
      'StudentTabPermissions': tabPerms,
      'Theme': themeVal,
      'HeatmapEnabled': heatVal,
      'MfaPin': mfaPinVal,
      'AllDevicesLocked': devLockAll ? 'Yes' : 'No',
      'DeviceBindingStrict': devStrict ? 'Yes' : 'No',
      'BoundDeviceId': boundDev,
      'ActiveDeviceId': actDev,
      'PreviousBatch': prevBatch,
      'AutoSwitchedToFreeTier': autoSw ? 'Yes' : 'No',
      'LastLoginAt': lastLog,
      'OtherNotes': notesStr,
      'DailyGoalTarget': (p.dailyGoalTarget && parseInt(p.dailyGoalTarget, 10) >= 50)
        ? parseInt(p.dailyGoalTarget, 10)
        : ((u.DailyGoalTarget && u.DailyGoalTarget !== '-') ? parseInt(u.DailyGoalTarget, 10) || '-' : '-'),
      'BestStreak': (p.bestStreak && parseInt(p.bestStreak, 10) > 0)
        ? parseInt(p.bestStreak, 10)
        : ((u.BestStreak && u.BestStreak !== '-') ? parseInt(u.BestStreak, 10) || '-' : '-')
    };
    if (extraCols && typeof extraCols === 'object') {
      for (var ek in extraCols) {
        if (extraCols.hasOwnProperty(ek)) colPayload[ek] = extraCols[ek];
      }
    }

    setRowNamedColumns(sheet, 'USERS', rowIndex, colPayload);

    // Persist large student collections cleanly in tabular user sheets (skip during login when unchanged!)
    if (!skipCloudStateWrite && u.UserID && (p.weakOutlinesVault !== undefined || p.cbtBookmarkedMcqs !== undefined || p.cbtMistakeBank !== undefined || p.weeklyStudyPlanner !== undefined || p.dailyGoalTarget !== undefined || p.customPrefs !== undefined)) {
      writeUserCloudStateRow(u.UserID, p);
    }
  } catch (syncErr) {}
}

function appendUserRowClean(userSheet, userObj, prefsObj) {
  var headers = userSheet.getLastColumn() > 0
    ? userSheet.getRange(1, 1, 1, userSheet.getLastColumn()).getValues()[0]
    : SHEET_SCHEMAS['USERS'];
  var rowVals = [];
  for (var c = 0; c < headers.length; c++) {
    var h = String(headers[c] || '').trim();
    if (h === 'UserPreferencesJson') {
      rowVals.push('-');
    } else if (userObj[h] !== undefined) {
      rowVals.push(userObj[h]);
    } else {
      rowVals.push('-');
    }
  }
  userSheet.appendRow(rowVals);
  var newRowIdx = userSheet.getLastRow();
  syncUserReadableColumns(userSheet, newRowIdx, userObj, prefsObj || {});
  return newRowIdx;
}

function parseInstituteBatchesMetaSettings(settingsData) {
  var meta = {};
  var ibSheet = null;
  try { ibSheet = DbConnectionManager.getSheet('INSTITUTE_BATCHES'); } catch (_ibErr) {}
  var hasTabSheet = Boolean(ibSheet && ibSheet.getLastRow() >= 1);
  var tabRows = hasTabSheet ? getSheetData('INSTITUTE_BATCHES') : [];
  var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  if (tabRows && tabRows.length > 0) {
    for (var t = 0; t < tabRows.length; t++) {
      var bn = String(tabRows[t].BatchName || '').trim();
      if (!bn || bn === '-') continue;
      var rawStatus = String(tabRows[t].Status || 'Open').trim().toLowerCase();
      var manualClosed = (bn.toLowerCase() !== 'rp-trail' && (rawStatus === 'closed' || rawStatus === 'enrollment_closed'));
      var normStatus = manualClosed ? 'Closed' : 'Open';
      var rawAcDate = normalizeSheetDateYmd_(tabRows[t].AdmissionCloseDate);
      var cleanAcDate = (rawAcDate && rawAcDate !== '-') ? rawAcDate : '';
      var dateClosed = Boolean(!manualClosed && bn.toLowerCase() !== 'rp-trail' && cleanAcDate && todayIso > cleanAcDate);
      var rawCreatedYmd = normalizeSheetDateYmd_(tabRows[t].CreatedAt);
      var rawValidityYmd = normalizeSheetDateYmd_(tabRows[t].ValidityDate);
      meta[bn] = {
        name: bn,
        createdAt: (rawCreatedYmd && rawCreatedYmd !== '-') ? rawCreatedYmd : '',
        validityDate: (rawValidityYmd && rawValidityYmd !== '-') ? rawValidityYmd : '',
        status: normStatus,
        enrollmentStatus: normStatus,
        admissionCloseDate: cleanAcDate,
        effectiveStatus: (manualClosed || dateClosed) ? 'Closed' : 'Open',
        closeReason: manualClosed ? 'manual' : (dateClosed ? 'date' : 'open')
      };
    }
    return meta;
  }
  if (hasTabSheet) return {};
  var rows = settingsData || getSheetData('SETTINGS');
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].Key || '').toUpperCase().trim() === 'INSTITUTE_BATCHES_META') {
      var parsed = parseReadableSheetData(rows[i].Value, {});
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  }
  return {};
}

function isMemberAllAccessActive(roleVal, prefs, rowObj) {
  var r = String(roleVal || '').toLowerCase().trim();
  if (r !== 'member') return false;
  var validStr = String((prefs && prefs.membershipValidUntil) || (rowObj && rowObj.MembershipValidUntil) || (prefs && prefs.enrollmentValidUntil) || '').trim();
  if (!validStr || validStr === '-') return true;
  var expMs = new Date(validStr + (validStr.length === 10 ? 'T23:59:59' : '')).getTime();
  if (isNaN(expMs)) return true;
  return Date.now() <= expMs;
}

function getOrCreateSheet(sheetName, skipHeaderCheck) {
  var sheet = DbConnectionManager.getSheet(sheetName);
  var ss = DbConnectionManager.getSpreadsheet();
  var expectedHeaders = SHEET_SCHEMAS[sheetName] || null;

  if (!sheet && ss) {
    var needsCreateLock = !DbConnectionManager.isWriteLocked();
    var createLock = null;
    if (needsCreateLock) {
      createLock = LockService.getScriptLock();
      try { createLock.tryLock(8000); } catch (_clErr) {}
    }
    try {
      sheet = ss.getSheetByName(sheetName);
      if (!sheet) {
        try {
          sheet = ss.insertSheet(sheetName);
        } catch (_insErr) {
          sheet = ss.getSheetByName(sheetName);
        }
      }
      if (sheet) {
        DbConnectionManager.setSheet(sheetName, sheet);
        if (expectedHeaders && expectedHeaders.length > 0 && sheet.getLastColumn() === 0) {
          var hdrRange = sheet.getRange(1, 1, 1, expectedHeaders.length);
          enforceCleanSheetCellFormatting_(hdrRange);
          hdrRange.setValues([expectedHeaders]);
          DbConnectionManager.markDirty(sheetName);
          DbConnectionManager.setSheetHeaders(sheetName, expectedHeaders.slice());
        }
      }
    } finally {
      if (createLock) {
        try { createLock.releaseLock(); } catch (_crErr) {}
      }
    }
    return sheet;
  }

  // Skip redundant getRange(1,1) header RPC during fast read-only queries
  if (sheet && !skipHeaderCheck && expectedHeaders && expectedHeaders.length > 0) {
    ensureSheetHeadersCached(sheet, sheetName);
  }
  return sheet;
}

function initSheets() {
  for (var sheetName in SHEET_SCHEMAS) {
    var sh = getOrCreateSheet(sheetName);
    try {
      if (sh && sh.getLastRow() > 0 && sh.getLastColumn() > 0) {
        enforceCleanSheetCellFormatting_(sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()));
      }
    } catch (fmtErr) {}
  }
}

var CACHEABLE_SHEETS = {
  'USERS': true,
  'USER_CLOUD_STATE': true,
  'USER_STUDY_PLANNER': true,
  'USER_WEAK_VAULT': true,
  'USER_CBT_SAVED_MCQS': true,
  'USER_CBT_MISTAKES': true,
  'USER_PREFERENCES': true,
  'INSTITUTE_BATCHES': true,
  'BATCH_MONITORS': true,
  'DATE_BANNERS': true,
  'DASHBOARD_BANNERS': true,
  'SCHEDULED_LIVE_TESTS': true,
  'FEE_PLANS': true,
  'FEE_COUPONS': true,
  'FRANCHISE_BRANCHES': true,
  'BATCH_MESSAGES': true,
  'BATCH_MESSAGE_REPLIES': true,
  'BATCH_POLL_OPTIONS': true,
  'BATCH_POLL_VOTES': true,
  'SHORTHAND_ANNOTATIONS': true,
  'MATERIAL_AUDIO_TRACKS': true,
  'MATERIALS': true,
  'CBT_QUESTIONS': true,
  'TEST_HISTORY': true,
  'EXAM_DRAFTS': true,
  'DAILY_GOALS': true,
  'FEEDBACK': true,
  'SUBTABS': true,
  'ANNOUNCEMENTS': true,
  'HOMEWORK': true,
  'SETTINGS': true,
  'EVALUATION_RULES': true,
  'FEE_LEDGER': true,
  'CBT_REVIEW_LOG': true
};

// Multi-chunk CacheService helpers so sheets larger than 95KB are cached reliably (up to ~680KB)
function cachePutChunked(cache, baseKey, strVal, ttlSec) {
  if (!cache || !strVal) return;
  try {
    var chunkSize = 85000;
    if (strVal.length <= chunkSize) {
      cache.put(baseKey + '_CNT', '1', ttlSec);
      cache.put(baseKey + '_0', strVal, ttlSec);
      return;
    }
    var count = Math.ceil(strVal.length / chunkSize);
    if (count > 8) return; // Skip caching only if truly massive (>680KB)
    var batchMap = {};
    batchMap[baseKey + '_CNT'] = String(count);
    for (var i = 0; i < count; i++) {
      batchMap[baseKey + '_' + i] = strVal.slice(i * chunkSize, (i + 1) * chunkSize);
    }
    cache.putAll(batchMap, ttlSec);
  } catch (e) {}
}

function cacheGetChunked(cache, baseKey) {
  if (!cache) return null;
  try {
    var cntRaw = cache.get(baseKey + '_CNT');
    if (!cntRaw) return null;
    var count = parseInt(cntRaw, 10) || 0;
    if (count <= 0 || count > 8) return null;
    if (count === 1) return cache.get(baseKey + '_0');
    var keys = [];
    for (var i = 0; i < count; i++) keys.push(baseKey + '_' + i);
    var map = cache.getAll(keys);
    var parts = [];
    for (var j = 0; j < keys.length; j++) {
      if (!map[keys[j]]) return null;
      parts.push(map[keys[j]]);
    }
    return parts.join('');
  } catch (e) {
    return null;
  }
}

function cacheRemoveChunked(cache, baseKey) {
  if (!cache) return;
  try {
    cache.removeAll([
      baseKey, baseKey + '_CNT',
      baseKey + '_0', baseKey + '_1', baseKey + '_2', baseKey + '_3',
      baseKey + '_4', baseKey + '_5', baseKey + '_6', baseKey + '_7'
    ]);
  } catch (e) {}
}

function invalidateSheetCache(sheetName) {
  DbConnectionManager.markDirty(sheetName);
  try {
    var cache = DbConnectionManager.getCache();
    if (cache) {
      cacheRemoveChunked(cache, 'SHEET_CACHE_V37_' + sheetName);
      if (sheetName === 'ACTIVITY_LOGS' || sheetName === 'ACTIVITY_LOGS_ARCHIVE') {
        cache.remove('RP_FAST_VISITS_V2');
      }
    }
  } catch (e) {}
}

function countLoginRowsInSheetFast_(sheetName) {
  try {
    var sheet = DbConnectionManager.getSheet(sheetName);
    if (!sheet) return 0;
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow <= 1 || lastCol <= 0) return 0;
    var hdrRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var actColIdx = -1;
    for (var c = 0; c < hdrRow.length; c++) {
      if (String(hdrRow[c] || '').trim().toLowerCase() === 'activitytype') {
        actColIdx = c + 1;
        break;
      }
    }
    if (actColIdx === -1) actColIdx = 4;
    if (actColIdx > lastCol) return 0;
    var colVals = sheet.getRange(2, actColIdx, lastRow - 1, 1).getValues();
    var count = 0;
    for (var i = 0; i < colVals.length; i++) {
      if (String(colVals[i][0] || '').toUpperCase().trim() === 'LOGIN') {
        count++;
      }
    }
    return count;
  } catch (e) {
    return 0;
  }
}

function getFastTotalVisitsCount() {
  try {
    var reqCached = DbConnectionManager.getVisitsCountCache();
    if (reqCached !== null && reqCached !== undefined) {
      return reqCached;
    }

    var cache = DbConnectionManager.getCache();
    if (cache && !DbConnectionManager.isWriteLocked()) {
      var cachedRaw = cache.get('RP_FAST_VISITS_V2');
      if (cachedRaw !== null && cachedRaw !== '') {
        var parsedVal = parseInt(cachedRaw, 10);
        if (!isNaN(parsedVal) && parsedVal >= 0) {
          DbConnectionManager.setVisitsCountCache(parsedVal);
          return parsedVal;
        }
      }
    }

    // Purge legacy ScriptProperties ratchet keys if present so deleted rows always reflect accurately (including 0)
    try {
      var props = PropertiesService.getScriptProperties();
      if (props.getProperty('RP_TOTAL_LOGIN_VISITS') !== null || props.getProperty('RP_TOTAL_LOGIN_VISITS_SYNC_MS') !== null) {
        props.deleteProperty('RP_TOTAL_LOGIN_VISITS');
        props.deleteProperty('RP_TOTAL_LOGIN_VISITS_SYNC_MS');
      }
    } catch (_propClrErr) {}

    // Single source of truth: live count of LOGIN rows across ACTIVITY_LOGS (+ ACTIVITY_LOGS_ARCHIVE if populated)
    var exactCount = countLoginRowsInSheetFast_('ACTIVITY_LOGS') + countLoginRowsInSheetFast_('ACTIVITY_LOGS_ARCHIVE');
    DbConnectionManager.setVisitsCountCache(exactCount);
    if (cache) {
      try { cache.put('RP_FAST_VISITS_V2', String(exactCount), 10); } catch (_vcPutErr) {}
    }
    return exactCount;
  } catch (e) {
    return 0;
  }
}

function incrementFastTotalVisitsCount() {
  // Visits count is derived authoritatively from ACTIVITY_LOGS; invalidate short cache so the new LOGIN row is counted immediately
  DbConnectionManager.setVisitsCountCache(null);
  try {
    var cache = DbConnectionManager.getCache();
    if (cache) cache.remove('RP_FAST_VISITS_V2');
  } catch (e) {}
}

function getLastSheetRowsFast_(sheetName, maxTailRows) {
  var limit = Math.max(1, parseInt(maxTailRows, 10) || 120);
  var reqCached = DbConnectionManager.getRequestRows(sheetName);
  if (reqCached !== null) {
    return reqCached.length > limit ? reqCached.slice(reqCached.length - limit) : reqCached;
  }
  var sheet = DbConnectionManager.getSheet(sheetName);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol <= 0) return [];
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var startRow = Math.max(2, lastRow - limit + 1);
  var numRows = lastRow - startRow + 1;
  var vals = sheet.getRange(startRow, 1, numRows, lastCol).getValues();
  var rows = [];
  for (var i = 0; i < vals.length; i++) {
    var row = {};
    for (var j = 0; j < headers.length; j++) {
      var colName = headers[j];
      if (!colName) continue;
      var v = vals[i][j];
      row[colName] = (v === '' || v === null || v === undefined) ? '-' : v;
    }
    rows.push(row);
  }
  return rows;
}

function getSheetData(sheetName) {
  var isWriteLocked = DbConnectionManager.isWriteLocked();
  var reqCached = DbConnectionManager.getRequestRows(sheetName);
  if (reqCached !== null) {
    return reqCached;
  }

  var cache = null;
  var cacheKey = 'SHEET_CACHE_V37_' + sheetName;
  // NEVER read from cross-request CacheService during locked write operations — prevents stale rowIndex corruption!
  if (!isWriteLocked && CACHEABLE_SHEETS[sheetName]) {
    try {
      cache = DbConnectionManager.getCache();
      var cachedJson = cache ? cacheGetChunked(cache, cacheKey) : null;
      if (cachedJson) {
        var parsedRows = JSON.parse(cachedJson);
        DbConnectionManager.setRequestRows(sheetName, parsedRows);
        return parsedRows;
      }
    } catch (e) {}
  }

  // Fast read path: skip extra header-write RPC when sheet already exists
  var sheet = DbConnectionManager.getSheet(sheetName);
  if (!sheet) {
    sheet = getOrCreateSheet(sheetName, false);
  }
  if (!sheet) return [];
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) {
    DbConnectionManager.setRequestRows(sheetName, []);
    // Do NOT cache empty '[]' for 240s in CacheService so transient/cleared states never poison concurrent readers
    return [];
  }
  var headers = data[0];
  var rows = [];
  var tz = DbConnectionManager.getTimeZone();

  var STRING_HEADERS = {
    'ID': true, 'UserID': true, 'Name': true, 'Email': true, 'Mobile': true,
    'Password': true, 'VisiblePassword': true, 'Role': true, 'Status': true, 'SessionToken': true,
    'AdminPermissions': true, 'Type': true, 'Subtab': true, 'Category': true,
    'Title': true, 'ContentOrUrl': true, 'ThumbnailUrl': true, 'LogoUrl': true,
    'AccessLevel': true, 'Medium': true, 'Difficulty': true, 'SubtabName': true,
    'ExamName': true, 'UserName': true, 'PassageTitle': true, 'TargetBatch': true,
    'ParentName': true, 'ParentMobile': true, 'ParentEmail': true, 'FeeStatus': true,
    'MembershipPlan': true, 'MembershipValidUntil': true, 'BatchValidUntil': true,
    'ValidityUntil': true, 'AdmissionCloseDate': true, 'LastActiveDate': true,
    'ReceiptNo': true, 'UTR': true, 'FeeType': true
  };

  var DATE_ONLY_HEADERS = {
    'TargetDate': true, 'ExamDate': true, 'Date': true, 'TypingDate': true,
    'ValidityDate': true, 'ValidUntil': true, 'MembershipValidUntil': true,
    'BatchValidUntil': true, 'EnrollmentValidUntil': true, 'MemberJoinDate': true,
    'BannerDate': true, 'DueDate': true, 'StartDate': true, 'EndDate': true,
    'ValidityUntil': true, 'AdmissionCloseDate': true, 'LastActiveDate': true,
    'CreatedAt': true
  };

  var DATE_TIME_LOCAL_HEADERS = {
    'StartTime': true, 'EndTime': true, 'ResultPublishTime': true,
    'PublishAt': true, 'ExpireAt': true, 'AutoDeleteAt': true
  };

  for (var i = 1; i < data.length; i++) {
    var row = {};
    for (var j = 0; j < headers.length; j++) {
      var colName = headers[j];
      if (!colName) continue;
      var val = data[i][j];
      if (DATE_ONLY_HEADERS[colName]) {
        if (val instanceof Date && !isNaN(val.getTime())) {
          val = Utilities.formatDate(val, tz, 'yyyy-MM-dd');
        } else if (val) {
          var sVal = String(val).trim();
          if (/^\d{4}-\d{2}-\d{2}$/.test(sVal)) {
            val = sVal;
          } else if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(sVal)) {
            var parsedDt = new Date(sVal);
            val = !isNaN(parsedDt.getTime()) ? Utilities.formatDate(parsedDt, tz, 'yyyy-MM-dd') : sVal.split('T')[0];
          } else if (sVal.indexOf('T') !== -1) {
            val = sVal.split('T')[0];
          } else {
            val = sVal;
          }
        }
      } else if (DATE_TIME_LOCAL_HEADERS[colName]) {
        if (val instanceof Date && !isNaN(val.getTime())) {
          val = Utilities.formatDate(val, tz, "yyyy-MM-dd'T'HH:mm");
        } else if (val) {
          val = String(val).trim();
        }
      } else if (sheetName === 'MATERIALS' && (colName === 'AudioStartTime' || colName === 'AudioEndTime')) {
        val = formatAudioMmSsValue(val);
      }
      if (val === '' || val === null || val === undefined) {
        row[colName] = '-';
      } else if (STRING_HEADERS[colName]) {
        row[colName] = String(val);
      } else {
        row[colName] = val;
      }
    }
    if (sheetName === 'MATERIALS') {
      // Read dedicated 1-value-per-cell columns first, then fallback to legacy ExtraMetaJson
      if (row.CbtEvalRule && row.CbtEvalRule !== '-' && (!row.CbtEvalRuleKey || row.CbtEvalRuleKey === '-')) {
        row.CbtEvalRuleKey = String(row.CbtEvalRule);
      }
      if (row.AudioStartTime && row.AudioStartTime !== '-') {
        row.AudioStartTime = formatAudioMmSsValue(row.AudioStartTime);
        row.MediaStartTime = row.AudioStartTime;
      }
      if (row.AudioEndTime && row.AudioEndTime !== '-') {
        row.AudioEndTime = formatAudioMmSsValue(row.AudioEndTime);
        row.MediaEndTime = row.AudioEndTime;
      }
      if (row.ExtraMetaJson && row.ExtraMetaJson !== '-') {
        try {
          var parsedMeta = parseReadableSheetData(row.ExtraMetaJson, {});
          if (parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)) {
            if (parsedMeta.TargetBatch && (!row.TargetBatch || row.TargetBatch === '-')) row.TargetBatch = parsedMeta.TargetBatch;
            if (parsedMeta.CbtEvalRuleKey && (!row.CbtEvalRuleKey || row.CbtEvalRuleKey === '-')) row.CbtEvalRuleKey = parsedMeta.CbtEvalRuleKey;
            if (parsedMeta.QuestionsCount !== undefined && (row.QuestionsCount === undefined || row.QuestionsCount === '-')) row.QuestionsCount = parsedMeta.QuestionsCount;
            if (parsedMeta.PublishAt && (!row.PublishAt || row.PublishAt === '-')) row.PublishAt = parsedMeta.PublishAt;
            if (parsedMeta.ExpireAt && (!row.ExpireAt || row.ExpireAt === '-')) row.ExpireAt = parsedMeta.ExpireAt;
            if (parsedMeta.AutoDeleteAt && (!row.AutoDeleteAt || row.AutoDeleteAt === '-')) row.AutoDeleteAt = parsedMeta.AutoDeleteAt;
            if (parsedMeta.AutoDeleteDays && (!row.AutoDeleteDays || row.AutoDeleteDays === '-')) row.AutoDeleteDays = parsedMeta.AutoDeleteDays;
            if (parsedMeta.MediaStartTime !== undefined && parsedMeta.MediaStartTime !== '' && (!row.MediaStartTime || row.MediaStartTime === '-')) row.MediaStartTime = String(parsedMeta.MediaStartTime);
            if (parsedMeta.MediaEndTime !== undefined && parsedMeta.MediaEndTime !== '' && (!row.MediaEndTime || row.MediaEndTime === '-')) row.MediaEndTime = String(parsedMeta.MediaEndTime);
            if (Array.isArray(parsedMeta.MergedAudioTracks) && parsedMeta.MergedAudioTracks.length > 0) row.MergedAudioTracks = parsedMeta.MergedAudioTracks;
          }
        } catch (e) {}
      }
    }
    if (sheetName === 'TEST_HISTORY') {
      if (row.IsCbtExam && row.IsCbtExam !== '-') row.isCbtExam = (String(row.IsCbtExam).toLowerCase() === 'yes' || String(row.IsCbtExam).toLowerCase() === 'true');
      if (row.LiveTestID && row.LiveTestID !== '-') row.liveTestId = String(row.LiveTestID);
      if (row.ProctoringScore !== undefined && row.ProctoringScore !== '' && row.ProctoringScore !== '-') row.proctoringIntegrityScore = Number(row.ProctoringScore) || 100;
      if (row.ProctoringViolations !== undefined && row.ProctoringViolations !== '' && row.ProctoringViolations !== '-') row.proctoringViolations = Number(row.ProctoringViolations) || 0;
      if (row.LineSkipCount !== undefined && row.LineSkipCount !== '' && row.LineSkipCount !== '-') row.lineSkipCount = Number(row.LineSkipCount) || 0;
      if (row.UserTimeNetSpeed !== undefined && row.UserTimeNetSpeed !== '' && row.UserTimeNetSpeed !== '-') row.userTimeNetSpeed = Number(row.UserTimeNetSpeed) || 0;
      if (row.ExtraMetaJson && row.ExtraMetaJson !== '-') {
        try {
          var parsedHistMeta = parseReadableSheetData(row.ExtraMetaJson, {});
          if (parsedHistMeta && typeof parsedHistMeta === 'object' && !Array.isArray(parsedHistMeta)) {
            for (var hk in parsedHistMeta) {
              if (row[hk] === undefined || row[hk] === '-') row[hk] = parsedHistMeta[hk];
            }
          }
        } catch (e) {}
      }
    }
    rows.push(row);
  }

  // Hydrate MergedAudioTracks from clean tabular MATERIAL_AUDIO_TRACKS sheet
  if (sheetName === 'MATERIALS' && rows.length > 0) {
    try {
      var trackRows = getSheetData('MATERIAL_AUDIO_TRACKS');
      if (trackRows && trackRows.length > 0) {
        var tracksByMat = {};
        for (var trI = 0; trI < trackRows.length; trI++) {
          var tr = trackRows[trI];
          var mId = String(tr.MaterialID || '').trim();
          if (!mId || mId === '-') continue;
          if (!tracksByMat[mId]) tracksByMat[mId] = [];
          tracksByMat[mId].push({
            order: parseInt(tr.TrackOrder || (tracksByMat[mId].length + 1), 10) || (tracksByMat[mId].length + 1),
            title: String(tr.Title && tr.Title !== '-' ? tr.Title : ('Part ' + (tracksByMat[mId].length + 1))),
            url: String(tr.Url && tr.Url !== '-' ? tr.Url : ''),
            startTime: String(tr.StartTime && tr.StartTime !== '-' ? tr.StartTime : ''),
            endTime: String(tr.EndTime && tr.EndTime !== '-' ? tr.EndTime : '')
          });
        }
        for (var mr = 0; mr < rows.length; mr++) {
          var matIdKey = String(rows[mr].ID || '').trim();
          if (tracksByMat[matIdKey] && tracksByMat[matIdKey].length > 0) {
            tracksByMat[matIdKey].sort(function(a, b) { return a.order - b.order; });
            rows[mr].MergedAudioTracks = tracksByMat[matIdKey];
          }
        }
      }
    } catch (trackHydrateErr) {}
  }

  DbConnectionManager.setRequestRows(sheetName, rows);

  if (cache && CACHEABLE_SHEETS[sheetName]) {
    try {
      var serialized = JSON.stringify(rows);
      cachePutChunked(cache, cacheKey, serialized, 300); // 5-minute multi-chunk cache
    } catch (e) {}
  }

  return rows;
}

// =========================================================================
// HUMAN-READABLE GOOGLE SHEET SERIALIZER & BACKWARD-COMPATIBLE PARSER
// Stores all structured data (except Evaluation Rules, which remain JSON)
// in clear, clean Key: Value / bullet plain text inside Google Sheets,
// while transparently reading both readable plain text and legacy JSON.
// =========================================================================
function formatReadableScalarForSheet(val) {
  if (val === null || val === undefined) return '-';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return isFinite(val) ? String(val) : '0';
  var s = String(val).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (s === '') return '';
  if (s.indexOf('\n') !== -1) {
    return s;
  }
  return s;
}

function serializeReadableLines(val, indent) {
  var pad = '';
  for (var p = 0; p < indent; p++) pad += '  ';
  var lines = [];

  if (val === null || val === undefined) {
    lines.push(pad + '-');
    return lines;
  }
  if (typeof val !== 'object') {
    var sc = formatReadableScalarForSheet(val);
    if (sc.indexOf('\n') !== -1) {
      lines.push(pad + '|');
      var parts = sc.split('\n');
      for (var i = 0; i < parts.length; i++) lines.push(pad + '  ' + parts[i]);
    } else {
      lines.push(pad + sc);
    }
    return lines;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) {
      lines.push(pad + '(empty list)');
      return lines;
    }
    for (var a = 0; a < val.length; a++) {
      var item = val[a];
      if (item === null || item === undefined) {
        lines.push(pad + '- -');
      } else if (typeof item !== 'object') {
        var isc = formatReadableScalarForSheet(item);
        if (isc.indexOf('\n') !== -1) {
          lines.push(pad + '- |');
          var iparts = isc.split('\n');
          for (var ip = 0; ip < iparts.length; ip++) lines.push(pad + '    ' + iparts[ip]);
        } else {
          lines.push(pad + '- ' + isc);
        }
      } else if (Array.isArray(item)) {
        lines.push(pad + '-');
        var nestedArr = serializeReadableLines(item, indent + 2);
        for (var na = 0; na < nestedArr.length; na++) lines.push(nestedArr[na]);
      } else {
        var objKeys = Object.keys(item).filter(function(k) { return item[k] !== undefined; });
        if (objKeys.length === 0) {
          lines.push(pad + '- (empty)');
        } else {
          for (var ok = 0; ok < objKeys.length; ok++) {
            var k = objKeys[ok];
            var v = item[k];
            var prefix = (ok === 0) ? (pad + '- ') : (pad + '  ');
            if (v !== null && typeof v === 'object') {
              if (Array.isArray(v) && v.length === 0) {
                lines.push(prefix + k + ': (empty list)');
              } else if (!Array.isArray(v) && Object.keys(v).filter(function(sk) { return v[sk] !== undefined; }).length === 0) {
                lines.push(prefix + k + ': (empty)');
              } else {
                lines.push(prefix + k + ':');
                var subLines = serializeReadableLines(v, indent + 2);
                for (var sl = 0; sl < subLines.length; sl++) lines.push(subLines[sl]);
              }
            } else {
              var vsc = formatReadableScalarForSheet(v);
              if (vsc.indexOf('\n') !== -1) {
                lines.push(prefix + k + ': |');
                var vparts = vsc.split('\n');
                for (var vp = 0; vp < vparts.length; vp++) lines.push(pad + '    ' + vparts[vp]);
              } else {
                lines.push(prefix + k + ': ' + vsc);
              }
            }
          }
        }
      }
    }
    return lines;
  }

  var keys = Object.keys(val).filter(function(k) { return val[k] !== undefined; });
  if (keys.length === 0) {
    lines.push(pad + '(empty)');
    return lines;
  }
  for (var ki = 0; ki < keys.length; ki++) {
    var key = keys[ki];
    var kv = val[key];
    if (kv !== null && typeof kv === 'object') {
      if (Array.isArray(kv) && kv.length === 0) {
        lines.push(pad + key + ': (empty list)');
      } else if (!Array.isArray(kv) && Object.keys(kv).filter(function(sk) { return kv[sk] !== undefined; }).length === 0) {
        lines.push(pad + key + ': (empty)');
      } else {
        lines.push(pad + key + ':');
        var childLines = serializeReadableLines(kv, indent + 1);
        for (var cl = 0; cl < childLines.length; cl++) lines.push(childLines[cl]);
      }
    } else {
      var kvsc = formatReadableScalarForSheet(kv);
      if (kvsc.indexOf('\n') !== -1) {
        lines.push(pad + key + ': |');
        var kvparts = kvsc.split('\n');
        for (var kvp = 0; kvp < kvparts.length; kvp++) lines.push(pad + '  ' + kvparts[kvp]);
      } else {
        lines.push(pad + key + ': ' + kvsc);
      }
    }
  }
  return lines;
}

function formatReadableSheetData(val, maxChars) {
  var limit = maxChars || 48500;
  if (val === null || val === undefined) return '-';
  if (typeof val === 'string') {
    var trimmed = val.trim();
    if (!trimmed || trimmed === '-') return '-';
    if ((trimmed.charAt(0) === '{' && trimmed.charAt(trimmed.length - 1) === '}') ||
        (trimmed.charAt(0) === '[' && trimmed.charAt(trimmed.length - 1) === ']')) {
      try {
        var decoded = JSON.parse(trimmed);
        return safeSheetCellValue(serializeReadableLines(decoded, 0).join('\n'), limit);
      } catch (e) {}
    }
    return safeSheetCellValue(trimmed, limit);
  }
  return safeSheetCellValue(serializeReadableLines(val, 0).join('\n'), limit);
}

function parseReadableScalarValue(raw) {
  var s = String(raw === undefined || raw === null ? '' : raw).trim();
  if (s === '') return '';
  if (s === '(empty)') return {};
  if (s === '(empty list)') return [];
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) {
    var num = Number(s);
    if (isFinite(num)) return num;
  }
  return s;
}

function parseReadableLinesBlock(lines, startIdx, baseIndent) {
  var idx = startIdx;
  while (idx < lines.length && lines[idx].trim() === '') idx++;
  if (idx >= lines.length) return { value: '', nextIdx: idx };

  var firstLine = lines[idx];
  var firstIndent = firstLine.match(/^ */)[0].length;
  if (firstIndent < baseIndent) return { value: '', nextIdx: idx };
  var firstTrim = firstLine.trim();

  if (firstTrim === '(empty list)') return { value: [], nextIdx: idx + 1 };
  if (firstTrim === '(empty)') return { value: {}, nextIdx: idx + 1 };

  if (firstTrim === '-' || firstTrim.indexOf('- ') === 0) {
    var arr = [];
    while (idx < lines.length) {
      if (lines[idx].trim() === '') { idx++; continue; }
      var curIndent = lines[idx].match(/^ */)[0].length;
      if (curIndent !== firstIndent) break;
      var curTrim = lines[idx].trim();
      if (curTrim !== '-' && curTrim.indexOf('- ') !== 0) break;

      var rest = curTrim === '-' ? '' : curTrim.substring(2);
      idx++;
      if (rest === '') {
        var nested = parseReadableLinesBlock(lines, idx, firstIndent + 1);
        arr.push(nested.value);
        idx = nested.nextIdx;
      } else if (rest === '|') {
        var blockLines = [];
        var minBlockIndent = firstIndent + 2;
        while (idx < lines.length) {
          var bl = lines[idx];
          var blIndent = bl.match(/^ */)[0].length;
          if (bl.trim() !== '' && blIndent < minBlockIndent) break;
          blockLines.push(bl.length >= minBlockIndent ? bl.substring(minBlockIndent) : '');
          idx++;
        }
        arr.push(blockLines.join('\n'));
      } else if (rest === '(empty)') {
        arr.push({});
      } else {
        var colonPos = rest.indexOf(':');
        var looksLikeKeyVal = colonPos > 0 && /^[A-Za-z0-9_.\- /()]+$/.test(rest.substring(0, colonPos)) && (colonPos === rest.length - 1 || rest.charAt(colonPos + 1) === ' ');
        if (looksLikeKeyVal) {
          var objItem = {};
          var k0 = rest.substring(0, colonPos).trim();
          var v0 = rest.substring(colonPos + 1).trim();
          var itemFieldIndent = firstIndent + 2;
          if (v0 === '') {
            var c0 = parseReadableLinesBlock(lines, idx, itemFieldIndent + 1);
            objItem[k0] = c0.value;
            idx = c0.nextIdx;
          } else if (v0 === '|') {
            var m0 = [];
            var m0Indent = itemFieldIndent + 2;
            while (idx < lines.length) {
              var ml = lines[idx];
              var mlInd = ml.match(/^ */)[0].length;
              if (ml.trim() !== '' && mlInd < m0Indent) break;
              m0.push(ml.length >= m0Indent ? ml.substring(m0Indent) : '');
              idx++;
            }
            objItem[k0] = m0.join('\n');
          } else {
            objItem[k0] = parseReadableScalarValue(v0);
          }
          while (idx < lines.length) {
            if (lines[idx].trim() === '') { idx++; continue; }
            var fi = lines[idx].match(/^ */)[0].length;
            if (fi < itemFieldIndent) break;
            if (fi > itemFieldIndent) { idx++; continue; }
            var ft = lines[idx].trim();
            if (ft.indexOf('- ') === 0 || ft === '-') break;
            var cp = ft.indexOf(':');
            if (cp <= 0) { idx++; continue; }
            var fk = ft.substring(0, cp).trim();
            var fv = ft.substring(cp + 1).trim();
            idx++;
            if (fv === '') {
              var fc = parseReadableLinesBlock(lines, idx, itemFieldIndent + 1);
              objItem[fk] = fc.value;
              idx = fc.nextIdx;
            } else if (fv === '|') {
              var fm = [];
              var fmIndent = itemFieldIndent + 2;
              while (idx < lines.length) {
                var fml = lines[idx];
                var fmlInd = fml.match(/^ */)[0].length;
                if (fml.trim() !== '' && fmlInd < fmIndent) break;
                fm.push(fml.length >= fmIndent ? fml.substring(fmIndent) : '');
                idx++;
              }
              objItem[fk] = fm.join('\n');
            } else {
              objItem[fk] = parseReadableScalarValue(fv);
            }
          }
          arr.push(objItem);
        } else {
          arr.push(parseReadableScalarValue(rest));
        }
      }
    }
    return { value: arr, nextIdx: idx };
  }

  var obj = {};
  while (idx < lines.length) {
    if (lines[idx].trim() === '') { idx++; continue; }
    var oIndent = lines[idx].match(/^ */)[0].length;
    if (oIndent < firstIndent) break;
    if (oIndent > firstIndent) { idx++; continue; }
    var oTrim = lines[idx].trim();
    var oColon = oTrim.indexOf(':');
    if (oColon <= 0) { idx++; continue; }
    var oKey = oTrim.substring(0, oColon).trim();
    var oVal = oTrim.substring(oColon + 1).trim();
    idx++;
    if (oVal === '') {
      var child = parseReadableLinesBlock(lines, idx, firstIndent + 1);
      obj[oKey] = child.value;
      idx = child.nextIdx;
    } else if (oVal === '|') {
      var bLines = [];
      var bIndent = firstIndent + 2;
      while (idx < lines.length) {
        var bl2 = lines[idx];
        var bl2Ind = bl2.match(/^ */)[0].length;
        if (bl2.trim() !== '' && bl2Ind < bIndent) break;
        bLines.push(bl2.length >= bIndent ? bl2.substring(bIndent) : '');
        idx++;
      }
      obj[oKey] = bLines.join('\n');
    } else {
      obj[oKey] = parseReadableScalarValue(oVal);
    }
  }
  return { value: obj, nextIdx: idx };
}

function parseReadableSheetData(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw;
  var s = String(raw).trim();
  if (!s || s === '-') return fallback;
  if ((s.charAt(0) === '{' && s.charAt(s.length - 1) === '}') ||
      (s.charAt(0) === '[' && s.charAt(s.length - 1) === ']')) {
    try {
      return JSON.parse(s);
    } catch (e) {}
  }
  if (s === '(empty list)') return [];
  if (s === '(empty)') return {};
  try {
    var lines = s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var parsed = parseReadableLinesBlock(lines, 0, 0).value;
    if (Array.isArray(fallback)) {
      if (Array.isArray(parsed)) return parsed;
      return s.split(',').map(function(t) { return t.trim(); }).filter(Boolean);
    }
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (err) {}
  return fallback;
}

// Auto-disables banner in SETTINGS sheet if stopTime has passed
function parseBannerSettings(settingsData) {
  var banner = {
    enabled: false,
    text: '-',
    loggedOutText: '-',
    sameForBoth: false,
    bannerMode: 'different',
    startTime: '-',
    stopTime: '-',
    expired: false
  };
  var hasExplicitSameFlag = false;
  var hasExplicitLogoutText = false;

  for (var s = 0; s < settingsData.length; s++) {
    var key = String(settingsData[s].Key || '').toUpperCase().trim();
    var val = settingsData[s].Value;

    if (key === 'BANNER_ENABLED') {
      banner.enabled = (val === true || String(val).trim().toLowerCase() === 'true' || String(val).trim() === '1');
    } else if (key === 'BANNER_TEXT') {
      banner.text = (val !== undefined && val !== null && String(val).trim() !== '') ? String(val) : '-';
    } else if (key === 'LOGOUT_BANNER_TEXT') {
      hasExplicitLogoutText = true;
      banner.loggedOutText = (val !== undefined && val !== null && String(val).trim() !== '') ? String(val) : '-';
    } else if (key === 'BANNER_SAME_FOR_BOTH') {
      hasExplicitSameFlag = true;
      banner.sameForBoth = (val === true || String(val).trim().toLowerCase() === 'true' || String(val).trim() === '1');
    } else if (key === 'BANNER_MODE') {
      var modeStr = String(val || '').toLowerCase().trim();
      if (modeStr === 'same' || modeStr === 'different') {
        banner.bannerMode = modeStr;
      }
    } else if (key === 'BANNER_START_TIME') {
      if (val instanceof Date && !isNaN(val.getTime())) {
        banner.startTime = Utilities.formatDate(val, DbConnectionManager.getTimeZone(), "yyyy-MM-dd'T'HH:mm");
      } else {
        banner.startTime = (val !== undefined && val !== null && String(val).trim() !== '') ? String(val).trim() : '-';
      }
    } else if (key === 'BANNER_STOP_TIME') {
      if (val instanceof Date && !isNaN(val.getTime())) {
        banner.stopTime = Utilities.formatDate(val, DbConnectionManager.getTimeZone(), "yyyy-MM-dd'T'HH:mm");
      } else {
        banner.stopTime = (val !== undefined && val !== null && String(val).trim() !== '') ? String(val).trim() : '-';
      }
    }
  }

  if (banner.bannerMode === 'same' && !hasExplicitSameFlag) {
    banner.sameForBoth = true;
  }
  if (banner.sameForBoth) {
    banner.bannerMode = 'same';
    banner.loggedOutText = banner.text;
  } else if (!hasExplicitLogoutText) {
    banner.loggedOutText = '-';
  }

  if (banner.stopTime && banner.stopTime !== '-') {
    var stopDate = new Date(banner.stopTime);
    var now = new Date();
    if (!isNaN(stopDate.getTime()) && now > stopDate) {
      banner.enabled = false;
      banner.expired = true;
      if (DbConnectionManager._hasDirtyWrites) {
        var sheet = DbConnectionManager.getSheet('SETTINGS');
        if (sheet) {
          var sData = sheet.getDataRange().getValues();
          for (var i = 1; i < sData.length; i++) {
            if (String(sData[i][0]).toUpperCase().trim() === 'BANNER_ENABLED' && sData[i][1] !== false) {
              sheet.getRange(i + 1, 2).setValue(false);
              invalidateSheetCache('SETTINGS');
            }
          }
        }
      }
    }
  }

  // Banner is inactive only if BOTH logged-in and logged-out texts are empty/'-'
  var hasLoggedInText = Boolean(banner.text && banner.text !== '-' && String(banner.text).trim() !== '');
  var hasLoggedOutText = Boolean(banner.loggedOutText && banner.loggedOutText !== '-' && String(banner.loggedOutText).trim() !== '');
  if (!hasLoggedInText && !hasLoggedOutText) {
    banner.enabled = false;
  }

  return banner;
}

// Parses Site & Tab-Specific Maintenance Settings from SETTINGS sheet
function parseMaintenanceSettings(settingsData) {
  var maintenance = {
    enabled: false,
    mode: 'full_site', // 'full_site' | 'only_selected_tabs_work' | 'selected_tabs_under_maintenance'
    message: '🚧 Our Portal Is Currently Undergoing Scheduled Maintenance And Upgrades. Please Check Back Shortly!',
    workingTabs: ['dashboard'],
    maintenanceTabs: []
  };
  if (!Array.isArray(settingsData)) return maintenance;
  for (var s = 0; s < settingsData.length; s++) {
    var key = String(settingsData[s].Key || '').toUpperCase().trim();
    var val = settingsData[s].Value;
    if (key === 'MAINTENANCE_ENABLED') {
      maintenance.enabled = (val === true || String(val).trim().toLowerCase() === 'true' || String(val).trim() === '1');
    } else if (key === 'MAINTENANCE_MODE' && val && val !== '-') {
      maintenance.mode = String(val).trim();
    } else if (key === 'MAINTENANCE_MESSAGE' && val && val !== '-') {
      maintenance.message = String(val);
    } else if (key === 'MAINTENANCE_WORKING_TABS' && val && val !== '-') {
      maintenance.workingTabs = parseReadableSheetData(val, ['dashboard']);
    } else if (key === 'MAINTENANCE_BLOCKED_TABS' && val && val !== '-') {
      maintenance.maintenanceTabs = parseReadableSheetData(val, []);
    }
  }
  return maintenance;
}

function parseDashboardCustomBannerSettings(settingsData) {
  // 1. Prefer clean tabular DASHBOARD_BANNERS sheet
  var tabRows = getSheetData('DASHBOARD_BANNERS');
  if (tabRows && tabRows.length > 0) {
    var first = tabRows[0];
    var slides = [];
    for (var ti = 0; ti < tabRows.length; ti++) {
      var row = tabRows[ti];
      var sImg = (row.ImageUrl && row.ImageUrl !== '-') ? String(row.ImageUrl).trim() : '';
      var sTitle = (row.Title && row.Title !== '-') ? String(row.Title).trim() : '';
      var sText = (row.Text && row.Text !== '-') ? String(row.Text).trim() : '';
      if (sImg || sTitle || sText) {
        slides.push({
          imageUrl: sImg,
          title: sTitle,
          text: sText,
          ctaText: (row.CtaText && row.CtaText !== '-') ? String(row.CtaText).trim() : '',
          ctaLink: (row.CtaLink && row.CtaLink !== '-') ? String(row.CtaLink).trim() : ''
        });
      }
    }
    var secVal = parseInt(first.AutoScrollSec || 4, 10);
    if (isNaN(secVal)) secVal = 4;
    var firstSl = slides[0] || { imageUrl: '', title: '', text: '', ctaText: '', ctaLink: '' };
    return {
      mode: (first.Mode && first.Mode !== '-') ? String(first.Mode).trim() : 'hidden',
      scheduleType: (first.ScheduleType && first.ScheduleType !== '-') ? String(first.ScheduleType).trim() : 'always',
      targetDate: (first.TargetDate && first.TargetDate !== '-') ? String(first.TargetDate).trim() : '',
      imageUrl: firstSl.imageUrl,
      title: firstSl.title,
      text: firstSl.text,
      ctaText: firstSl.ctaText,
      ctaLink: firstSl.ctaLink,
      slides: slides,
      autoScrollSeconds: Math.max(2, Math.min(30, secVal)),
      updatedAt: (first.UpdatedAt && first.UpdatedAt !== '-') ? String(first.UpdatedAt) : ''
    };
  }

  // 2. Legacy fallback from SETTINGS until migrated
  var dashBanner = null;
  if (!Array.isArray(settingsData)) return null;
  for (var s = 0; s < settingsData.length; s++) {
    var key = String(settingsData[s].Key || '').toUpperCase().trim();
    var val = settingsData[s].Value;
    if (key === 'DASHBOARD_CUSTOM_BANNER_JSON' && val && val !== '-') {
      dashBanner = parseReadableSheetData(val, null);
    }
  }
  if (dashBanner && typeof dashBanner === 'object') {
    var normalizedSlides = [];
    if (Array.isArray(dashBanner.slides) && dashBanner.slides.length > 0) {
      for (var i = 0; i < dashBanner.slides.length; i++) {
        var sl = dashBanner.slides[i] || {};
        var sImg = String(sl.imageUrl || '').trim();
        var sTitle = String(sl.title || '').trim();
        var sText = String(sl.text || '').trim();
        if (sImg || sTitle || sText) {
          normalizedSlides.push({
            imageUrl: sImg,
            title: sTitle,
            text: sText,
            ctaText: String(sl.ctaText || '').trim(),
            ctaLink: String(sl.ctaLink || '').trim()
          });
        }
      }
    } else if (dashBanner.imageUrl || dashBanner.title || dashBanner.text) {
      normalizedSlides.push({
        imageUrl: String(dashBanner.imageUrl || '').trim(),
        title: String(dashBanner.title || '').trim(),
        text: String(dashBanner.text || '').trim(),
        ctaText: String(dashBanner.ctaText || '').trim(),
        ctaLink: String(dashBanner.ctaLink || '').trim()
      });
    }
    dashBanner.slides = normalizedSlides;
    var sec = parseInt(dashBanner.autoScrollSeconds || 4, 10);
    dashBanner.autoScrollSeconds = isNaN(sec) ? 4 : Math.max(2, Math.min(30, sec));
  }
  return dashBanner;
}

// Role-based recipient lookup & greeting tagger (Hello Superadmin / Admin / Batch Monitor / User + Name)
function resolveEmailRecipientRoleProfile_(toEmail, fallbackName, explicitRole) {
  var cleanEmail = String(toEmail || '').toLowerCase().trim();
  var resolvedName = String(fallbackName || '').trim();
  var resolvedRole = String(explicitRole || '').toLowerCase().trim();
  var matchedUserId = '';

  if (cleanEmail && (!resolvedName || !resolvedRole)) {
    try {
      var usersList = getSheetData('USERS');
      for (var i = 0; i < usersList.length; i++) {
        var u = usersList[i];
        if (!u) continue;
        var uEm = String(u.Email || '').toLowerCase().trim();
        if (uEm === cleanEmail) {
          matchedUserId = String(u.UserID || '').trim();
          var sheetName = String(u.Name || '').trim();
          if (sheetName && sheetName !== '-') resolvedName = sheetName;
          if (!resolvedRole) {
            resolvedRole = String(u.Role || 'user').toLowerCase().trim();
          }
          break;
        }
      }
    } catch (_uLookupErr) {}

    if (resolvedRole !== 'superadmin' && resolvedRole !== 'admin' && resolvedRole !== 'batch_monitor' && matchedUserId) {
      try {
        var settingsArr = getSheetData('SETTINGS');
        var monMap = parseBatchMonitorsSettings(settingsArr);
        for (var bk in monMap) {
          if (!monMap.hasOwnProperty(bk)) continue;
          var mList = normalizeBatchMonitorsEntry(monMap[bk]);
          for (var mi = 0; mi < mList.length; mi++) {
            if (mList[mi] && String(mList[mi].userId || '').trim() === matchedUserId) {
              resolvedRole = 'batch_monitor';
              break;
            }
          }
          if (resolvedRole === 'batch_monitor') break;
        }
      } catch (_mLookupErr) {}
    }
  }

  var roleLabel = 'User';
  var badgeBg = '#059669';
  if (resolvedRole === 'superadmin') {
    roleLabel = 'Superadmin';
    badgeBg = '#7c3aed';
  } else if (resolvedRole === 'admin') {
    roleLabel = 'Admin';
    badgeBg = '#2563eb';
  } else if (resolvedRole === 'batch_monitor' || resolvedRole === 'monitor') {
    roleLabel = 'Batch Monitor';
    badgeBg = '#d97706';
  }
  if (!resolvedName || resolvedName === '-') {
    resolvedName = roleLabel === 'User' ? 'Student' : roleLabel;
  }
  return {
    roleKey: resolvedRole || 'user',
    roleLabel: roleLabel,
    badgeBg: badgeBg,
    name: resolvedName
  };
}

function buildRoleTaggedGreetingParts_(toEmail, fallbackName, explicitRole) {
  var prof = resolveEmailRecipientRoleProfile_(toEmail, fallbackName, explicitRole);
  var safeLabel = escapeTelegramHtml(prof.roleLabel);
  var safeName = escapeTelegramHtml(prof.name);
  var plainLine = 'Hello ' + prof.roleLabel + ' ' + prof.name + ',';
  var htmlBanner = '<div style="margin:0 0 12px 0;padding:9px 13px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid ' + prof.badgeBg + ';font-family:Arial,Helvetica,sans-serif;font-size:13.5px;color:#0f172a;">'
    + '<span style="display:inline-block;padding:2px 9px;border-radius:999px;background:' + prof.badgeBg + ';color:#ffffff;font-size:11px;font-weight:800;letter-spacing:0.3px;margin-right:8px;">Hello ' + safeLabel + '</span>'
    + '<strong>Hello ' + safeLabel + ' ' + safeName + ',</strong>'
    + '</div>';
  return {
    profile: prof,
    plainLine: plainLine,
    htmlBanner: htmlBanner
  };
}

// Helper to send formatted transactional emails for Sign Up, Forget Password, and Profile Update
function sendPortalEmailNotification(toEmail, subject, plainBody, htmlBody, fallbackNameOpt, explicitRoleOpt) {
  var cleanEmail = String(toEmail || '').toLowerCase().trim();
  if (!cleanEmail || cleanEmail.indexOf('@') === -1) return false;
  var greet = buildRoleTaggedGreetingParts_(cleanEmail, fallbackNameOpt || '', explicitRoleOpt || '');
  var finalPlain = String(plainBody || '');
  if (finalPlain.indexOf(greet.plainLine) === -1) {
    finalPlain = greet.plainLine + '\n\n' + finalPlain;
  }
  var baseHtml = htmlBody || String(plainBody || '').replace(/\n/g, '<br>');
  var finalHtml = greet.htmlBanner + baseHtml;
  try {
    MailApp.sendEmail({
      to: cleanEmail,
      subject: subject,
      body: finalPlain,
      htmlBody: finalHtml
    });
    return true;
  } catch (err) {
    try {
      MailApp.sendEmail(cleanEmail, subject, finalPlain);
      return true;
    } catch (e2) {
      return false;
    }
  }
}

function handleSignup(payload) {
  var email = String(payload.email || '').toLowerCase().trim();
  var mobile = String(payload.mobile || '').replace(/\D/g, '').slice(-10);
  var name = sanitizeInput(String(payload.name || '').trim());
  var password = String(payload.password || '').trim();

  if (!email || !mobile || !name || name === '-' || !password) {
    return { success: false, message: 'All compulsory (*) fields must be completed.' };
  }

  if (!isValidMobile(mobile)) {
    return { success: false, message: 'Invalid mobile number. Must be exactly 10 digits.' };
  }

  if (!isValidPassword(password)) {
    return { success: false, message: 'Password must be at least 4 characters long.' };
  }

  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].Email || '').toLowerCase().trim() === email) {
      return { success: false, message: 'Email address already registered in system.' };
    }
    var existingMob = String(users[i].Mobile || '').replace(/\D/g, '').slice(-10);
    if (existingMob && existingMob === mobile) {
      return { success: false, message: 'Mobile number already registered in system.' };
    }
  }

  var userId = 'USR-' + (users.length + 1) + '-' + Math.floor(1000 + Math.random() * 9000);
  var isSuperAdmin = (users.length === 0 || isPrimarySuperadminEmail(email));
  var role = isSuperAdmin ? 'superadmin' : 'user'; 
  var status = 'active';
  var createdDate = new Date().toISOString();
  var defaultPerms = isSuperAdmin ? 'ALL' : '-';
  var passwordHash = hashPasswordWithSalt(password);
  var mandatoryMobileVer = isMandatoryMobileVerificationEnabled();
  var waWebhookEnabled = mandatoryMobileVer && isWhatsAppWebhookConfigured();

  // Stage the pending signup record in CacheService with salted password hash only (never plaintext) until OTP verification.
  var signupOtpCode = String(Math.floor(100000 + Math.random() * 900000));
  var signupWaOtpCode = waWebhookEnabled ? String(Math.floor(100000 + Math.random() * 900000)) : '';
  var pendingRecord = {
    userId: userId,
    name: name,
    email: email,
    mobile: mobile,
    passwordHash: passwordHash,
    role: role,
    status: status,
    createdDate: createdDate,
    defaultPerms: defaultPerms,
    batch: 'RP-Trail',
    otpCode: signupOtpCode,
    waOtpCode: signupWaOtpCode
  };

  var cache = DbConnectionManager.getCache();
  if (cache) {
    var pendingJson = JSON.stringify(pendingRecord);
    var signupCacheBatch = {};
    signupCacheBatch['PENDING_SIGNUP_' + userId] = pendingJson;
    signupCacheBatch['PENDING_SIGNUP_EMAIL_' + email] = pendingJson;
    signupCacheBatch['MFA_OTP_' + userId] = signupOtpCode;
    if (signupWaOtpCode) {
      signupCacheBatch['WA_OTP_' + userId] = signupWaOtpCode;
    }
    cache.putAll(signupCacheBatch, 600);
  }
  var strictWaRequired = isStrictWhatsAppOtpRequiredOnSignup();
  if (strictWaRequired && !waWebhookEnabled) {
    return {
      success: false,
      whatsappGatewayConfigured: false,
      whatsappOtpRequired: true,
      message: 'WhatsApp OTP verification is mandatory for Sign-Up, but the WhatsApp Gateway Webhook URL is not configured on the server yet. Please ask Admin to configure the WhatsApp Gateway in Admin → Enterprise Ops.'
    };
  }
  var waSignupInfo = waWebhookEnabled
    ? sendFreeWhatsAppOtpMessage(mobile, name, signupWaOtpCode, 'New Account Mobile Verification')
    : { webhookDispatched: false };
  if (waWebhookEnabled && !waSignupInfo.webhookDispatched && strictWaRequired) {
    return {
      success: false,
      whatsappGatewayConfigured: true,
      whatsappOtpRequired: true,
      whatsappDispatched: false,
      message: 'WhatsApp OTP could not be delivered by the configured gateway webhook. Please verify the WhatsApp Gateway URL or retry in a moment.'
    };
  }

  var emailSent = sendPortalEmailNotification(
    email,
    'Compulsory 2FA Verification OTP & Welcome - RP Skill | Ranjan Pathshala',
    'Hello ' + name + ',\n\n' +
    'Thank you for registering at RP Skill | Ranjan Pathshala! Please verify your email using the 6-digit OTP below to complete account creation.\n\n' +
    '--- COMPULSORY SIGN-UP 2FA VERIFICATION CODE ---\n' +
    '6-Digit Verification OTP: ' + signupOtpCode + ' (Valid for 10 minutes)\n\n' +
    '--- YOUR STAGED ACCOUNT DETAILS ---\n' +
    'User ID: ' + userId + '\n' +
    'Full Name: ' + name + '\n' +
    'Registered Email ID: ' + email + '\n' +
    'Registered Mobile No: ' + mobile + '\n' +
    'Password: (Protected & Encrypted — never sent via email)\n' +
    'Role: ' + role.toUpperCase() + '\n\n' +
    'Note: Your account will only be activated and saved after you verify the 6-digit OTP on the portal verification screen.\n\n' +
    'Best Regards,\nRP Skill | Ranjan Pathshala Team',
    '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">' +
      '<h2 style="margin:0 0 12px 0;color:#4f46e5;">Verify Your Email — RP Skill | Ranjan Pathshala</h2>' +
      '<p style="font-size:14px;line-height:1.6;">Hello <strong>' + name + '</strong>, please enter the compulsory <strong>6-digit 2FA Verification OTP</strong> below on the portal screen to verify your email address and complete your registration:</p>' +
      '<div style="background:#eef2ff;border:2px dashed #4f46e5;border-radius:10px;padding:16px;text-align:center;margin:16px 0;">' +
        '<div style="font-size:11px;font-weight:800;color:#4f46e5;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">Compulsory Sign-Up 2FA OTP</div>' +
        '<span style="font-size:28px;font-weight:900;letter-spacing:6px;color:#312e81;">' + signupOtpCode + '</span>' +
      '</div>' +
      '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin:16px 0;font-size:13.5px;line-height:1.7;">' +
        '<div><strong>User ID:</strong> ' + userId + '</div>' +
        '<div><strong>Full Name:</strong> ' + name + '</div>' +
        '<div><strong>Email ID:</strong> ' + email + '</div>' +
        '<div><strong>Mobile Number:</strong> ' + mobile + '</div>' +
        '<div><strong>Password Security:</strong> Your Preferred Password</div>' +
      '</div>' +
      '<p style="font-size:12px;color:#64748b;margin-top:20px;">Best Regards,<br><strong>RP Skill | Ranjan Pathshala</strong></p>' +
    '</div>',
    name,
    role
  );

  return {
    success: true,
    mfaRequired: true,
    pendingOtpVerification: true,
    verificationRequired: true,
    verificationReason: 'SIGNUP_COMPULSORY_2FA',
    userId: userId,
    email: email,
    mobile: mobile,
    name: name,
    emailVerified: false,
    mobileVerified: false,
    whatsappGatewayConfigured: waWebhookEnabled,
    whatsappOtpRequired: Boolean(waWebhookEnabled && waSignupInfo.webhookDispatched),
    whatsappDispatched: Boolean(waSignupInfo.webhookDispatched),
    emailSent: emailSent,
    message: !emailSent
      ? ('Account staged for ' + email + ', but the mail service could not deliver the OTP email right now. Please try Resend OTP.')
      : ((waWebhookEnabled && waSignupInfo.webhookDispatched)
          ? ('6-digit Email OTP sent to ' + email + ' & WhatsApp OTP sent to +91-' + mobile + '. Enter both codes to activate your account.')
          : ('6-digit Email OTP sent to ' + email + '. (WhatsApp OTP Gateway is not configured on the server yet, so your mobile number will remain Pending Verification until Admin connects a WhatsApp gateway.)')),
    newUser: { userId: userId, name: name, email: email, mobile: mobile, role: role, createdDate: createdDate, preferences: { emailVerified: false, mobileVerified: false, mfaEnabled: true } }
  };
}

// Explicit Session Revocation & Cache Purge on Logout to prevent orphaned session tokens & stale cache
function handleLogout(payload) {
  var userId = String(payload.userId || '').trim();
  var incomingToken = String(payload.sessionToken || payload.authSessionToken || '').trim();
  if (!userId) return { success: true, cacheCleared: true, message: 'Logged out and cache cleared.' };
  var cache = DbConnectionManager.getCache();
  var cachedToken = '';
  if (cache) {
    try { cachedToken = String(cache.get('ACTIVE_SESS_' + userId) || '').trim(); } catch (e) {}
  }
  var users = getSheetData('USERS');
  var userSheet = getOrCreateSheet('USERS');
  var sessColIdx = 8;
  if (userSheet) {
    var logoutHeaders = ensureSheetHeadersCached(userSheet, 'USERS');
    var foundSessIdx = logoutHeaders.indexOf('SessionToken');
    if (foundSessIdx !== -1) sessColIdx = foundSessIdx + 1;
  }
  var targetIdx = -1;
  var storedSheetToken = '';
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === userId) {
      targetIdx = i;
      storedSheetToken = String(users[i].SessionToken || '').trim();
      break;
    }
  }
  var hasActiveSession = Boolean((cachedToken && cachedToken !== '-') || (storedSheetToken && storedSheetToken !== '-' && storedSheetToken.indexOf('BLOCKED-') !== 0 && storedSheetToken.indexOf('LOCKED-') !== 0));
  var tokenMatches = Boolean(incomingToken && ((cachedToken && cachedToken === incomingToken) || (storedSheetToken && storedSheetToken === incomingToken)));
  // Only revoke the active server-side session if the caller presents the matching sessionToken
  if (hasActiveSession && !tokenMatches) {
    return { success: true, cacheCleared: false, message: 'Local logout completed.' };
  }
  if (cache) {
    try {
      cache.removeAll([
        'ACTIVE_SESS_' + userId,
        'ACTIVE_DEV_' + userId,
        'SESS_META_' + userId,
        'MFA_OTP_' + userId,
        'PROFILE_OTP_' + userId,
        'FORGET_OTP_' + userId
      ]);
    } catch (e2) {}
  }
  if (targetIdx !== -1 && userSheet) {
    userSheet.getRange(targetIdx + 2, sessColIdx).setValue('-');
    invalidateSheetCache('USERS');
  }
  return { success: true, cacheCleared: true, message: 'Session terminated, server cache cleared, and database handle released cleanly.' };
}

// Per-Minute Login Restriction using CacheService
function handleLogin(payload, isInternalTrustedCall) {
  var identifier = String(payload.identifier || '').toLowerCase().trim();
  var password = String(payload.password || '').trim();
  var isSilentVerify = payload.silentVerify === true;
  var trustedInternal = (isInternalTrustedCall === true);

  if (!identifier || (!trustedInternal && !password)) {
    return { success: false, message: 'Email/Mobile and Password are required (*).' };
  }

  var cache = DbConnectionManager.getCache();
  var rateKey = 'LOGIN_RATE_' + identifier.replace(/[^a-z0-9]/g, '_');

  if (!isSilentVerify && !trustedInternal && cache) {
    var attemptsStr = cache.get(rateKey);
    var attempts = attemptsStr ? parseInt(attemptsStr, 10) : 0;
    if (attempts >= 8) {
      handleLogActivity({
        userId: 'RESTRICTED',
        userName: identifier,
        activityType: 'SECURITY_VIOLATION',
        details: 'Login rate limit exceeded (max 8 attempts/min).'
      });
      return {
        success: false,
        rateLimited: true,
        message: 'Login restricted: Too many attempts per minute. Please wait 60 seconds before trying again.'
      };
    }
    cache.put(rateKey, String(attempts + 1), 60);
  }

  var users = getSheetData('USERS');
  var userSheet = null;
  var matchedUserForAlert = null;
  
  var normalizedIdentifierMobile = identifier.replace(/\D/g, '').slice(-10);
  for (var i = 0; i < users.length; i++) {
    var user = users[i];
    var userEmail = String(user.Email || '').toLowerCase().trim();
    var userMobile = String(user.Mobile || '').trim();
    var userMobileNorm = userMobile.replace(/\D/g, '').slice(-10);
    var isIdentifierMatch = (userEmail === identifier) || (userMobile === identifier) || (normalizedIdentifierMobile.length === 10 && userMobileNorm === normalizedIdentifierMobile);

    if (isIdentifierMatch) {
      matchedUserForAlert = user;
    }

    if (isIdentifierMatch && (trustedInternal || verifyUserPassword(password, user.Password))) {
      var userStatusClean = String(user.Status || 'active').toLowerCase().trim();
      if (userStatusClean === 'blocked') {
        return { success: false, blocked: true, sessionInvalid: true, message: '🚫 Your account is blocked by Admin. Contact Official Support.' };
      }
      if (userStatusClean === 'locked') {
        return { success: false, lockedAcrossDevices: true, sessionInvalid: true, message: '🔒 Your account is locked across all devices by the Administrator. Contact Official Support.' };
      }

      var userPrefs = readUserSettingsFromRow(user, false);

      if (userPrefs && userPrefs.allDevicesLocked === true) {
        return {
          success: false,
          lockedAcrossDevices: true,
          sessionInvalid: true,
          message: '🔒 Security Lock Active: Your account has been locked across all devices. Please contact Official Admin / Superadmin Support to unlock.'
        };
      }

      var incomingDeviceId = String(payload.deviceId || '').trim();
      if (userPrefs && userPrefs.deviceBindingStrict === true && userPrefs.boundDeviceId && incomingDeviceId && String(userPrefs.boundDeviceId) !== incomingDeviceId) {
        return {
          success: false,
          deviceLocked: true,
          sessionInvalid: true,
          message: '🔒 Cross-Device Hardware Lock Active: This account is locked to registered device [' + userPrefs.boundDeviceId + ']. Login on another device is restricted.'
        };
      }

      if (cache && !isSilentVerify) {
        cache.remove(rateKey);
      }

      userSheet = getOrCreateSheet('USERS', true);
      var rowIndex = i + 2;
      var extraLoginCols = {};
      var needsFullRowSync = false;
      // Transparently upgrade legacy plaintext password to salted SHA-256 hash on login
      if (!trustedInternal && password && !isHashedPassword(user.Password)) {
        try {
          extraLoginCols['Password'] = hashPasswordWithSalt(password);
          needsFullRowSync = true;
        } catch (hashMigErr) {}
      }

      var prevToken = String(user.SessionToken || '-');
      var sessionToken = 'SESS-' + computeSha256Hex(Utilities.getUuid() + ':' + user.UserID + ':' + Date.now()).substring(0, 36);
      extraLoginCols['SessionToken'] = sessionToken;

      var roleVal = String(user.Role || 'user').toLowerCase().trim();
      if (isPrimarySuperadminEmail(userEmail) && roleVal !== 'superadmin') {
        roleVal = 'superadmin';
        user.Role = 'superadmin';
        extraLoginCols['Role'] = 'superadmin';
        needsFullRowSync = true;
      }
      var adminPerms = (user.AdminPermissions && user.AdminPermissions !== '-')
        ? String(user.AdminPermissions)
        : (roleVal === 'superadmin' ? 'ALL' : 'content,batch-discussion,livetests,users,fees,attendance-matrix,outline-replies,logs,subtabs,evaluation,banner,leaderboard,feedback-admin,enterprise-ops');

      userPrefs.activeDeviceId = incomingDeviceId || userPrefs.activeDeviceId || 'WEB-PRIMARY';
      userPrefs.activeSessionToken = sessionToken;
      userPrefs.lastLoginAt = new Date().toISOString();
      // Security: never persist plaintext passwords in sheet or preferences
      if (userPrefs.adminVisiblePassword) {
        delete userPrefs.adminVisiblePassword;
        needsFullRowSync = true;
      }
      if (!userPrefs.boundDeviceId && incomingDeviceId) {
        userPrefs.boundDeviceId = incomingDeviceId;
        needsFullRowSync = true;
      }

      // Enforce automatic switch to RP-Trail (Free Batch) if batch enrollment validity has expired
      var validityCheck = enforceBatchValidityAutoFreeTierForRow(user, rowIndex, userSheet, userPrefs);
      var effectiveBatch = normalizeUserBatchesWithFreeTier(validityCheck.batch || user.Batch || 'RP-Trail');

      var mandatoryMobileVer = isMandatoryMobileVerificationEnabled();
      var waWebhookEnabled = mandatoryMobileVer && isWhatsAppWebhookConfigured();
      var requiresBulkMobileVer = Boolean(mandatoryMobileVer && userPrefs && (userPrefs.requiresContactVerification === true || userPrefs.onboardedViaCsv === true) && userPrefs.mobileVerified !== true);
      var isEmailVerified = Boolean((userPrefs && userPrefs.emailVerified === true) || roleVal === 'superadmin');
      var isMobileVerified = Boolean(!mandatoryMobileVer || (userPrefs && userPrefs.mobileVerified === true) || roleVal === 'superadmin' || (!waWebhookEnabled && !requiresBulkMobileVer));
      var otpMailSent = false;
      var loginCache = DbConnectionManager.getCache();
      if (loginCache) {
        try {
          loginCache.removeAll(['BLOCKED_USER_' + user.UserID, 'LOCKED_USER_' + user.UserID]);
          var sessPutBatch = {};
          sessPutBatch['ACTIVE_SESS_' + user.UserID] = sessionToken;
          if (incomingDeviceId) sessPutBatch['ACTIVE_DEV_' + user.UserID] = incomingDeviceId;
          sessPutBatch['SESS_META_' + user.UserID] = JSON.stringify({
            token: sessionToken,
            deviceId: incomingDeviceId || userPrefs.activeDeviceId || 'WEB-PRIMARY',
            role: roleVal,
            status: userStatusClean,
            batch: effectiveBatch,
            validUntil: String(userPrefs.enrollmentValidUntil || (user.BatchValidUntil && user.BatchValidUntil !== '-' ? user.BatchValidUntil : '') || '').trim(),
            autoSwitchedToFreeTier: Boolean(userPrefs.autoSwitchedToFreeTier),
            previousBatch: userPrefs.previousBatch || '',
            allDevicesLocked: false,
            deviceBindingStrict: Boolean(userPrefs.deviceBindingStrict)
          });
          loginCache.putAll(sessPutBatch, 600);
          loginCache.put('ACTIVE_SESS_' + user.UserID, sessionToken, 21600);
          if (incomingDeviceId) loginCache.put('ACTIVE_DEV_' + user.UserID, incomingDeviceId, 21600);
        } catch (_sessCacheErr) {}
      }
      // Script lock is already held via WRITE_ACTIONS['login']; persist session cleanly & keep USERS cache consistent
      try {
        if (needsFullRowSync) {
          syncUserReadableColumns(userSheet, rowIndex, user, userPrefs, true, extraLoginCols);
          invalidateSheetCache('USERS');
        } else {
          setRowNamedColumns(userSheet, 'USERS', rowIndex, {
            'SessionToken': sessionToken,
            'LastLoginAt': userPrefs.lastLoginAt
          });
          invalidateSheetCache('USERS');
        }
      } catch (prefSaveErr) {
        try {
          setRowNamedColumns(userSheet, 'USERS', rowIndex, { 'SessionToken': sessionToken });
          invalidateSheetCache('USERS');
        } catch (_sfErr) {}
      }

      if ((!isEmailVerified || !isMobileVerified) && !isSilentVerify && !payload.mfaVerified) {
        if (!isEmailVerified) {
          var loginVerifyOtp = String(Math.floor(100000 + Math.random() * 900000));
          if (loginCache) {
            loginCache.put('MFA_OTP_' + user.UserID, loginVerifyOtp, 600);
          }
          otpMailSent = sendPortalEmailNotification(
            user.Email,
            'Verify Your Email ID (Login OTP) - RP Skill | Ranjan Pathshala',
            'Hello ' + user.Name + ',\n\nYour email ID (' + user.Email + ') is not yet verified on RP Skill | Ranjan Pathshala.\n\nUse this 6-digit verification OTP to verify your Email ID during Login:\n\nOTP: ' + loginVerifyOtp + '\n\nValid for 10 minutes.\n\nRP Skill Security Cell',
            '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-top:4px solid #f59e0b;border-radius:12px;background:#ffffff;color:#0f172a;">' +
              '<h2 style="margin:0 0 10px 0;color:#d97706;font-size:18px;">Verify Your Email ID — Login Verification Code</h2>' +
              '<p style="font-size:14px;color:#334155;line-height:1.5;">Hello <strong>' + user.Name + '</strong>, we noticed your Email ID (<strong>' + user.Email + '</strong>) is not verified yet. Enter this 6-digit OTP on the Login verification prompt to verify your Email ID immediately:</p>' +
              '<div style="background:#fffbeb;border:1px dashed #f59e0b;border-radius:10px;padding:16px;text-align:center;margin:16px 0;">' +
                '<span style="font-size:26px;font-weight:800;letter-spacing:6px;color:#b45309;">' + loginVerifyOtp + '</span>' +
              '</div>' +
              '<p style="font-size:12px;color:#64748b;">Valid for 10 minutes. Once verified, you will have full unrestricted access to all exams and study materials.</p>' +
            '</div>'
          );
        }
        if (!isMobileVerified && waWebhookEnabled && user.Mobile && String(user.Mobile).replace(/\D/g, '').length >= 10) {
          var loginWaVerifyOtp = String(Math.floor(100000 + Math.random() * 900000));
          if (loginCache) {
            loginCache.put('WA_OTP_' + user.UserID, loginWaVerifyOtp, 600);
          }
          sendFreeWhatsAppOtpMessage(user.Mobile, user.Name, loginWaVerifyOtp, 'Existing User Mobile Verification');
        }
      }

      if (!isSilentVerify) {
        incrementFastTotalVisitsCount();
        var loginDeviceName = String(payload.deviceName || payload.authDeviceName || '').trim();
        var deviceInfo = loginDeviceName ? (' [Device: ' + loginDeviceName + ']') : '';
        var displacedNote = (prevToken && prevToken !== '-' && prevToken !== payload.previousToken)
          ? ' | Single-Device: Displaced previous session'
          : '';
        handleLogActivity({
          userId: user.UserID,
          userName: user.Name + ' (' + roleVal.toUpperCase() + ')',
          activityType: 'LOGIN',
          details: 'User logged in successfully (Email Verified: ' + (isEmailVerified ? 'YES' : 'NO') + ' | Batch: ' + effectiveBatch + displacedNote + ').' + deviceInfo
        });
      }

      userPrefs.emailVerified = isEmailVerified;
      userPrefs.mobileVerified = isMobileVerified;
      var fastGoalFromRow = parseInt(user.DailyGoalTarget || userPrefs.dailyGoalTarget || 0, 10);
      var resolvedLoginGoal = (!isNaN(fastGoalFromRow) && fastGoalFromRow >= 50) ? fastGoalFromRow : 1000;
      if (resolvedLoginGoal >= 50) {
        userPrefs.dailyGoalTarget = resolvedLoginGoal;
      }
      return {
        success: true,
        userId: user.UserID,
        name: user.Name,
        email: user.Email,
        mobile: (user.Mobile && user.Mobile !== '-') ? user.Mobile : '',
        role: roleVal,
        batch: effectiveBatch,
        dailyGoalTarget: resolvedLoginGoal || 1000,
        enrollmentValidUntil: userPrefs.enrollmentValidUntil || '',
        autoSwitchedToFreeTier: Boolean(userPrefs.autoSwitchedToFreeTier),
        previousBatch: userPrefs.previousBatch || '',
        onboardedViaCsv: Boolean(userPrefs.onboardedViaCsv),
        permissions: adminPerms,
        userPreferences: (function(p) {
          var cp = {};
          for (var pk in p) { if (p.hasOwnProperty(pk) && pk !== 'adminVisiblePassword') cp[pk] = p[pk]; }
          return cp;
        })(userPrefs),
        sessionToken: sessionToken,
        emailVerified: isEmailVerified,
        mobileVerified: isMobileVerified,
        whatsappOtpRequired: (waWebhookEnabled || requiresBulkMobileVer) && !isMobileVerified,
        verificationRequired: (!isEmailVerified || !isMobileVerified),
        emailVerificationRequired: !isEmailVerified,
        mobileVerificationRequired: !isMobileVerified,
        otpSent: otpMailSent,
        message: validityCheck.switched
          ? 'Your batch validity expired, so your account was automatically switched to RP-Trail (Free Batch).'
          : ((isEmailVerified && isMobileVerified)
              ? 'Login successful!'
              : ('A 6-digit verification OTP has been dispatched to ' + user.Email + '. Please verify your Email & Mobile Number to continue.')),
        user: {
          userId: user.UserID,
          name: user.Name,
          email: user.Email,
          mobile: (user.Mobile && user.Mobile !== '-') ? user.Mobile : '',
          role: roleVal,
          batch: effectiveBatch,
          dailyGoalTarget: resolvedLoginGoal || 1000,
          parentName: String(userPrefs.parentName || '').trim() || String(user.Name || ''),
          parentMobile: String(userPrefs.parentMobile || '').trim() || ((user.Mobile && user.Mobile !== '-') ? String(user.Mobile) : ''),
          parentEmail: String(userPrefs.parentEmail || '').trim() || String(user.Email || ''),
          parentIsFallback: !(String(userPrefs.parentName || '').trim() || String(userPrefs.parentMobile || '').trim() || String(userPrefs.parentEmail || '').trim()),
          enrollmentValidUntil: userPrefs.enrollmentValidUntil || '',
          autoSwitchedToFreeTier: Boolean(userPrefs.autoSwitchedToFreeTier),
          previousBatch: userPrefs.previousBatch || '',
          onboardedViaCsv: Boolean(userPrefs.onboardedViaCsv),
          emailVerified: isEmailVerified,
          mobileVerified: isMobileVerified,
          token: sessionToken,
          sessionToken: sessionToken,
          adminPermissions: adminPerms,
          preferences: (function(p) {
            var cp = {};
            for (var pk in p) { if (p.hasOwnProperty(pk) && pk !== 'adminVisiblePassword') cp[pk] = p[pk]; }
            return cp;
          })(userPrefs)
        }
      };
    }
  }

  // Requirement #14: If login attempt fails, send a security alert email to the registered email ID
  var targetAlertEmail = matchedUserForAlert ? String(matchedUserForAlert.Email || '').toLowerCase().trim() : (identifier.indexOf('@') !== -1 ? identifier : '');
  var targetUserName = matchedUserForAlert ? String(matchedUserForAlert.Name || 'Candidate') : 'Candidate';
  var failTimestamp = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'dd MMM yyyy, hh:mm:ss a');
  var failDevice = String(payload.deviceName || payload.authDeviceName || '').trim() || 'Web Browser';
  var alertEmailSent = false;

  if (targetAlertEmail && targetAlertEmail.indexOf('@') !== -1 && !isSilentVerify) {
    alertEmailSent = sendPortalEmailNotification(
      targetAlertEmail,
      'Security Alert: Failed Login Attempt on RP Skill | Ranjan Pathshala',
      'Dear ' + targetUserName + ',\n\n' +
      'We detected an unsuccessful login attempt on your RP Skill | Ranjan Pathshala account.\n\n' +
      '--- SECURITY EVENT DETAILS ---\n' +
      'Account Identifier: ' + identifier + '\n' +
      'Date & Time: ' + failTimestamp + '\n' +
      'Device Name: ' + failDevice + '\n' +
      'Status: Failed Authentication (Invalid Password / Credentials)\n\n' +
      'If this was you, you may recover your password anytime using the "Forgot Password" option on the login screen.\n' +
      'If you did not initiate this attempt, please update your password immediately.\n\n' +
      'Best Regards,\nSecurity Cell\nRP Skill | Ranjan Pathshala',
      '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #fecaca;border-top:4px solid #dc2626;border-radius:12px;background:#ffffff;color:#0f172a;">' +
        '<h2 style="margin:0 0 10px 0;color:#dc2626;font-size:18px;">⚠️ Security Alert: Failed Login Attempt Detected</h2>' +
        '<p style="font-size:13.5px;line-height:1.6;color:#334155;">Dear <strong>' + escapeTelegramHtml(targetUserName) + '</strong>, an unsuccessful sign-in attempt was recorded for your <strong>RP Skill | Ranjan Pathshala</strong> account.</p>' +
        '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:14px;margin:14px 0;font-size:13px;line-height:1.7;color:#7f1d1d;">' +
          '<div><strong>Login Identifier:</strong> ' + escapeTelegramHtml(identifier) + '</div>' +
          '<div><strong>Attempt Timestamp:</strong> ' + escapeTelegramHtml(failTimestamp) + '</div>' +
          '<div><strong>Device Name:</strong> ' + escapeTelegramHtml(failDevice) + '</div>' +
          '<div><strong>Action Taken:</strong> Access Denied &amp; Security Alert Dispatched</div>' +
        '</div>' +
        '<p style="font-size:12.5px;color:#475569;line-height:1.5;">If you forgot your password, please use the <strong>Forgot Password</strong> option on the portal login screen to receive your credentials via email.</p>' +
        '<p style="font-size:12px;color:#64748b;margin-top:18px;">Best Regards,<br><strong>Security &amp; Examination Cell — RP Skill | Ranjan Pathshala</strong></p>' +
      '</div>'
    );
  }

  if (!isSilentVerify) {
    handleLogActivity({
      userId: matchedUserForAlert ? matchedUserForAlert.UserID : 'UNAUTH',
      userName: matchedUserForAlert ? (matchedUserForAlert.Name + ' (' + identifier + ')') : identifier,
      activityType: 'SECURITY_VIOLATION',
      details: 'Failed login attempt for identifier: ' + identifier + ' | Security Alert Email Sent: ' + (alertEmailSent ? ('YES (' + targetAlertEmail + ')') : 'NO')
    });
  }

  return {
    success: false,
    emailAlertSent: alertEmailSent,
    alertEmail: targetAlertEmail || null,
    message: alertEmailSent
      ? ('Invalid login credentials. A security alert email has been sent to ' + targetAlertEmail + '.')
      : 'Invalid credentials. Please verify your registered Email/Mobile and Password.'
  };
}

function handleVerifySessionToken(payload) {
  var userId = String(payload.userId || '').trim();
  var token = String(payload.sessionToken || payload.token || '').trim();
  var deviceId = String(payload.deviceId || '').trim();
  if (!userId) {
    return { success: true, valid: true };
  }
  var cache = DbConnectionManager.getCache();
  if (cache) {
    try {
      var fastKeys = ['BLOCKED_USER_' + userId, 'LOCKED_USER_' + userId, 'SESS_META_' + userId, 'ACTIVE_SESS_' + userId, 'ACTIVE_DEV_' + userId];
      var fastMap = cache.getAll(fastKeys);
      if (fastMap['BLOCKED_USER_' + userId] === 'true') {
        return {
          success: true,
          valid: false,
          sessionInvalid: true,
          blocked: true,
          reason: 'ACCOUNT_BLOCKED',
          message: '🚫 Your account has been blocked by the Administrator. You have been logged out across all devices immediately.'
        };
      }
      if (fastMap['LOCKED_USER_' + userId] === 'true') {
        return {
          success: true,
          valid: false,
          sessionInvalid: true,
          lockedAcrossDevices: true,
          reason: 'ACCOUNT_LOCKED_ALL_DEVICES',
          message: '🔒 Security Lock: Your account has been locked across all devices by the Administrator.'
        };
      }
      var metaRaw = fastMap['SESS_META_' + userId];
      var activeSessRam = String(fastMap['ACTIVE_SESS_' + userId] || '').trim();
      var activeDevRam = String(fastMap['ACTIVE_DEV_' + userId] || '').trim();
      if (metaRaw && token) {
        var meta = JSON.parse(metaRaw);
        var expectedTok = activeSessRam || String((meta && meta.token) || '').trim();
        var expectedDev = activeDevRam || String((meta && meta.deviceId) || '').trim();
        if (meta && meta.status === 'active' && !meta.allDevicesLocked && expectedTok && expectedTok === token) {
          var devMismatch = Boolean(deviceId && expectedDev && expectedDev !== 'WEB-PRIMARY' && expectedDev !== deviceId);
          if (devMismatch) {
            return {
              success: true,
              valid: false,
              sessionInvalid: true,
              differentDevice: true,
              reason: 'DIFFERENT_DEVICE_ID',
              message: '⚠️ Cross-Device Lock Enforced: Your account is currently active on another device (' + expectedDev + ').'
            };
          }
          // Check validity expiry locally without touching Sheets
          var metaValidUntil = String(meta.validUntil || '').trim();
          var metaExpired = false;
          if (metaValidUntil && metaValidUntil !== '-' && meta.role !== 'admin' && meta.role !== 'superadmin') {
            var expDate = new Date(metaValidUntil.length === 10 ? (metaValidUntil + 'T23:59:59') : metaValidUntil);
            if (!isNaN(expDate.getTime()) && Date.now() > expDate.getTime()) metaExpired = true;
          }
          if (!metaExpired) {
            return {
              success: true,
              valid: true,
              status: 'active',
              userRole: String(meta.role || 'user'),
              batch: String(meta.batch || 'RP-Trail'),
              enrollmentValidUntil: metaValidUntil,
              autoSwitchedToFreeTier: Boolean(meta.autoSwitchedToFreeTier),
              previousBatch: String(meta.previousBatch || ''),
              activeDeviceId: expectedDev || deviceId || 'WEB',
              allDevicesLocked: false,
              deviceBindingStrict: Boolean(meta.deviceBindingStrict)
            };
          }
        }
      }
    } catch (_fastSessErr) {}
  }

  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === userId) {
      var statusVal = String(users[i].Status || 'active').toLowerCase().trim();
      var uPrefs = readUserSettingsFromRow(users[i], false);
      if (statusVal === 'blocked') {
        if (cache) {
          cache.put('BLOCKED_USER_' + userId, 'true', 21600);
          cache.removeAll(['ACTIVE_SESS_' + userId, 'SESS_META_' + userId]);
        }
        return {
          success: true,
          valid: false,
          sessionInvalid: true,
          blocked: true,
          reason: 'ACCOUNT_BLOCKED',
          message: '🚫 Your account has been blocked by the Administrator. You have been logged out across all devices immediately.'
        };
      }
      if (statusVal === 'locked' || (uPrefs && uPrefs.allDevicesLocked === true)) {
        if (cache) {
          cache.put('LOCKED_USER_' + userId, 'true', 21600);
          cache.removeAll(['ACTIVE_SESS_' + userId, 'SESS_META_' + userId]);
        }
        return {
          success: true,
          valid: false,
          sessionInvalid: true,
          lockedAcrossDevices: true,
          reason: 'ACCOUNT_LOCKED_ALL_DEVICES',
          message: '🔒 Security Lock: Your account has been locked across all devices by the Administrator.'
        };
      }
      var cachedToken = cache ? cache.get('ACTIVE_SESS_' + userId) : null;
      var dbToken = String(users[i].SessionToken || '-').trim();
      if (dbToken.indexOf('LOCKED-') === 0 || dbToken.indexOf('BLOCKED-') === 0) {
        return {
          success: true,
          valid: false,
          sessionInvalid: true,
          lockedAcrossDevices: true,
          reason: 'SESSION_REVOKED_LOCK',
          message: '🔒 Your active session was locked across all devices. Please re-authenticate.'
        };
      }
      var validCached = cachedToken ? String(cachedToken).trim() : '';
      var validDb = (dbToken && dbToken !== '-') ? dbToken : '';
      var authoritativeToken = validCached || validDb;
      if (payload.strictAuth === true && (!token || !authoritativeToken)) {
        return {
          success: false,
          valid: false,
          sessionInvalid: true,
          reason: 'SESSION_EXPIRED',
          message: 'Your session has expired or been logged out. Please sign in again.'
        };
      }
      var tokenMatchesActive = Boolean(token && ((validCached && validCached === token) || (validDb && validDb === token)));
      if (token && authoritativeToken && !tokenMatchesActive) {
        return {
          success: true,
          valid: false,
          sessionInvalid: true,
          differentDevice: true,
          reason: 'DIFFERENT_DEVICE_LOGIN',
          message: '⚠️ Cross-Device Lock Enforced: Your account was signed in on another device. Only 1 active device is permitted at a time.'
        };
      }
      var cachedDev = (cache ? cache.get('ACTIVE_DEV_' + userId) : null) || (uPrefs && uPrefs.activeDeviceId ? String(uPrefs.activeDeviceId) : '');
      if (deviceId && cachedDev && cachedDev !== 'WEB-PRIMARY' && cachedDev !== deviceId) {
        return {
          success: true,
          valid: false,
          sessionInvalid: true,
          differentDevice: true,
          reason: 'DIFFERENT_DEVICE_ID',
          message: '⚠️ Cross-Device Lock Enforced: Your account is currently active on another device (' + cachedDev + ').'
        };
      }
      var verifiedUserRole = isPrimarySuperadminEmail(users[i].Email)
        ? 'superadmin'
        : String(users[i].Role || 'user').toLowerCase().trim();
      var rawValUntilSess = String(uPrefs.enrollmentValidUntil || (users[i].BatchValidUntil && users[i].BatchValidUntil !== '-' ? users[i].BatchValidUntil : '') || '').trim();
      var sessBatchResolved = users[i].Batch;
      if (rawValUntilSess && rawValUntilSess !== '-' && verifiedUserRole !== 'admin' && verifiedUserRole !== 'superadmin') {
        var sessUserSheet = getOrCreateSheet('USERS', true);
        var sessValidityRes = enforceBatchValidityAutoFreeTierForRow(users[i], i + 2, sessUserSheet, uPrefs);
        sessBatchResolved = sessValidityRes.batch || users[i].Batch;
      }
      var finalBatchClean = normalizeUserBatchesWithFreeTier(sessBatchResolved || 'RP-Trail');
      if (cache && authoritativeToken) {
        try {
          cache.put('SESS_META_' + userId, JSON.stringify({
            token: authoritativeToken,
            deviceId: cachedDev || deviceId || 'WEB-PRIMARY',
            role: verifiedUserRole,
            status: statusVal,
            batch: finalBatchClean,
            validUntil: rawValUntilSess,
            autoSwitchedToFreeTier: Boolean(uPrefs.autoSwitchedToFreeTier),
            previousBatch: uPrefs.previousBatch || '',
            allDevicesLocked: Boolean(uPrefs && uPrefs.allDevicesLocked),
            deviceBindingStrict: Boolean(uPrefs && uPrefs.deviceBindingStrict)
          }), 600);
        } catch (_reputSessErr) {}
      }
      return {
        success: true,
        valid: true,
        status: statusVal,
        userRole: verifiedUserRole,
        batch: finalBatchClean,
        enrollmentValidUntil: uPrefs.enrollmentValidUntil || '',
        autoSwitchedToFreeTier: Boolean(uPrefs.autoSwitchedToFreeTier),
        previousBatch: uPrefs.previousBatch || '',
        activeDeviceId: cachedDev || deviceId || 'WEB',
        allDevicesLocked: Boolean(uPrefs && uPrefs.allDevicesLocked),
        deviceBindingStrict: Boolean(uPrefs && uPrefs.deviceBindingStrict)
      };
    }
  }
  if (payload.strictAuth === true) {
    return {
      success: false,
      valid: false,
      sessionInvalid: true,
      reason: 'USER_NOT_FOUND',
      message: 'Account session is no longer valid. Please sign in again.'
    };
  }
  return { success: true, valid: true };
}

function handleForgetPassword(payload) {
  var email = String(payload.email || '').toLowerCase().trim();
  var mobile = String(payload.mobile || '').trim();
  var normInputMobile = mobile.replace(/\D/g, '').slice(-10);
  var step = String(payload.step || 'sendOtp').trim();
  var otpCodeInput = String(payload.otpCode || payload.code || '').trim();
  var newPassword = String(payload.newPassword || '').trim();

  if (!email || !normInputMobile || normInputMobile.length !== 10) {
    return { success: false, message: 'Please enter both your Registered Email ID and valid 10-digit Mobile Number.' };
  }

  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    var rowEmail = String(users[i].Email || '').toLowerCase().trim();
    var rowMobileNorm = String(users[i].Mobile || '').replace(/\D/g, '').slice(-10);
    if (rowEmail === email && rowMobileNorm === normInputMobile) {
      var user = users[i];
      var userName = user.Name || 'User';
      var userRoleForEmail = String(user.Role || 'user').toLowerCase().trim();
      var cache = DbConnectionManager.getCache();

      // Step 1: Send 6-Digit Email OTP + 6-Digit Free WhatsApp Mobile OTP before resetting password
      if (step === 'sendOtp' && !otpCodeInput) {
        var generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
        var generatedWaOtp = String(Math.floor(100000 + Math.random() * 900000));
        if (cache) {
          var forgetCacheBatch = {};
          forgetCacheBatch['FORGET_OTP_' + user.UserID] = generatedOtp;
          forgetCacheBatch['MFA_OTP_' + user.UserID] = generatedOtp;
          forgetCacheBatch['FORGET_WA_OTP_' + user.UserID] = generatedWaOtp;
          forgetCacheBatch['WA_OTP_' + user.UserID] = generatedWaOtp;
          cache.putAll(forgetCacheBatch, 600);
        }
        var otpEmailSent = sendPortalEmailNotification(
          email,
          'Password Reset Email & WhatsApp 2FA OTP - RP Skill | Ranjan Pathshala',
          'Hello ' + userName + ',\n\n' +
          'We received a Password Reset request for your RP Skill | Ranjan Pathshala account.\n\n' +
          '--- EMAIL 2FA VERIFICATION CODE ---\n' +
          '6-Digit Email OTP: ' + generatedOtp + ' (Valid for 10 minutes)\n\n' +
          'Please enter this 6-digit OTP and your new password on the Forgot Password screen.\n\n' +
          'Best Regards,\nRP Skill Security Cell',
          '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">' +
            '<h2 style="margin:0 0 12px 0;color:#4f46e5;">🔐 Password Reset 2FA Verification Code</h2>' +
            '<p style="font-size:14px;line-height:1.6;">Hello <strong>' + userName + '</strong>, please enter this 6-digit Email OTP on the Forgot Password screen:</p>' +
            '<div style="background:#eef2ff;border:2px dashed #4f46e5;border-radius:10px;padding:16px;text-align:center;margin:16px 0;">' +
              '<span style="font-size:28px;font-weight:900;letter-spacing:6px;color:#312e81;">' + generatedOtp + '</span>' +
            '</div>' +
            '<p style="font-size:12px;color:#64748b;margin-top:20px;">Best Regards,<br><strong>RP Skill | Ranjan Pathshala</strong></p>' +
          '</div>',
          userName,
          userRoleForEmail
        );
        var waResetWebhookEnabled = isWhatsAppWebhookConfigured();
        if (waResetWebhookEnabled) {
          sendFreeWhatsAppOtpMessage(normInputMobile, userName, generatedWaOtp, 'Password Reset Verification');
        }
        return {
          success: true,
          otpSent: true,
          mfaRequired: true,
          emailSent: otpEmailSent,
          whatsappOtpRequired: waResetWebhookEnabled,
          userId: user.UserID,
          email: email,
          message: waResetWebhookEnabled
            ? ('6-digit Email OTP sent to ' + email + ' and WhatsApp OTP sent to +91-' + normInputMobile + '. Check your inbox and WhatsApp.')
            : ('6-digit Password Reset OTP has been sent to ' + email + '. Please check your email inbox to reset your password.')
        };
      }

      // Step 2: Strictly verify 6-Digit Email OTP (and WhatsApp OTP when webhook is configured) before updating password
      var mobileOtpInput = String(payload.mobileOtpCode || '').trim();
      var waResetEnforced = isWhatsAppWebhookConfigured();
      var forgetFailKey = 'OTP_FAIL_FORGET_' + user.UserID;
      var cachedForgetOtp = cache ? (cache.get('FORGET_OTP_' + user.UserID) || cache.get('MFA_OTP_' + user.UserID)) : null;
      var cachedForgetWaOtp = cache ? (cache.get('FORGET_WA_OTP_' + user.UserID) || cache.get('WA_OTP_' + user.UserID)) : null;
      if (!/^\d{6}$/.test(otpCodeInput) || !cachedForgetOtp || String(cachedForgetOtp).trim() !== otpCodeInput) {
        if (cache) {
          var fTries = (parseInt(cache.get(forgetFailKey) || '0', 10) || 0) + 1;
          if (fTries >= 5) {
            cache.removeAll(['FORGET_OTP_' + user.UserID, 'MFA_OTP_' + user.UserID, 'FORGET_WA_OTP_' + user.UserID, 'WA_OTP_' + user.UserID, forgetFailKey]);
            return { success: false, verified: false, message: 'Too many wrong OTP attempts. Code expired — please request a fresh OTP.' };
          }
          cache.put(forgetFailKey, String(fTries), 600);
        }
        return { success: false, verified: false, message: 'Invalid or expired 6-digit Email OTP. Password was NOT updated.' };
      }
      if (waResetEnforced && (!/^\d{6}$/.test(mobileOtpInput) || !cachedForgetWaOtp || String(cachedForgetWaOtp).trim() !== mobileOtpInput)) {
        if (cache) {
          var fwTries = (parseInt(cache.get(forgetFailKey) || '0', 10) || 0) + 1;
          if (fwTries >= 5) {
            cache.removeAll(['FORGET_OTP_' + user.UserID, 'MFA_OTP_' + user.UserID, 'FORGET_WA_OTP_' + user.UserID, 'WA_OTP_' + user.UserID, forgetFailKey]);
            return { success: false, verified: false, message: 'Too many wrong OTP attempts. Code expired — please request a fresh OTP.' };
          }
          cache.put(forgetFailKey, String(fwTries), 600);
        }
        return { success: false, verified: false, message: 'Invalid or expired 6-digit WhatsApp Mobile OTP. Please verify your mobile OTP.' };
      }

      if (!newPassword || newPassword.length < 4) {
        return { success: false, verified: false, message: 'Please enter a new password of at least 4 characters.' };
      }

      if (cache) {
        cache.removeAll(['FORGET_OTP_' + user.UserID, 'MFA_OTP_' + user.UserID, 'FORGET_WA_OTP_' + user.UserID, 'WA_OTP_' + user.UserID, forgetFailKey, 'ACTIVE_SESS_' + user.UserID, 'SESS_META_' + user.UserID]);
      }

      var hashedNewPass = hashPasswordWithSalt(newPassword);
      var userSheet = getOrCreateSheet('USERS', true);
      if (userSheet) {
        try {
          var prefs = readUserSettingsFromRow(user, false);
          prefs.emailVerified = true;
          prefs.mobileVerified = true;
          if (prefs.adminVisiblePassword) delete prefs.adminVisiblePassword;
          prefs.passwordUpdatedAt = new Date().toISOString();
          syncUserReadableColumns(userSheet, i + 2, user, prefs, true, {
            'Password': hashedNewPass,
            'SessionToken': '-'
          });
        } catch (e) {
          var headers = ensureSheetHeadersCached(userSheet, 'USERS');
          var passColIdx = headers.indexOf('Password') + 1 || 5;
          var sessColIdx = headers.indexOf('SessionToken') + 1 || 8;
          userSheet.getRange(i + 2, passColIdx).setValue(hashedNewPass);
          userSheet.getRange(i + 2, sessColIdx).setValue('-');
        }
        invalidateSheetCache('USERS');
      }

      var emailSent = sendPortalEmailNotification(
        email,
        'Password Updated Successfully - RP Skill | Ranjan Pathshala',
        'Hello ' + userName + ',\n\n' +
        'Your Email 2FA OTP verification succeeded and your password has been updated to Your Preferred Password in the RP Skill | Ranjan Pathshala portal.\n\n' +
        'Registered Email ID: ' + email + '\n' +
        'Registered Mobile No: ' + normInputMobile + '\n\n' +
        'For your security, passwords are never emailed in plaintext. You can now log in using Your Preferred Password.\n\n' +
        'Best Regards,\nRP Skill | Ranjan Pathshala Team',
        '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">' +
          '<h2 style="margin:0 0 12px 0;color:#4f46e5;">Password Updated Successfully - RP Skill</h2>' +
          '<p style="font-size:14px;line-height:1.6;">Hello <strong>' + userName + '</strong>, your 2FA verification succeeded and your password has been securely updated:</p>' +
          '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin:16px 0;font-size:13.5px;line-height:1.7;">' +
            '<div><strong>Email ID:</strong> ' + email + '</div>' +
            '<div><strong>Mobile Number:</strong> ' + normInputMobile + '</div>' +
            '<div><strong>Password Security:</strong> Your Preferred Password (all prior sessions revoked)</div>' +
          '</div>' +
          '<p style="font-size:12px;color:#64748b;margin-top:20px;">If you did not request this reset, contact the Administrator immediately.<br><strong>RP Skill | Ranjan Pathshala</strong></p>' +
        '</div>'
      );
      handleLogActivity({
        userId: user.UserID || 'USER',
        userName: userName,
        activityType: 'PASSWORD_RESET_COMPLETED',
        details: 'Email 2FA OTP verified & hashed password updated in Google Sheet for ' + email
      });
      return {
        success: true,
        verified: true,
        passwordUpdated: true,
        emailSent: emailSent,
        message: 'OTP verified! Your new password has been securely saved and a confirmation email was sent to ' + email + '.'
      };
    }
  }
  return { success: false, message: 'Matching record not found for provided Email and 10-digit Mobile combination.' };
}

function handleUpdateProfile(payload) {
  var userId = payload.userId;
  var name = sanitizeInput(payload.name);
  var email = String(payload.email || '').toLowerCase().trim();
  var mobile = String(payload.mobile || '').trim();
  var password = payload.newPassword !== undefined ? payload.newPassword : payload.password;
  var step = String(payload.step || 'commit').trim();
  var otpCodeInput = String(payload.otpCode || '').trim();

  if (!name || name === '-' || !email || !mobile) {
    return { success: false, message: 'Name, Email, and Mobile are compulsory (*).' };
  }

  if (!isValidMobile(mobile)) {
    return { success: false, message: 'Invalid mobile number. Must be exactly 10 digits.' };
  }

  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  
  for (var i = 0; i < users.length; i++) {
    if (users[i].UserID === userId) {
      var prevEmail = String(users[i].Email || '').toLowerCase().trim();
      var currentPass = String(users[i].Password || '');
      var cache = DbConnectionManager.getCache();

      // Step 1: Send 6-Digit Email OTP (and WhatsApp OTP only when Mandatory Mobile Verification is enabled & configured)
      var waProfWebhookEnabled = isMandatoryMobileVerificationEnabled() && isWhatsAppWebhookConfigured();
      if (step === 'sendOtp' || step === 'requestOtp') {
        var profileOtp = String(Math.floor(100000 + Math.random() * 900000));
        var profileWaOtp = waProfWebhookEnabled ? String(Math.floor(100000 + Math.random() * 900000)) : '';
        if (cache) {
          cache.put('PROFILE_OTP_' + userId, profileOtp, 600);
          cache.put('MFA_OTP_' + userId, profileOtp, 600);
          if (profileWaOtp) {
            cache.put('PROFILE_WA_OTP_' + userId, profileWaOtp, 600);
            cache.put('WA_OTP_' + userId, profileWaOtp, 600);
          }
        }
        var otpSent = sendPortalEmailNotification(
          email,
          'Profile Update 2FA Verification Code - RP Skill | Ranjan Pathshala',
          'Hello ' + name + ',\n\n' +
          'You requested to update your profile details on RP Skill | Ranjan Pathshala.\n\n' +
          '6-Digit Email OTP: ' + profileOtp + ' (Valid for 10 minutes)\n\n' +
          'Please enter this 6-digit OTP code in your Profile menu to confirm and save your updated profile.\n\n' +
          'Best Regards,\nRP Skill Security Cell',
          '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">' +
            '<h2 style="margin:0 0 12px 0;color:#4f46e5;">🔐 Profile Update 2FA Verification</h2>' +
            '<p style="font-size:14px;line-height:1.6;">Hello <strong>' + name + '</strong>, enter this 6-digit Email OTP to authorize and save your profile update:</p>' +
            '<div style="background:#eef2ff;border:2px dashed #4f46e5;border-radius:10px;padding:16px;text-align:center;margin:16px 0;">' +
              '<span style="font-size:28px;font-weight:900;letter-spacing:6px;color:#312e81;">' + profileOtp + '</span>' +
            '</div>' +
          '</div>'
        );
        if (waProfWebhookEnabled && profileWaOtp) {
          sendFreeWhatsAppOtpMessage(mobile, name, profileWaOtp, 'Profile Update Mobile Verification');
        }
        return {
          success: true,
          otpSent: true,
          otpRequired: true,
          mfaRequired: true,
          emailSent: otpSent,
          whatsappOtpRequired: waProfWebhookEnabled,
          message: waProfWebhookEnabled
            ? ('6-digit Email OTP sent to ' + email + ' and WhatsApp OTP sent to +91-' + mobile + '.')
            : ('6-digit Email OTP sent to ' + email + '. Please check your inbox and enter the code to save your profile.')
        };
      }

      // Step 2: Strictly verify 6-digit Email OTP (and WhatsApp OTP if webhook configured) before saving profile modifications
      var mobileOtpInput = String(payload.mobileOtpCode || '').trim();
      var profFailKey = 'OTP_FAIL_PROFILE_' + userId;
      var cachedProfOtp = cache ? (cache.get('PROFILE_OTP_' + userId) || cache.get('MFA_OTP_' + userId)) : null;
      var cachedProfWaOtp = cache ? (cache.get('PROFILE_WA_OTP_' + userId) || cache.get('WA_OTP_' + userId)) : null;
      if (!/^\d{6}$/.test(otpCodeInput) || !cachedProfOtp || String(cachedProfOtp).trim() !== otpCodeInput) {
        if (cache) {
          var pTries = (parseInt(cache.get(profFailKey) || '0', 10) || 0) + 1;
          if (pTries >= 5) {
            cache.removeAll(['PROFILE_OTP_' + userId, 'MFA_OTP_' + userId, 'PROFILE_WA_OTP_' + userId, 'WA_OTP_' + userId, profFailKey]);
            return { success: false, verified: false, otpRequired: true, message: 'Too many wrong OTP attempts. Code expired — please request a new OTP.' };
          }
          cache.put(profFailKey, String(pTries), 600);
        }
        return { success: false, verified: false, otpRequired: true, message: 'Invalid or expired 6-digit Email OTP. Profile changes were NOT saved.' };
      }
      if (waProfWebhookEnabled && (!/^\d{6}$/.test(mobileOtpInput) || !cachedProfWaOtp || String(cachedProfWaOtp).trim() !== mobileOtpInput)) {
        if (cache) {
          var pwTries = (parseInt(cache.get(profFailKey) || '0', 10) || 0) + 1;
          if (pwTries >= 5) {
            cache.removeAll(['PROFILE_OTP_' + userId, 'MFA_OTP_' + userId, 'PROFILE_WA_OTP_' + userId, 'WA_OTP_' + userId, profFailKey]);
            return { success: false, verified: false, otpRequired: true, message: 'Too many wrong OTP attempts. Code expired — please request a new OTP.' };
          }
          cache.put(profFailKey, String(pwTries), 600);
        }
        return { success: false, verified: false, otpRequired: true, message: 'Invalid or expired 6-digit WhatsApp Mobile OTP. Profile changes were NOT saved.' };
      }
      if (cache) {
        cache.removeAll(['PROFILE_OTP_' + userId, 'MFA_OTP_' + userId, 'PROFILE_WA_OTP_' + userId, 'WA_OTP_' + userId, profFailKey, 'SESS_META_' + userId]);
      }

      var rowIndex = i + 2;
      var headers = ensureSheetHeadersCached(userSheet, 'USERS');
      var nameColIdx = headers.indexOf('Name') + 1 || 2;
      var emailColIdx = headers.indexOf('Email') + 1 || 3;
      var mobileColIdx = headers.indexOf('Mobile') + 1 || 4;
      var passColIdx = headers.indexOf('Password') + 1 || 5;
      var passwordChanged = false;

      userSheet.getRange(rowIndex, nameColIdx).setValue(name);
      userSheet.getRange(rowIndex, emailColIdx).setValue(email);
      userSheet.getRange(rowIndex, mobileColIdx).setValue(mobile);
      if (password && String(password).trim() !== '') {
        userSheet.getRange(rowIndex, passColIdx).setValue(hashPasswordWithSalt(String(password).trim()));
        passwordChanged = true;
      }

      var existingPrefs = readUserSettingsFromRow(users[i], true);
      existingPrefs.emailVerified = true;
      existingPrefs.mobileVerified = true;
      if (existingPrefs.adminVisiblePassword) delete existingPrefs.adminVisiblePassword;
      if (payload.parentName !== undefined) existingPrefs.parentName = sanitizeInput(String(payload.parentName || '').trim());
      if (payload.parentMobile !== undefined) existingPrefs.parentMobile = String(payload.parentMobile || '').replace(/[^0-9]/g, '').slice(-10);
      if (payload.parentEmail !== undefined) existingPrefs.parentEmail = String(payload.parentEmail || '').toLowerCase().trim();
      if (payload.preferences && typeof payload.preferences === 'object') {
        for (var pk in payload.preferences) {
          if (pk !== 'adminVisiblePassword') existingPrefs[pk] = payload.preferences[pk];
        }
      }
      syncUserReadableColumns(userSheet, rowIndex, {
        UserID: userId,
        Name: name,
        Email: email,
        Mobile: mobile,
        Role: users[i].Role
      }, existingPrefs);

      invalidateSheetCache('USERS');

      var plainText =
        'Hello ' + name + ',\n\n' +
        'Your profile on RP Skill | Ranjan Pathshala has been updated and verified via Email 2FA.\n\n' +
        '--- UPDATED PROFILE DETAILS ---\n' +
        'Full Name: ' + name + '\n' +
        'Email ID: ' + email + '\n' +
        'Mobile Number: ' + mobile + '\n' +
        'Password: ' + (passwordChanged ? 'Your Preferred Password (Updated)' : 'Your Preferred Password (Unchanged)') + '\n' +
        'Email Verification Status: VERIFIED\n' +
        'Updated On: ' + new Date().toLocaleString() + '\n\n' +
        'If you did not make this change, please contact the Administrator immediately.\n\n' +
        'Best Regards,\nRP Skill | Ranjan Pathshala Team';

      var htmlContent =
        '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">' +
          '<h2 style="margin:0 0 12px 0;color:#4f46e5;">Profile Updated Successfully (2FA Verified)</h2>' +
          '<p style="font-size:14px;line-height:1.6;">Hello <strong>' + name + '</strong>, your RP Skill | Ranjan Pathshala profile details have been updated:</p>' +
          '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin:16px 0;font-size:13.5px;line-height:1.7;">' +
            '<div><strong>Full Name:</strong> ' + name + '</div>' +
            '<div><strong>Email ID:</strong> ' + email + '</div>' +
            '<div><strong>Mobile Number:</strong> ' + mobile + '</div>' +
            '<div><strong>Password:</strong> ' + (passwordChanged ? 'Your Preferred Password (Updated)' : 'Your Preferred Password (Unchanged)') + '</div>' +
            '<div><strong>Email 2FA Status:</strong> Verified</div>' +
          '</div>' +
          '<p style="font-size:12px;color:#64748b;margin-top:20px;">Best Regards,<br><strong>RP Skill | Ranjan Pathshala</strong></p>' +
        '</div>';

      var emailSent = sendPortalEmailNotification(
        email,
        'Profile Updated - RP Skill | Ranjan Pathshala',
        plainText,
        htmlContent
      );
      if (prevEmail && prevEmail !== email && prevEmail.indexOf('@') !== -1) {
        sendPortalEmailNotification(
          prevEmail,
          'Profile Email Changed - RP Skill | Ranjan Pathshala',
          plainText,
          htmlContent
        );
      }

      handleLogActivity({
        userId: userId,
        userName: name,
        activityType: 'PROFILE_UPDATE',
        details: 'User updated profile via Email 2FA (Confirmation Email sent to ' + email + ')'
      });
      return {
        success: true,
        verified: true,
        emailSent: emailSent,
        preferences: existingPrefs,
        message: 'Email 2FA verified! Profile updated successfully. Confirmation email sent to ' + email + '.'
      };
    }
  }
  return { success: false, message: 'User record not found.' };
}

function projectLightweightHistoryRow(h) {
  if (!h || typeof h !== 'object') return h;
  var out = {};
  for (var k in h) {
    if (!h.hasOwnProperty(k)) continue;
    if (k === 'ExtraMetaJson') continue;
    if ((k === 'UserTranscription' || k === 'ReferenceText') && h[k] && String(h[k]).length > 12000) continue;
    out[k] = h[k];
  }
  if (h.ExtraMetaJson && h.ExtraMetaJson !== '-') {
    try {
      var parsedMeta = JSON.parse(String(h.ExtraMetaJson));
      if (parsedMeta && typeof parsedMeta === 'object') {
        if (parsedMeta.materialId) {
          out.materialId = parsedMeta.materialId;
          out.MaterialID = parsedMeta.materialId;
        }
        if (parsedMeta.ruleKey) out.ruleKey = parsedMeta.ruleKey;
        if (parsedMeta.ruleName) out.ruleName = parsedMeta.ruleName;
        if (parsedMeta.evaluationRules) out.evaluationRules = parsedMeta.evaluationRules;
        if (parsedMeta.wordCountRule) out.wordCountRule = parsedMeta.wordCountRule;
        if (parsedMeta.punctRuleMode) out.punctRuleMode = parsedMeta.punctRuleMode;
        if (parsedMeta.verbFormError !== undefined) out.verbFormError = parsedMeta.verbFormError;
        if (parsedMeta.singularPluralError !== undefined) out.singularPluralError = parsedMeta.singularPluralError;
        if (parsedMeta.fullMistakes !== undefined) out.fullMistakes = parsedMeta.fullMistakes;
        if (parsedMeta.halfMistakes !== undefined) out.halfMistakes = parsedMeta.halfMistakes;
        if (parsedMeta.totalWeightedMistakes !== undefined) out.totalWeightedMistakes = parsedMeta.totalWeightedMistakes;
        if (parsedMeta.liveResultDisplayMode) out.liveResultDisplayMode = parsedMeta.liveResultDisplayMode;
        if (parsedMeta.liveResultPublishTimeMs) out.liveResultPublishTimeMs = parsedMeta.liveResultPublishTimeMs;
      }
    } catch (_emErr) {}
  }
  out.HasFullTranscript = Boolean((h.UserTranscription && h.UserTranscription !== '-') || (h.ReferenceText && h.ReferenceText !== '-'));
  return out;
}

function handleGetDashboardData(payload) {
  var announcements = getSheetData('ANNOUNCEMENTS').slice().reverse();
  var homework = getSheetData('HOMEWORK');
  var callerMatCtx = resolveCallerContextForMaterials_(payload);
  var rawMaterials = getSheetData('MATERIALS');
  var materials = hydrateCbtMaterialsWithQuestions_(rawMaterials);
  var subtabs = getSheetData('SUBTABS');
  var settings = getSheetData('SETTINGS');
  var allHistory = getSheetData('TEST_HISTORY');
  var usersList = getSheetData('USERS');
  var feeLedgerAll = getSheetData('FEE_LEDGER');
  var evalRulesRes = handleGetEvaluationRules({});

  var adminContacts = buildAdminContactsFromUsersList(usersList);

  var verifiedRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isStaffCaller = (verifiedRole === 'admin' || verifiedRole === 'superadmin');
  var verifiedOwnUid = String(payload._verifiedUserId || '').trim();
  var requestUserId = verifiedOwnUid || (isStaffCaller ? String(payload.userId || '').trim() : '');
  if (!isStaffCaller) {
    materials = materials.filter(function(m) { return isMaterialWithinScheduleWindow(m); });
  }
  // Keep locked material cards visible with safe metadata while redacting sensitive URLs/passages/CBT keys
  materials = materials.map(function(m) { return redactLockedMaterialForCaller_(m, callerMatCtx); });
  var effectiveOwnUid = verifiedOwnUid || requestUserId;
  var userHistoryFull = effectiveOwnUid
    ? allHistory.filter(function(h) { return String(h.UserID || '').trim() === effectiveOwnUid; })
    : [];
  // Keep payload compact so dashboard always loads fast while retaining full transcripts for comparison reopen
  var userHistory = userHistoryFull.slice(-80).map(function(h) {
    var clone = projectLightweightHistoryRow(h);
    if (h.UserTranscription && String(h.UserTranscription).length <= 12000) clone.UserTranscription = h.UserTranscription;
    if (h.ReferenceText && String(h.ReferenceText).length <= 12000) clone.ReferenceText = h.ReferenceText;
    return clone;
  });
  var lightRecentHistory = allHistory.slice(-1000).map(projectLightweightHistoryRow);
  var dailyGoalForUser = requestUserId ? (handleGetDailyGoalProgress({ userId: requestUserId }).goal || null) : null;
  var autoSched = parseAutoSendScheduleSettings_(settings);
  var autoWeeklyReportAll = autoSched.autoWeeklyReportAll;
  var autoWeeklyReportTime = autoSched.autoWeeklyReportTime;
  var autoWeeklyReportTgEnabled = autoSched.autoWeeklyReportTgEnabled;
  var autoWeeklyReportTgTime = autoSched.autoWeeklyReportTgTime;
  var dailyDigestTime = autoSched.dailyDigestTime;
  var dailyDigestEmailTime = autoSched.dailyDigestEmailTime;
  var dailyDigestChannel = autoSched.dailyDigestChannel;
  var dailyDigestTgEnabled = autoSched.dailyDigestTgEnabled;
  var dailyDigestEmailEnabled = autoSched.dailyDigestEmailEnabled;
  var liveRankTgEnabled = autoSched.liveRankTgEnabled;
  var liveRankEmailEnabled = autoSched.liveRankEmailEnabled;
  var liveRankTgTime = autoSched.liveRankTgTime;
  var liveRankEmailTime = autoSched.liveRankEmailTime;

  var totalVisitsCount = getFastTotalVisitsCount();
  var banner = parseBannerSettings(settings);
  var maintenance = parseMaintenanceSettings(settings);
  var dashboardCustomBanner = parseDashboardCustomBannerSettings(settings);
  var dateSpecificBanners = parseDateSpecificBannersSettings(settings);
  var scheduledLiveTests = parseScheduledLiveTestsSettings(settings);
  var instituteBatches = parseInstituteBatchesSettings(settings);
  var batchMonitors = parseBatchMonitorsSettings(settings);
  var batchGroupMessages = parseBatchGroupMessagesSettings(settings);
  var feeConfig = parseFeeConfigSettings(settings);
  var batchMetaMap = parseInstituteBatchesMetaSettings(settings);
  var telegramConfig = parseTelegramConfigSettings(settings);

  var userCloudState = null;
  var currentUserBatchStatus = null;
  var initUserSheet = null;
  var batchStudentRoster = [];
  for (var uIdx = 0; uIdx < usersList.length; uIdx++) {
    var uRow = usersList[uIdx];
    var isCurrentUserRow = Boolean(requestUserId && String(uRow.UserID) === requestUserId);
    var uPrefs = readUserSettingsFromRow(uRow, isCurrentUserRow);
    var uRole = String(uRow.Role || 'user').toLowerCase().trim();
    if (isPrimarySuperadminEmail(uRow.Email)) uRole = 'superadmin';
    var isVer = Boolean((uPrefs && uPrefs.emailVerified === true) || String(uRow.EmailVerified || '').toLowerCase() === 'yes' || uRole === 'superadmin');
    var isMobVerInit = Boolean((uPrefs && uPrefs.mobileVerified === true) || String(uRow.MobileVerified || '').toLowerCase() === 'yes' || uRole === 'superadmin');
    var rowBatch = normalizeUserBatchesWithFreeTier(uRow.Batch || 'RP-Trail');
    var memberAllAccess = isMemberAllAccessActive(uRole, uPrefs, uRow);
    if (isCurrentUserRow) {
      var rawValidUntilStr = String(uPrefs.enrollmentValidUntil || (uRow.BatchValidUntil && uRow.BatchValidUntil !== '-' ? uRow.BatchValidUntil : '') || '').trim();
      var needsValidityCheck = Boolean(rawValidUntilStr && rawValidUntilStr !== '-' && uRole !== 'admin' && uRole !== 'superadmin' && !memberAllAccess);
      if (needsValidityCheck) {
        if (!initUserSheet) initUserSheet = getOrCreateSheet('USERS', true);
        var initValRes = enforceBatchValidityAutoFreeTierForRow(uRow, uIdx + 2, initUserSheet, uPrefs);
        rowBatch = normalizeUserBatchesWithFreeTier(initValRes.batch || rowBatch);
      }
      // Never leak adminVisiblePassword back into client cloudState
      var cleanCloud = {};
      for (var ck in uPrefs) {
        if (uPrefs.hasOwnProperty(ck) && ck !== 'adminVisiblePassword') cleanCloud[ck] = uPrefs[ck];
      }
      userCloudState = cleanCloud;
      currentUserBatchStatus = {
        batch: rowBatch,
        role: uRole,
        isMemberAllAccess: memberAllAccess,
        membershipPlan: String(uPrefs.membershipPlan || uRow.MembershipPlan || (memberAllAccess ? 'Member All-Access Pass' : 'Standard')),
        membershipValidUntil: String(uPrefs.membershipValidUntil || uRow.MembershipValidUntil || ''),
        memberAccessScope: String(uPrefs.memberAccessScope || (uRow.MemberAccessScope && uRow.MemberAccessScope !== '-' ? uRow.MemberAccessScope : '') || (uRole === 'member' ? 'ALL_PAST_CURRENT_UPCOMING' : '')),
        memberIncludedBatches: String(uPrefs.memberIncludedBatches || (uRow.MemberIncludedBatches && uRow.MemberIncludedBatches !== '-' ? uRow.MemberIncludedBatches : '') || ''),
        memberIncludeUpcoming: Boolean(uPrefs.memberIncludeUpcoming === true || String(uRow.MemberIncludeUpcoming || '').toLowerCase() === 'yes'),
        memberJoinDate: String(uPrefs.memberJoinDate || (uRow.MemberJoinDate && uRow.MemberJoinDate !== '-' ? uRow.MemberJoinDate : '') || ''),
        feeStatus: String(uPrefs.feeStatus || uRow.FeeStatus || (memberAllAccess ? 'Member Active' : 'Free (RP-Trail)')),
        enrollmentValidUntil: String(uPrefs.enrollmentValidUntil || uRow.BatchValidUntil || ''),
        autoSwitchedToFreeTier: Boolean(uPrefs.autoSwitchedToFreeTier),
        previousBatch: uPrefs.previousBatch || '',
        emailVerified: isVer,
        mobileVerified: isMobVerInit,
        parentName: String(uPrefs.parentName || (uRow.ParentName && uRow.ParentName !== '-' ? uRow.ParentName : '') || uRow.Name || ''),
        parentMobile: String(uPrefs.parentMobile || (uRow.ParentMobile && uRow.ParentMobile !== '-' ? uRow.ParentMobile : '') || uRow.Mobile || ''),
        parentEmail: String(uPrefs.parentEmail || (uRow.ParentEmail && uRow.ParentEmail !== '-' ? uRow.ParentEmail : '') || uRow.Email || ''),
        onboardedViaCsv: Boolean(uPrefs.onboardedViaCsv),
        requiresContactVerification: Boolean(uPrefs.requiresContactVerification)
      };
    }
    if (String(uRow.Status || 'active').toLowerCase() !== 'blocked') {
      batchStudentRoster.push({
        UserID: String(uRow.UserID || ''),
        userId: String(uRow.UserID || ''),
        Name: String(uRow.Name || uRow.UserID || 'Candidate'),
        name: String(uRow.Name || uRow.UserID || 'Candidate'),
        Role: uRole,
        role: uRole,
        Batch: rowBatch,
        batch: rowBatch,
        IsMemberAllAccess: memberAllAccess,
        MemberAccessScope: String(uPrefs.memberAccessScope || (uRow.MemberAccessScope && uRow.MemberAccessScope !== '-' ? uRow.MemberAccessScope : '') || ''),
        MemberIncludedBatches: String(uPrefs.memberIncludedBatches || (uRow.MemberIncludedBatches && uRow.MemberIncludedBatches !== '-' ? uRow.MemberIncludedBatches : '') || ''),
        MemberIncludeUpcoming: Boolean(uPrefs.memberIncludeUpcoming === true || String(uRow.MemberIncludeUpcoming || '').toLowerCase() === 'yes'),
        MemberJoinDate: String(uPrefs.memberJoinDate || (uRow.MemberJoinDate && uRow.MemberJoinDate !== '-' ? uRow.MemberJoinDate : '') || ''),
        EmailVerified: isVer,
        emailVerified: isVer
      });
    }
  }

  // Filter batchGroupMessages for non-staff callers so private monitor threads & other batches are never exposed
  if (!isStaffCaller) {
    var callerBatchesLower = String((currentUserBatchStatus && currentUserBatchStatus.batch) || 'RP-Trail')
      .split(',')
      .map(function(b) { return b.trim().toLowerCase(); })
      .filter(Boolean);
    var callerMonitoredLower = [];
    if (requestUserId) {
      for (var bmKey in batchMonitors) {
        if (!batchMonitors.hasOwnProperty(bmKey)) continue;
        if (isUserInBatchMonitorsList(batchMonitors[bmKey], requestUserId)) {
          var lowBm = String(bmKey).trim().toLowerCase();
          callerMonitoredLower.push(lowBm);
          if (callerBatchesLower.indexOf(lowBm) === -1) callerBatchesLower.push(lowBm);
        }
      }
    }
    batchGroupMessages = batchGroupMessages.filter(function(m) {
      var msgBatch = String(m.batchName || m.batch || 'RP-Trail').trim().toLowerCase();
      if (msgBatch !== 'all_batches' && callerBatchesLower.indexOf(msgBatch) === -1) return false;
      if (String(m.visibility || '').toLowerCase() === 'private_monitor') {
        if (!requestUserId) return false;
        var isMonOfBatch = callerMonitoredLower.indexOf(msgBatch) !== -1;
        var isStudentOwner = String(m.studentUserId || m.authorId || m.senderId || '') === requestUserId;
        return isMonOfBatch || isStudentOwner;
      }
      return true;
    });
  }

  var userFeeReceipts = requestUserId
    ? feeLedgerAll.filter(function(f) { return String(f.UserID || '') === requestUserId; }).map(function(f) {
        var c = {};
        for (var fk in f) { if (f.hasOwnProperty(fk)) c[fk] = f[fk]; }
        c.Status = normalizeFeeStatusLabel(f.Status);
        return c;
      }).reverse().slice(0, 50)
    : [];

  var matCounts = {
    pdf: 0,
    word: 0,
    audio: 0,
    typingtest: 0,
    pitman: 0,
    videocourse: 0,
    learningtyping: 0,
    cbttest: 0
  };
  for (var mc = 0; mc < materials.length; mc++) {
    var mt = materials[mc] && materials[mc].Type;
    if (isTypeMatch(mt, 'pdf')) matCounts.pdf++;
    else if (isTypeMatch(mt, 'word')) matCounts.word++;
    else if (isTypeMatch(mt, 'audio')) matCounts.audio++;
    else if (isTypeMatch(mt, 'typingtest')) matCounts.typingtest++;
    else if (isTypeMatch(mt, 'pitman')) matCounts.pitman++;
    else if (isTypeMatch(mt, 'videocourse')) matCounts.videocourse++;
    else if (isTypeMatch(mt, 'learningtyping')) matCounts.learningtyping++;
    else if (isTypeMatch(mt, 'cbttest')) matCounts.cbttest++;
  }

  return {
    success: true,
    announcements: announcements.slice(0, 15),
    homework: homework.slice(0, 15),
    materials: materials,
    subtabs: subtabs,
    evaluationRulesMap: evalRulesRes.rulesMap || {},
    history: lightRecentHistory,
    userHistory: userHistory,
    mandatoryMobileVerification: isMandatoryMobileVerificationEnabled(),
    examDrafts: effectiveOwnUid ? (handleGetExamDraft({ _verifiedUserId: effectiveOwnUid }).drafts || []) : [],
    dailyGoal: dailyGoalForUser,
    autoWeeklyReportAll: autoWeeklyReportAll,
    autoWeeklyReportTime: autoWeeklyReportTime,
    weeklyAutoConfig: {
      emailEnabled: autoWeeklyReportAll,
      emailTime: autoWeeklyReportTime,
      telegramEnabled: autoWeeklyReportTgEnabled,
      telegramTime: autoWeeklyReportTgTime
    },
    dailyDigestTime: dailyDigestTime,
    dailyDigestChannel: dailyDigestChannel,
    dailyAutoConfig: {
      telegramEnabled: dailyDigestTgEnabled,
      telegramTime: dailyDigestTime,
      emailEnabled: dailyDigestEmailEnabled,
      emailTime: dailyDigestEmailTime
    },
    liveRankAutoConfig: {
      telegramEnabled: liveRankTgEnabled,
      telegramTime: liveRankTgTime,
      emailEnabled: liveRankEmailEnabled,
      emailTime: liveRankEmailTime
    },
    userCloudState: userCloudState,
    currentUserBatchStatus: currentUserBatchStatus,
    users: batchStudentRoster,
    adminContacts: adminContacts,
    batchMonitors: batchMonitors,
    batchGroupMessages: batchGroupMessages,
    scheduledLiveTests: stripSensitiveLiveTestOverrides_(scheduledLiveTests, isStaffCaller, false),
    dateSpecificBanners: dateSpecificBanners,
    instituteBatches: instituteBatches,
    batchValidityMap: parseBatchValidityMapSettings(settings),
    batchMetaMap: batchMetaMap,
    feeConfig: feeConfig,
    userFeeReceipts: userFeeReceipts,
    stats: {
      totalPdfs: matCounts.pdf,
      totalWords: matCounts.word,
      totalAudios: matCounts.audio,
      totalTypingTests: matCounts.typingtest,
      totalPitmanBooks: matCounts.pitman,
      totalVideoCourses: matCounts.videocourse,
      totalLearningDrills: matCounts.learningtyping,
      totalCbtTests: matCounts.cbttest,
      totalTestsGiven: allHistory.length,
      userTestsGiven: userHistoryFull.length,
      totalUsers: usersList.length,
      totalVisits: totalVisitsCount
    },
    banner: banner,
    dashboardCustomBanner: dashboardCustomBanner,
    maintenance: maintenance,
    telegramConfig: telegramConfig,
    weeklyErrorTrend: (function() {
      try {
        if (!requestUserId || String(requestUserId).toUpperCase() === 'GUEST') return null;
        if (!payload._cachedWeeklyTrend) {
          payload._cachedWeeklyTrend = handleGetWeeklyErrorTrend({
            userId: requestUserId,
            _verifiedUserId: requestUserId,
            _verifiedRole: verifiedRole,
            includeOverall: true
          });
        }
        return (payload._cachedWeeklyTrend && payload._cachedWeeklyTrend.weeklyErrorTrend) ? payload._cachedWeeklyTrend.weeklyErrorTrend : null;
      } catch (_tErr) { return null; }
    })(),
    overallTopWords: (function() {
      try {
        if (!payload._cachedWeeklyTrend) {
          if (!requestUserId || String(requestUserId).toUpperCase() === 'GUEST') return [];
          payload._cachedWeeklyTrend = handleGetWeeklyErrorTrend({
            userId: requestUserId,
            _verifiedUserId: requestUserId,
            _verifiedRole: verifiedRole,
            includeOverall: true
          });
        }
        return (payload._cachedWeeklyTrend && Array.isArray(payload._cachedWeeklyTrend.overallTopWords)) ? payload._cachedWeeklyTrend.overallTopWords : [];
      } catch (_oErr) { return []; }
    })()
  };
}

function handleGetPublicStats(payload) {
  var usersList = getSheetData('USERS');
  var settings = getSheetData('SETTINGS');
  var totalVisitsCount = getFastTotalVisitsCount();
  var maintenance = parseMaintenanceSettings(settings);
  var banner = parseBannerSettings(settings);
  var dashboardCustomBanner = parseDashboardCustomBannerSettings(settings);
  var dateSpecificBanners = parseDateSpecificBannersSettings(settings);
  var scheduledLiveTests = stripSensitiveLiveTestOverrides_(parseScheduledLiveTestsSettings(settings), false, true);
  var feeConfig = parseFeeConfigSettings(settings);
  var telegramConfig = parseTelegramConfigSettings(settings);

  var adminContacts = buildAdminContactsFromUsersList(usersList);

  var activeUsersMap = {};
  var activeCutoffMs = Date.now() - (30 * 60 * 1000);
  for (var au = 0; au < usersList.length; au++) {
    var uRow = usersList[au];
    var st = String(uRow.Status || '').toLowerCase().trim();
    if (st === 'blocked') continue;
    var uKey = String(uRow.UserID || uRow.Email || ('row_' + au)).trim().toLowerCase();
    var lastActRaw = uRow.LastActiveAt || uRow.LastSeenAt || uRow.LastLoginAt || '';
    var lastActMs = lastActRaw ? new Date(lastActRaw).getTime() : 0;
    if (lastActMs && !isNaN(lastActMs) && lastActMs >= activeCutoffMs) {
      activeUsersMap[uKey] = true;
    }
  }
  try {
    var recentActs = getLastSheetRowsFast_('ACTIVITY_LOGS', 120);
    for (var ra = 0; ra < recentActs.length; ra++) {
      var actRow = recentActs[ra];
      var actTsRaw = actRow.Timestamp || actRow.Date || actRow.CreatedAt || '';
      var actMs = actTsRaw ? new Date(actTsRaw).getTime() : 0;
      if (actMs && !isNaN(actMs) && actMs >= activeCutoffMs) {
        var actUid = String(actRow.UserID || '').trim().toLowerCase();
        if (actUid && actUid !== 'guest' && actUid !== 'system' && actUid !== 'system_trigger') {
          activeUsersMap[actUid] = true;
        }
      }
    }
  } catch (_actCountErr) {}
  var activeUsersCount = Object.keys(activeUsersMap).length;
  if (usersList.length > 0 && activeUsersCount > usersList.length) {
    activeUsersCount = usersList.length;
  }
  if (usersList.length > 0 && activeUsersCount === 0) {
    activeUsersCount = 1;
  }

  return {
    success: true,
    adminContacts: adminContacts,
    maintenance: maintenance,
    banner: banner,
    dashboardCustomBanner: dashboardCustomBanner,
    feeConfig: feeConfig,
    telegramConfig: telegramConfig,
    dateSpecificBanners: dateSpecificBanners,
    scheduledLiveTests: scheduledLiveTests,
    stats: {
      activeUsers: activeUsersCount,
      totalUsers: usersList.length,
      totalVisits: totalVisitsCount
    }
  };
}

function stripSensitiveLiveTestOverrides_(list, isPrivileged, stripAll) {
  if (!Array.isArray(list)) return [];
  if (isPrivileged && !stripAll) return list;
  var nowMs = Date.now();
  var sensitiveKeys = ['passageText', 'referenceText', 'masterText', 'pitmanImageUrl', 'questionsJson', 'cbtQuestions', 'questions'];
  return list.map(function(item) {
    if (!item || typeof item !== 'object') return item;
    var startMs = item.startTime ? new Date(item.startTime).getTime() : 0;
    var isFutureUpcoming = Boolean(startMs && !isNaN(startMs) && (startMs - nowMs) > 120000);
    if (!stripAll && !isFutureUpcoming) return item;
    var copy = {};
    for (var k in item) {
      if (Object.prototype.hasOwnProperty.call(item, k)) copy[k] = item[k];
    }
    if (copy.customOverrides && typeof copy.customOverrides === 'object') {
      var cleanOv = {};
      for (var ok in copy.customOverrides) {
        if (!Object.prototype.hasOwnProperty.call(copy.customOverrides, ok)) continue;
        if (sensitiveKeys.indexOf(ok) !== -1) continue;
        cleanOv[ok] = copy.customOverrides[ok];
      }
      copy.customOverrides = Object.keys(cleanOv).length > 0 ? cleanOv : null;
    }
    return copy;
  });
}

function isTypeMatch(materialType, targetType) {
  var m = String(materialType || '').toLowerCase().replace(/[-_\s]/g, '');
  var t = String(targetType || '').toLowerCase().replace(/[-_\s]/g, '');
  if (m === t) return true;
  if ((t === 'videocourse' || t === 'videocourses') &&
      (m === 'videocourse' || m === 'videocourses')) {
    return true;
  }
  if ((t === 'video' || t === 'videos' || t === 'referencevideo') &&
      (m === 'video' || m === 'videos' || m === 'referencevideo')) {
    return true;
  }
  if ((t === 'pdf' || t === 'pdfs') && (m === 'pdf' || m === 'pdfs')) return true;
  if ((t === 'audio' || t === 'audios') && (m === 'audio' || m === 'audios')) return true;
  if ((t === 'word' || t === 'words') && (m === 'word' || m === 'words')) return true;
  if ((t === 'pitman' || t === 'pitmanbook' || t === 'pitmanbooks') && (m === 'pitman' || m === 'pitmanbook' || m === 'pitmanbooks')) return true;
  if ((t === 'typingtest' || t === 'typing') && (m === 'typingtest' || m === 'typing')) return true;
  if ((t === 'learningtyping' || t === 'learning') && (m === 'learningtyping' || m === 'learning')) return true;
  if ((t === 'cbttest' || t === 'cbt') && (m === 'cbttest' || m === 'cbt')) return true;
  return false;
}

function isMaterialWithinScheduleWindow(item) {
  if (!item) return false;
  var nowMs = Date.now();
  var pubStr = String(item.PublishAt || item.publishAt || '').trim();
  if (pubStr && pubStr !== '-') {
    var pubMs = new Date(pubStr).getTime();
    if (!isNaN(pubMs) && nowMs < pubMs) return false;
  }
  var expStr = String(item.ExpireAt || item.expireAt || '').trim();
  if (expStr && expStr !== '-') {
    var expMs = new Date(expStr).getTime();
    if (!isNaN(expMs) && nowMs > expMs) return false;
  }
  return true;
}

function handleGetMaterials(payload) {
  payload = payload || {};
  var callerCtx = resolveCallerContextForMaterials_(payload);
  var isStaff = (callerCtx.role === 'admin' || callerCtx.role === 'superadmin');
  var type = String(payload.type || '').toLowerCase().trim();
  var includeScheduled = Boolean(payload.includeScheduled && isStaff);
  var allMats = hydrateCbtMaterialsWithQuestions_(getSheetData('MATERIALS'));
  if (!includeScheduled) {
    allMats = allMats.filter(isMaterialWithinScheduleWindow);
  }
  var allSubtabs = getSheetData('SUBTABS');

  var materials = (!type || type === 'all') ? allMats : allMats.filter(function(m) {
    return isTypeMatch(m.Type, type);
  });
  // Keep locked material cards visible with safe metadata while stripping protected URLs/passages/CBT keys
  materials = materials.map(function(m) { return redactLockedMaterialForCaller_(m, callerCtx); });
  var subtabs = (!type || type === 'all') ? allSubtabs : allSubtabs.filter(function(s) {
    return isTypeMatch(s.Type, type);
  });

  var searchQ = String(payload.search || '').toLowerCase().trim();
  if (searchQ) {
    materials = materials.filter(function(m) {
      return (String(m.Title || '') + ' ' + String(m.Subtab || '') + ' ' + String(m.Category || '')).toLowerCase().indexOf(searchQ) !== -1;
    });
  }

  var totalCount = materials.length;
  var hasPagination = payload.page !== undefined && payload.page !== null && payload.page !== '';
  if (hasPagination) {
    var page = Math.max(1, parseInt(payload.page || 1, 10) || 1);
    var pageSize = Math.min(500, Math.max(10, parseInt(payload.pageSize || payload.limit || 100, 10) || 100));
    var start = (page - 1) * pageSize;
    var paged = materials.slice(start, start + pageSize);
    return {
      success: true,
      materials: paged,
      subtabs: subtabs,
      totalCount: totalCount,
      page: page,
      pageSize: pageSize,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      hasMore: (start + pageSize) < totalCount
    };
  }
  return { success: true, materials: materials, subtabs: subtabs, totalCount: totalCount };
}

function normalizeServerUploadMaterialTypeKey(rawType) {
  var norm = String(rawType || '').toLowerCase().replace(/[-_\s]/g, '').trim();
  if (norm === 'words') return 'word';
  if (norm === 'videos') return 'video';
  if (norm === 'announcements') return 'announcement';
  return norm;
}

function checkServerAdminUploadScope(payload, materialType, targetBatchRaw) {
  var roleLower = String((payload && payload._verifiedRole) || '').toLowerCase().trim();
  if (roleLower === 'superadmin') return { allowed: true, reason: '' };
  if (roleLower !== 'admin') return { allowed: false, reason: 'Only Admin or Superadmin accounts can upload materials.' };

  var actorUid = String((payload && payload._verifiedUserId) || '').trim();
  if (!actorUid) return { allowed: false, reason: 'Verified Administrator identity required.' };
  var users = getSheetData('USERS');
  var rawPerms = 'ALL';
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID || '').trim() === actorUid) {
      rawPerms = String(users[i].AdminPermissions || 'ALL').trim();
      break;
    }
  }
  if (!rawPerms || rawPerms === '-' || rawPerms.toUpperCase() === 'ALL' || rawPerms === '*') {
    return { allowed: true, reason: '' };
  }

  var segments = rawPerms.split(';').map(function(s) { return s.trim(); }).filter(Boolean);
  var typesSeg = '';
  var batchesSeg = '';
  for (var s = 0; s < segments.length; s++) {
    var up = segments[s].toUpperCase();
    if (up.indexOf('TYPES=') === 0) typesSeg = segments[s].slice(6).trim();
    else if (up.indexOf('BATCHES=') === 0) batchesSeg = segments[s].slice(8).trim();
  }

  if (typesSeg && typesSeg.toUpperCase() !== 'ALL' && typesSeg !== '*') {
    var normReqType = normalizeServerUploadMaterialTypeKey(materialType);
    if (typesSeg.toUpperCase() === 'NONE') {
      return { allowed: false, reason: 'Superadmin has not granted you permission to upload "' + normReqType.toUpperCase() + '" materials.' };
    }
    var allowedTypes = typesSeg.split(',').map(function(t) { return normalizeServerUploadMaterialTypeKey(t); }).filter(Boolean);
    if (allowedTypes.indexOf('all') === -1 && allowedTypes.indexOf(normReqType) === -1) {
      return { allowed: false, reason: 'You do not have Superadmin permission to upload "' + normReqType.toUpperCase() + '" materials.' };
    }
  }

  if (batchesSeg && batchesSeg.toUpperCase() !== 'ALL' && batchesSeg !== '*') {
    if (batchesSeg.toUpperCase() === 'NONE') {
      return { allowed: false, reason: 'Superadmin has not granted you permission to upload into any batch.' };
    }
    var allowedBatches = batchesSeg.split(',').map(function(b) { return b.trim(); }).filter(Boolean);
    var allowedBatchesLower = allowedBatches.map(function(b) { return b.toLowerCase(); });
    var reqBatches = String(targetBatchRaw || '').split(/[,;|]+/).map(function(b) { return b.trim(); }).filter(Boolean);
    var wantsAll = reqBatches.length === 0 || reqBatches.some(function(b) {
      var low = b.toLowerCase();
      return low === 'all' || low === 'all_batches' || low === 'everyone' || low === 'public' || low === '-';
    });
    if (wantsAll) {
      return { allowed: false, reason: 'Superadmin restricted your uploads to specific batch(es): ' + allowedBatches.join(', ') + '.' };
    }
    var unauthorized = reqBatches.filter(function(b) { return allowedBatchesLower.indexOf(b.toLowerCase()) === -1; });
    if (unauthorized.length > 0) {
      return { allowed: false, reason: 'You are not permitted to upload into batch(es): ' + unauthorized.join(', ') + '.' };
    }
  }
  return { allowed: true, reason: '' };
}

function handleUploadMaterial(payload) {
  var materialType = payload.materialType;
  var normalizedType = materialType ? materialType.toLowerCase().replace(/[-_]/g, '').trim() : '';

  var uploadScopeCheck = checkServerAdminUploadScope(payload, materialType, payload.targetBatch || 'ALL_BATCHES');
  if (!uploadScopeCheck.allowed) {
    return { success: false, message: uploadScopeCheck.reason };
  }
  
  var sheetName = 'MATERIALS';
  if (normalizedType === 'homework') sheetName = 'HOMEWORK';
  else if (normalizedType === 'announcement') sheetName = 'ANNOUNCEMENTS';

  var sheet = getOrCreateSheet(sheetName);
  var id = 'MAT-' + Date.now();
  var nowMs = Date.now();

  // Deduplication guard: prevent accidental double-submit / retry from creating duplicate rows in Google Sheets
  try {
    var existingRows = getSheetData(sheetName) || [];
    var normTitleIn = sanitizeInput(String(payload.title || '').trim()).toLowerCase();
    var normSubIn = sanitizeInput(String(payload.subtab || '-').trim()).toLowerCase();
    for (var dupI = existingRows.length - 1; dupI >= Math.max(0, existingRows.length - 40); dupI--) {
      var er = existingRows[dupI] || {};
      var rowTime = new Date(er.UploadedDate || er.CreatedDate || er.PostedDate || 0).getTime();
      if (!isNaN(rowTime) && (nowMs - rowTime) <= 120000) {
        var erTitle = String(er.Title || '').trim().toLowerCase();
        var erType = String(er.Type || '').toLowerCase().replace(/[-_]/g, '').trim();
        var erSub = String(er.Subtab || '-').trim().toLowerCase();
        if (sheetName === 'MATERIALS') {
          if (erTitle === normTitleIn && erType === normalizedType && erSub === normSubIn) {
            return { success: true, id: er.ID, materialId: er.ID, deduplicated: true, message: 'Material already saved (duplicate prevented).' };
          }
        } else if (erTitle && erTitle === normTitleIn) {
          return { success: true, id: er.ID, materialId: er.ID, deduplicated: true, message: 'Entry already saved (duplicate prevented).' };
        }
      }
    }
  } catch (dupErr) {}

  if (normalizedType === 'homework') {
    appendMappedSheetRow(sheet, 'HOMEWORK', {
      'ID': id,
      'TargetDate': defaultDash(payload.targetDate),
      'Title': sanitizeInput(payload.title),
      'Details': sanitizeInput(payload.details || payload.contentOrUrl),
      'CreatedDate': new Date().toISOString(),
      'TargetBatch': defaultDash(payload.targetBatch || 'ALL_BATCHES')
    });
  } else if (normalizedType === 'announcement') {
    appendMappedSheetRow(sheet, 'ANNOUNCEMENTS', {
      'ID': id,
      'Title': sanitizeInput(payload.title),
      'Content': sanitizeInput(payload.contentOrUrl || payload.content),
      'PostedDate': new Date().toISOString()
    });
  } else {
    var metaObj = {};
    if (payload.extraMetaJson && payload.extraMetaJson !== '-') {
      metaObj = parseReadableSheetData(payload.extraMetaJson, {});
    }
    if (payload.targetBatch) metaObj.TargetBatch = String(payload.targetBatch).trim();
    if (payload.cbtEvalRuleKey) metaObj.CbtEvalRuleKey = String(payload.cbtEvalRuleKey).trim();
    if (payload.questionsCount !== undefined) metaObj.QuestionsCount = payload.questionsCount;
    if (payload.publishAt !== undefined || payload.PublishAt !== undefined) metaObj.PublishAt = String(payload.publishAt || payload.PublishAt || '').trim();
    if (payload.expireAt !== undefined || payload.ExpireAt !== undefined) metaObj.ExpireAt = String(payload.expireAt || payload.ExpireAt || '').trim();
    if (payload.autoDeleteAt !== undefined || payload.AutoDeleteAt !== undefined) metaObj.AutoDeleteAt = String(payload.autoDeleteAt || payload.AutoDeleteAt || '').trim();
    if (payload.autoDeleteDays !== undefined || payload.AutoDeleteDays !== undefined) metaObj.AutoDeleteDays = String(payload.autoDeleteDays || payload.AutoDeleteDays || '').trim();
    if (payload.mediaStartTime !== undefined || payload.MediaStartTime !== undefined) metaObj.MediaStartTime = String(payload.mediaStartTime !== undefined ? payload.mediaStartTime : payload.MediaStartTime).trim();
    if (payload.mediaEndTime !== undefined || payload.MediaEndTime !== undefined) metaObj.MediaEndTime = String(payload.mediaEndTime !== undefined ? payload.mediaEndTime : payload.MediaEndTime).trim();
    if (Array.isArray(payload.mergedAudioTracks)) {
      metaObj.MergedAudioTracks = payload.mergedAudioTracks.filter(function(t) { return t && t.url; }).map(function(t, idx) {
        return {
          title: String(t.title || ('Part ' + (idx + 1))).trim(),
          url: formatDriveUrl(String(t.url || '').trim()),
          startTime: String(t.startTime || '').trim(),
          endTime: String(t.endTime || '').trim()
        };
      });
    }
    var mergedTracksReadable = Array.isArray(metaObj.MergedAudioTracks) && metaObj.MergedAudioTracks.length > 0
      ? metaObj.MergedAudioTracks.map(function(t, idx) {
          return (idx + 1) + '. ' + (t.title || ('Part ' + (idx + 1))) + (t.startTime || t.endTime ? (' [' + (t.startTime || '0') + 's-' + (t.endTime || 'end') + 's]') : '') + ' (' + t.url + ')';
        }).join(' | ')
      : '-';
    var notesSummary = [];
    if (metaObj.HardWords) notesSummary.push('HardWords: ' + String(metaObj.HardWords).slice(0, 300));
    var additionalNotesStr = notesSummary.length ? notesSummary.join(' | ') : '-';

    // Auto-offload any base64 images to Google Drive so zero base64 ever touches Google Sheets
    var rawContentVal = String(payload.contentOrUrl || '-');
    var rawThumbVal = String(payload.thumbnailUrl || '-');
    var rawLogoVal = String(payload.logoUrl || '-');
    if (rawContentVal.indexOf('data:image/') === 0) {
      rawContentVal = offloadBase64ImageToDrive_(rawContentVal, 'Material_Images', 'MatContent') || '-';
    }
    if (rawThumbVal.indexOf('data:image/') === 0) {
      rawThumbVal = offloadBase64ImageToDrive_(rawThumbVal, 'Material_Thumbnails', 'MatThumb') || '-';
    }
    if (rawLogoVal.indexOf('data:image/') === 0) {
      rawLogoVal = offloadBase64ImageToDrive_(rawLogoVal, 'Material_Logos', 'MatLogo') || '-';
    }

    // Store CBT JSON array in dedicated clean tabular CBT_QUESTIONS sheet (ZERO JSON in MATERIALS sheet!)
    var storedContentOrUrl = formatDriveUrl(rawContentVal);
    if (normalizedType === 'cbttest') {
      var parsedCbtQs = parseIncomingCbtQuestionsArray_(rawContentVal);
      if (parsedCbtQs && parsedCbtQs.length > 0) {
        var savedCount = saveCbtQuestionsTabular_(id, parsedCbtQs);
        storedContentOrUrl = 'CBT_SHEET:' + id;
        metaObj.QuestionsCount = savedCount;
      }
    }
    // Google Sheets 50,000-char per-cell overflow guard: offload oversized payloads to Drive or trim safely
    if (storedContentOrUrl.length > 45000) {
      try {
        var bigBlob = Utilities.newBlob(storedContentOrUrl, 'application/json', id + '_payload.json');
        var bigFolderIter = DriveApp.getFoldersByName('RP_Skill_Large_Payloads');
        var bigFolder = bigFolderIter.hasNext() ? bigFolderIter.next() : DriveApp.createFolder('RP_Skill_Large_Payloads');
        var bigFile = bigFolder.createFile(bigBlob);
        try { bigFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_shErr) {}
        storedContentOrUrl = 'https://drive.google.com/uc?export=download&id=' + bigFile.getId();
      } catch (_offloadErr) {
        storedContentOrUrl = storedContentOrUrl.slice(0, 45000);
      }
    }
    if (rawThumbVal.length > 45000) {
      rawThumbVal = rawThumbVal.slice(0, 45000);
    }

    appendMappedSheetRow(sheet, 'MATERIALS', {
      'ID': id,
      'Type': defaultDash(String(payload.materialType || '').trim()),
      'Subtab': sanitizeInput(payload.subtab ? String(payload.subtab).trim() : '-'),
      'Category': sanitizeInput(payload.category || '-'),
      'Title': sanitizeInput(payload.title || '-'),
      'ContentOrUrl': safeSheetCellValue(sanitizeInput(storedContentOrUrl), 48500),
      'ThumbnailUrl': safeSheetCellValue(sanitizeInput(formatDriveUrl(rawThumbVal)), 48500),
      'LogoUrl': safeSheetCellValue(sanitizeInput(formatDriveUrl(rawLogoVal)), 48500),
      'AccessLevel': defaultDash(payload.accessLevel || 'user'),
      'UploadedDate': new Date().toISOString(),
      'Medium': defaultDash(payload.medium || 'English'),
      'Difficulty': defaultDash(payload.difficulty || 'Medium'),
      'ExamDate': defaultDash(payload.examDate || getScriptLocalDate()),
      'TimeLimit': defaultDash(payload.timeLimit || 5),
      'TargetBatch': defaultDash(metaObj.TargetBatch || 'ALL_BATCHES'),
      'Description': sanitizeInput(metaObj.Description || payload.description || '-'),
      'CbtEvalRule': defaultDash(metaObj.CbtEvalRuleKey || '-'),
      'QuestionsCount': metaObj.QuestionsCount !== undefined ? metaObj.QuestionsCount : '-',
      'AudioStartTime': formatAudioMmSsForSheetWrite(metaObj.MediaStartTime || '-'),
      'AudioEndTime': formatAudioMmSsForSheetWrite(metaObj.MediaEndTime || '-'),
      'MergedTracks': safeSheetCellValue(mergedTracksReadable, 10000),
      'PublishAt': defaultDash(metaObj.PublishAt || '-'),
      'ExpireAt': defaultDash(metaObj.ExpireAt || '-'),
      'AutoDeleteDays': defaultDash(metaObj.AutoDeleteDays || '-'),
      'AutoDeleteAt': defaultDash(metaObj.AutoDeleteAt || '-'),
      'AdditionalNotes': safeSheetCellValue(additionalNotesStr, 10000),
      'AttachedPdfUrl': safeSheetCellValue(sanitizeInput(formatDriveUrl(String(payload.attachedPdfUrl || payload.AttachedPdfUrl || metaObj.AttachedPdfUrl || '-').trim() || '-')), 10000),
      'PdfDownloadable': (function() {
        var rawDl = payload.pdfDownloadable !== undefined ? payload.pdfDownloadable : (payload.PdfDownloadable !== undefined ? payload.PdfDownloadable : metaObj.PdfDownloadable);
        var dlLow = String(rawDl === true ? 'yes' : (rawDl || 'no')).trim().toLowerCase();
        return (dlLow === 'yes' || dlLow === 'true' || dlLow === '1') ? 'Yes' : 'No';
      })()
    });
    if (Array.isArray(metaObj.MergedAudioTracks) && metaObj.MergedAudioTracks.length > 0) {
      saveMaterialAudioTracksTabular_(id, metaObj.MergedAudioTracks);
    }
  }

  invalidateSheetCache(sheetName);
  handleLogActivity({
    userId: payload.actorId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'MATERIAL_UPLOAD',
    details: 'Uploaded [' + (payload.materialType || sheetName) + '] "' + (payload.title || '-') + '" (Access: ' + (payload.accessLevel || 'public') + ')'
  });

  if (payload.skipTelegramPing !== true) {
    var targetBatchForTg = String(payload.targetBatch || 'ALL_BATCHES').trim() || 'ALL_BATCHES';
    if (normalizedType === 'announcement') {
      dispatchServerTelegramNotificationSafe('📢 New Official Announcement: ' + (payload.title || 'Notice'), payload.contentOrUrl || payload.content || '', 'ANNOUNCEMENT', targetBatchForTg);
    } else if (normalizedType === 'homework') {
      var hwSettings = getSheetData('SETTINGS');
      var hwTg = parseTelegramConfigSettings(hwSettings);
      if (hwTg.autoPingHomework !== false) {
        dispatchServerTelegramNotificationSafe('📝 New Daily Homework (' + defaultDash(payload.targetDate) + '): ' + (payload.title || 'Homework'), payload.details || payload.contentOrUrl || '', 'HOMEWORK • ' + targetBatchForTg, targetBatchForTg);
      }
    } else if (normalizedType === 'audio' || normalizedType === 'typingtest' || normalizedType === 'cbttest' || normalizedType === 'pitman' || normalizedType === 'pdf' || normalizedType === 'video' || normalizedType === 'learningtyping' || normalizedType === 'word') {
      var matTypeLabel = normalizedType === 'audio' ? 'AUDIO DICTATION'
        : (normalizedType === 'cbttest' ? 'CBT EXAM'
        : (normalizedType === 'typingtest' ? 'TYPING TEST'
        : (normalizedType === 'pitman' ? 'PITMAN SHORTHAND'
        : (normalizedType === 'pdf' ? 'PDF / E-BOOK'
        : (normalizedType === 'video' ? 'VIDEO LECTURE'
        : (normalizedType === 'learningtyping' ? 'LEARNING PASSAGE' : 'OUTLINES / VOCAB'))))));
      dispatchServerTelegramNotificationSafe('📚 New ' + matTypeLabel + ' Uploaded: ' + (payload.title || 'Material'), (payload.category ? ('Category: ' + payload.category + ' | ') : '') + 'Subtab: ' + (payload.subtab || '-'), targetBatchForTg, targetBatchForTg);
    }
  }

  return { success: true, id: id, materialId: id, message: 'Material uploaded successfully.' };
}

function handleUpdateMaterial(payload) {
  var id = String(payload.id || payload.materialId || '').trim();
  if (!id) {
    return { success: false, message: 'Material ID is required for update.' };
  }
  if (payload.materialType || payload.targetBatch !== undefined) {
    var updScopeCheck = checkServerAdminUploadScope(payload, payload.materialType || '', payload.targetBatch);
    if (!updScopeCheck.allowed) {
      return { success: false, message: updScopeCheck.reason };
    }
  }
  var sheetNames = ['MATERIALS', 'HOMEWORK', 'ANNOUNCEMENTS'];

  for (var s = 0; s < sheetNames.length; s++) {
    var sheet = DbConnectionManager.getSheet(sheetNames[s]);
    if (!sheet) continue;
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0] || '').trim() === id) {
        var rowIndex = i + 1;
        var finalContentOut = '';
        var finalThumbOut = '';
        var finalLogoOut = '';

        if (sheetNames[s] === 'HOMEWORK') {
          ensureSheetHeadersCached(sheet, 'HOMEWORK');
          var hwUpdates = {};
          if (payload.targetDate !== undefined) hwUpdates['TargetDate'] = defaultDash(payload.targetDate);
          if (payload.title !== undefined) hwUpdates['Title'] = sanitizeInput(payload.title);
          if (payload.details !== undefined || payload.contentOrUrl !== undefined) {
            finalContentOut = sanitizeInput(payload.details !== undefined ? payload.details : payload.contentOrUrl);
            hwUpdates['Details'] = finalContentOut;
          }
          if (payload.targetBatch !== undefined) hwUpdates['TargetBatch'] = defaultDash(payload.targetBatch);
          setRowNamedColumns(sheet, 'HOMEWORK', rowIndex, hwUpdates);
        } else if (sheetNames[s] === 'ANNOUNCEMENTS') {
          ensureSheetHeadersCached(sheet, 'ANNOUNCEMENTS');
          var annUpdates = {};
          if (payload.title !== undefined) annUpdates['Title'] = sanitizeInput(payload.title);
          if (payload.contentOrUrl !== undefined || payload.content !== undefined) {
            finalContentOut = sanitizeInput(payload.contentOrUrl !== undefined ? payload.contentOrUrl : payload.content);
            annUpdates['Content'] = finalContentOut;
          }
          setRowNamedColumns(sheet, 'ANNOUNCEMENTS', rowIndex, annUpdates);
        } else {
          var matHeaders = ensureSheetHeadersCached(sheet, 'MATERIALS');
          var matHeadersLower = matHeaders.map(function(h) { return String(h || '').trim().toLowerCase(); });
          var colPos = function(name, fallback) {
            var idx = matHeadersLower.indexOf(String(name || '').trim().toLowerCase());
            return idx !== -1 ? idx + 1 : fallback;
          };
          var readRowCol = function(name) {
            var idx = matHeadersLower.indexOf(String(name || '').trim().toLowerCase());
            if (idx === -1 || idx >= data[i].length) return '';
            var val = String(data[i][idx] || '').trim();
            return val === '-' ? '' : val;
          };

          var matUpdates = {};
          if (payload.materialType) matUpdates['Type'] = String(payload.materialType).trim();
          if (payload.subtab !== undefined) matUpdates['Subtab'] = sanitizeInput(String(payload.subtab).trim());
          if (payload.category !== undefined) matUpdates['Category'] = sanitizeInput(payload.category);
          if (payload.title !== undefined) matUpdates['Title'] = sanitizeInput(payload.title);
          if (payload.contentOrUrl !== undefined) {
            var updContentRaw = String(payload.contentOrUrl || '');
            if (updContentRaw.indexOf('data:image/') === 0) {
              updContentRaw = offloadBase64ImageToDrive_(updContentRaw, 'Material_Images', 'MatContent') || '-';
            }
            var updMatTypeNorm = String(payload.materialType || readRowCol('Type') || '').toLowerCase().replace(/[-_]/g, '').trim();
            if (updMatTypeNorm === 'cbttest') {
              var updParsedCbt = parseIncomingCbtQuestionsArray_(updContentRaw);
              if (updParsedCbt && updParsedCbt.length > 0) {
                var updQCount = saveCbtQuestionsTabular_(id, updParsedCbt);
                updContentRaw = 'CBT_SHEET:' + id;
                matUpdates['QuestionsCount'] = updQCount;
              }
            }
            finalContentOut = safeSheetCellValue(sanitizeInput(formatDriveUrl(updContentRaw)), 48500);
            matUpdates['ContentOrUrl'] = finalContentOut;
          }
          if (payload.thumbnailUrl !== undefined) {
            var updThumbRaw = String(payload.thumbnailUrl || '');
            if (updThumbRaw.indexOf('data:image/') === 0) {
              updThumbRaw = offloadBase64ImageToDrive_(updThumbRaw, 'Material_Thumbnails', 'MatThumb') || '-';
            }
            finalThumbOut = safeSheetCellValue(sanitizeInput(formatDriveUrl(updThumbRaw)), 48500);
            matUpdates['ThumbnailUrl'] = finalThumbOut;
          }
          if (payload.logoUrl !== undefined) {
            var updLogoRaw = String(payload.logoUrl || '');
            if (updLogoRaw.indexOf('data:image/') === 0) {
              updLogoRaw = offloadBase64ImageToDrive_(updLogoRaw, 'Material_Logos', 'MatLogo') || '-';
            }
            finalLogoOut = safeSheetCellValue(sanitizeInput(formatDriveUrl(updLogoRaw)), 48500);
            matUpdates['LogoUrl'] = finalLogoOut;
          }
          if (payload.accessLevel !== undefined) matUpdates['AccessLevel'] = defaultDash(payload.accessLevel);
          if (payload.medium !== undefined) matUpdates['Medium'] = defaultDash(payload.medium);
          if (payload.difficulty !== undefined) matUpdates['Difficulty'] = defaultDash(payload.difficulty);
          if (payload.examDate !== undefined) matUpdates['ExamDate'] = defaultDash(payload.examDate);
          if (payload.timeLimit !== undefined) matUpdates['TimeLimit'] = defaultDash(payload.timeLimit);

          var metaColIdx = matHeadersLower.indexOf('extrametajson');
          var existingMeta = (metaColIdx !== -1 && metaColIdx < data[i].length)
            ? parseReadableSheetData(data[i][metaColIdx], {})
            : {};
          // Preserve existing tabular columns so partial updates never wipe existing metadata!
          if (!existingMeta.TargetBatch && readRowCol('TargetBatch')) existingMeta.TargetBatch = readRowCol('TargetBatch');
          if (!existingMeta.Description && readRowCol('Description')) existingMeta.Description = readRowCol('Description');
          if (!existingMeta.CbtEvalRuleKey && readRowCol('CbtEvalRule')) existingMeta.CbtEvalRuleKey = readRowCol('CbtEvalRule');
          if (existingMeta.QuestionsCount === undefined && readRowCol('QuestionsCount')) existingMeta.QuestionsCount = readRowCol('QuestionsCount');
          if (!existingMeta.MediaStartTime && readRowCol('AudioStartTime')) existingMeta.MediaStartTime = readRowCol('AudioStartTime');
          if (!existingMeta.MediaEndTime && readRowCol('AudioEndTime')) existingMeta.MediaEndTime = readRowCol('AudioEndTime');
          if (!existingMeta.PublishAt && readRowCol('PublishAt')) existingMeta.PublishAt = readRowCol('PublishAt');
          if (!existingMeta.ExpireAt && readRowCol('ExpireAt')) existingMeta.ExpireAt = readRowCol('ExpireAt');
          if (!existingMeta.AutoDeleteDays && readRowCol('AutoDeleteDays')) existingMeta.AutoDeleteDays = readRowCol('AutoDeleteDays');
          if (!existingMeta.AutoDeleteAt && readRowCol('AutoDeleteAt')) existingMeta.AutoDeleteAt = readRowCol('AutoDeleteAt');

          if (payload.extraMetaJson && payload.extraMetaJson !== '-') {
            var incomingMeta = parseReadableSheetData(payload.extraMetaJson, {});
            for (var mk in incomingMeta) {
              if (incomingMeta.hasOwnProperty(mk)) existingMeta[mk] = incomingMeta[mk];
            }
          }
          if (payload.description !== undefined) existingMeta.Description = sanitizeInput(String(payload.description || '').trim());
          if (payload.targetBatch !== undefined) existingMeta.TargetBatch = String(payload.targetBatch).trim();
          if (payload.cbtEvalRuleKey !== undefined) existingMeta.CbtEvalRuleKey = String(payload.cbtEvalRuleKey).trim();
          if (payload.publishAt !== undefined || payload.PublishAt !== undefined) existingMeta.PublishAt = String(payload.publishAt !== undefined ? payload.publishAt : payload.PublishAt).trim();
          if (payload.expireAt !== undefined || payload.ExpireAt !== undefined) existingMeta.ExpireAt = String(payload.expireAt !== undefined ? payload.expireAt : payload.ExpireAt).trim();
          if (payload.autoDeleteAt !== undefined || payload.AutoDeleteAt !== undefined) existingMeta.AutoDeleteAt = String(payload.autoDeleteAt !== undefined ? payload.autoDeleteAt : payload.AutoDeleteAt).trim();
          if (payload.autoDeleteDays !== undefined || payload.AutoDeleteDays !== undefined) existingMeta.AutoDeleteDays = String(payload.autoDeleteDays !== undefined ? payload.autoDeleteDays : payload.AutoDeleteDays).trim();
          if (payload.mediaStartTime !== undefined || payload.MediaStartTime !== undefined) existingMeta.MediaStartTime = String(payload.mediaStartTime !== undefined ? payload.mediaStartTime : payload.MediaStartTime).trim();
          if (payload.mediaEndTime !== undefined || payload.MediaEndTime !== undefined) existingMeta.MediaEndTime = String(payload.mediaEndTime !== undefined ? payload.mediaEndTime : payload.MediaEndTime).trim();
          if (Array.isArray(payload.mergedAudioTracks)) {
            existingMeta.MergedAudioTracks = payload.mergedAudioTracks.filter(function(t) { return t && t.url; }).map(function(t, idx) {
              return {
                title: String(t.title || ('Part ' + (idx + 1))).trim(),
                url: formatDriveUrl(String(t.url || '').trim()),
                startTime: String(t.startTime || '').trim(),
                endTime: String(t.endTime || '').trim()
              };
            });
            saveMaterialAudioTracksTabular_(id, existingMeta.MergedAudioTracks);
            var updMergedReadable = existingMeta.MergedAudioTracks.length > 0
              ? existingMeta.MergedAudioTracks.map(function(t, idx) {
                  return (idx + 1) + '. ' + (t.title || ('Part ' + (idx + 1))) + (t.startTime || t.endTime ? (' [' + (t.startTime || '0') + 's-' + (t.endTime || 'end') + 's]') : '') + ' (' + t.url + ')';
                }).join(' | ')
              : '-';
            matUpdates['MergedTracks'] = safeSheetCellValue(updMergedReadable, 10000);
          }

          matUpdates['TargetBatch'] = defaultDash(existingMeta.TargetBatch || 'ALL_BATCHES');
          matUpdates['Description'] = sanitizeInput(existingMeta.Description || payload.description || '-');
          matUpdates['CbtEvalRule'] = defaultDash(existingMeta.CbtEvalRuleKey || '-');
          if (matUpdates['QuestionsCount'] === undefined && existingMeta.QuestionsCount !== undefined && existingMeta.QuestionsCount !== '') {
            matUpdates['QuestionsCount'] = existingMeta.QuestionsCount;
          }
          matUpdates['AudioStartTime'] = formatAudioMmSsForSheetWrite(existingMeta.MediaStartTime || '-');
          matUpdates['AudioEndTime'] = formatAudioMmSsForSheetWrite(existingMeta.MediaEndTime || '-');
          matUpdates['PublishAt'] = defaultDash(existingMeta.PublishAt || '-');
          matUpdates['ExpireAt'] = defaultDash(existingMeta.ExpireAt || '-');
          matUpdates['AutoDeleteDays'] = defaultDash(existingMeta.AutoDeleteDays || '-');
          matUpdates['AutoDeleteAt'] = defaultDash(existingMeta.AutoDeleteAt || '-');
          if (existingMeta.HardWords) {
            matUpdates['AdditionalNotes'] = safeSheetCellValue('HardWords: ' + String(existingMeta.HardWords).slice(0, 300), 10000);
          }
          var finalAttachedPdfOut = '';
          if (payload.attachedPdfUrl !== undefined || payload.AttachedPdfUrl !== undefined) {
            var rawPdfVal = String(payload.attachedPdfUrl !== undefined ? payload.attachedPdfUrl : payload.AttachedPdfUrl || '').trim();
            finalAttachedPdfOut = rawPdfVal && rawPdfVal !== '-' ? safeSheetCellValue(sanitizeInput(formatDriveUrl(rawPdfVal)), 10000) : '-';
            matUpdates['AttachedPdfUrl'] = finalAttachedPdfOut;
          }
          var finalPdfDownloadableOut = '';
          if (payload.pdfDownloadable !== undefined || payload.PdfDownloadable !== undefined) {
            var rawPdfDlVal = payload.pdfDownloadable !== undefined ? payload.pdfDownloadable : payload.PdfDownloadable;
            var dlNorm = String(rawPdfDlVal === true ? 'yes' : (rawPdfDlVal || 'no')).trim().toLowerCase();
            finalPdfDownloadableOut = (dlNorm === 'yes' || dlNorm === 'true' || dlNorm === '1') ? 'Yes' : 'No';
            matUpdates['PdfDownloadable'] = finalPdfDownloadableOut;
          }

          setRowNamedColumns(sheet, 'MATERIALS', rowIndex, matUpdates);
        }

        DbConnectionManager.markDirty(sheetNames[s]);
        try { SpreadsheetApp.flush(); } catch (flushErr) {}
        invalidateSheetCache(sheetNames[s]);
        handleLogActivity({
          userId: payload.actorId || 'ADMIN',
          userName: payload.actorName || 'Admin/Superadmin',
          activityType: 'MATERIAL_UPDATE',
          details: 'Updated item ID ' + id + ' ("' + (payload.title || '-') + '", Access: ' + (payload.accessLevel || '-') + ')'
        });
        return {
          success: true,
          id: id,
          materialId: id,
          contentOrUrl: finalContentOut || payload.contentOrUrl,
          thumbnailUrl: finalThumbOut || payload.thumbnailUrl,
          logoUrl: finalLogoOut || payload.logoUrl,
          attachedPdfUrl: finalAttachedPdfOut || payload.attachedPdfUrl || '',
          pdfDownloadable: finalPdfDownloadableOut || (String(readRowCol('PdfDownloadable') || '').toLowerCase() === 'yes' ? 'Yes' : 'No'),
          message: 'Material updated successfully.'
        };
      }
    }
  }
  return { success: false, message: 'Item not found for update.' };
}

function cleanupMaterialChildRows_(idSet) {
  if (!idSet || typeof idSet !== 'object') return;
  var hasAny = false;
  for (var k in idSet) { if (idSet.hasOwnProperty(k)) { hasAny = true; break; } }
  if (!hasAny) return;
  var childSheets = ['CBT_QUESTIONS', 'MATERIAL_AUDIO_TRACKS'];
  for (var c = 0; c < childSheets.length; c++) {
    var shName = childSheets[c];
    try {
      var sh = DbConnectionManager.getSheet(shName);
      if (!sh || sh.getLastRow() <= 1) continue;
      var data = sh.getDataRange().getValues();
      var hdrs = data[0] || [];
      var midCol = -1;
      for (var h = 0; h < hdrs.length; h++) {
        if (String(hdrs[h] || '').trim().toLowerCase() === 'materialid') { midCol = h; break; }
      }
      if (midCol === -1) midCol = (shName === 'MATERIAL_AUDIO_TRACKS' ? 1 : 0);
      var kept = [hdrs];
      var removed = 0;
      for (var r = 1; r < data.length; r++) {
        var rowMid = String(data[r][midCol] || '').trim();
        if (idSet[rowMid]) removed++;
        else kept.push(data[r]);
      }
      if (removed > 0) {
        writeTabularMatrixSafely_(sh, shName, kept);
      }
    } catch (_childCleanErr) {}
  }
}

function handleDeleteMaterial(payload) {
  var id = payload.id;
  var sheetNames = ['MATERIALS', 'HOMEWORK', 'ANNOUNCEMENTS'];

  for (var s = 0; s < sheetNames.length; s++) {
    var sheet = DbConnectionManager.getSheet(sheetNames[s]);
    if (!sheet) continue;
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(id)) {
        var deletedTitle = String(data[i][4] || data[i][2] || id);
        sheet.deleteRow(i + 1);
        invalidateSheetCache(sheetNames[s]);
        if (sheetNames[s] === 'MATERIALS') {
          var singleSet = {};
          singleSet[String(id || '').trim()] = true;
          cleanupMaterialChildRows_(singleSet);
        }
        handleLogActivity({
          userId: payload.actorId || 'ADMIN',
          userName: payload.actorName || 'Admin/Superadmin',
          activityType: 'MATERIAL_DELETE',
          details: 'Deleted material ID ' + id + ' ("' + deletedTitle + '")'
        });
        return { success: true, message: 'Item deleted successfully.' };
      }
    }
  }
  return { success: false, message: 'Item not found.' };
}

function handleBulkDeleteMaterials(payload) {
  var ids = (payload && Array.isArray(payload.ids)) ? payload.ids : [];
  if (!ids.length) {
    return { success: false, message: 'No material IDs provided for bulk deletion.' };
  }
  var idSet = {};
  for (var idx = 0; idx < ids.length; idx++) {
    var cleanId = String(ids[idx] || '').trim();
    if (cleanId) idSet[cleanId] = true;
  }

  var sheetNames = ['MATERIALS', 'HOMEWORK', 'ANNOUNCEMENTS'];
  var deletedCount = 0;
  var deletedIds = [];
  var deletedMaterialSet = {};

  for (var s = 0; s < sheetNames.length; s++) {
    var sheet = DbConnectionManager.getSheet(sheetNames[s]);
    if (!sheet) continue;
    var data = sheet.getDataRange().getValues();
    var sheetDeleted = 0;
    for (var i = data.length - 1; i >= 1; i--) {
      var rowId = String(data[i][0] || '').trim();
      if (idSet[rowId]) {
        sheet.deleteRow(i + 1);
        deletedCount++;
        sheetDeleted++;
        deletedIds.push(rowId);
        if (sheetNames[s] === 'MATERIALS') deletedMaterialSet[rowId] = true;
      }
    }
    if (sheetDeleted > 0) {
      invalidateSheetCache(sheetNames[s]);
    }
  }

  cleanupMaterialChildRows_(deletedMaterialSet);

  if (deletedCount > 0) {
    handleLogActivity({
      userId: payload.actorId || payload._verifiedUserId || 'ADMIN',
      userName: payload.actorName || 'Admin/Superadmin',
      activityType: 'MATERIAL_BULK_DELETE',
      details: 'Bulk deleted ' + deletedCount + ' content item(s): ' + deletedIds.slice(0, 15).join(', ')
    });
  }

  return {
    success: deletedCount > 0,
    deletedCount: deletedCount,
    deletedIds: deletedIds,
    message: deletedCount > 0
      ? ('Successfully deleted ' + deletedCount + ' selected content item(s).')
      : 'None of the selected items were found.'
  };
}

function saveMaterialAudioTracksTabular_(materialId, tracksArr) {
  var mId = String(materialId || '').trim();
  if (!mId) return;
  var sheet = getOrCreateSheet('MATERIAL_AUDIO_TRACKS');
  var headers = ensureSheetHeadersCached(sheet, 'MATERIAL_AUDIO_TRACKS');
  var existing = sheet.getDataRange().getValues();
  var kept = [headers];
  for (var i = 1; i < existing.length; i++) {
    if (String(existing[i][1] || '').trim() !== mId) {
      var pad = existing[i].slice(0, headers.length);
      while (pad.length < headers.length) pad.push('-');
      kept.push(pad);
    }
  }
  var list = Array.isArray(tracksArr) ? tracksArr : [];
  for (var t = 0; t < list.length; t++) {
    var tr = list[t];
    if (!tr || !tr.url) continue;
    kept.push([
      'TRK-' + mId + '-' + (t + 1),
      mId,
      t + 1,
      sanitizeInput(String(tr.title || ('Part ' + (t + 1))).trim()),
      formatDriveUrl(String(tr.url || '').trim()),
      String(tr.startTime || '-').trim() || '-',
      String(tr.endTime || '-').trim() || '-'
    ]);
  }
  writeTabularMatrixSafely_(sheet, 'MATERIAL_AUDIO_TRACKS', kept);
}

function parseContentAutoDeletePolicy(settings) {
  var def = { enabled: false, defaultDays: 0, deleteExpiredAutomatically: false, targetTypes: ['all'], scheduleTime: '01:00', updatedAt: '' };
  if (!Array.isArray(settings)) return def;
  var kv = {};
  var legacyRaw = '';
  for (var i = 0; i < settings.length; i++) {
    var k = String(settings[i].Key || '').toUpperCase().trim();
    var v = settings[i].Value;
    if (k === 'AUTODELETE_ENABLED' || k === 'AUTODELETE_DEFAULT_DAYS' || k === 'AUTODELETE_EXPIRED' || k === 'AUTODELETE_TARGET_TYPES' || k === 'AUTODELETE_SCHEDULE_TIME' || k === 'AUTODELETE_UPDATED_AT') {
      kv[k] = v;
    } else if (k === 'CONTENT_AUTO_DELETE_POLICY') {
      legacyRaw = v;
    }
  }
  if (kv.AUTODELETE_ENABLED !== undefined || kv.AUTODELETE_DEFAULT_DAYS !== undefined || kv.AUTODELETE_EXPIRED !== undefined || kv.AUTODELETE_SCHEDULE_TIME !== undefined) {
    var toBool = function(val) {
      var s = String(val || '').toLowerCase().trim();
      return val === true || s === 'yes' || s === 'true' || s === '1';
    };
    var rawTypesStr = String(kv.AUTODELETE_TARGET_TYPES || 'all').trim();
    var typesList = (rawTypesStr && rawTypesStr !== '-') ? rawTypesStr.split(',').map(function(x) { return x.trim(); }).filter(Boolean) : ['all'];
    var schedTimeStr = extractHhMmFromSheetValue_(kv.AUTODELETE_SCHEDULE_TIME) || '01:00';
    return {
      enabled: toBool(kv.AUTODELETE_ENABLED),
      defaultDays: Math.max(0, parseInt(kv.AUTODELETE_DEFAULT_DAYS || 0, 10) || 0),
      deleteExpiredAutomatically: toBool(kv.AUTODELETE_EXPIRED),
      targetTypes: typesList.length ? typesList : ['all'],
      scheduleTime: schedTimeStr,
      updatedAt: (kv.AUTODELETE_UPDATED_AT && kv.AUTODELETE_UPDATED_AT !== '-') ? String(kv.AUTODELETE_UPDATED_AT) : ''
    };
  }
  if (legacyRaw && legacyRaw !== '-') {
    var parsed = parseReadableSheetData(legacyRaw, {});
    var types = Array.isArray(parsed.targetTypes) && parsed.targetTypes.length > 0
      ? parsed.targetTypes
      : (typeof parsed.targetTypes === 'string' && parsed.targetTypes.trim() ? parsed.targetTypes.split(',').map(function(s) { return s.trim(); }).filter(Boolean) : ['all']);
    var legacyTime = /^\d{2}:\d{2}$/.test(String(parsed.scheduleTime || '').trim()) ? String(parsed.scheduleTime).trim() : '01:00';
    return {
      enabled: parsed.enabled === true || String(parsed.enabled).toLowerCase() === 'true' || String(parsed.enabled) === '1',
      defaultDays: Math.max(0, parseInt(parsed.defaultDays || 0, 10) || 0),
      deleteExpiredAutomatically: parsed.deleteExpiredAutomatically === true || String(parsed.deleteExpiredAutomatically).toLowerCase() === 'true' || String(parsed.deleteExpiredAutomatically) === '1',
      targetTypes: types,
      scheduleTime: legacyTime,
      updatedAt: String(parsed.updatedAt || '')
    };
  }
  return def;
}

function handleSaveContentAutoDeletePolicy(payload) {
  var rawTypes = Array.isArray(payload.targetTypes)
    ? payload.targetTypes
    : (typeof payload.targetTypes === 'string' && payload.targetTypes.trim() ? [payload.targetTypes.trim()] : ['all']);
  var rawTime = String(payload.scheduleTime || payload.autoDeleteTime || '01:00').trim();
  if (!/^\d{2}:\d{2}$/.test(rawTime)) rawTime = '01:00';
  var policy = {
    enabled: payload.enabled === true || String(payload.enabled).toLowerCase() === 'true' || String(payload.enabled) === '1',
    defaultDays: Math.max(0, parseInt(payload.defaultDays || 0, 10) || 0),
    deleteExpiredAutomatically: payload.deleteExpiredAutomatically === true || String(payload.deleteExpiredAutomatically).toLowerCase() === 'true' || String(payload.deleteExpiredAutomatically) === '1',
    targetTypes: rawTypes.length > 0 ? rawTypes : ['all'],
    scheduleTime: rawTime,
    updatedAt: new Date().toISOString()
  };
  upsertSettingsScalarMap({
    'AUTODELETE_ENABLED': policy.enabled ? 'Yes' : 'No',
    'AUTODELETE_DEFAULT_DAYS': policy.defaultDays,
    'AUTODELETE_EXPIRED': policy.deleteExpiredAutomatically ? 'Yes' : 'No',
    'AUTODELETE_TARGET_TYPES': policy.targetTypes.join(', '),
    'AUTODELETE_SCHEDULE_TIME': policy.scheduleTime,
    'AUTODELETE_UPDATED_AT': policy.updatedAt
  });
  removeSettingsKey('CONTENT_AUTO_DELETE_POLICY');
  try { SpreadsheetApp.flush(); } catch (flushErr) {}
  handleLogActivity({
    userId: payload.actorId || payload._verifiedUserId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'CONTENT_AUTODELETE_POLICY',
    details: 'Saved Content Auto-Delete Policy (Enabled: ' + policy.enabled + ', Max Age: ' + policy.defaultDays + 'd, Target: ' + policy.targetTypes.join(',') + ', Purge Expired: ' + policy.deleteExpiredAutomatically + ', Time: ' + policy.scheduleTime + ')'
  });
  return { success: true, policy: policy, message: 'Content Auto-Delete policy saved to Google Sheet (Daily Time: ' + policy.scheduleTime + ').' };
}

function handlePurgeExpiredMaterials(payload) {
  payload = payload || {};
  var nowMs = Date.now();
  var settings = getSheetData('SETTINGS');
  var policy = parseContentAutoDeletePolicy(settings);
  var includeExpired = payload.includeExpired !== undefined ? Boolean(payload.includeExpired) : Boolean(policy.deleteExpiredAutomatically);
  var maxAgeDays = payload.maxAgeDays !== undefined ? (parseInt(payload.maxAgeDays, 10) || 0) : (policy.enabled ? (policy.defaultDays || 0) : 0);
  var targetTypes = Array.isArray(payload.targetTypes) && payload.targetTypes.length > 0
    ? payload.targetTypes.map(function(t) { return String(t).toLowerCase().trim(); })
    : (Array.isArray(policy.targetTypes) ? policy.targetTypes.map(function(t) { return String(t).toLowerCase().trim(); }) : []);
  var maxAgeMs = maxAgeDays > 0 ? (maxAgeDays * 24 * 60 * 60 * 1000) : 0;

  var deletedCount = 0;
  var deletedIds = [];

  var matSheet = DbConnectionManager.getSheet('MATERIALS');
  if (matSheet) {
    var mData = matSheet.getDataRange().getValues();
    var mHdr = mData.length > 0 ? mData[0].map(function(h) { return String(h || '').trim(); }) : [];
    var idxId = mHdr.indexOf('ID') !== -1 ? mHdr.indexOf('ID') : 0;
    var idxType = mHdr.indexOf('Type') !== -1 ? mHdr.indexOf('Type') : 1;
    var idxCreated = mHdr.indexOf('UploadedDate') !== -1 ? mHdr.indexOf('UploadedDate') : (mHdr.indexOf('CreatedAt') !== -1 ? mHdr.indexOf('CreatedAt') : 9);
    var idxMeta = mHdr.indexOf('ExtraMetaJson') !== -1 ? mHdr.indexOf('ExtraMetaJson') : mHdr.indexOf('ExtraMetaJSON');
    var idxExpireCol = mHdr.indexOf('ExpireAt');
    var idxAutoDelDaysCol = mHdr.indexOf('AutoDeleteDays');
    var idxAutoDelAtCol = mHdr.indexOf('AutoDeleteAt');
    var matDeleted = 0;
    for (var i = mData.length - 1; i >= 1; i--) {
      var rowId = String(mData[i][idxId] || '').trim();
      var rowType = String(mData[i][idxType] || '').toLowerCase().trim();
      var createdStr = String(mData[i][idxCreated] || '').trim();
      var rawMeta = (idxMeta !== -1 && idxMeta < mData[i].length) ? String(mData[i][idxMeta] || '').trim() : '';
      var meta = (rawMeta && rawMeta !== '-') ? parseReadableSheetData(rawMeta, {}) : {};
      var shouldDelete = false;
      var autoDelColVal = idxAutoDelAtCol !== -1 ? String(mData[i][idxAutoDelAtCol] || '').trim() : '';
      var autoDelStr = (autoDelColVal && autoDelColVal !== '-') ? autoDelColVal : String(meta.AutoDeleteAt || '').trim();
      if (autoDelStr && autoDelStr !== '-') {
        var autoDelMs = new Date(autoDelStr).getTime();
        if (!isNaN(autoDelMs) && nowMs >= autoDelMs) shouldDelete = true;
      }
      if (!shouldDelete && includeExpired) {
        var expColVal = idxExpireCol !== -1 ? String(mData[i][idxExpireCol] || '').trim() : '';
        var expStr = (expColVal && expColVal !== '-') ? expColVal : String(meta.ExpireAt || '').trim();
        if (expStr && expStr !== '-') {
          var expMs = new Date(expStr).getTime();
          if (!isNaN(expMs) && nowMs >= expMs) shouldDelete = true;
        }
      }
      if (!shouldDelete && createdStr && createdStr !== '-') {
        var rowAutoDaysRaw = idxAutoDelDaysCol !== -1 ? String(mData[i][idxAutoDelDaysCol] || '').trim() : '';
        var rowAutoDays = parseInt((rowAutoDaysRaw && rowAutoDaysRaw !== '-') ? rowAutoDaysRaw : (meta.AutoDeleteDays || ''), 10) || 0;
        var createdMs = new Date(createdStr).getTime();
        if (!isNaN(createdMs)) {
          if (rowAutoDays > 0 && (nowMs - createdMs) >= (rowAutoDays * 24 * 60 * 60 * 1000)) {
            shouldDelete = true;
          } else if (maxAgeMs > 0) {
            var typeOk = (targetTypes.length === 0 || targetTypes.indexOf('all') !== -1 || targetTypes.indexOf(rowType) !== -1);
            if (typeOk && (nowMs - createdMs) >= maxAgeMs) shouldDelete = true;
          }
        }
      }
      if (shouldDelete) {
        matSheet.deleteRow(i + 1);
        deletedCount++;
        matDeleted++;
        deletedIds.push(rowId);
      }
    }
    if (matDeleted > 0) invalidateSheetCache('MATERIALS');
  }

  if (maxAgeMs > 0) {
    var extraSheets = [
      { name: 'HOMEWORK', type: 'homework', dateCol: 4 },
      { name: 'ANNOUNCEMENTS', type: 'announcement', dateCol: 3 }
    ];
    for (var es = 0; es < extraSheets.length; es++) {
      var info = extraSheets[es];
      var typeAllowed = (targetTypes.length === 0 || targetTypes.indexOf('all') !== -1 || targetTypes.indexOf(info.type) !== -1);
      if (!typeAllowed) continue;
      var sh = DbConnectionManager.getSheet(info.name);
      if (!sh) continue;
      var rows = sh.getDataRange().getValues();
      var shDel = 0;
      for (var r = rows.length - 1; r >= 1; r--) {
        var cMs = new Date(String(rows[r][info.dateCol] || '')).getTime();
        if (!isNaN(cMs) && (nowMs - cMs) >= maxAgeMs) {
          deletedIds.push(String(rows[r][0] || ''));
          sh.deleteRow(r + 1);
          deletedCount++;
          shDel++;
        }
      }
      if (shDel > 0) invalidateSheetCache(info.name);
    }
  }

  if (deletedCount > 0) {
    handleLogActivity({
      userId: payload.actorId || payload._verifiedUserId || 'SYSTEM',
      userName: payload.actorName || 'Auto-Delete Scheduler',
      activityType: 'MATERIAL_AUTO_DELETE',
      details: 'Auto-deleted ' + deletedCount + ' expired/aged content item(s): ' + deletedIds.slice(0, 15).join(', ')
    });
  }

  return {
    success: true,
    deletedCount: deletedCount,
    deletedIds: deletedIds,
    message: deletedCount > 0
      ? ('Auto-deleted ' + deletedCount + ' expired/scheduled content item(s).')
      : 'No expired or scheduled content items were due for deletion.'
  };
}

function runScheduledAutoDeleteMaterials() {
  return runWithScriptLockAndDb_(25000, function() {
    return handlePurgeExpiredMaterials({ actorId: 'SYSTEM', actorName: 'Daily Auto-Delete Trigger' });
  });
}

function handleSetupAutoDeleteMaterialsTrigger(payload) {
  payload = payload || {};
  try {
    var schedTime = String(payload.scheduleTime || payload.autoDeleteTime || '').trim();
    if (!/^\d{2}:\d{2}$/.test(schedTime)) {
      var savedPolicy = parseContentAutoDeletePolicy(getSheetData('SETTINGS'));
      schedTime = savedPolicy.scheduleTime || '01:00';
    }
    var parts = schedTime.split(':');
    var hr = Math.max(0, Math.min(23, parseInt(parts[0], 10) || 1));
    var mn = Math.max(0, Math.min(59, parseInt(parts[1], 10) || 0));
    upsertSettingsScalarMap({
      'AUTODELETE_SCHEDULE_TIME': schedTime,
      'AUTODELETE_UPDATED_AT': new Date().toISOString()
    });
    var existing = ScriptApp.getProjectTriggers();
    for (var i = 0; i < existing.length; i++) {
      if (existing[i].getHandlerFunction() === 'runScheduledAutoDeleteMaterials') {
        ScriptApp.deleteTrigger(existing[i]);
      }
    }
    ScriptApp.newTrigger('runScheduledAutoDeleteMaterials')
      .timeBased()
      .everyDays(1)
      .atHour(hr)
      .nearMinute(mn)
      .create();
    return { success: true, scheduleTime: schedTime, message: 'Daily Auto-Delete trigger scheduled & saved to Google Sheet (runs every day at ' + schedTime + ').' };
  } catch (e) {
    return { success: false, message: 'Could not configure scheduled task: ' + String(e) };
  }
}

function formatCanonicalActivityActor_(rawName, rawRole) {
  var name = String(rawName || '').trim();
  var role = String(rawRole || '').trim().toUpperCase();
  var leadMatch = name.match(/^\[\s*([A-Za-z0-9_\- ]+)\s*\]\s*/);
  if (leadMatch) {
    if (!role) role = String(leadMatch[1] || '').trim().toUpperCase();
    name = name.slice(leadMatch[0].length).trim();
  }
  var trailMatch = name.match(/\s*\(\s*([A-Za-z0-9_\- ]+)\s*\)\s*$/);
  if (trailMatch) {
    if (!role) role = String(trailMatch[1] || '').trim().toUpperCase();
    name = name.slice(0, name.length - trailMatch[0].length).trim();
  }
  name = name.replace(/^(?:\[\s*[A-Za-z0-9_\- ]+\s*\]\s*)+/, '').replace(/(?:\s*\(\s*[A-Za-z0-9_\- ]+\s*\))+$/, '').trim();
  if (!name) name = 'Anonymous';
  return role ? (name + ' (' + role + ')') : name;
}

function handleLogActivity(payload) {
  var sheet = getOrCreateSheet('ACTIVITY_LOGS', true);
  if (!sheet) return { success: false };
  var verifiedUid = String(payload._verifiedUserId || '').trim();
  var verifiedRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaffOrInternal = !verifiedUid || verifiedRole === 'admin' || verifiedRole === 'superadmin';
  var effectiveUid = isStaffOrInternal ? (payload.userId || verifiedUid || 'GUEST') : verifiedUid;
  var effectiveRole = isStaffOrInternal ? (payload.userRole || verifiedRole || '') : verifiedRole;
  var rawActType = String(payload.activityType || '-').trim();
  if (!isStaffOrInternal && /^(ADMIN_|SUPERADMIN_|SECURITY_|BACKUP_|ARCHIVE_|ROLE_|FEE_VERIFY)/i.test(rawActType)) {
    rawActType = 'USER_EVENT';
  }
  var logId = 'LOG-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
  var actorLabel = formatCanonicalActivityActor_(payload.userName || 'Anonymous', effectiveRole);
  appendMappedSheetRow(sheet, 'ACTIVITY_LOGS', {
    'LogID': logId,
    'UserID': effectiveUid,
    'UserName': sanitizeInput(actorLabel),
    'ActivityType': defaultDash(rawActType),
    'Details': sanitizeInput(payload.details),
    'Timestamp': new Date().toISOString()
  });
  invalidateSheetCache('ACTIVITY_LOGS');
  return { success: true, logId: logId };
}

function handleSubmitFeedback(payload) {
  var actorRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  var effectiveUserId = isStaff ? (payload.userId || payload._verifiedUserId) : (payload._verifiedUserId || payload.userId);
  var sheet = getOrCreateSheet('FEEDBACK');
  var id = 'FBD-' + Date.now();
  appendMappedSheetRow(sheet, 'FEEDBACK', {
    'ID': id,
    'UserID': defaultDash(effectiveUserId),
    'UserName': sanitizeInput(payload.userName),
    'Category': sanitizeInput(payload.category),
    'Message': sanitizeInput(payload.message),
    'SubmittedDate': new Date().toISOString(),
    'AdminResponse': '-'
  });
  invalidateSheetCache('FEEDBACK');
  return { success: true, message: 'Feedback submitted successfully.' };
}

function handleGetFeedbackHistory(payload) {
  var actorRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  var userId = isStaff ? (payload.userId || payload._verifiedUserId) : (payload._verifiedUserId || payload.userId);
  var feedbackList = getSheetData('FEEDBACK');
  var userFeedback = feedbackList.filter(function(f) { return String(f.UserID) === String(userId); }).reverse();
  
  return {
    success: true,
    feedbackList: userFeedback
  };
}

function handleAdminReplyFeedback(payload) {
  var feedbackId = payload.feedbackId;
  var adminResponse = sanitizeInput(payload.adminResponse);
  
  var sheet = getOrCreateSheet('FEEDBACK');
  var data = sheet.getDataRange().getValues();

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(feedbackId)) {
      setRowNamedColumns(sheet, 'FEEDBACK', i + 1, { 'AdminResponse': adminResponse });
      invalidateSheetCache('FEEDBACK');
      return { success: true, message: 'Admin response saved successfully.' };
    }
  }
  return { success: false, message: 'Feedback item not found.' };
}

function handleGetAdminData(payload) {
  payload = payload || {};
  // Automatically sweep expired batch enrollments into Free Tier at most once every 30 minutes (keeps Admin Panel load fast)
  try {
    var sweepCache = CacheService.getScriptCache();
    if (!sweepCache.get('RP_BATCH_EXPIRY_SWEEP_LOCK')) {
      sweepCache.put('RP_BATCH_EXPIRY_SWEEP_LOCK', '1', 1800);
      sweepExpiredBatchValiditiesToFreeTier();
    }
  } catch (sweepErr) {}
  var users = getSheetData('USERS').map(function(u) {
    var safeUser = {};
    for (var k in u) {
      if (u.hasOwnProperty(k) && k !== 'Password' && k !== 'SessionToken' && k !== 'VisiblePassword') {
        safeUser[k] = u[k];
      }
    }
    var rawPass = String(u.Password || '').trim();
    var passHashed = isHashedPassword(rawPass);
    var prefs = readUserSettingsFromRow(safeUser, false);
    delete safeUser.UserPreferencesJson;
    safeUser.HasPassword = Boolean(rawPass && rawPass !== '-');
    safeUser.PasswordIsHashed = passHashed;
    safeUser.Password = '';
    safeUser.VisiblePassword = '';
    safeUser.PasswordStatus = safeUser.HasPassword ? 'Your Preferred Password' : 'Not Set';
    safeUser.Batch = normalizeUserBatchesWithFreeTier(safeUser.Batch || 'RP-Trail');
    var roleVal = String(safeUser.Role || 'user').toLowerCase().trim();
    if (isPrimarySuperadminEmail(safeUser.Email)) {
      roleVal = 'superadmin';
    }
    safeUser.Role = roleVal;
    safeUser.AdminPermissions = (safeUser.AdminPermissions && safeUser.AdminPermissions !== '-')
      ? String(safeUser.AdminPermissions)
      : (roleVal === 'superadmin' ? 'ALL' : 'content,analytics,batch-discussion,livetests,users,attendance-matrix,outline-replies,logs,subtabs,evaluation,banner,leaderboard,feedback-admin,enterprise-ops');
    var isVer = Boolean((prefs && prefs.emailVerified === true) || String(safeUser.EmailVerified || '').toLowerCase() === 'yes' || roleVal === 'superadmin');
    var isMobVer = Boolean(roleVal === 'superadmin' || (prefs && prefs.mobileVerified === true) || String(safeUser.MobileVerified || '').toLowerCase() === 'yes');
    safeUser.EmailVerified = isVer;
    safeUser.emailVerified = isVer;
    safeUser.MobileVerified = isMobVer;
    safeUser.mobileVerified = isMobVer;
    var rawPName = (safeUser.ParentName && safeUser.ParentName !== '-') ? String(safeUser.ParentName).trim() : String((prefs && prefs.parentName) || '').trim();
    var rawPMob = (safeUser.ParentMobile && safeUser.ParentMobile !== '-') ? String(safeUser.ParentMobile).trim() : String((prefs && prefs.parentMobile) || '').trim();
    var rawPEmail = (safeUser.ParentEmail && safeUser.ParentEmail !== '-') ? String(safeUser.ParentEmail).trim() : String((prefs && prefs.parentEmail) || '').trim();
    safeUser.ParentName = rawPName || String(safeUser.Name || '');
    safeUser.ParentMobile = rawPMob || String(safeUser.Mobile || '');
    safeUser.ParentEmail = rawPEmail || String(safeUser.Email || '');
    safeUser.ParentIsFallback = !(rawPName || rawPMob || rawPEmail);
    safeUser.EnrollmentValidUntil = (safeUser.BatchValidUntil && safeUser.BatchValidUntil !== '-') ? String(safeUser.BatchValidUntil) : ((prefs && prefs.enrollmentValidUntil) ? String(prefs.enrollmentValidUntil) : '');
    safeUser.MembershipPlan = (safeUser.MembershipPlan && safeUser.MembershipPlan !== '-') ? String(safeUser.MembershipPlan) : ((prefs && prefs.membershipPlan) ? String(prefs.membershipPlan) : (roleVal === 'member' ? 'Member All-Access Pass' : 'Standard'));
    safeUser.MembershipValidUntil = (safeUser.MembershipValidUntil && safeUser.MembershipValidUntil !== '-') ? String(safeUser.MembershipValidUntil) : ((prefs && prefs.membershipValidUntil) ? String(prefs.membershipValidUntil) : '');
    safeUser.MemberAccessScope = String((prefs && prefs.memberAccessScope) || (safeUser.MemberAccessScope && safeUser.MemberAccessScope !== '-' ? safeUser.MemberAccessScope : '') || (roleVal === 'member' ? 'ALL_PAST_CURRENT_UPCOMING' : ''));
    safeUser.MemberIncludedBatches = String((prefs && prefs.memberIncludedBatches) || (safeUser.MemberIncludedBatches && safeUser.MemberIncludedBatches !== '-' ? safeUser.MemberIncludedBatches : '') || '');
    safeUser.MemberIncludeUpcoming = Boolean((prefs && prefs.memberIncludeUpcoming === true) || String(safeUser.MemberIncludeUpcoming || '').toLowerCase() === 'yes');
    safeUser.MemberJoinDate = String((prefs && prefs.memberJoinDate) || (safeUser.MemberJoinDate && safeUser.MemberJoinDate !== '-' ? safeUser.MemberJoinDate : '') || '');
    safeUser.IsMemberAllAccess = isMemberAllAccessActive(roleVal, prefs, safeUser);
    safeUser.FeeStatus = (safeUser.FeeStatus && safeUser.FeeStatus !== '-') ? String(safeUser.FeeStatus) : ((prefs && prefs.feeStatus) ? String(prefs.feeStatus) : (safeUser.IsMemberAllAccess ? 'Member Active' : 'Free (RP-Trail)'));
    safeUser.StudentTabPermissions = (safeUser.StudentTabPermissions && safeUser.StudentTabPermissions !== '-') ? String(safeUser.StudentTabPermissions) : String((prefs && prefs.allowedPortalTabs) || 'ALL');
    safeUser.AutoSwitchedToFreeTier = Boolean(prefs && prefs.autoSwitchedToFreeTier === true);
    safeUser.PreviousBatch = (prefs && prefs.previousBatch) ? String(prefs.previousBatch) : '';
    safeUser.OnboardedViaCsv = Boolean(prefs && prefs.onboardedViaCsv === true);
    safeUser.AllDevicesLocked = Boolean((prefs && prefs.allDevicesLocked === true) || String(safeUser.Status || '').toLowerCase() === 'locked');
    safeUser.DeviceBindingStrict = Boolean(prefs && prefs.deviceBindingStrict === true);
    safeUser.BoundDeviceId = (prefs && prefs.boundDeviceId) ? String(prefs.boundDeviceId) : '';
    safeUser.ActiveDeviceId = (prefs && prefs.activeDeviceId) ? String(prefs.activeDeviceId) : '';
    return safeUser;
  });

  // Server-side cursor & date-range pagination for ACTIVITY_LOGS and TEST_HISTORY to keep load fast at scale
  var daysWindow = Math.max(0, parseInt(payload.daysWindow || 0, 10) || 0);
  var startDateStr = String(payload.startDate || '').trim();
  var endDateStr = String(payload.endDate || '').trim();
  var startBoundMs = 0;
  var endBoundMs = 0;
  if (startDateStr) {
    var sParsed = new Date(startDateStr.length === 10 ? (startDateStr + 'T00:00:00') : startDateStr).getTime();
    if (!isNaN(sParsed)) startBoundMs = sParsed;
  } else if (daysWindow > 0) {
    startBoundMs = Date.now() - daysWindow * 24 * 60 * 60 * 1000;
  }
  if (endDateStr) {
    var eParsed = new Date(endDateStr.length === 10 ? (endDateStr + 'T23:59:59.999') : endDateStr).getTime();
    if (!isNaN(eParsed)) endBoundMs = eParsed;
  }

  var allLogs = getSheetData('ACTIVITY_LOGS').slice().reverse();
  if (startBoundMs > 0 || endBoundMs > 0) {
    allLogs = allLogs.filter(function(l) {
      var ts = new Date(l.Timestamp || l.Date || 0).getTime();
      if (isNaN(ts)) return false;
      if (startBoundMs > 0 && ts < startBoundMs) return false;
      if (endBoundMs > 0 && ts > endBoundMs) return false;
      return true;
    });
  }
  var totalLogsCount = allLogs.length;
  var violationCount = allLogs.filter(function(l) { return l.ActivityType === 'SECURITY_VIOLATION'; }).length;
  var logsLimit = Math.min(500, Math.max(25, parseInt(payload.logsLimit || 150, 10) || 150));
  var hasLogsCursor = payload.logsCursor !== undefined && payload.logsCursor !== null && payload.logsCursor !== '';
  var logsPage = Math.max(1, parseInt(payload.logsPage || 1, 10) || 1);
  var logsStart = hasLogsCursor ? Math.max(0, parseInt(payload.logsCursor, 10) || 0) : ((logsPage - 1) * logsLimit);
  var logs = allLogs.slice(logsStart, logsStart + logsLimit);
  var logsHasMore = (logsStart + logs.length) < totalLogsCount;
  var logsNextCursor = logsHasMore ? (logsStart + logs.length) : null;

  var feedback = getSheetData('FEEDBACK').slice().reverse();
  var materials = hydrateCbtMaterialsWithQuestions_(getSheetData('MATERIALS'));

  var allHistory = getSheetData('TEST_HISTORY').slice().reverse();
  if (startBoundMs > 0 || endBoundMs > 0) {
    allHistory = allHistory.filter(function(h) {
      var ts = new Date(h.Date || h.Timestamp || 0).getTime();
      if (isNaN(ts)) return false;
      if (startBoundMs > 0 && ts < startBoundMs) return false;
      if (endBoundMs > 0 && ts > endBoundMs) return false;
      return true;
    });
  }
  var totalHistoryCount = allHistory.length;
  var historyLimit = Math.min(500, Math.max(25, parseInt(payload.historyLimit || 150, 10) || 150));
  var hasHistoryCursor = payload.historyCursor !== undefined && payload.historyCursor !== null && payload.historyCursor !== '';
  var historyPage = Math.max(1, parseInt(payload.historyPage || 1, 10) || 1);
  var historyStart = hasHistoryCursor ? Math.max(0, parseInt(payload.historyCursor, 10) || 0) : ((historyPage - 1) * historyLimit);
  var history = allHistory.slice(historyStart, historyStart + historyLimit).map(projectLightweightHistoryRow);
  var historyHasMore = (historyStart + history.length) < totalHistoryCount;
  var historyNextCursor = historyHasMore ? (historyStart + history.length) : null;

  var homework = getSheetData('HOMEWORK').map(function(h) {
    return {
      ID: h.ID,
      Type: 'homework',
      Title: h.Title,
      Subtab: h.TargetDate || '-',
      TargetDate: h.TargetDate || '-',
      TargetBatch: h.TargetBatch || 'ALL_BATCHES',
      ContentOrUrl: h.Details || '-',
      AccessLevel: 'public',
      UploadedDate: h.CreatedDate || '-'
    };
  });

  var announcements = getSheetData('ANNOUNCEMENTS').map(function(a) {
    return { ID: a.ID, Type: 'announcement', Title: a.Title, Subtab: '-', ContentOrUrl: a.Content || '-', AccessLevel: 'public' };
  });

  var allMaterials = materials.concat(homework).concat(announcements);
  var subtabs = getSheetData('SUBTABS');
  var settings = getSheetData('SETTINGS');
  var feeLedger = getSheetData('FEE_LEDGER').slice().reverse().map(function(r) {
    var c = {};
    for (var rk in r) { if (r.hasOwnProperty(rk)) c[rk] = r[rk]; }
    c.Status = normalizeFeeStatusLabel(r.Status);
    return c;
  });

  var banner = parseBannerSettings(settings);
  var dashboardCustomBanner = parseDashboardCustomBannerSettings(settings);
  var dateSpecificBanners = parseDateSpecificBannersSettings(settings);
  var scheduledLiveTests = parseScheduledLiveTestsSettings(settings);
  var instituteBatches = parseInstituteBatchesSettings(settings);
  var batchValidityMap = parseBatchValidityMapSettings(settings);
  var batchMetaMap = parseInstituteBatchesMetaSettings(settings);
  var maintenance = parseMaintenanceSettings(settings);
  var feeConfig = parseFeeConfigSettings(settings);
  var telegramConfig = parseTelegramConfigSettings(settings);

  var evalRulesRes = handleGetEvaluationRules({});
  var evaluationRulesMap = evalRulesRes.rulesMap || {};

  var batchMonitors = parseBatchMonitorsSettings(settings);
  var batchGroupMessages = parseBatchGroupMessagesSettings(settings);
  var contentAutoDeletePolicy = parseContentAutoDeletePolicy(settings);
  var adminAutoSched = parseAutoSendScheduleSettings_(settings);

  // Build uncapped per-user daily attendance map (5-min ScriptCache for fast Admin Panel loads)
  var hasDateBounds = (startBoundMs > 0 || endBoundMs > 0);
  var attendanceActivityMap = null;
  if (!hasDateBounds) {
    try {
      var attCache = CacheService.getScriptCache();
      var cachedAtt = attCache ? cacheGetChunked(attCache, 'RP_ATTENDANCE_MAP_V1') : null;
      if (cachedAtt) attendanceActivityMap = JSON.parse(cachedAtt);
    } catch (_attCacheErr) {
      attendanceActivityMap = null;
    }
  }
  if (!attendanceActivityMap || typeof attendanceActivityMap !== 'object') {
    var rawFullHistoryForAtt = hasDateBounds ? getSheetData('TEST_HISTORY') : allHistory;
    var rawDailyGoalsForAtt = getSheetData('DAILY_GOALS');
    var rawLogsForAtt = hasDateBounds ? getSheetData('ACTIVITY_LOGS') : allLogs;
    attendanceActivityMap = {};
    var extractIsoDateOnly = function(rawVal) {
      if (!rawVal) return '';
      if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
        return Utilities.formatDate(rawVal, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
      }
      var s = String(rawVal).trim();
      var m = s.match(/^(\d{4}-\d{2}-\d{2})/);
      if (m) return m[1];
      var parsed = new Date(s);
      if (!isNaN(parsed.getTime())) {
        return Utilities.formatDate(parsed, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
      }
      return '';
    };
    var recordAttHit = function(uidVal, nameVal, dateVal, weight) {
      var iso = extractIsoDateOnly(dateVal);
      if (!iso) return;
      var w = Number(weight || 1) || 1;
      var keys = [];
      var uKey = String(uidVal || '').toLowerCase().trim();
      var nKey = String(nameVal || '').toLowerCase().trim();
      if (uKey && uKey !== '-' && uKey !== 'guest') keys.push(uKey);
      if (nKey && nKey !== '-' && nKey !== 'anonymous' && nKey !== uKey) keys.push(nKey);
      for (var k = 0; k < keys.length; k++) {
        var bucket = keys[k];
        if (!attendanceActivityMap[bucket]) attendanceActivityMap[bucket] = {};
        attendanceActivityMap[bucket][iso] = (attendanceActivityMap[bucket][iso] || 0) + w;
      }
    };
    for (var hi = 0; hi < rawFullHistoryForAtt.length; hi++) {
      var hRow = rawFullHistoryForAtt[hi];
      recordAttHit(hRow.UserID || hRow.userId, hRow.UserName || hRow.userName || hRow.Name, hRow.Timestamp || hRow.Date || hRow.TypingDate, 1);
    }
    for (var gi = 0; gi < rawDailyGoalsForAtt.length; gi++) {
      var gRow = rawDailyGoalsForAtt[gi];
      var gWords = Number(gRow.WordsCompleted || 0);
      var gTests = Number(gRow.TestsCount || 0);
      if (gWords > 0 || gTests > 0) {
        recordAttHit(gRow.UserID || gRow.userId, gRow.UserName || gRow.userName, gRow.Date || gRow.UpdatedAt, Math.max(1, gTests));
      }
    }
    for (var li = 0; li < rawLogsForAtt.length; li++) {
      var lRow = rawLogsForAtt[li];
      var actType = String(lRow.ActivityType || '').toUpperCase().trim();
      if (actType === 'LOGIN' || actType === 'TEST_SUBMITTED' || actType === 'PRACTICE_COMPLETE' || actType === 'SHORTHAND_PAD_UPLOAD') {
        var cleanActorName = String(lRow.UserName || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
        recordAttHit(lRow.UserID || lRow.userId, cleanActorName, lRow.Timestamp || lRow.Date, 1);
      }
    }
    if (!hasDateBounds) {
      try {
        var attCacheSave = CacheService.getScriptCache();
        if (attCacheSave) cachePutChunked(attCacheSave, 'RP_ATTENDANCE_MAP_V1', JSON.stringify(attendanceActivityMap), 300);
      } catch (_attSaveErr) {}
    }
  }

  var totalUsersCount = users.length;
  var usersLimit = parseInt(payload.usersLimit || 0, 10) || 0;
  var usersOffset = Math.max(0, parseInt(payload.usersOffset || 0, 10) || 0);
  var pagedUsers = usersLimit > 0 ? users.slice(usersOffset, usersOffset + usersLimit) : users;
  var usersHasMore = usersLimit > 0 ? (usersOffset + pagedUsers.length) < totalUsersCount : false;

  var totalMaterialsCount = allMaterials.length;
  var materialsLimit = parseInt(payload.materialsLimit || 0, 10) || 0;
  var materialsOffset = Math.max(0, parseInt(payload.materialsOffset || 0, 10) || 0);
  var pagedMaterials = materialsLimit > 0 ? allMaterials.slice(materialsOffset, materialsOffset + materialsLimit) : allMaterials;
  var materialsHasMore = materialsLimit > 0 ? (materialsOffset + pagedMaterials.length) < totalMaterialsCount : false;

  return {
    success: true,
    users: pagedUsers,
    totalUsersCount: totalUsersCount,
    usersHasMore: usersHasMore,
    logs: logs,
    totalLogsCount: totalLogsCount,
    logsPage: logsPage,
    logsLimit: logsLimit,
    logsTotalPages: Math.max(1, Math.ceil(totalLogsCount / logsLimit)),
    logsHasMore: logsHasMore,
    logsNextCursor: logsNextCursor,
    feedback: feedback,
    materials: pagedMaterials,
    totalMaterialsCount: totalMaterialsCount,
    materialsHasMore: materialsHasMore,
    subtabs: subtabs,
    banner: banner,
    dashboardCustomBanner: dashboardCustomBanner,
    dateSpecificBanners: dateSpecificBanners,
    scheduledLiveTests: scheduledLiveTests,
    instituteBatches: instituteBatches,
    batchValidityMap: batchValidityMap,
    batchMetaMap: batchMetaMap,
    maintenance: maintenance,
    feeConfig: feeConfig,
    telegramConfig: telegramConfig,
    feeLedger: feeLedger,
    history: history,
    attendanceActivityMap: attendanceActivityMap,
    totalHistoryCount: totalHistoryCount,
    historyPage: historyPage,
    historyTotalPages: Math.max(1, Math.ceil(totalHistoryCount / historyLimit)),
    daysWindow: daysWindow,
    historyLimit: historyLimit,
    historyHasMore: historyHasMore,
    historyNextCursor: historyNextCursor,
    violationCount: violationCount,
    evaluationRulesMap: evaluationRulesMap,
    batchMonitors: batchMonitors,
    batchMonitorsMap: batchMonitors,
    batchGroupMessages: batchGroupMessages,
    contentAutoDeletePolicy: contentAutoDeletePolicy,
    autoWeeklyReportAll: adminAutoSched.autoWeeklyReportAll,
    autoWeeklyReportTime: adminAutoSched.autoWeeklyReportTime,
    dailyDigestTime: adminAutoSched.dailyDigestTime,
    dailyDigestChannel: adminAutoSched.dailyDigestChannel,
    weeklyAutoConfig: adminAutoSched.weeklyAutoConfig,
    dailyAutoConfig: adminAutoSched.dailyAutoConfig,
    liveRankAutoConfig: adminAutoSched.liveRankAutoConfig
  };
}

function handleAdminUpdateUserDetails(payload) {
  var targetUserId = String(payload.targetUserId || payload.userId || '').trim();
  if (!targetUserId) {
    return { success: false, message: 'Target UserID is required.' };
  }

  var requesterRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var requesterId = String(payload._verifiedUserId || payload.requesterId || '').trim();
  if (requesterRole !== 'admin' && requesterRole !== 'superadmin') {
    return { success: false, message: 'Unauthorized: Only an Admin or Superadmin can edit user details.' };
  }

  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  var headers = ensureSheetHeadersCached(userSheet, 'USERS');
  var targetIdx = -1;
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === targetUserId) {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx === -1) {
    return { success: false, message: 'User account not found.' };
  }

  var targetUser = users[targetIdx];
  var targetRole = isPrimarySuperadminEmail(targetUser.Email) ? 'superadmin' : String(targetUser.Role || 'user').toLowerCase().trim();
  if ((targetRole === 'admin' || targetRole === 'superadmin') && requesterRole !== 'superadmin') {
    return { success: false, message: 'Only a Superadmin can edit Admin or Superadmin account details.' };
  }

  var newName = payload.name !== undefined ? sanitizeInput(String(payload.name).trim()) : String(targetUser.Name || '');
  var newEmail = payload.email !== undefined ? String(payload.email).toLowerCase().trim() : String(targetUser.Email || '').toLowerCase().trim();
  var newMobile = payload.mobile !== undefined ? String(payload.mobile).replace(/[^0-9]/g, '').slice(-10) : String(targetUser.Mobile || '').replace(/[^0-9]/g, '').slice(-10);
  var newPassword = payload.newPassword !== undefined ? String(payload.newPassword).trim() : '';

  var isPasswordOnlyReset = Boolean(payload.passwordOnlyReset === true && newPassword);
  if (!isPasswordOnlyReset) {
    if (!newName || newName.length < 2) {
      return { success: false, message: 'Full Name must be at least 2 characters.' };
    }
    if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      return { success: false, message: 'Please enter a valid Email ID.' };
    }
    if (!newMobile || !/^\d{10}$/.test(newMobile)) {
      return { success: false, message: 'Please enter a valid 10-digit Mobile Number.' };
    }
  } else {
    newName = String(targetUser.Name || newName || targetUserId).trim();
    newEmail = String(targetUser.Email || newEmail || '').toLowerCase().trim();
    newMobile = String(targetUser.Mobile || newMobile || '').replace(/[^0-9]/g, '').slice(-10) || String(targetUser.Mobile || '').trim();
  }
  if (newPassword && !isValidPassword(newPassword)) {
    return { success: false, message: 'New password must be at least 4 characters long.' };
  }

  if (!isPasswordOnlyReset) {
    for (var j = 0; j < users.length; j++) {
      if (j === targetIdx) continue;
      var otherEmail = String(users[j].Email || '').toLowerCase().trim();
      var otherMobile = String(users[j].Mobile || '').replace(/[^0-9]/g, '').slice(-10);
      if (otherEmail && otherEmail === newEmail) {
        return { success: false, message: 'Another user is already registered with Email: ' + newEmail };
      }
      if (otherMobile && otherMobile === newMobile) {
        return { success: false, message: 'Another user is already registered with Mobile: ' + newMobile };
      }
    }
  }

  var rowIndex = targetIdx + 2;
  var nameCol = headers.indexOf('Name') + 1 || 2;
  var emailCol = headers.indexOf('Email') + 1 || 3;
  var mobileCol = headers.indexOf('Mobile') + 1 || 4;
  var passCol = headers.indexOf('Password') + 1 || 5;

  userSheet.getRange(rowIndex, nameCol).setValue(newName);
  userSheet.getRange(rowIndex, emailCol).setValue(newEmail);
  userSheet.getRange(rowIndex, mobileCol).setValue(newMobile);
  if (newPassword) {
    userSheet.getRange(rowIndex, passCol).setValue(hashPasswordWithSalt(newPassword));
    var sessCol = headers.indexOf('SessionToken') + 1;
    if (sessCol > 0) {
      userSheet.getRange(rowIndex, sessCol).setValue('');
    }
    try {
      CacheService.getScriptCache().removeAll(['ACTIVE_SESS_' + targetUserId, 'SESS_META_' + targetUserId]);
    } catch (sessCacheErr) {}
  } else {
    try {
      CacheService.getScriptCache().remove('SESS_META_' + targetUserId);
    } catch (_metaClrErr) {}
  }

  var prefs = readUserSettingsFromRow(targetUser, false);
  if (prefs.adminVisiblePassword) delete prefs.adminVisiblePassword;
  if (payload.emailVerified !== undefined) prefs.emailVerified = Boolean(payload.emailVerified);
  if (payload.mobileVerified !== undefined) prefs.mobileVerified = Boolean(payload.mobileVerified);
  if (payload.parentName !== undefined) prefs.parentName = sanitizeInput(String(payload.parentName || '').trim());
  if (payload.parentMobile !== undefined) prefs.parentMobile = String(payload.parentMobile || '').replace(/[^0-9]/g, '').slice(-10);
  if (payload.parentEmail !== undefined) prefs.parentEmail = String(payload.parentEmail || '').toLowerCase().trim();
  if (payload.feeStatus !== undefined) prefs.feeStatus = sanitizeInput(String(payload.feeStatus || '').trim());
  if (payload.membershipValidUntil !== undefined) prefs.membershipValidUntil = String(payload.membershipValidUntil || '').trim();
  if (payload.memberAccessScope !== undefined) prefs.memberAccessScope = String(payload.memberAccessScope || '').trim();
  if (payload.memberIncludedBatches !== undefined) prefs.memberIncludedBatches = payload.memberIncludedBatches;
  if (payload.memberIncludeUpcoming !== undefined) prefs.memberIncludeUpcoming = Boolean(payload.memberIncludeUpcoming);
  syncUserReadableColumns(userSheet, rowIndex, {
    UserID: targetUserId,
    Name: newName,
    Email: newEmail,
    Mobile: newMobile,
    Role: targetRole
  }, prefs);

  invalidateSheetCache('USERS');
  handleLogActivity({
    userId: requesterId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'ADMIN_USER_EDIT',
    details: 'Updated user ' + targetUserId + ' (Name: ' + newName + ', Email: ' + newEmail + ', Mobile: ' + newMobile + (newPassword ? ', Password Reset & Session Revoked' : '') + ')'
  });

  try {
    sendAccountLifecycleEmail_(newEmail, newName, 'PROFILE_UPDATED', {
      updatedBy: payload.actorName || 'Administrator',
      email: newEmail,
      mobile: newMobile,
      passwordReset: Boolean(newPassword),
      feeStatus: payload.feeStatus || ''
    });
  } catch (_profMailErr) {}

  return {
    success: true,
    message: 'User details updated successfully' + (newPassword ? ' (Password reset & active sessions revoked).' : '.'),
    updatedUser: {
      UserID: targetUserId,
      Name: newName,
      Email: newEmail,
      Mobile: newMobile,
      Password: '',
      ParentName: String(prefs.parentName || '').trim() || newName,
      ParentMobile: String(prefs.parentMobile || '').trim() || newMobile,
      ParentEmail: String(prefs.parentEmail || '').trim() || newEmail,
      EmailVerified: Boolean(prefs.emailVerified),
      MobileVerified: Boolean(prefs.mobileVerified),
      PasswordIsHashed: newPassword ? true : isHashedPassword(targetUser.Password),
      PasswordStatus: 'Your Preferred Password'
    }
  };
}

function handleUpdateUserRoleStatus(payload) {
  var targetUserId = payload.targetUserId;
  var newRole = payload.newRole ? String(payload.newRole).toLowerCase().trim() : '';
  var newStatus = payload.newStatus ? String(payload.newStatus).toLowerCase().trim() : '';
  var adminPermissions = payload.adminPermissions;
  var studentTabPermissions = payload.studentTabPermissions;
  var userBatch = payload.batch || payload.targetBatch || payload.batchName;

  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  var headers = ensureSheetHeadersCached(userSheet, 'USERS');
  var roleCol = headers.indexOf('Role') + 1 || 6;
  var statusCol = headers.indexOf('Status') + 1 || 7;
  var sessCol = headers.indexOf('SessionToken') + 1 || 8;

  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === String(targetUserId)) {
      var rowIndex = i + 2;
      var targetEmail = String(users[i].Email || '').toLowerCase().trim();
      var isTargetPrimarySuper = isPrimarySuperadminEmail(targetEmail);
      if (isTargetPrimarySuper && ((newRole && newRole !== 'superadmin') || newStatus === 'blocked' || payload.allDevicesLocked === true)) {
        return { success: false, message: 'Primary Superadmin account cannot be downgraded, blocked, or locked.' };
      }
      var currentTargetRole = isTargetPrimarySuper ? 'superadmin' : String(users[i].Role || 'user').toLowerCase().trim();
      var requesterRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
      if (requesterRole !== 'admin' && requesterRole !== 'superadmin') {
        return { success: false, message: 'Unauthorized: Only an Admin or Superadmin can update user accounts.' };
      }
      // Strict RBAC: Non-Superadmins can NEVER promote/demote/block/lock or modify any Admin/Superadmin account, even if batch/tab fields are included
      var touchesPrivilegedAccount = (currentTargetRole === 'admin' || currentTargetRole === 'superadmin');
      var assignsPrivilegedRole = (newRole === 'admin' || newRole === 'superadmin');
      var modifiesAdminPerms = (adminPermissions !== undefined);
      if ((touchesPrivilegedAccount || assignsPrivilegedRole || modifiesAdminPerms) && requesterRole !== 'superadmin') {
        return { success: false, unauthorized: true, message: 'Forbidden: Only a Superadmin can modify Admin/Superadmin accounts or assign privileged roles.' };
      }
      var roleCache = DbConnectionManager.getCache();
      if (roleCache) {
        try { roleCache.remove('SESS_META_' + targetUserId); } catch (_rcmErr) {}
      }
      if (newRole) userSheet.getRange(rowIndex, roleCol).setValue(newRole);
      if (newStatus) {
        userSheet.getRange(rowIndex, statusCol).setValue(newStatus);
        if (newStatus === 'blocked') {
          userSheet.getRange(rowIndex, sessCol).setValue('BLOCKED-' + Date.now());
          if (roleCache) {
            roleCache.put('BLOCKED_USER_' + targetUserId, 'true', 21600);
            roleCache.removeAll(['ACTIVE_SESS_' + targetUserId, 'SESS_META_' + targetUserId]);
          }
        } else if (newStatus === 'active' && roleCache) {
          roleCache.removeAll(['BLOCKED_USER_' + targetUserId, 'LOCKED_USER_' + targetUserId, 'SESS_META_' + targetUserId]);
          if (String(users[i].SessionToken || '').indexOf('BLOCKED-') === 0 || String(users[i].SessionToken || '').indexOf('LOCKED-') === 0) {
            userSheet.getRange(rowIndex, sessCol).setValue('-');
          }
        }
      }
      if (adminPermissions !== undefined) {
        var admCol = headers.indexOf('AdminPermissions') + 1 || 10;
        userSheet.getRange(rowIndex, admCol).setValue(String(adminPermissions));
      }
      var previousBatchesLow = String(users[i].Batch || '').split(',').map(function(b) { return b.trim().toLowerCase(); }).filter(Boolean);
      var normalizedNewBatchesStr = '';
      if (userBatch !== undefined) {
        var batchCol = headers.indexOf('Batch') + 1 || 11;
        normalizedNewBatchesStr = normalizeUserBatchesWithFreeTier(userBatch);
        userSheet.getRange(rowIndex, batchCol).setValue(normalizedNewBatchesStr);
        users[i].Batch = normalizedNewBatchesStr;
      }
      if (userBatch !== undefined || studentTabPermissions !== undefined || payload.allDevicesLocked !== undefined || payload.deviceBindingStrict !== undefined || payload.resetDeviceLock === true || newRole === 'member' || payload.memberAccessScope !== undefined) {
        var existingPrefs = readUserSettingsFromRow(users[i], false);
        if (studentTabPermissions !== undefined) {
          existingPrefs.allowedPortalTabs = studentTabPermissions;
        } else if (userBatch !== undefined) {
          try {
            var feeCfgForBatchAssign = parseFeeConfigSettings(getSheetData('SETTINGS'));
            existingPrefs.allowedPortalTabs = computeUserAllowedTabsFromBatchesServer_(
              normalizedNewBatchesStr,
              feeCfgForBatchAssign,
              existingPrefs.allowedPortalTabs,
              newRole || users[i].Role,
              payload.membershipPlan || existingPrefs.membershipPlan
            );
            users[i].StudentTabPermissions = existingPrefs.allowedPortalTabs;
          } catch (_bPermErr) {}
        }
        if (newRole === 'member' || payload.memberAccessScope !== undefined) {
          existingPrefs.membershipPlan = sanitizeInput(String(payload.membershipPlan || existingPrefs.membershipPlan || 'Member All-Access Pass').trim());
          existingPrefs.memberAccessScope = String(payload.memberAccessScope || existingPrefs.memberAccessScope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase().trim();
          if (payload.memberIncludedBatches !== undefined) {
            existingPrefs.memberIncludedBatches = Array.isArray(payload.memberIncludedBatches)
              ? payload.memberIncludedBatches.map(function(x) { return String(x || '').trim(); }).filter(Boolean).join(', ')
              : String(payload.memberIncludedBatches || '').trim();
          }
          if (payload.memberIncludeUpcoming !== undefined) {
            existingPrefs.memberIncludeUpcoming = Boolean(payload.memberIncludeUpcoming);
          } else {
            existingPrefs.memberIncludeUpcoming = (existingPrefs.memberAccessScope === 'ALL_PAST_CURRENT_UPCOMING' || existingPrefs.memberAccessScope === 'CURRENT_AND_UPCOMING');
          }
          existingPrefs.memberJoinDate = String(payload.memberJoinDate || existingPrefs.memberJoinDate || Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd')).trim();
          if (payload.membershipValidUntil !== undefined) {
            existingPrefs.membershipValidUntil = String(payload.membershipValidUntil || '').trim();
          }
          existingPrefs.feeStatus = 'Member (' + existingPrefs.membershipPlan + (existingPrefs.membershipValidUntil && existingPrefs.membershipValidUntil !== '-' ? (' till ' + existingPrefs.membershipValidUntil) : '') + ')';
        }
        if (payload.allDevicesLocked !== undefined) {
          existingPrefs.allDevicesLocked = Boolean(payload.allDevicesLocked);
          var lockCache = DbConnectionManager.getCache();
          if (existingPrefs.allDevicesLocked) {
            userSheet.getRange(rowIndex, sessCol).setValue('LOCKED-' + Date.now());
            if (lockCache) {
              lockCache.put('LOCKED_USER_' + targetUserId, 'true', 21600);
              lockCache.remove('ACTIVE_SESS_' + targetUserId);
              lockCache.remove('ACTIVE_DEV_' + targetUserId);
            }
          } else if (lockCache) {
            lockCache.remove('LOCKED_USER_' + targetUserId);
          }
        }
        if (payload.deviceBindingStrict !== undefined) {
          existingPrefs.deviceBindingStrict = Boolean(payload.deviceBindingStrict);
        }
        if (payload.resetDeviceLock === true) {
          existingPrefs.boundDeviceId = '';
          existingPrefs.activeDeviceId = '';
        }
        if (newRole) users[i].Role = newRole;
        syncUserReadableColumns(userSheet, rowIndex, users[i], existingPrefs);
      }

      var generatedInvoices = [];
      if (payload.skipAutoZeroInvoice !== true) {
        var actorLabel = String(payload.actorName || ('Role: ' + requesterRole.toUpperCase())).trim();
        if (userBatch !== undefined && normalizedNewBatchesStr) {
          var newBatchParts = normalizedNewBatchesStr.split(',').map(function(b) { return b.trim(); }).filter(Boolean);
          for (var nbIdx = 0; nbIdx < newBatchParts.length; nbIdx++) {
            var bTok = newBatchParts[nbIdx];
            var bTokLow = bTok.toLowerCase();
            if (bTokLow !== 'rp-trail' && bTokLow !== 'free tier' && bTokLow !== 'general batch' && previousBatchesLow.indexOf(bTokLow) === -1) {
              var invB = appendApprovedManualZeroFeeInvoiceServer({
                userId: targetUserId,
                studentName: users[i].Name || targetUserId,
                batch: bTok,
                planName: bTok + ' (Manual Allocation)',
                feeType: 'Batch',
                validityDate: String(payload.validityDate || payload.enrollmentValidUntil || users[i].BatchValidUntil || 'Active (Assigned)'),
                actorName: actorLabel
              });
              if (invB && invB.ReceiptNo) generatedInvoices.push(invB);
            }
          }
        }
        if (newRole === 'member' && currentTargetRole !== 'member') {
          var invM = appendApprovedManualZeroFeeInvoiceServer({
            userId: targetUserId,
            studentName: users[i].Name || targetUserId,
            batch: String(payload.membershipPlan || 'Member All-Access Pass'),
            planName: String(payload.membershipPlan || 'Member All-Access Pass'),
            feeType: 'Member',
            validityDate: String(payload.membershipValidUntil || 'Active (Assigned)'),
            actorName: actorLabel
          });
          if (invM && invM.ReceiptNo) generatedInvoices.push(invM);
        }
      }

      invalidateSheetCache('USERS');
      handleLogActivity({
        userId: payload.actorId || 'SUPERADMIN',
        userName: payload.actorName || ('Role: ' + requesterRole.toUpperCase()),
        activityType: 'USER_PERMISSION_CHANGE',
        details: 'Updated user ' + users[i].Name + ' (' + targetUserId + ') -> Role: ' + (newRole || currentTargetRole) + ', Status: ' + (newStatus || users[i].Status) + ', Batch: ' + (userBatch || users[i].Batch || 'ALL_BATCHES')
      });

      // Automated Account Lifecycle Emails (Blocked/Unblocked, Role Upgrade/Downgrade, Batch Allotted)
      try {
        var prevStatusLow = String(users[i].Status || 'active').toLowerCase().trim();
        var roleRankMap = { user: 1, student: 1, member: 2, admin: 3, superadmin: 4 };
        var actorMailBy = String(payload.actorName || ('Administrator (' + requesterRole.toUpperCase() + ')')).trim();
        if (newStatus && newStatus !== prevStatusLow) {
          if (newStatus === 'blocked' || newStatus === 'locked') {
            sendAccountLifecycleEmail_(targetEmail, users[i].Name, 'USER_BLOCKED', { updatedBy: actorMailBy, status: newStatus });
          } else if (newStatus === 'active' && (prevStatusLow === 'blocked' || prevStatusLow === 'locked')) {
            sendAccountLifecycleEmail_(targetEmail, users[i].Name, 'USER_UNBLOCKED', { updatedBy: actorMailBy, status: 'active' });
          }
        }
        if (newRole && newRole !== currentTargetRole) {
          var prevRank = roleRankMap[currentTargetRole] || 1;
          var nextRank = roleRankMap[newRole] || 1;
          sendAccountLifecycleEmail_(
            targetEmail,
            users[i].Name,
            nextRank >= prevRank ? 'STATUS_UPGRADED' : 'STATUS_DOWNGRADED',
            { previousRole: currentTargetRole.toUpperCase(), newRole: newRole.toUpperCase(), updatedBy: actorMailBy, planName: payload.membershipPlan || '' }
          );
        }
        if (userBatch !== undefined && normalizedNewBatchesStr && normalizedNewBatchesStr.toLowerCase() !== String(users[i].Batch || '').trim().toLowerCase()) {
          sendAccountLifecycleEmail_(targetEmail, users[i].Name, 'BATCH_APPROVED_OR_ALLOTTED', {
            batch: normalizedNewBatchesStr,
            validityDate: String(payload.validityDate || payload.enrollmentValidUntil || 'Active'),
            updatedBy: actorMailBy
          });
        }
      } catch (_lifeMailErr) {}

      return { success: true, generatedInvoices: generatedInvoices, message: 'User role, status, device lock, batch & tab access permissions updated successfully.' };
    }
  }
  return { success: false, message: 'User not found.' };
}

function handleLockUserDevices(payload) {
  var targetUserId = String(payload.targetUserId || payload.userId || '').trim();
  if (!targetUserId) {
    return { success: false, message: 'Target User ID is required.' };
  }
  var lockModeUpper = String(payload.lockMode || '').toUpperCase().trim();
  var hasExplicitLockAll = payload.lockAllDevices !== undefined || lockModeUpper === 'LOCK_ALL' || lockModeUpper === 'UNLOCK';
  var lockAll = payload.lockAllDevices !== undefined
    ? Boolean(payload.lockAllDevices)
    : (lockModeUpper === 'LOCK_ALL');
  var strictBind = payload.deviceBindingStrict !== undefined ? Boolean(payload.deviceBindingStrict) : undefined;
  var resetDevice = Boolean(payload.resetDeviceLock);
  var forceLogoutAll = Boolean(payload.forceLogoutAllDevices);

  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  var headers = ensureSheetHeadersCached(userSheet, 'USERS');
  var lockStatusCol = headers.indexOf('Status') + 1 || 7;
  var lockSessCol = headers.indexOf('SessionToken') + 1 || 8;
  var cache = DbConnectionManager.getCache();

  var requesterRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  if (requesterRole !== 'admin' && requesterRole !== 'superadmin') {
    return { success: false, unauthorized: true, message: 'Unauthorized: Only an Admin or Superadmin can lock or unlock user devices.' };
  }

  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === targetUserId) {
      var targetEmailLow = String(users[i].Email || '').toLowerCase().trim();
      var isTargetPrimarySuper = isPrimarySuperadminEmail(targetEmailLow);
      var targetRoleLow = isTargetPrimarySuper ? 'superadmin' : String(users[i].Role || 'user').toLowerCase().trim();
      if (isTargetPrimarySuper && (lockAll || forceLogoutAll)) {
        return { success: false, message: 'Primary Superadmin account cannot be locked or force-logged out.' };
      }
      if ((targetRoleLow === 'admin' || targetRoleLow === 'superadmin') && requesterRole !== 'superadmin') {
        return { success: false, unauthorized: true, message: 'Forbidden: Only a Superadmin can lock or unlock Admin/Superadmin devices.' };
      }
      var rowIndex = i + 2;
      var prefs = readUserSettingsFromRow(users[i], false);
      if (hasExplicitLockAll) {
        prefs.allDevicesLocked = lockAll;
      }
      if (strictBind !== undefined) {
        prefs.deviceBindingStrict = strictBind;
      }
      if (resetDevice) {
        prefs.boundDeviceId = '';
        prefs.activeDeviceId = '';
      }
      if (lockAll || forceLogoutAll) {
        userSheet.getRange(rowIndex, lockSessCol).setValue('LOCKED-' + Date.now());
        if (lockAll) {
          userSheet.getRange(rowIndex, lockStatusCol).setValue('locked');
        }
        if (cache) {
          if (lockAll) cache.put('LOCKED_USER_' + targetUserId, 'true', 21600);
          cache.removeAll(['ACTIVE_SESS_' + targetUserId, 'ACTIVE_DEV_' + targetUserId, 'SESS_META_' + targetUserId]);
        }
      } else if (hasExplicitLockAll && !lockAll) {
        if (String(users[i].SessionToken || '').indexOf('LOCKED-') === 0) {
          userSheet.getRange(rowIndex, lockSessCol).setValue('-');
        }
        if (String(users[i].Status || '').toLowerCase().trim() === 'locked') {
          userSheet.getRange(rowIndex, lockStatusCol).setValue('active');
        }
        if (cache) {
          cache.removeAll(['LOCKED_USER_' + targetUserId, 'SESS_META_' + targetUserId]);
        }
      }
      syncUserReadableColumns(userSheet, rowIndex, users[i], prefs);
      invalidateSheetCache('USERS');

      handleLogActivity({
        userId: payload.actorId || 'ADMIN',
        userName: payload.actorName || 'Admin/Superadmin',
        activityType: 'CROSS_DEVICE_USER_LOCK',
        details: 'Device lock updated for ' + (users[i].Name || targetUserId) + ': LockAllDevices=' + Boolean(prefs.allDevicesLocked) + ', StrictSingleDeviceBind=' + Boolean(prefs.deviceBindingStrict)
      });

      return {
        success: true,
        targetUserId: targetUserId,
        allDevicesLocked: Boolean(prefs.allDevicesLocked),
        deviceBindingStrict: Boolean(prefs.deviceBindingStrict),
        boundDeviceId: prefs.boundDeviceId || '',
        message: lockAll
          ? ('🔒 Locked ' + (users[i].Name || targetUserId) + ' across ALL devices immediately.')
          : (forceLogoutAll ? '⚡ Terminated active sessions across all devices.' : '🔓 Device lock settings updated successfully.')
      };
    }
  }
  return { success: false, message: 'User not found.' };
}

function updateMaterialsSubtabName(oldType, oldSubtabName, newType, newSubtabName) {
  var matSheet = DbConnectionManager.getSheet('MATERIALS');
  if (!matSheet) return;

  var normOldType = String(oldType || '').trim().toLowerCase();
  var normOldSub = String(oldSubtabName || '').trim().toLowerCase();
  var data = matSheet.getDataRange().getValues();
  var hdrs = data.length > 0 ? data[0].map(function(h) { return String(h || '').trim().toLowerCase(); }) : [];
  var idxType = hdrs.indexOf('type') !== -1 ? hdrs.indexOf('type') : 1;
  var idxSubtab = hdrs.indexOf('subtab') !== -1 ? hdrs.indexOf('subtab') : 2;
  for (var i = 1; i < data.length; i++) {
    var rowType = String(data[i][idxType] || '').trim();
    var rowSubtab = String(data[i][idxSubtab] || '').trim();

    if (rowType.toLowerCase() === normOldType && rowSubtab.toLowerCase() === normOldSub) {
      setRowNamedColumns(matSheet, 'MATERIALS', i + 1, {
        'Type': newType,
        'Subtab': sanitizeInput(newSubtabName)
      });
    }
  }
  invalidateSheetCache('MATERIALS');
}

function handleManageSubtab(payload) {
  var action = payload.subAction; 
  var sheet = getOrCreateSheet('SUBTABS');

  if (action === 'add') {
    var cleanType = String(payload.type || '').trim();
    var cleanSub = sanitizeInput(String(payload.subtabName || '').trim());
    var existingSubs = sheet.getDataRange().getValues();
    for (var si = 1; si < existingSubs.length; si++) {
      if (String(existingSubs[si][1] || '').trim().toLowerCase() === cleanType.toLowerCase() &&
          String(existingSubs[si][2] || '').trim().toLowerCase() === cleanSub.toLowerCase()) {
        return { success: true, deduplicated: true, message: 'Subtab "' + cleanSub + '" already exists.' };
      }
    }
    appendMappedSheetRow(sheet, 'SUBTABS', {
      'ID': 'STB-' + Date.now(),
      'Type': cleanType,
      'SubtabName': cleanSub
    });
    invalidateSheetCache('SUBTABS');
    return { success: true, message: 'Subtab / Exam category added successfully.' };
  } else if (action === 'edit') {
    var data = sheet.getDataRange().getValues();
    var targetId = String(payload.id || '').trim();
    var normTargetType = String(payload.type || '').trim().toLowerCase();
    var normTargetOldName = String(payload.oldSubtabName || '').trim().toLowerCase();
    for (var i = 1; i < data.length; i++) {
      var matchId = Boolean(targetId && String(data[i][0] || '').trim() === targetId);
      var matchTypeAndName = String(data[i][1] || '').trim().toLowerCase() === normTargetType && 
                             String(data[i][2] || '').trim().toLowerCase() === normTargetOldName;

      if (matchId || matchTypeAndName) {
        var oldSubtabName = String(data[i][2] || '').trim();
        var oldType = String(data[i][1] || '').trim();

        var incomingNewName = payload.newSubtabName !== undefined ? String(payload.newSubtabName).trim() : '';
        var incomingNewType = payload.newType !== undefined ? String(payload.newType).trim() : '';
        var subUpdate = {};
        if (incomingNewName) subUpdate['SubtabName'] = sanitizeInput(incomingNewName);
        if (incomingNewType) subUpdate['Type'] = incomingNewType;
        if (incomingNewName || incomingNewType) {
          setRowNamedColumns(sheet, 'SUBTABS', i + 1, subUpdate);
        }

        var newSubtabName = incomingNewName || oldSubtabName;
        var newType = incomingNewType || oldType;

        if (newSubtabName !== oldSubtabName || newType !== oldType) {
          updateMaterialsSubtabName(oldType, oldSubtabName, newType, newSubtabName);
        }

        invalidateSheetCache('SUBTABS');
        return { success: true, message: 'Subtab updated successfully.' };
      }
    }
    return { success: false, message: 'Subtab record not found for update.' };
  } else if (action === 'delete') {
    var data = sheet.getDataRange().getValues();
    var delTargetId = String(payload.id || '').trim();
    var delTargetType = String(payload.type || '').trim().toLowerCase();
    var delTargetSub = String(payload.subtabName || '').trim().toLowerCase();
    for (var i = 1; i < data.length; i++) {
      var matchId = Boolean(delTargetId && String(data[i][0] || '').trim() === delTargetId);
      var matchTypeAndName = String(data[i][1] || '').trim().toLowerCase() === delTargetType && 
                             String(data[i][2] || '').trim().toLowerCase() === delTargetSub;
      
      if (matchId || matchTypeAndName) {
        sheet.deleteRow(i + 1);
        invalidateSheetCache('SUBTABS');
        return { success: true, message: 'Subtab deleted successfully.' };
      }
    }
    return { success: false, message: 'Subtab record not found for deletion.' };
  }
  return { success: false, message: 'Invalid subtab operation action.' };
}

function handleUpdateBannerSettings(payload) {
  var isEnabled = (payload.enabled === true || String(payload.enabled).toLowerCase() === 'true' || String(payload.enabled) === '1');
  var stopTime = (payload.stopTime !== undefined && payload.stopTime !== null && String(payload.stopTime).trim() !== '') ? String(payload.stopTime) : '-';

  // Auto-disable if stopTime is already in the past
  if (stopTime !== '-') {
    var stopDate = new Date(stopTime);
    if (!isNaN(stopDate.getTime()) && new Date() > stopDate) {
      isEnabled = false;
    }
  }

  var bannerText = (payload.text !== undefined && payload.text !== null && String(payload.text).trim() !== '') ? sanitizeInput(String(payload.text)) : '-';
  var sameForBoth = (payload.sameForBoth === true || String(payload.sameForBoth).toLowerCase() === 'true' || String(payload.bannerMode || '').toLowerCase().trim() === 'same');
  var bannerMode = sameForBoth ? 'same' : 'different';
  var rawLogoutText = (payload.loggedOutText !== undefined && payload.loggedOutText !== null && String(payload.loggedOutText).trim() !== '')
    ? sanitizeInput(String(payload.loggedOutText))
    : '-';
  var logoutBannerText = sameForBoth ? bannerText : rawLogoutText;
  var startTime = (payload.startTime !== undefined && payload.startTime !== null && String(payload.startTime).trim() !== '') ? String(payload.startTime) : '-';

  upsertSettingsScalarMap({
    'BANNER_ENABLED': isEnabled ? 'true' : 'false',
    'BANNER_TEXT': bannerText,
    'LOGOUT_BANNER_TEXT': logoutBannerText,
    'BANNER_SAME_FOR_BOTH': sameForBoth ? 'true' : 'false',
    'BANNER_MODE': bannerMode,
    'BANNER_START_TIME': startTime,
    'BANNER_STOP_TIME': stopTime
  });

  try { SpreadsheetApp.flush(); } catch (flushErr) {}
  handleLogActivity({
    userId: payload.actorId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'BANNER_TOGGLE',
    details: 'Banner ' + (isEnabled ? 'ENABLED' : 'DISABLED') + ' | Mode: ' + bannerMode + ' | Logged-In: "' + bannerText + '" | Logged-Out: "' + logoutBannerText + '" | Window: ' + startTime + ' to ' + stopTime
  });
  return {
    success: true,
    banner: {
      enabled: isEnabled,
      text: bannerText,
      loggedOutText: logoutBannerText,
      sameForBoth: sameForBoth,
      bannerMode: bannerMode,
      startTime: startTime,
      stopTime: stopTime,
      expired: false
    },
    message: isEnabled
      ? (sameForBoth ? 'Same scrolling banner saved for both Logged-In & Logged-Out users.' : 'Logged-In & Logged-Out scrolling banners saved and active.')
      : 'Banner saved as Disabled (or stop time expired).'
  };
}

function handleUpdateDashboardCustomBanner(payload) {
  var rawSlides = Array.isArray(payload.slides) ? payload.slides : [];
  var cleanSlides = [];
  for (var j = 0; j < Math.min(rawSlides.length, 15); j++) {
    var sl = rawSlides[j] || {};
    var sImg = String(sl.imageUrl || '').trim();
    if (sImg.indexOf('data:image/') === 0) {
      sImg = offloadBase64ImageToDrive_(sImg, 'Dashboard_Banners', 'DashBannerSlide_' + (j + 1)) || '';
    }
    var sTitle = String(sl.title || '').trim();
    var sText = String(sl.text || '').trim();
    if (sImg || sTitle || sText) {
      cleanSlides.push({
        imageUrl: sImg,
        title: sTitle,
        text: sText,
        ctaText: String(sl.ctaText || '').trim(),
        ctaLink: String(sl.ctaLink || '').trim()
      });
    }
  }
  if (cleanSlides.length === 0 && (payload.imageUrl || payload.title || payload.text)) {
    var rootImg = String(payload.imageUrl || '').trim();
    if (rootImg.indexOf('data:image/') === 0) {
      rootImg = offloadBase64ImageToDrive_(rootImg, 'Dashboard_Banners', 'DashBanner') || '';
    }
    cleanSlides.push({
      imageUrl: rootImg,
      title: String(payload.title || '').trim(),
      text: String(payload.text || '').trim(),
      ctaText: String(payload.ctaText || '').trim(),
      ctaLink: String(payload.ctaLink || '').trim()
    });
  }
  var firstSlide = cleanSlides[0] || { imageUrl: '', title: '', text: '', ctaText: '', ctaLink: '' };
  var autoScrollSec = parseInt(payload.autoScrollSeconds || 4, 10);
  if (isNaN(autoScrollSec)) autoScrollSec = 4;
  autoScrollSec = Math.max(2, Math.min(30, autoScrollSec));
  var nowIso = new Date().toISOString();

  var bannerObj = {
    mode: String(payload.mode || 'hidden'),
    scheduleType: String(payload.scheduleType || (payload.targetDate ? 'specific_date' : 'always')),
    targetDate: String(payload.targetDate || ''),
    imageUrl: firstSlide.imageUrl || String(payload.imageUrl || ''),
    title: firstSlide.title || String(payload.title || ''),
    text: firstSlide.text || String(payload.text || ''),
    ctaText: firstSlide.ctaText || String(payload.ctaText || ''),
    ctaLink: firstSlide.ctaLink || String(payload.ctaLink || ''),
    slides: cleanSlides,
    autoScrollSeconds: autoScrollSec,
    updatedAt: nowIso
  };
  var tabRows = [];
  if (cleanSlides.length > 0) {
    for (var si = 0; si < cleanSlides.length; si++) {
      tabRows.push({
        'SlideIndex': si + 1,
        'Mode': bannerObj.mode,
        'ScheduleType': bannerObj.scheduleType,
        'TargetDate': bannerObj.targetDate || '-',
        'AutoScrollSec': autoScrollSec,
        'Title': cleanSlides[si].title || '-',
        'Text': cleanSlides[si].text || '-',
        'ImageUrl': cleanSlides[si].imageUrl || '-',
        'CtaText': cleanSlides[si].ctaText || '-',
        'CtaLink': cleanSlides[si].ctaLink || '-',
        'UpdatedAt': nowIso
      });
    }
  } else {
    tabRows.push({
      'SlideIndex': 1,
      'Mode': bannerObj.mode,
      'ScheduleType': bannerObj.scheduleType,
      'TargetDate': bannerObj.targetDate || '-',
      'AutoScrollSec': autoScrollSec,
      'Title': '-',
      'Text': '-',
      'ImageUrl': '-',
      'CtaText': '-',
      'CtaLink': '-',
      'UpdatedAt': nowIso
    });
  }
  replaceSheetTabularRows('DASHBOARD_BANNERS', tabRows);
  removeSettingsKey('DASHBOARD_CUSTOM_BANNER_JSON');
  handleLogActivity({
    userId: payload.actorId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'DASHBOARD_BANNER_UPDATE',
    details: 'Updated Dashboard Page Banner (Mode: ' + bannerObj.mode + ', Slides: ' + cleanSlides.length + ', Auto-Scroll: ' + autoScrollSec + 's)'
  });
  return { success: true, dashboardCustomBanner: bannerObj, message: 'Dashboard Banner (' + cleanSlides.length + ' slide(s)) saved successfully.' };
}

function handleUpdateMaintenanceSettings(payload) {
  var isEnabled = (payload.enabled === true || String(payload.enabled).toLowerCase() === 'true' || String(payload.enabled) === '1');
  var mode = payload.mode ? String(payload.mode).trim() : 'full_site';
  var message = (payload.message && String(payload.message).trim() !== '')
    ? sanitizeInput(String(payload.message).trim())
    : '🚧 Our Portal Is Currently Undergoing Scheduled Maintenance And Upgrades. Please Check Back Shortly!';
  var workingTabs = Array.isArray(payload.workingTabs) ? payload.workingTabs.join(', ') : (payload.workingTabs || 'dashboard');
  var maintenanceTabs = Array.isArray(payload.maintenanceTabs) ? payload.maintenanceTabs.join(', ') : (payload.maintenanceTabs || '');

  upsertSettingsScalarMap({
    'MAINTENANCE_ENABLED': isEnabled ? 'true' : 'false',
    'MAINTENANCE_MODE': mode,
    'MAINTENANCE_MESSAGE': message,
    'MAINTENANCE_WORKING_TABS': workingTabs,
    'MAINTENANCE_BLOCKED_TABS': maintenanceTabs
  });

  handleLogActivity({
    userId: payload.actorId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'MAINTENANCE_SETTINGS_UPDATE',
    details: 'Maintenance ' + (isEnabled ? 'ENABLED' : 'DISABLED') + ' | Mode: ' + mode + ' | Msg: "' + message + '"'
  });

  return {
    success: true,
    message: isEnabled
      ? 'Maintenance Mode activated (' + mode + ').'
      : 'Maintenance Mode disabled (All tabs normal).'
  };
}

function handleSaveTestHistory(payload) {
  payload = payload || {};
  var historyId = String(payload.historyId || payload.HistoryID || ('TST-' + Date.now())).trim();
  var fastCache = DbConnectionManager.getCache();
  var dedupKey = 'HIST_DEDUP_' + historyId;
  if (fastCache && fastCache.get(dedupKey)) {
    return {
      success: true,
      historyId: historyId,
      deduplicated: true,
      message: 'Test history already recorded.'
    };
  }
  var sheet = getOrCreateSheet('TEST_HISTORY', true);
  
  var timestamp = payload.timestamp || payload.Timestamp || Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  var rawAcc = payload.accuracyPercentage !== undefined ? payload.accuracyPercentage : (payload.AccuracyPercentage !== undefined ? payload.AccuracyPercentage : (payload.accuracy !== undefined ? payload.accuracy : 0));
  var accuracy = parseFloat(rawAcc) || 0;
  var rawTotalMarks = payload.totalMarks !== undefined ? payload.totalMarks : (payload.TotalMarks !== undefined ? payload.TotalMarks : 100);
  var totalMarks = parseFloat(rawTotalMarks) || 100;
  var rawMarksObt = payload.marksObtained !== undefined ? payload.marksObtained : (payload.MarksObtained !== undefined ? payload.MarksObtained : accuracy);
  var marksObtained = parseFloat(rawMarksObt) || 0;

  payload.userId = payload.userId || payload.UserID || 'STUDENT';
  payload.userName = payload.userName || payload.UserName || 'Student';
  payload.examName = payload.examName || payload.ExamName || 'Skill Test';
  payload.passageTitle = payload.passageTitle || payload.PassageTitle || '-';
  payload.date = payload.date || payload.Date || getScriptLocalDate();
  payload.grossSpeed = payload.grossSpeed !== undefined ? payload.grossSpeed : (payload.GrossSpeed !== undefined ? payload.GrossSpeed : 0);
  payload.netSpeed = payload.netSpeed !== undefined ? payload.netSpeed : (payload.NetSpeed !== undefined ? payload.NetSpeed : 0);
  payload.totalWord = payload.totalWord !== undefined ? payload.totalWord : (payload.TotalWord !== undefined ? payload.TotalWord : 0);
  payload.totalCharacter = payload.totalCharacter !== undefined ? payload.totalCharacter : (payload.TotalCharacter !== undefined ? payload.TotalCharacter : 0);
  payload.totalTypedCharacter = payload.totalTypedCharacter !== undefined ? payload.totalTypedCharacter : (payload.TotalTypedCharacter !== undefined ? payload.TotalTypedCharacter : 0);
  payload.totalTypedWords = payload.totalTypedWords !== undefined ? payload.totalTypedWords : (payload.TotalTypedWords !== undefined ? payload.TotalTypedWords : 0);
  payload.totalBackspace = payload.totalBackspace !== undefined ? payload.totalBackspace : (payload.TotalBackspace !== undefined ? payload.TotalBackspace : 0);
  payload.status = payload.status || payload.Status || 'Completed';
  payload.timeUsed = payload.timeUsed || payload.TimeUsed || payload.timeTaken || payload.TimeTaken || '-';
  payload.userTranscription = payload.userTranscription || payload.UserTranscription || payload.typedText || payload.TypedText || '-';
  payload.referenceText = payload.referenceText || payload.ReferenceText || payload.originalText || payload.OriginalText || '-';

  // Cap keystroke rhythm & finger-latency heatmap snapshots safely within Google Sheets cell size limits
  var safeLatencySnapshot = undefined;
  if (payload.keystrokeLatencySnapshot && typeof payload.keystrokeLatencySnapshot === 'object' && !Array.isArray(payload.keystrokeLatencySnapshot)) {
    var cleanLatency = {};
    var latKeys = Object.keys(payload.keystrokeLatencySnapshot).slice(0, 64);
    for (var lk = 0; lk < latKeys.length; lk++) {
      var kName = String(latKeys[lk]).slice(0, 8);
      var kVal = payload.keystrokeLatencySnapshot[latKeys[lk]];
      if (kVal && typeof kVal === 'object') {
        cleanLatency[kName] = {
          count: Math.max(0, Number(kVal.count || 0) || 0),
          totalMs: Math.max(0, Math.round(Number(kVal.totalMs || 0) || 0)),
          errors: Math.max(0, Number(kVal.errors || 0) || 0)
        };
      }
    }
    if (Object.keys(cleanLatency).length > 0) safeLatencySnapshot = cleanLatency;
  }
  var safeIntervalsSnapshot = undefined;
  if (Array.isArray(payload.keystrokeIntervalsSnapshot) && payload.keystrokeIntervalsSnapshot.length > 0) {
    safeIntervalsSnapshot = payload.keystrokeIntervalsSnapshot.slice(-600).map(function(n) {
      return Math.max(0, Math.round(Number(n) || 0));
    });
  }

  var extraHistMeta = {
    materialId: String(payload.materialId || payload.MaterialID || '').trim(),
    userTimeGrossSpeed: payload.userTimeGrossSpeed !== undefined ? payload.userTimeGrossSpeed : (payload.grossSpeed || 0),
    userTimeNetSpeed: payload.userTimeNetSpeed !== undefined ? payload.userTimeNetSpeed : (payload.netSpeed || 0),
    ruleKey: String(payload.ruleKey || payload.evalRuleKey || '').trim(),
    ruleName: String(payload.ruleName || payload.examRule || '').trim(),
    evaluationRules: (payload.evaluationRules && typeof payload.evaluationRules === 'object') ? payload.evaluationRules : undefined,
    verbFormError: Number(payload.verbFormError) || 0,
    singularPluralError: Number(payload.singularPluralError) || 0,
    transpositionErrors: Number(payload.transpositionErrors) || 0,
    homophoneErrors: Number(payload.homophoneErrors) || 0,
    lineSkipDetected: Boolean(payload.lineSkipDetected),
    lineSkipCount: Number(payload.lineSkipCount) || 0,
    proctoringViolations: Number(payload.proctoringViolations) || 0,
    proctoringIntegrityScore: payload.proctoringIntegrityScore !== undefined ? payload.proctoringIntegrityScore : 100,
    focusLossCount: Number(payload.focusLossCount) || 0,
    fullscreenExitCount: Number(payload.fullscreenExitCount) || 0,
    minuteByMinuteSlices: Array.isArray(payload.minuteByMinuteSlices) ? payload.minuteByMinuteSlices : undefined,
    keystrokeLatencySnapshot: safeLatencySnapshot,
    keystrokeIntervalsSnapshot: safeIntervalsSnapshot,
    wordCountRule: payload.wordCountRule || '1word',
    punctRuleMode: payload.punctRuleMode || 'all',
    fullMistakes: Number(payload.fullMistakes !== undefined ? payload.fullMistakes : 0),
    halfMistakes: Number(payload.halfMistakes !== undefined ? payload.halfMistakes : 0),
    totalWeightedMistakes: Number(payload.totalWeightedMistakes !== undefined ? payload.totalWeightedMistakes : (payload.totalErrorCount !== undefined ? payload.totalErrorCount : 0)),
    isCbtExam: Boolean(payload.isCbtExam),
    liveTestId: (function() {
      var rawLt = String(payload.liveTestId || payload.LiveTestID || payload.LiveTestId || '').trim();
      return (rawLt && rawLt !== '-') ? rawLt : '';
    })(),
    isLiveTest: Boolean(
      (payload.liveTestId && String(payload.liveTestId).trim() !== '-') ||
      (payload.LiveTestID && String(payload.LiveTestID).trim() !== '-') ||
      (payload.LiveTestId && String(payload.LiveTestId).trim() !== '-') ||
      payload.isLiveTest === true ||
      payload.IsLiveTest === true ||
      String(payload.isLiveTest || payload.IsLiveTest || '').toLowerCase() === 'true'
    ),
    liveResultDisplayMode: payload.liveResultDisplayMode || 'immediate',
    liveResultPublishTimeMs: Number(payload.liveResultPublishTimeMs) || 0
  };

  var examBatchLabel = sanitizeInput(String(payload.batch || payload.userBatch || 'RP-Trail').trim() || 'RP-Trail');
  var examRuleLabel = sanitizeInput(String(payload.ruleName || payload.examRule || payload.wordCountRule || '-').trim() || '-');
  var baseExamCategoryLabel = Boolean(payload.isCbtExam)
    ? 'CBT MCQ Exam'
    : (String(payload.examCategory || payload.ExamCategory || payload.materialType || payload.sourceType || 'Skill / Typing Test'));
  var examCategoryLabel = extraHistMeta.isLiveTest
    ? (String(baseExamCategoryLabel).toLowerCase().indexOf('live') !== -1 ? baseExamCategoryLabel : ('Live Test (' + baseExamCategoryLabel + ')'))
    : baseExamCategoryLabel;
  var fullMistakesVal = Number(payload.fullMistakes !== undefined ? payload.fullMistakes : ((Number(payload.wrongTyped) || 0) + (Number(payload.wordLeft) || 0) + (Number(payload.extraTyped) || 0) + (Number(payload.verbFormError) || 0) + (Number(payload.singularPluralError) || 0)));
  var halfMistakesVal = Number(payload.halfMistakes !== undefined ? payload.halfMistakes : ((Number(payload.punctuationError || payload.punctuationLeft) || 0) + (Number(payload.capitalError) || 0) + (Number(payload.paraNotChanged) || 0)));
  extraHistMeta.fullMistakes = fullMistakesVal;
  extraHistMeta.halfMistakes = halfMistakesVal;
  if (payload.totalWeightedMistakes === undefined && payload.totalErrorCount === undefined) {
    extraHistMeta.totalWeightedMistakes = Math.round((fullMistakesVal + halfMistakesVal * 0.5) * 100) / 100;
  }
  var speedUnitLabel = Boolean(payload.isCbtExam) ? 'Marks' : 'WPM';
  var resultGradeLabel = accuracy >= 95 ? 'A+ (Excellent)' : (accuracy >= 90 ? 'A (Distinction)' : (accuracy >= 80 ? 'B (Good)' : (accuracy >= 70 ? 'C (Pass)' : 'Needs Improvement')));
  var readableNotesParts = [];
  if (payload.proctoringIntegrityScore !== undefined) readableNotesParts.push('Integrity: ' + payload.proctoringIntegrityScore + '%');
  if (payload.proctoringViolations) readableNotesParts.push('Violations: ' + payload.proctoringViolations);
  if (extraHistMeta.liveTestId) readableNotesParts.push('LiveTestID: ' + extraHistMeta.liveTestId);
  else if (extraHistMeta.isLiveTest) readableNotesParts.push('LiveTestID: LIVE');
  if (payload.lineSkipDetected) readableNotesParts.push('LineSkip: ' + (payload.lineSkipCount || 1));
  var readableHistNotes = readableNotesParts.length ? readableNotesParts.join(' | ') : '-';
  var serializedExtraMeta = '-';
  try {
    serializedExtraMeta = safeSheetCellValue(JSON.stringify(extraHistMeta), 24000);
  } catch (_serErr) {
    serializedExtraMeta = '-';
  }

  var historyHeaders = ensureSheetHeadersCached(sheet, 'TEST_HISTORY');
  if (!historyHeaders || !historyHeaders.length) {
    historyHeaders = SHEET_SCHEMAS['TEST_HISTORY'];
  }
  var historyRowMap = {
    'HistoryID': historyId,
    'UserID': defaultDash(payload.userId),
    'UserName': sanitizeInput(payload.userName),
    'ExamName': sanitizeInput(payload.examName),
    'PassageTitle': sanitizeInput(payload.passageTitle || '-'),
    'TimeDuration': sanitizeInput(payload.timeDuration || '-'),
    'ErrorRelaxed': sanitizeInput(payload.errorRelaxed || '-'),
    'PenaltyWord': sanitizeInput(payload.penaltyWord || '-'),
    'Date': defaultDash(payload.date || payload.typingDate),
    'GrossSpeed': payload.grossSpeed !== undefined ? payload.grossSpeed : 0,
    'NetSpeed': payload.netSpeed !== undefined ? payload.netSpeed : 0,
    'TotalWord': payload.totalWord !== undefined ? payload.totalWord : 0,
    'TotalCharacter': payload.totalCharacter !== undefined ? payload.totalCharacter : 0,
    'TotalTypedCharacter': payload.totalTypedCharacter !== undefined ? payload.totalTypedCharacter : 0,
    'TotalTypedWords': payload.totalTypedWords !== undefined ? payload.totalTypedWords : 0,
    'TotalBackspace': payload.totalBackspace !== undefined ? payload.totalBackspace : 0,
    'AccuracyPercentage': accuracy,
    'ErrorPercentage': payload.errorPercentage !== undefined ? payload.errorPercentage : 0,
    'MarksObtained': marksObtained,
    'TotalMarks': totalMarks,
    'WrongTyped': payload.wrongTyped || 0,
    'WordLeft': payload.wordLeft || 0,
    'ExtraTyped': payload.extraTyped || 0,
    'ParaNotChanged': payload.paraNotChanged || 0,
    'PunctuationError': payload.punctuationError || payload.punctuationLeft || 0,
    'CapitalError': payload.capitalError || 0,
    'Status': defaultDash(payload.status),
    'TimeUsed': defaultDash(payload.timeUsed),
    'UserTranscription': safeSheetCellValue(sanitizeInput(payload.userTranscription || '-'), 45000),
    'ReferenceText': safeSheetCellValue(sanitizeInput(payload.referenceText || '-'), 45000),
    'Timestamp': timestamp,
    'CorrectWords': payload.correctWords !== undefined ? payload.correctWords : 0,
    'ExtraMetaJson': serializedExtraMeta,
    'Batch': examBatchLabel,
    'ExamRule': examRuleLabel,
    'ExamCategory': examCategoryLabel,
    'FullMistakes': fullMistakesVal,
    'HalfMistakes': halfMistakesVal,
    'SpeedUnit': speedUnitLabel,
    'ResultGrade': resultGradeLabel,
    'AdditionalNotes': readableHistNotes,
    'IsCbtExam': Boolean(payload.isCbtExam) ? 'Yes' : 'No',
    'LiveTestID': defaultDash(extraHistMeta.liveTestId || (extraHistMeta.isLiveTest ? 'LIVE' : '-')),
    'ProctoringScore': payload.proctoringIntegrityScore !== undefined ? payload.proctoringIntegrityScore : 100,
    'ProctoringViolations': payload.proctoringViolations || 0,
    'LineSkipCount': payload.lineSkipCount || 0,
    'UserTimeNetSpeed': payload.userTimeNetSpeed !== undefined ? payload.userTimeNetSpeed : (payload.netSpeed || 0)
  };
  var mappedHistoryRow = [];
  for (var hh = 0; hh < historyHeaders.length; hh++) {
    var hCol = String(historyHeaders[hh] || '').trim();
    mappedHistoryRow.push(historyRowMap[hCol] !== undefined ? historyRowMap[hCol] : '-');
  }
  // Fast deduplication guard via CacheService (avoids reading full TEST_HISTORY transcripts on every submission)
  if (fastCache) {
    try { fastCache.put(dedupKey, '1', 600); } catch (_dkErr) {}
  }
  sheet.appendRow(mappedHistoryRow);
  // Persist full CBT question-by-question review in clean tabular CBT_REVIEW_LOG (zero truncation!)
  if (Boolean(payload.isCbtExam) && Array.isArray(payload.cbtQuestionsReview) && payload.cbtQuestionsReview.length > 0) {
    try {
      saveCbtReviewLogTabular_(historyId, payload.cbtQuestionsReview);
    } catch (cbtRevErr) {}
  }
  invalidateSheetCache('TEST_HISTORY');

  var isCbt = String(payload.examName || '').toLowerCase().indexOf('cbt') !== -1 || payload.isCbtExam === true;
  var reqUidStr = String(payload.userId || '').trim();
  var currentMetric = isCbt ? parseFloat(String(marksObtained || 0)) : parseFloat(String(payload.netSpeed || 0));
  var bestCacheKey = reqUidStr ? ('USER_BEST_' + reqUidStr + '_' + (isCbt ? 'CBT' : 'SKILL')) : '';
  var prevBest = 0;
  var prevBestCached = (fastCache && bestCacheKey) ? fastCache.get(bestCacheKey) : null;
  if (prevBestCached !== null && prevBestCached !== '') {
    prevBest = parseFloat(prevBestCached) || 0;
  }
  var isNewHighScore = currentMetric > 0 && currentMetric > prevBest;
  if (isNewHighScore && fastCache && bestCacheKey) {
    try { fastCache.put(bestCacheKey, String(currentMetric), 21600); } catch (_bkErr) {}
  }

  var highScoreSuffix = isNewHighScore
    ? (' | 🏆 New Personal Best (' + (isCbt ? (marksObtained + '/' + totalMarks + ' Marks') : ((payload.netSpeed || 0) + ' Net WPM')) + ')')
    : '';
  handleLogActivity({
    userId: payload.userId || 'GUEST',
    userName: payload.userName || 'Student',
    activityType: isNewHighScore ? 'HIGH_SCORE_RECORD_BROKEN' : 'TEST_GIVEN',
    details: 'Submitted "' + (payload.examName || '-') + '" | Net Speed: ' + (payload.netSpeed || 0) + ' WPM | Accuracy: ' + accuracy + '% | Marks: ' + marksObtained + '/' + totalMarks + ' | Status: ' + (payload.status || '-') + highScoreSuffix
  });
  
  // Official Scorecard PDF Email is dispatched strictly on user demand via handleSendScorecardPdf (never automatically on submit)
  try {
    if (payload.explicitUserEmailRequest === true && payload.sendResultPdf === true) {
      var autoUsers = getSheetData('USERS');
      var matchedUser = null;
      for (var ui = 0; ui < autoUsers.length; ui++) {
        if (String(autoUsers[ui].UserID || '') === String(payload.userId || '')) {
          matchedUser = autoUsers[ui];
          break;
        }
      }
      var studentEmailAuto = String(payload.userEmail || (matchedUser && matchedUser.Email) || '').trim();
      var studentBatchAuto = String(payload.batch || (matchedUser && matchedUser.Batch) || '').trim();
      var shouldSendEmailPdf = Boolean(studentEmailAuto && studentEmailAuto.indexOf('@') > 0);
      if (shouldSendEmailPdf) {
        var autoPdfName = 'RP_Skill_Scorecard_' + String(payload.passageTitle || payload.examName || 'Exam').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 42) + '.pdf';
        var autoPdfBlob = buildScorecardPdfBlob_({
          userName: payload.userName || (matchedUser && matchedUser.Name) || 'Student',
          userId: payload.userId || '',
          batch: studentBatchAuto || 'General',
          examName: payload.examName || '-',
          passageTitle: payload.passageTitle || payload.examName || '-',
          dateVal: Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'dd MMM yyyy, hh:mm a'),
          status: payload.status || '-',
          accuracy: accuracy,
          netSpeed: payload.netSpeed || 0,
          grossSpeed: payload.grossSpeed || 0,
          timeDuration: payload.timeDuration || '-',
          timeTaken: payload.timeTaken || '-',
          isCbtExam: isCbt,
          marksObtained: marksObtained,
          totalMarks: totalMarks,
          referenceText: payload.referenceText || '',
          userTranscription: payload.userTranscription || ''
        }, '', String(payload.scorecardHtml || ''), autoPdfName);

        if (autoPdfBlob) {
          try {
            var autoGreet = buildRoleTaggedGreetingParts_(studentEmailAuto, payload.userName || 'Student', '');
            MailApp.sendEmail({
              to: studentEmailAuto,
              subject: 'RP Skill Official Scorecard PDF: ' + (payload.passageTitle || payload.examName || 'Exam') + ' (' + accuracy + '% Accuracy)',
              body: autoGreet.plainLine + '\n\nPlease find attached your official color-coded RP Skill | Ranjan Pathshala Detailed Scorecard PDF.\n\nExercise: ' + (payload.passageTitle || payload.examName || '-') + '\nRule: ' + (payload.examName || '-') + '\nAccuracy: ' + accuracy + '%\nNet Speed: ' + (payload.netSpeed || 0) + ' WPM\nStatus: ' + (payload.status || '-') + '\n\nBest Regards,\nRP Skill | Ranjan Pathshala',
              htmlBody: '<div style="font-family:Arial,sans-serif;color:#0f172a;max-width:600px;">' + autoGreet.htmlBanner + '<div style="background:linear-gradient(135deg,#1e1b4b,#2563eb,#0d9488);color:#fff;padding:16px 20px;border-radius:10px;"><h2 style="margin:0;font-size:18px;">RP Skill | Ranjan Pathshala</h2><p style="margin:4px 0 0;font-size:13px;opacity:0.9;">Official Color-Coded Scorecard PDF Attached</p></div><p style="margin-top:14px;">Your test <strong>' + escapeTelegramHtml(payload.passageTitle || payload.examName || '-') + '</strong> has been evaluated. Your official color-coded Detailed Scorecard PDF is attached to this email.</p><p><strong>Status:</strong> ' + escapeTelegramHtml(payload.status || '-') + ' | <strong>Accuracy:</strong> ' + accuracy + '% | <strong>Net Speed:</strong> ' + (payload.netSpeed || 0) + ' WPM</p></div>',
              attachments: [autoPdfBlob]
            });
          } catch (_autoMailErr) {}
        }
      }
    }
  } catch (_pdfDispatchErr) {}

  return {
    success: true,
    historyId: historyId,
    message: 'Test history saved successfully.',
    isNewHighScore: isNewHighScore,
    previousBest: prevBest,
    newRecordValue: currentMetric
  };
}

function handleGetTestHistory(payload) {
  payload = payload || {};
  var userId = payload.userId;
  var historyList = getSheetData('TEST_HISTORY');
  var daysWindow = Math.max(0, parseInt(payload.daysWindow || 0, 10) || 0);
  var startDateStr = String(payload.startDate || '').trim();
  var endDateStr = String(payload.endDate || '').trim();
  var sinceDateMs = 0;
  var untilDateMs = 0;

  if (startDateStr) {
    var parsedStart = new Date(startDateStr.length === 10 ? (startDateStr + 'T00:00:00') : startDateStr).getTime();
    if (!isNaN(parsedStart)) sinceDateMs = parsedStart;
  } else if (payload.sinceDate) {
    var parsedSince = new Date(payload.sinceDate).getTime();
    if (!isNaN(parsedSince)) sinceDateMs = parsedSince;
  } else if (daysWindow > 0) {
    sinceDateMs = Date.now() - daysWindow * 24 * 60 * 60 * 1000;
  }

  if (endDateStr) {
    var parsedEnd = new Date(endDateStr.length === 10 ? (endDateStr + 'T23:59:59.999') : endDateStr).getTime();
    if (!isNaN(parsedEnd)) untilDateMs = parsedEnd;
  }

  var extractHistoryDateIso = function(rawVal) {
    if (!rawVal) return '';
    if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
      return Utilities.formatDate(rawVal, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
    }
    var s = String(rawVal).trim();
    var m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    var d = new Date(s);
    if (!isNaN(d.getTime())) {
      return Utilities.formatDate(d, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
    }
    return '';
  };

  var userHistory = historyList.filter(function(h) {
    if (String(h.UserID) !== String(userId)) return false;
    var rawDate = h.Date || h.Timestamp || '';
    if (startDateStr || endDateStr) {
      var rowIso = extractHistoryDateIso(rawDate);
      if (rowIso) {
        if (startDateStr && rowIso < startDateStr.slice(0, 10)) return false;
        if (endDateStr && rowIso > endDateStr.slice(0, 10)) return false;
      } else {
        var tsFallback = new Date(rawDate || 0).getTime();
        if (isNaN(tsFallback)) return false;
        if (sinceDateMs && tsFallback < sinceDateMs) return false;
        if (untilDateMs && tsFallback > untilDateMs) return false;
      }
    } else if (sinceDateMs && !isNaN(sinceDateMs)) {
      var ts = new Date(rawDate || 0).getTime();
      if (isNaN(ts) || ts < sinceDateMs) return false;
    }
    return true;
  }).reverse();

  var totalCount = userHistory.length;
  var limit = Math.min(1000, Math.max(20, parseInt(payload.limit || payload.pageSize || 200, 10) || 200));
  var hasCursor = payload.cursor !== undefined && payload.cursor !== null && payload.cursor !== '';
  var page = Math.max(1, parseInt(payload.page || 1, 10) || 1);
  var start = hasCursor ? Math.max(0, parseInt(payload.cursor, 10) || 0) : ((page - 1) * limit);
  var pagedHistory = userHistory.slice(start, start + limit).map(function(h) {
    var isCbtRec = String(h.IsCbtExam || '').toLowerCase() === 'yes' || String(h.ExamName || '').toLowerCase().indexOf('cbt') !== -1;
    if (isCbtRec && !h.isCbtExam) {
      var c = {};
      for (var hk in h) c[hk] = h[hk];
      c.isCbtExam = true;
      return c;
    }
    return h;
  });

  var hasMore = (start + pagedHistory.length) < totalCount;
  var nextCursor = hasMore ? (start + pagedHistory.length) : null;

  return {
    success: true,
    historyList: pagedHistory,
    totalCount: totalCount,
    page: page,
    limit: limit,
    totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    daysWindow: daysWindow,
    startDate: startDateStr,
    endDate: endDateStr,
    hasMore: hasMore,
    nextCursor: nextCursor
  };
}

function handleSendCommunityJoinInvites(payload) {
  payload = payload || {};
  var verifiedUid = String(payload._verifiedUserId || '').trim();
  var verifiedRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaff = verifiedRole === 'admin' || verifiedRole === 'superadmin';
  var userId = sanitizeInput(String(payload.userId || verifiedUid || '').trim());
  var userName = sanitizeInput(String(payload.userName || 'Student').trim());
  var email = String(payload.email || '').trim().toLowerCase();
  var reason = sanitizeInput(String(payload.reason || 'batch_join').trim());
  var invites = Array.isArray(payload.invites) ? payload.invites : [];

  var escHtml = function(val) {
    return String(val || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  if (!isStaff) {
    var resolvedOwnEmail = '';
    if (verifiedUid) {
      try {
        var usersList = getSheetData('USERS');
        for (var ui = 0; ui < usersList.length; ui++) {
          if (String(usersList[ui].UserID || '').trim() === verifiedUid) {
            resolvedOwnEmail = String(usersList[ui].Email || '').trim().toLowerCase();
            break;
          }
        }
      } catch (uErr) {}
    }
    email = resolvedOwnEmail;
  }

  var isAllowedCommunityLink = function(urlStr) {
    var s = String(urlStr || '').trim();
    if (!/^https:\/\//i.test(s)) return false;
    var m = s.match(/^https:\/\/([^\/:?#]+)/i);
    var host = m && m[1] ? m[1].toLowerCase() : '';
    return (
      host === 't.me' || host.endsWith('.t.me') ||
      host === 'telegram.me' || host === 'telegram.dog' ||
      host === 'chat.whatsapp.com' || host === 'wa.me' ||
      host === 'whatsapp.com' || host.endsWith('.whatsapp.com') ||
      host === 'youtube.com' || host === 'www.youtube.com' || host === 'youtu.be'
    );
  };

  var validInvites = [];
  for (var i = 0; i < invites.length && validInvites.length < 12; i++) {
    var inv = invites[i] || {};
    var link = String(inv.link || '').trim();
    if (!link || !/^https?:\/\//i.test(link)) continue;
    if (!isStaff && !isAllowedCommunityLink(link)) continue;
    validInvites.push({
      platform: sanitizeInput(String(inv.platform || 'Community').trim()),
      scope: sanitizeInput(String(inv.scope || inv.batchName || 'Official Group').trim()),
      link: link
    });
  }

  if (validInvites.length === 0) {
    return { success: true, dispatched: 0, message: 'No active community links to dispatch.' };
  }

  if (!isStaff && verifiedUid) {
    try {
      var invRateKey = 'COMM_INV_CD_' + verifiedUid;
      var sc = CacheService.getScriptCache();
      if (sc.get(invRateKey)) {
        return { success: true, dispatched: validInvites.length, emailSent: false, message: 'Community invite email was recently sent.' };
      }
      sc.put(invRateKey, '1', 600);
    } catch (_cdErr) {}
  }

  var emailSent = false;
  if ((isStaff || verifiedUid) && email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    try {
      var listItemsHtml = validInvites.map(function(item) {
        return '<li style="margin:8px 0;"><strong>' + escHtml(item.platform) + ' (' + escHtml(item.scope) + '):</strong> <a href="' + escHtml(item.link) + '" style="color:#2563eb;font-weight:700;">Join Channel</a></li>';
      }).join('');
      var invGreet = buildRoleTaggedGreetingParts_(email, userName, '');
      var htmlBody =
        '<div style="font-family:Arial,sans-serif;max-width:580px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">' +
          invGreet.htmlBanner +
          '<h2 style="margin:0 0 10px 0;color:#1d4ed8;">RP Skill &amp; Ranjan Pathshala — Official Community Invites</h2>' +
          '<p style="margin:0 0 12px 0;font-size:13.5px;color:#334155;">Here are your official Telegram / WhatsApp group links for live test updates, batch announcements, and daily dictation notices:</p>' +
          '<ul style="padding-left:18px;font-size:13.5px;">' + listItemsHtml + '</ul>' +
          '<p style="margin:14px 0 0 0;font-size:12px;color:#64748b;">Regards,<br><strong>RP Skill &amp; Ranjan Pathshala Portal</strong></p>' +
        '</div>';
      MailApp.sendEmail({
        to: email,
        subject: 'Official Batch Community Links — RP Skill & Ranjan Pathshala',
        body: invGreet.plainLine + '\n\nPlease check your official RP Skill & Ranjan Pathshala community links inside this email.',
        htmlBody: htmlBody
      });
      emailSent = true;
    } catch (mailErr) {
      emailSent = false;
    }
  }

  try {
    handleLogActivity({
      userId: userId || 'SYSTEM',
      userName: userName,
      activityType: 'COMMUNITY_INVITE_DISPATCH',
      details: 'Dispatched ' + validInvites.length + ' community link(s) (' + reason + ', emailSent=' + emailSent + ')'
    });
  } catch (logErr) {}

  return {
    success: true,
    dispatched: validInvites.length,
    emailSent: emailSent,
    message: emailSent ? 'Community join links sent to email.' : 'Community links recorded.'
  };
}

function handleSaveEvaluationRules(payload) {
  var ruleKey = String(payload.ruleKey || '').trim();
  var ruleJson = String(payload.ruleJson || '');
  if (!ruleKey) {
    return { success: false, message: 'Exam Rule key is required.' };
  }
  
  var sheet = getOrCreateSheet('EVALUATION_RULES');
  
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    var existingKey = String(data[i][0]).trim();
    if (existingKey.toLowerCase() === ruleKey.toLowerCase()) {
      if (!ruleJson || ruleJson === '') {
        sheet.deleteRow(i + 1);
        invalidateSheetCache('EVALUATION_RULES');
        handleLogActivity({
          userId: payload.actorId || 'ADMIN',
          userName: payload.actorName || 'Admin/Superadmin',
          activityType: 'RULE_DELETED',
          details: 'Deleted evaluation rule [' + ruleKey + ']'
        });
        return { success: true, message: 'Evaluation rule deleted successfully.' };
      }
      sheet.getRange(i + 1, 1).setValue(ruleKey); 
      sheet.getRange(i + 1, 2).setValue(ruleJson);
      invalidateSheetCache('EVALUATION_RULES');
      handleLogActivity({
        userId: payload.actorId || 'ADMIN',
        userName: payload.actorName || 'Admin/Superadmin',
        activityType: 'RULE_UPDATE',
        details: 'Updated evaluation rule [' + ruleKey + ']'
      });
      return { success: true, message: 'Exam Evaluation rule updated successfully.' };
    }
  }
  
  if (ruleJson && ruleJson !== '') {
    sheet.appendRow([ruleKey, ruleJson]);
  }
  invalidateSheetCache('EVALUATION_RULES');
  handleLogActivity({
    userId: payload.actorId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'RULE_UPDATE',
    details: 'Created evaluation rule [' + ruleKey + ']'
  });
  return { success: true, message: 'Exam Evaluation rule saved successfully.' };
}

function handleGetEvaluationRules(payload) {
  var rulesList = getSheetData('EVALUATION_RULES');
  var rulesMap = {};
  for (var i = 0; i < rulesList.length; i++) {
    try {
      var rKey = String(rulesList[i].RuleKey).trim();
      if (rKey && rKey !== '-' && rulesList[i].RuleJson && rulesList[i].RuleJson !== '-') {
        rulesMap[rKey] = JSON.parse(rulesList[i].RuleJson);
      }
    } catch (e) {}
  }
  return { success: true, rulesMap: rulesMap };
}

function buildAdminContactsFromUsersList(usersList, filterBatchesLower) {
  var list = Array.isArray(usersList) ? usersList : getSheetData('USERS');
  var settings = getSheetData('SETTINGS');
  var monitorsMap = parseBatchMonitorsSettings(settings);
  var monitorByUserId = {};
  for (var batchKey in monitorsMap) {
    if (!monitorsMap.hasOwnProperty(batchKey)) continue;
    var bLower = String(batchKey || '').trim().toLowerCase();
    if (Array.isArray(filterBatchesLower) && filterBatchesLower.length > 0) {
      if (filterBatchesLower.indexOf(bLower) === -1) continue;
    }
    var batchMonList = normalizeBatchMonitorsEntry(monitorsMap[batchKey]);
    for (var mi = 0; mi < batchMonList.length; mi++) {
      var mInfo = batchMonList[mi];
      var mUid = String(mInfo.userId || '').trim();
      if (mUid) {
        if (!monitorByUserId[mUid]) {
          monitorByUserId[mUid] = {
            batches: [],
            designation: mInfo.designation || mInfo.monitorType || 'Batch Monitor',
            fallbackName: mInfo.userName || mInfo.name || '',
            fallbackEmail: mInfo.email || '',
            fallbackMobile: mInfo.mobile || ''
          };
        }
        if (monitorByUserId[mUid].batches.indexOf(batchKey) === -1) {
          monitorByUserId[mUid].batches.push(batchKey);
        }
      }
    }
  }

  var contacts = [];
  var addedMonitorUids = {};
  for (var u = 0; u < list.length; u++) {
    var statusVal = String(list[u].Status || 'active').toLowerCase().trim();
    if (statusVal === 'blocked') continue;
    var uid = defaultDash(list[u].UserID);
    var r = String(list[u].Role || '').toLowerCase().trim();
    if (isPrimarySuperadminEmail(list[u].Email)) {
      r = 'superadmin';
    }
    var monEntry = monitorByUserId[uid] || null;
    if (r === 'superadmin' || r === 'admin' || monEntry) {
      var cleanRole = (r === 'superadmin' || r === 'admin') ? r : 'monitor';
      var rawName = String(list[u].Name || '').trim();
      var rawEmail = String(list[u].Email || '').trim();
      var rawMobile = String(list[u].Mobile || '').trim();
      var rawBatch = String(list[u].Batch || '').trim();
      var cleanBatch = (rawBatch && rawBatch !== '-' && rawBatch !== 'undefined') ? rawBatch : 'RP-Trail';
      var cleanName = (rawName && rawName !== '-' && rawName !== 'undefined')
        ? rawName
        : (cleanRole === 'superadmin' ? 'Superadmin' : (cleanRole === 'admin' ? 'Administrator' : ('Batch Monitor (' + cleanBatch + ')')));
      var cleanEmail = (rawEmail && rawEmail !== '-' && rawEmail.indexOf('@') !== -1)
        ? rawEmail
        : '';
      var cleanMobile = (rawMobile && rawMobile !== '-' && rawMobile.replace(/\D/g, '').length >= 10)
        ? rawMobile.replace(/\D/g, '').slice(-10)
        : '';
      var cleanDesignation = monEntry && monEntry.designation && monEntry.designation !== '-'
        ? monEntry.designation
        : (cleanRole === 'superadmin'
            ? 'Founder, Chief Superadmin & Principal Shorthand Instructor'
            : (cleanRole === 'admin' ? 'Academic & CBT Examination Administrator' : 'Appointed Batch Monitor & Peer Mentor'));

      var assignedMonBatches = (monEntry && Array.isArray(monEntry.batches) && monEntry.batches.length)
        ? monEntry.batches
        : (cleanRole === 'monitor' ? [cleanBatch] : ['All Institute Batches']);

      contacts.push({
        userId: (uid && uid !== '-') ? uid : ('OFC-' + (u + 1)),
        name: cleanName,
        email: cleanEmail,
        mobile: cleanMobile,
        role: cleanRole,
        isBatchMonitor: Boolean(monEntry),
        monitoredBatches: assignedMonBatches,
        assignedBatch: assignedMonBatches.join(', '),
        monitorDesignation: cleanDesignation,
        designation: cleanDesignation,
        department: cleanRole === 'superadmin' ? 'Directorate & Supreme Examination Cell' : (cleanRole === 'admin' ? 'Academic Operations & Evaluation Desk' : ('Batch Monitor — ' + assignedMonBatches.join(', '))),
        officeHours: '08:00 AM – 09:00 PM IST (Mon–Sun)',
        batch: assignedMonBatches.join(', '),
        status: statusVal || 'active',
        fromGoogleSheet: true,
        verified: true
      });

      if (monEntry && cleanRole !== 'monitor') {
        // If an Admin/Superadmin is ALSO appointed as the Batch Monitor for the student's batch, include a dedicated Batch Monitor entry for that batch
        contacts.push({
          userId: uid,
          name: cleanName,
          email: cleanEmail,
          mobile: cleanMobile,
          role: 'monitor',
          isBatchMonitor: true,
          isMyBatchMonitor: true,
          monitoredBatches: monEntry.batches,
          assignedBatch: monEntry.batches.join(', '),
          monitorDesignation: monEntry.designation || 'Assigned Batch Monitor',
          designation: monEntry.designation || 'Assigned Batch Monitor',
          department: 'Batch Monitor — ' + monEntry.batches.join(', '),
          officeHours: '08:00 AM – 09:00 PM IST (Mon–Sun)',
          batch: monEntry.batches.join(', '),
          status: 'active',
          fromGoogleSheet: true,
          verified: true
        });
      }
      if (monEntry) addedMonitorUids[uid] = true;
    }
  }

  for (var remUid in monitorByUserId) {
    if (!addedMonitorUids[remUid]) {
      var mObj = monitorByUserId[remUid];
      contacts.push({
        userId: remUid,
        name: mObj.fallbackName || ('Batch Monitor (' + mObj.batches.join(', ') + ')'),
        email: mObj.fallbackEmail || '-',
        mobile: mObj.fallbackMobile || '-',
        role: 'monitor',
        isBatchMonitor: true,
        isMyBatchMonitor: true,
        monitoredBatches: mObj.batches,
        assignedBatch: mObj.batches.join(', '),
        monitorDesignation: mObj.designation || 'Assigned Batch Monitor',
        designation: mObj.designation || 'Assigned Batch Monitor',
        department: 'Batch Monitor — ' + mObj.batches.join(', '),
        officeHours: '08:00 AM – 09:00 PM IST (Mon–Sun)',
        batch: mObj.batches.join(', '),
        status: 'active',
        fromGoogleSheet: true,
        verified: true
      });
    }
  }

  contacts.sort(function(a, b) {
    var rank = { monitor: 1, superadmin: 2, admin: 3 };
    var ra = rank[a.role] || 4;
    var rb = rank[b.role] || 4;
    if (ra === rb) return String(a.name).localeCompare(String(b.name));
    return ra - rb;
  });
  return contacts;
}

function handleGetHelpContacts(payload) {
  var usersList = getSheetData('USERS');
  var settings = getSheetData('SETTINGS');
  var reqUid = payload && (payload._verifiedUserId || payload.userId || payload.authUserId) ? String(payload._verifiedUserId || payload.userId || payload.authUserId).trim() : '';
  var reqRole = String((payload && payload._verifiedRole) || '').toLowerCase().trim();
  var reqBatchStr = '';

  if (reqUid) {
    for (var i = 0; i < usersList.length; i++) {
      if (String(usersList[i].UserID || '').trim() === reqUid) {
        if (!reqRole) reqRole = String(usersList[i].Role || 'user').toLowerCase().trim();
        var sheetBatch = String(usersList[i].Batch || '').trim();
        if (sheetBatch && sheetBatch !== '-') {
          reqBatchStr = sheetBatch;
        }
        break;
      }
    }
  }
  if (!reqBatchStr && payload && payload.userBatch) {
    reqBatchStr = String(payload.userBatch).trim();
  }

  var isAdminRequester = (reqRole === 'admin' || reqRole === 'superadmin');
  var filterBatchesLower = reqBatchStr
    ? reqBatchStr.split(',').map(function(b) {
        var t = String(b || '').trim().toLowerCase();
        if (!t || t === '-' || t === 'general batch' || t === 'free tier') return 'rp-trail';
        return t;
      }).filter(Boolean)
    : ['rp-trail'];

  var adminContacts = buildAdminContactsFromUsersList(usersList, isAdminRequester ? [] : filterBatchesLower);
  // Strictly strip any monitor contact that does not match the non-admin user's enrolled batch(es)
  if (!isAdminRequester) {
    adminContacts = adminContacts.filter(function(c) {
      if (!c) return false;
      var cRole = String(c.role || '').toLowerCase();
      if (cRole !== 'monitor' && !c.isBatchMonitor) return true;
      var mBatches = Array.isArray(c.monitoredBatches) ? c.monitoredBatches : (c.assignedBatch ? [String(c.assignedBatch)] : []);
      return mBatches.some(function(mb) {
        return filterBatchesLower.indexOf(String(mb || '').trim().toLowerCase()) !== -1;
      });
    });
  }

  var allBatchMonitors = parseBatchMonitorsSettings(settings);
  var filteredBatchMonitors = {};
  if (isAdminRequester) {
    filteredBatchMonitors = allBatchMonitors;
  } else {
    for (var bKey in allBatchMonitors) {
      if (filterBatchesLower.indexOf(String(bKey || '').trim().toLowerCase()) !== -1) {
        filteredBatchMonitors[bKey] = allBatchMonitors[bKey];
      }
    }
  }

  return {
    success: true,
    adminContacts: adminContacts,
    batchMonitors: filteredBatchMonitors,
    userBatches: filterBatchesLower
  };
}

function handleSubmitOutlineRequest(payload) {
  var wordRaw = sanitizeInput(String(payload.word || payload.title || '').trim());
  if (!wordRaw) {
    return { success: false, message: 'Please enter a valid word or phrase for the outline request.' };
  }
  var wordLower = wordRaw.toLowerCase();
  var allMats = getSheetData('MATERIALS');
  for (var i = 0; i < allMats.length; i++) {
    var m = allMats[i];
    if (isTypeMatch(m.Type, 'word')) {
      var mTitle = String(m.Title || '').trim().toLowerCase();
      if (mTitle === wordLower) {
        return {
          success: false,
          alreadyExists: true,
          existingItem: m,
          existingMaterial: m,
          message: 'The word "' + wordRaw + '" is already available in the Words & Outlines tab!'
        };
      }
    }
  }

  var verifiedRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isStaff = (verifiedRole === 'admin' || verifiedRole === 'superadmin');
  var userId = isStaff
    ? String(payload.userId || payload._verifiedUserId || payload.authUserId || 'STUDENT').trim()
    : String(payload._verifiedUserId || payload.userId || payload.authUserId || 'STUDENT').trim();
  var userName = sanitizeInput(String(payload.userName || 'Batch Student').trim());
  var userBatch = sanitizeInput(String(payload.batch || payload.userBatch || 'RP-Trail').trim());

  var fbSheet = getOrCreateSheet('FEEDBACK');
  var fbId = 'FB-OUTLINE-' + Date.now();
  appendMappedSheetRow(fbSheet, 'FEEDBACK', {
    'ID': fbId,
    'UserID': userId,
    'UserName': userName,
    'Category': 'Outline Query',
    'Message': 'Shorthand Outline Request for Word: "' + wordRaw + '" (Batch: ' + userBatch + ')',
    'SubmittedDate': new Date().toISOString(),
    'AdminResponse': '-'
  });
  invalidateSheetCache('FEEDBACK');

  handleLogActivity({
    userId: userId,
    userName: userName,
    activityType: 'WORD_OUTLINE_REQUEST',
    details: 'Requested Pitman Shorthand Outline for word "' + wordRaw + '" (' + userBatch + ')'
  });

  return {
    success: true,
    alreadyExists: false,
    word: wordRaw,
    requestId: fbId,
    status: 'Pending Review',
    routedTo: 'Faculty Outline Queue (Admin → Feedback & Batch Monitor Desk)',
    answeredBy: 'Admin, Superadmin, or Batch Monitor',
    message: 'Word "' + wordRaw + '" submitted to the Faculty Outline Queue! Your Batch Monitor, Admin, or Superadmin will answer it and publish the outline right here.'
  };
}

function handleGetOutlineRequests(payload) {
  var requesterId = String(payload._verifiedUserId || payload.userId || payload.authUserId || '').trim();
  var requesterRole = String(payload._verifiedRole || payload.role || payload.userRole || '').toLowerCase().trim();
  var isStaff = (requesterRole === 'admin' || requesterRole === 'superadmin' || requesterRole === 'instructor');
  var isMonitor = false;
  if (!isStaff && requesterId) {
    try {
      var settings = getSheetData('SETTINGS');
      var mMap = parseBatchMonitorsSettings(settings);
      var keys = Object.keys(mMap);
      for (var k = 0; k < keys.length; k++) {
        if (isUserInBatchMonitorsList(mMap[keys[k]], requesterId)) {
          isMonitor = true;
          break;
        }
      }
    } catch (e) {}
  }

  var fbRows = getSheetData('FEEDBACK');
  var results = [];
  for (var i = fbRows.length - 1; i >= 0; i--) {
    var r = fbRows[i];
    if (String(r.Category || '').trim() !== 'Outline Query') continue;
    var rUid = String(r.UserID || '').trim();
    if (!isStaff && !isMonitor && requesterId && rUid !== requesterId) continue;

    var rawMsg = String(r.Message || '');
    var wordMatch = rawMsg.match(/Word:\s*"([^"]+)"/i);
    var batchMatch = rawMsg.match(/\(Batch:\s*([^)]+)\)/i);
    var replyText = String(r.AdminResponse || r.AdminReply || '').trim();
    var isAnswered = Boolean(replyText && replyText !== '-');
    var imgMatch = replyText.match(/Outline Image:\s*(https?:\/\/\S+)/i);
    var parsedImgUrl = imgMatch ? imgMatch[1].trim() : '';
    var ticketId = String(r.ID || r.FeedbackID || ('OUT-' + i));
    var studentName = String(r.UserName || 'Student');
    var submittedDate = String(r.SubmittedDate || r.Date || '');

    results.push({
      id: ticketId,
      requestId: ticketId,
      userId: rUid,
      requestedById: rUid,
      userName: studentName,
      requestedBy: studentName,
      requestedByName: studentName,
      studentName: studentName,
      word: wordMatch ? wordMatch[1] : rawMsg.replace(/^Shorthand Outline Request for Word:\s*/i, '').trim(),
      batch: batchMatch ? batchMatch[1] : 'RP-Trail',
      message: rawMsg,
      date: submittedDate,
      status: isAnswered ? 'Answered' : 'Pending Review',
      answer: isAnswered ? replyText : '',
      answerNote: isAnswered ? replyText : '',
      replyNote: isAnswered ? replyText : '',
      outlineImageUrl: parsedImgUrl,
      routedTo: 'Admin Feedback & Batch Monitor Outline Desk',
      answeredBy: 'Admin / Superadmin / Batch Monitor',
      answeredByRole: 'Admin / Superadmin / Batch Monitor'
    });
  }

  return {
    success: true,
    canAnswer: Boolean(isStaff || isMonitor),
    requests: results
  };
}

function handleResolveOutlineRequest(payload) {
  var requestId = String(payload.requestId || payload.id || payload.feedbackId || '').trim();
  var answerText = sanitizeInput(String(payload.answerNote || payload.replyNote || payload.answer || payload.reply || '').trim());
  var wordText = sanitizeInput(String(payload.word || '').trim());
  var outlineImageUrl = String(payload.outlineImageUrl || payload.imageUrl || '').trim();
  var publishToLibrary = Boolean(payload.publishToDictionary || payload.publishToLibrary);
  var resolverId = String(payload._verifiedUserId || payload.userId || payload.authUserId || '').trim();
  var resolverName = sanitizeInput(String(payload.repliedByName || payload.requesterName || payload.userName || 'Faculty').trim());
  var resolverRole = String(payload._verifiedRole || payload.repliedByRole || payload.role || payload.userRole || '').toLowerCase().trim();

  var isStaff = (resolverRole === 'admin' || resolverRole === 'superadmin' || resolverRole === 'instructor');
  var isMonitor = false;
  if (!isStaff && resolverId) {
    try {
      var settings = getSheetData('SETTINGS');
      var mMap = parseBatchMonitorsSettings(settings);
      var keys = Object.keys(mMap);
      for (var k = 0; k < keys.length; k++) {
        if (isUserInBatchMonitorsList(mMap[keys[k]], resolverId)) {
          isMonitor = true;
          break;
        }
      }
    } catch (e) {}
  }

  if (!isStaff && !isMonitor) {
    return { success: false, message: 'Permission Denied: Only Admin, Superadmin, or Batch Monitors can answer outline requests.' };
  }
  if (!requestId || (!answerText && !outlineImageUrl)) {
    return { success: false, message: 'Request ID and an outline explanation or image URL are required.' };
  }

  var fbSheet = getOrCreateSheet('FEEDBACK');
  var data = fbSheet.getDataRange().getValues();
  var updated = false;
  var formattedReply = '[' + resolverName + ' (' + (isStaff ? 'Faculty/Admin' : 'Batch Monitor') + ')]: ' + (answerText || 'Outline image provided') + (outlineImageUrl ? (' | Outline Image: ' + outlineImageUrl) : '');
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === requestId) {
      if (!wordText) {
        var rowMsg = String(data[i][4] || '');
        var wm = rowMsg.match(/Word:\s*"([^"]+)"/i);
        if (wm && wm[1]) wordText = wm[1].trim();
      }
      setRowNamedColumns(fbSheet, 'FEEDBACK', i + 1, { 'AdminResponse': formattedReply });
      updated = true;
      break;
    }
  }
  invalidateSheetCache('FEEDBACK');

  if (!updated) {
    return { success: false, message: 'Outline request ticket not found.' };
  }

  var publishedMaterialId = '';
  if (publishToLibrary && wordText) {
    try {
      var matSheet = getOrCreateSheet('MATERIALS');
      ensureSheetHeadersCached(matSheet, 'MATERIALS');
      publishedMaterialId = 'WORD-' + Date.now();
      var todayStr = getScriptLocalDate();
      var matHeaders = matSheet.getLastColumn() > 0
        ? matSheet.getRange(1, 1, 1, matSheet.getLastColumn()).getValues()[0]
        : SHEET_SCHEMAS['MATERIALS'];
      var matMap = {
        'ID': publishedMaterialId,
        'Type': 'word',
        'Subtab': 'Faculty Answered Outlines',
        'Category': 'Words & Outlines',
        'Title': wordText,
        'ContentOrUrl': outlineImageUrl || answerText,
        'ThumbnailUrl': outlineImageUrl || '-',
        'LogoUrl': '-',
        'AccessLevel': 'public',
        'UploadedDate': todayStr,
        'Medium': 'English',
        'Difficulty': 'Standard',
        'ExamDate': '-',
        'TimeLimit': '-',
        'TargetBatch': 'ALL',
        'Description': answerText || ('Answered by ' + resolverName),
        'CbtEvalRule': '-',
        'QuestionsCount': '-',
        'AudioStartTime': '-',
        'AudioEndTime': '-',
        'MergedTracks': '-',
        'PublishAt': '-',
        'ExpireAt': '-',
        'AutoDeleteDays': '-',
        'AutoDeleteAt': '-',
        'AdditionalNotes': 'Answered by ' + resolverName,
        'AttachedPdfUrl': '-',
        'PdfDownloadable': 'No'
      };
      var matRow = [];
      for (var mh = 0; mh < matHeaders.length; mh++) {
        var colKey = String(matHeaders[mh] || '').trim();
        matRow.push(matMap[colKey] !== undefined ? matMap[colKey] : '-');
      }
      matSheet.appendRow(matRow);
      invalidateSheetCache('MATERIALS');
    } catch (matErr) {}
  }

  return {
    success: true,
    id: requestId,
    requestId: requestId,
    answer: formattedReply,
    answerNote: formattedReply,
    replyNote: formattedReply,
    outlineImageUrl: outlineImageUrl,
    publishedMaterialId: publishedMaterialId,
    message: publishedMaterialId
      ? ('Answer saved and "' + wordText + '" published to Words & Outlines dictionary!')
      : 'Answer saved and visible to the student in Words & Outlines!'
  };
}

// Fetches Google Drive or Direct PDF file as Base64 so client-side PDF.js and PDFLib can always open & watermark PDFs
function handleGetDriveFileBase64(payload) {
  var fileId = String(payload.fileId || '').trim();
  var rawUrl = String(payload.fileUrl || payload.url || '').trim();
  if (!fileId && rawUrl) {
    var match = rawUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (match && match[1]) fileId = match[1];
  }
  if (fileId && !/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
    return { success: false, message: 'Invalid Google Drive file identifier.' };
  }

  // Block accessing the portal's own database spreadsheet
  try {
    var activeSsId = SpreadsheetApp.getActiveSpreadsheet().getId();
    if (fileId && activeSsId && fileId === activeSsId) {
      return { success: false, unauthorized: true, message: 'Forbidden: Access to this file is restricted.' };
    }
  } catch (_ssCheckErr) {}

  // Enforce authorization for non-admin callers: fileId/rawUrl must belong to an authorized portal resource
  var callerRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var callerUid = String(payload._verifiedUserId || '').trim();
  var isStaffCaller = (callerRole === 'admin' || callerRole === 'superadmin');
  if (!isStaffCaller) {
    var tokenMatch = function(strVal) {
      var s = String(strVal || '').trim();
      if (!s || s === '-') return false;
      if (fileId && s.indexOf(fileId) !== -1) return true;
      if (rawUrl && s === rawUrl) return true;
      return false;
    };
    var authorizedRef = false;
    try {
      var callerMatCtx = resolveCallerContextForMaterials_(payload);
      var allMats = getSheetData('MATERIALS') || [];
      for (var mi = 0; mi < allMats.length && !authorizedRef; mi++) {
        var m = allMats[mi];
        if (!isMaterialWithinScheduleWindow(m)) continue;
        var safeM = redactLockedMaterialForCaller_(m, callerMatCtx);
        if (safeM.Locked || safeM._isLockedForUser) continue;
        if (
          tokenMatch(safeM.ContentOrUrl) ||
          tokenMatch(safeM.AttachedPdfUrl) ||
          tokenMatch(safeM.ThumbnailUrl) ||
          tokenMatch(safeM.LogoUrl) ||
          tokenMatch(safeM.FileURL) ||
          tokenMatch(safeM.ThumbnailURL) ||
          tokenMatch(safeM.PDFUrl) ||
          tokenMatch(safeM.AudioURL) ||
          tokenMatch(safeM.LogoURL)
        ) {
          authorizedRef = true;
        }
      }
      if (!authorizedRef) {
        var allHw = getSheetData('HOMEWORK') || [];
        for (var hi = 0; hi < allHw.length && !authorizedRef; hi++) {
          var hw = allHw[hi];
          if (tokenMatch(hw.Details) || tokenMatch(hw.FileURL) || tokenMatch(hw.AttachmentURL) || tokenMatch(hw.PDFUrl)) authorizedRef = true;
        }
      }
      if (!authorizedRef && callerUid) {
        var monBatches = getMonitoredBatchesForUserId(callerUid).map(function(b) { return String(b || '').toLowerCase(); });
        var pads = getSheetData('SHORTHAND_PADS') || [];
        for (var pi = 0; pi < pads.length && !authorizedRef; pi++) {
          var p = pads[pi];
          var pOwner = String(p.UserID || '').trim();
          var pBatches = String(p.Batch || '').split(',').map(function(b) { return b.trim().toLowerCase(); });
          var isOwnerOrMon = (pOwner === callerUid) || pBatches.some(function(b) { return monBatches.indexOf(b) !== -1; });
          if (isOwnerOrMon && (tokenMatch(p.ImageURL) || tokenMatch(p.FileURL) || tokenMatch(p.PadImageURL))) {
            authorizedRef = true;
          }
        }
      }
      if (!authorizedRef) {
        var fbs = getSheetData('FEEDBACK') || [];
        for (var fi = 0; fi < fbs.length && !authorizedRef; fi++) {
          if (tokenMatch(fbs[fi].AdminReply) || tokenMatch(fbs[fi].Message) || tokenMatch(fbs[fi].AttachmentURL)) authorizedRef = true;
        }
      }
      if (!authorizedRef) {
        var settingsRows = getSheetData('SETTINGS') || [];
        for (var si = 0; si < settingsRows.length && !authorizedRef; si++) {
          var sKey = String(settingsRows[si].Key || '');
          if (/BANNER|LOGO|OUTLINE|PROMO/i.test(sKey) && tokenMatch(settingsRows[si].Value)) {
            authorizedRef = true;
          }
        }
      }
    } catch (_authLookupErr) {}
    if (!authorizedRef) {
      return { success: false, unauthorized: true, message: 'Forbidden: Requested file is not an authorized portal material.' };
    }
  }

  // 1. Try DriveApp first when a fileId is present
  if (fileId) {
    try {
      var file = DriveApp.getFileById(fileId);
      var rawMime = String(file.getMimeType() || 'application/octet-stream');
      var fileBlob = rawMime.indexOf('application/vnd.google-apps.') === 0
        ? file.getAs('application/pdf')
        : file.getBlob();
      var bytes = fileBlob.getBytes();
      if (bytes.length > 15 * 1024 * 1024) {
        return { success: false, message: 'File exceeds the 15MB direct transfer limit. Please stream via the media viewer.' };
      }
      var base64Data = Utilities.base64Encode(bytes);
      var mimeType = fileBlob.getContentType() || rawMime || 'application/octet-stream';
      return {
        success: true,
        base64: base64Data,
        mimeType: mimeType,
        dataUrl: 'data:' + mimeType + ';base64,' + base64Data,
        name: file.getName()
      };
    } catch (driveErr) {
      // Fall through to UrlFetchApp below for public Drive links outside personal Drive scope
    }
  }

  // 2. Fallback to UrlFetchApp for public Drive links, GitHub files, or direct external URLs
  try {
    var normalizedRaw = rawUrl;
    if (normalizedRaw.indexOf('github.com/') !== -1 && normalizedRaw.indexOf('/blob/') !== -1) {
      normalizedRaw = normalizedRaw.replace('github.com/', 'raw.githubusercontent.com/').replace('/blob/', '/');
    } else if (normalizedRaw.indexOf('github.com/') !== -1 && normalizedRaw.indexOf('/raw/') !== -1) {
      normalizedRaw = normalizedRaw.replace('github.com/', 'raw.githubusercontent.com/').replace('/raw/', '/');
    }

    var candidateUrls = [];
    if (fileId) {
      if (rawUrl.indexOf('docs.google.com/document/') !== -1) {
        candidateUrls.push('https://docs.google.com/document/d/' + fileId + '/export?format=pdf');
      } else if (rawUrl.indexOf('docs.google.com/presentation/') !== -1) {
        candidateUrls.push('https://docs.google.com/presentation/d/' + fileId + '/export/pdf');
      } else if (rawUrl.indexOf('docs.google.com/spreadsheets/') !== -1) {
        candidateUrls.push('https://docs.google.com/spreadsheets/d/' + fileId + '/export?format=pdf');
      }
      candidateUrls.push('https://drive.usercontent.google.com/download?id=' + fileId + '&export=download&confirm=t');
      candidateUrls.push('https://drive.google.com/uc?export=download&confirm=t&id=' + fileId);
      candidateUrls.push('https://lh3.googleusercontent.com/d/' + fileId + '=s0');
    } else if (normalizedRaw && isSafeExternalFetchUrl(normalizedRaw)) {
      candidateUrls.push(normalizedRaw);
    }

    if (candidateUrls.length === 0) {
      return { success: false, message: 'Missing valid public Drive File ID or HTTPS document URL.' };
    }

    var resp = null;
    for (var ci = 0; ci < candidateUrls.length; ci++) {
      var tryUrl = candidateUrls[ci];
      if (!isSafeExternalFetchUrl(tryUrl)) continue;
      try {
        var r = UrlFetchApp.fetch(tryUrl, { followRedirects: true, muteHttpExceptions: true });
        if (r && r.getResponseCode() >= 200 && r.getResponseCode() < 300) {
          var ctLow = String(r.getBlob().getContentType() || '').toLowerCase();
          if (ctLow.indexOf('text/html') === -1) {
            resp = r;
            break;
          }
        }
      } catch (fetchStepErr) {}
    }

    if (resp && resp.getResponseCode() >= 200 && resp.getResponseCode() < 300) {
      var blob = resp.getBlob();
      var fetchedMime = String(blob.getContentType() || 'application/octet-stream').toLowerCase();
      if (fetchedMime.indexOf('text/html') !== -1) {
        return {
          success: false,
          message: 'Media storage returned an access page instead of the file. Ensure the file sharing is set to public view.'
        };
      }
      var fetchedBytes = blob.getBytes();
      if (fetchedBytes.length > 15 * 1024 * 1024) {
        return { success: false, message: 'Remote file exceeds the 15MB direct proxy limit.' };
      }
      var fetchedB64 = Utilities.base64Encode(fetchedBytes);
      return {
        success: true,
        base64: fetchedB64,
        mimeType: fetchedMime,
        dataUrl: 'data:' + fetchedMime + ';base64,' + fetchedB64,
        name: blob.getName() || 'Document.pdf'
      };
    }
    return { success: false, message: 'HTTP status ' + (resp ? resp.getResponseCode() : 'unknown') };
  } catch (err) {
    return { success: false, message: 'Unable to fetch PDF bytes: ' + err.toString() };
  }
}

function normalizeSheetDateYmd_(val) {
  if (!val || val === '-') return '';
  if (val instanceof Date) {
    try { return Utilities.formatDate(val, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd'); } catch (e) {}
  }
  var s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    var dtIso = new Date(s);
    if (!isNaN(dtIso.getTime())) {
      try { return Utilities.formatDate(dtIso, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd'); } catch (eIso) {}
    }
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  var d = new Date(s);
  if (!isNaN(d.getTime())) {
    try { return Utilities.formatDate(d, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd'); } catch (e2) {}
  }
  return s.slice(0, 10);
}

function resolveUserDailyGoalTarget_(userId, userRow, userPrefs) {
  var uid = String(userId || '').trim();
  if (userRow && userRow.DailyGoalTarget !== undefined && userRow.DailyGoalTarget !== '' && userRow.DailyGoalTarget !== '-') {
    var ug = parseInt(userRow.DailyGoalTarget, 10);
    if (!isNaN(ug) && ug >= 50) return ug;
  }
  if (userPrefs && userPrefs.dailyGoalTarget !== undefined) {
    var pg = parseInt(userPrefs.dailyGoalTarget, 10);
    if (!isNaN(pg) && pg >= 50) return pg;
  }
  if (uid) {
    try {
      var prefRows = getSheetData('USER_PREFERENCES');
      for (var pi = 0; pi < prefRows.length; pi++) {
        if (String(prefRows[pi].UserID || '').trim() === uid && String(prefRows[pi].PrefKey || '').trim() === 'dailyGoalTarget') {
          var tpg = parseInt(prefRows[pi].PrefValue, 10);
          if (!isNaN(tpg) && tpg >= 50) return tpg;
        }
      }
    } catch (e1) {}
    try {
      var dgSheet = DbConnectionManager.getSheet('DAILY_GOALS');
      if (dgSheet) {
        var dgData = dgSheet.getDataRange().getValues();
        for (var i = dgData.length - 1; i >= 1; i--) {
          if (String(dgData[i][1] || '').trim() === uid) {
            var lg = parseInt(dgData[i][4], 10);
            if (!isNaN(lg) && lg >= 50) return lg;
          }
        }
      }
    } catch (e2) {}
  }
  return 0;
}

function persistUserDailyGoalTargetToProfile_(userId, targetWords) {
  var uid = String(userId || '').trim();
  var tgt = parseInt(targetWords, 10);
  if (!uid || isNaN(tgt) || tgt < 50) return;
  try {
    var userSheet = getOrCreateSheet('USERS');
    var uData = userSheet.getDataRange().getValues();
    for (var i = 1; i < uData.length; i++) {
      if (String(uData[i][0] || '').trim() === uid) {
        setRowNamedColumns(userSheet, 'USERS', i + 1, { 'DailyGoalTarget': tgt });
        invalidateSheetCache('USERS');
        break;
      }
    }
  } catch (uErr) {}
  try {
    var cloudSheet = getOrCreateSheet('USER_CLOUD_STATE');
    var cData = cloudSheet.getDataRange().getValues();
    for (var ci = 1; ci < cData.length; ci++) {
      if (String(cData[ci][0] || '').trim() === uid) {
        setRowNamedColumns(cloudSheet, 'USER_CLOUD_STATE', ci + 1, {
          'DailyGoalTarget': tgt,
          'UpdatedAt': new Date().toISOString()
        });
        invalidateSheetCache('USER_CLOUD_STATE');
        break;
      }
    }
  } catch (cErr) {}
}

function handleSaveDailyGoalProgress(payload) {
  var actorRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  var userId = String(isStaff ? (payload.userId || payload._verifiedUserId || '') : (payload._verifiedUserId || payload.userId || '')).trim();
  if (!userId) {
    return { success: false, message: 'Missing user ID.' };
  }
  var userName = sanitizeInput(payload.userName || 'Student');
  var dateStr = normalizeSheetDateYmd_(payload.date || getScriptLocalDate());
  var targetWords = Number(payload.targetWords || 0);
  var wordsCompleted = Number(payload.wordsCompleted || 0);
  var strokesCompleted = Number(payload.strokesCompleted || 0);
  var testsCount = Number(payload.testsCount || 0);
  var status = payload.status || (wordsCompleted >= targetWords && targetWords > 0 ? 'Achieved' : 'In Progress');

  var sheet = getOrCreateSheet('DAILY_GOALS');
  var data = sheet.getDataRange().getValues();
  var rowIndex = -1;

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][1] || '').trim() === userId && normalizeSheetDateYmd_(data[i][3]) === dateStr) {
      rowIndex = i + 1;
      break;
    }
  }

  var nowIso = new Date().toISOString();
  var effectiveTarget = targetWords >= 50 ? targetWords : (resolveUserDailyGoalTarget_(userId, null, null) || 1000);
  var persistedWords = wordsCompleted;
  var persistedStrokes = strokesCompleted;
  var persistedTests = testsCount;
  var persistedStatus = (persistedWords >= effectiveTarget && effectiveTarget > 0) ? 'Achieved' : (payload.status || 'In Progress');

  if (rowIndex > 1) {
    var existingRowTarget = Number(data[rowIndex - 1][4] || 0);
    var currentTarget = targetWords >= 50 ? targetWords : (existingRowTarget >= 50 ? existingRowTarget : effectiveTarget);
    var currentWords = wordsCompleted > 0 ? wordsCompleted : Number(data[rowIndex - 1][5] || 0);
    var currentStrokes = strokesCompleted > 0 ? strokesCompleted : Number(data[rowIndex - 1][6] || 0);
    var currentTests = testsCount > 0 ? testsCount : Number(data[rowIndex - 1][7] || 0);
    var currentStatus = (currentWords >= currentTarget && currentTarget > 0) ? 'Achieved' : (payload.status || 'In Progress');
    effectiveTarget = currentTarget;
    persistedWords = currentWords;
    persistedStrokes = currentStrokes;
    persistedTests = currentTests;
    persistedStatus = currentStatus;

    setRowNamedColumns(sheet, 'DAILY_GOALS', rowIndex, {
      'TargetWords': currentTarget,
      'WordsCompleted': currentWords,
      'StrokesCompleted': currentStrokes,
      'TestsCount': currentTests,
      'Status': currentStatus,
      'UpdatedAt': nowIso
    });
  } else {
    var goalId = 'GOAL-' + Date.now();
    appendMappedSheetRow(sheet, 'DAILY_GOALS', {
      'GoalID': goalId,
      'UserID': userId,
      'UserName': userName,
      'Date': dateStr,
      'TargetWords': effectiveTarget,
      'WordsCompleted': persistedWords,
      'StrokesCompleted': persistedStrokes,
      'TestsCount': persistedTests,
      'Status': persistedStatus,
      'UpdatedAt': nowIso
    });
  }
  DbConnectionManager.markDirty('DAILY_GOALS');
  invalidateSheetCache('DAILY_GOALS');

  if (effectiveTarget >= 50) {
    persistUserDailyGoalTargetToProfile_(userId, effectiveTarget);
  }

  return {
    success: true,
    message: 'Daily goal progress synced successfully.',
    goal: {
      userId: userId,
      date: dateStr,
      targetWords: effectiveTarget,
      wordsCompleted: persistedWords,
      strokesCompleted: persistedStrokes,
      testsCount: persistedTests,
      status: persistedStatus
    }
  };
}

function handleGetDailyGoalProgress(payload) {
  var userId = String(payload.userId || payload._verifiedUserId || '').trim();
  var dateStr = normalizeSheetDateYmd_(payload.date || getScriptLocalDate());
  if (!userId) {
    return { success: false, message: 'Missing user ID.' };
  }

  var rows = getSheetData('DAILY_GOALS') || [];
  var latestTarget = 0;

  for (var i = rows.length - 1; i >= 0; i--) {
    var r = rows[i];
    if (!r) continue;
    if (String(r.UserID || '').trim() === userId) {
      var rowTarget = Number(r.TargetWords || 0);
      if (rowTarget >= 50 && latestTarget === 0) latestTarget = rowTarget;
      if (normalizeSheetDateYmd_(r.Date) === dateStr) {
        return {
          success: true,
          goal: {
            goalId: r.GoalID || '',
            userId: r.UserID || userId,
            userName: r.UserName || '',
            date: normalizeSheetDateYmd_(r.Date),
            targetWords: rowTarget >= 50 ? rowTarget : (resolveUserDailyGoalTarget_(userId, null, null) || 1000),
            wordsCompleted: Number(r.WordsCompleted || 0),
            strokesCompleted: Number(r.StrokesCompleted || 0),
            testsCount: Number(r.TestsCount || 0),
            status: r.Status || 'In Progress',
            updatedAt: r.UpdatedAt || ''
          }
        };
      }
    }
  }

  var savedTarget = latestTarget >= 50 ? latestTarget : resolveUserDailyGoalTarget_(userId, null, null);
  if (savedTarget >= 50) {
    return {
      success: true,
      goal: {
        goalId: '',
        userId: userId,
        userName: '',
        date: dateStr,
        targetWords: savedTarget,
        wordsCompleted: 0,
        strokesCompleted: 0,
        testsCount: 0,
        status: 'In Progress',
        updatedAt: ''
      }
    };
  }

  return { success: true, goal: null };
}

/**
 * 100% Free-of-Cost WhatsApp OTP Dispatch Helper
 */
function sendFreeWhatsAppOtpMessage(mobileNumber, recipientName, otpCode, purposeLabel) {
  var cleanDigits = String(mobileNumber || '').replace(/\D/g, '').slice(-10);
  var fullPhone = cleanDigits.length === 10 ? ('91' + cleanDigits) : cleanDigits;
  var purpose = purposeLabel || 'Mobile Number Verification';
  var waText = '✅ *RP Skill | Ranjan Pathshala — WhatsApp OTP Verification*\n\n'
    + '👤 Name: ' + (recipientName || 'Student') + '\n'
    + '📱 Mobile: +91-' + cleanDigits + '\n'
    + '🔐 Purpose: ' + purpose + '\n'
    + '🔢 *Your 6-Digit WhatsApp OTP:* *' + otpCode + '*\n\n'
    + '_(Valid for 10 minutes — Do not share this code with anyone)_';
  var webhookDispatched = false;
  var gatewayError = '';

  try {
    var freeWebhook = String(getWhatsAppGatewayWebhookUrl() || '').trim();
    var authToken = '';
    try {
      authToken = String(PropertiesService.getScriptProperties().getProperty('WHATSAPP_GATEWAY_AUTH_TOKEN') || '').trim();
    } catch (tokErr) {}

    if (freeWebhook && freeWebhook.indexOf('http') === 0) {
      var resp;
      if (freeWebhook.indexOf('{phone}') !== -1 || freeWebhook.indexOf('{text}') !== -1 || freeWebhook.indexOf('{otp}') !== -1) {
        // Supports GET-based free WhatsApp gateways (e.g. CallMeBot / TextMeBot / custom query URL)
        var resolvedUrl = freeWebhook
          .replace(/\{phone\}/gi, encodeURIComponent(fullPhone))
          .replace(/\{mobile\}/gi, encodeURIComponent(cleanDigits))
          .replace(/\{otp\}/gi, encodeURIComponent(otpCode))
          .replace(/\{text\}/gi, encodeURIComponent(waText));
        resp = UrlFetchApp.fetch(resolvedUrl, { method: 'get', muteHttpExceptions: true });
      } else if (freeWebhook.indexOf('graph.facebook.com') !== -1) {
        // Supports official Meta WhatsApp Cloud API endpoint
        var headers = {};
        if (authToken) headers['Authorization'] = 'Bearer ' + authToken;
        resp = UrlFetchApp.fetch(freeWebhook, {
          method: 'post',
          contentType: 'application/json',
          headers: headers,
          payload: JSON.stringify({
            messaging_product: 'whatsapp',
            to: fullPhone,
            type: 'text',
            text: { body: waText }
          }),
          muteHttpExceptions: true
        });
      } else {
        var postOpts = {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify({
            phone: fullPhone,
            mobile: cleanDigits,
            to: fullPhone,
            message: waText,
            text: waText,
            otp: otpCode,
            recipientName: recipientName || 'Student'
          }),
          muteHttpExceptions: true
        };
        if (authToken) postOpts.headers = { 'Authorization': 'Bearer ' + authToken };
        resp = UrlFetchApp.fetch(freeWebhook, postOpts);
      }
      var code = resp ? resp.getResponseCode() : 0;
      webhookDispatched = code >= 200 && code < 300;
      if (!webhookDispatched) {
        gatewayError = 'HTTP ' + code;
      }
    } else {
      gatewayError = 'Webhook URL not configured';
    }
  } catch (err) {
    gatewayError = String(err || 'Gateway dispatch error');
  }

  // Never echo the raw OTP back to the client response
  return {
    freeMode: true,
    mobile: cleanDigits,
    webhookDispatched: webhookDispatched,
    gatewayError: gatewayError
  };
}

function handleSendWhatsAppOtp(payload) {
  var userId = String(payload.userId || '').trim();
  var email = String(payload.email || '').toLowerCase().trim();
  var mobileReq = String(payload.mobile || '').replace(/\D/g, '').slice(-10);
  var cache = DbConnectionManager.getCache();
  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    if (
      (userId && String(u.UserID) === userId) ||
      (email && String(u.Email || '').toLowerCase().trim() === email) ||
      (mobileReq && String(u.Mobile || '').replace(/\D/g, '').slice(-10) === mobileReq)
    ) {
      var waOtpCode = String(Math.floor(100000 + Math.random() * 900000));
      if (cache) {
        cache.put('WA_OTP_' + u.UserID, waOtpCode, 600);
        cache.put('MOB_OTP_' + u.UserID, waOtpCode, 600);
      }
      var targetMob = mobileReq || String(u.Mobile || '').replace(/\D/g, '').slice(-10);
      var waInfo = isWhatsAppWebhookConfigured()
        ? sendFreeWhatsAppOtpMessage(targetMob, u.Name, waOtpCode, payload.purpose || 'WhatsApp Mobile Verification')
        : { webhookDispatched: false, gatewayError: 'Webhook URL not configured' };

      var channel = waInfo.webhookDispatched ? 'whatsapp' : 'email_fallback';
      if (!waInfo.webhookDispatched && u.Email && String(u.Email).indexOf('@') !== -1) {
        sendPortalEmailNotification(
          u.Email,
          'Mobile / WhatsApp Verification OTP (+91-' + targetMob + ') — RP Skill | Ranjan Pathshala',
          'Hello ' + String(u.Name || 'Student') + ',\n\nYour 6-digit Mobile / WhatsApp Verification OTP for +91-' + targetMob + ' is: ' + waOtpCode + '\n\n(Sent via registered email fallback because WhatsApp Gateway webhook is not configured or unreachable.)\n\nValid for 10 minutes.\nRP Skill | Ranjan Pathshala'
        );
      }
      return {
        success: true,
        freeOfCost: true,
        channel: channel,
        mobile: targetMob,
        whatsappDispatched: Boolean(waInfo.webhookDispatched),
        message: waInfo.webhookDispatched
          ? ('6-digit WhatsApp OTP dispatched to +91-' + targetMob + '. Please check your WhatsApp messages.')
          : ('6-digit Mobile Verification OTP for +91-' + targetMob + ' has been sent to your registered email (' + String(u.Email || '') + '). Configure a WhatsApp Webhook URL in Admin → Enterprise Ops for direct WhatsApp delivery.')
      };
    }
  }
  return { success: false, message: 'User account not found for WhatsApp OTP.' };
}

function handleVerifyWhatsAppOtp(payload) {
  var userId = String(payload._verifiedUserId || payload.userId || '').trim();
  var mobileOtpInput = String(payload.mobileOtpCode || payload.otpCode || '').trim();
  if (!userId || !/^\d{6}$/.test(mobileOtpInput)) {
    return { success: false, verified: false, message: 'User ID and a valid 6-digit WhatsApp OTP are required.' };
  }
  var cache = DbConnectionManager.getCache();
  var failKey = 'OTP_FAIL_WA_' + userId;
  var cachedWaOtp = cache ? (cache.get('WA_OTP_' + userId) || cache.get('MOB_OTP_' + userId)) : null;
  if (!cachedWaOtp || String(cachedWaOtp).trim() !== mobileOtpInput) {
    if (cache) {
      var tries = (parseInt(cache.get(failKey) || '0', 10) || 0) + 1;
      if (tries >= 5) {
        cache.removeAll(['WA_OTP_' + userId, 'MOB_OTP_' + userId, failKey]);
        return { success: false, verified: false, message: 'Too many wrong OTP attempts. Code expired — please request a fresh OTP.' };
      }
      cache.put(failKey, String(tries), 600);
    }
    return { success: false, verified: false, message: 'Invalid or expired 6-digit WhatsApp OTP.' };
  }
  if (cache) cache.removeAll(['WA_OTP_' + userId, 'MOB_OTP_' + userId, failKey, 'SESS_META_' + userId]);

  var users = getSheetData('USERS');
  var userSheet = getOrCreateSheet('USERS', true);
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === userId) {
      var prefs = readUserSettingsFromRow(users[i], false);
      prefs.mobileVerified = true;
      prefs.mobileVerifiedAt = new Date().toISOString();
      syncUserReadableColumns(userSheet, i + 2, users[i], prefs);
      invalidateSheetCache('USERS');
      return {
        success: true,
        verified: true,
        mobileVerified: true,
        emailVerified: Boolean(prefs.emailVerified === true),
        message: 'Mobile number verified via WhatsApp OTP!'
      };
    }
  }
  return { success: false, verified: false, message: 'User not found.' };
}

function handleSendMfaOtp(payload) {
  var userId = String(payload.userId || '').trim();
  var email = String(payload.email || payload.identifier || '').toLowerCase().trim();
  var cache = DbConnectionManager.getCache();
  var waWebhookEnabled = isWhatsAppWebhookConfigured();

  // Check if there is a staged pending signup awaiting OTP verification
  if (cache) {
    var pendingRaw = (userId && cache.get('PENDING_SIGNUP_' + userId)) || (email && cache.get('PENDING_SIGNUP_EMAIL_' + email));
    if (pendingRaw) {
      try {
        var pending = JSON.parse(pendingRaw);
        var newOtp = String(Math.floor(100000 + Math.random() * 900000));
        var newWaOtp = waWebhookEnabled ? String(Math.floor(100000 + Math.random() * 900000)) : '';
        pending.otpCode = newOtp;
        pending.waOtpCode = newWaOtp;
        var updatedJson = JSON.stringify(pending);
        cache.put('PENDING_SIGNUP_' + pending.userId, updatedJson, 600);
        cache.put('PENDING_SIGNUP_EMAIL_' + pending.email, updatedJson, 600);
        cache.put('MFA_OTP_' + pending.userId, newOtp, 600);
        if (newWaOtp) {
          cache.put('WA_OTP_' + pending.userId, newWaOtp, 600);
        }
        var sentPending = sendPortalEmailNotification(
          pending.email,
          '2FA Verification Code - RP Skill | Ranjan Pathshala',
          'Hello ' + pending.name + ',\n\nYour 6-digit verification code to complete registration is: ' + newOtp + '\n\nValid for 10 minutes.\n\nRP Skill Security Cell',
          '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">' +
            '<h2 style="margin:0 0 10px 0;color:#4f46e5;">🔐 2FA Registration Verification Code</h2>' +
            '<p style="font-size:14px;color:#334155;">Hello <strong>' + pending.name + '</strong>, enter this 6-digit OTP to verify your email and complete registration:</p>' +
            '<div style="background:#eef2ff;border:1px dashed #6366f1;border-radius:10px;padding:16px;text-align:center;margin:16px 0;">' +
              '<span style="font-size:26px;font-weight:800;letter-spacing:6px;color:#312e81;">' + newOtp + '</span>' +
            '</div>' +
          '</div>'
        );
        if (waWebhookEnabled && newWaOtp) {
          sendFreeWhatsAppOtpMessage(pending.mobile, pending.name, newWaOtp, 'Registration Mobile Verification');
        }
        return {
          success: true,
          emailSent: sentPending,
          whatsappOtpRequired: waWebhookEnabled,
          message: waWebhookEnabled
            ? ('Fresh 6-digit Email OTP (' + pending.email + ') & WhatsApp OTP (+91-' + pending.mobile + ') dispatched!')
            : ('Fresh 6-digit verification OTP sent to ' + pending.email + '. Please check your inbox.')
        };
      } catch (e) {}
    }
  }

  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    if ((userId && String(users[i].UserID) === userId) || (email && (String(users[i].Email).toLowerCase().trim() === email || String(users[i].Mobile).trim() === email))) {
      var u = users[i];
      var otpCode = String(Math.floor(100000 + Math.random() * 900000));
      var waOtpCode = waWebhookEnabled ? String(Math.floor(100000 + Math.random() * 900000)) : '';
      if (cache) {
        cache.put('MFA_OTP_' + u.UserID, otpCode, 600);
        if (waOtpCode) cache.put('WA_OTP_' + u.UserID, waOtpCode, 600);
      }
      var sent = sendPortalEmailNotification(
        u.Email,
        '2FA Verification Code - RP Skill | Ranjan Pathshala',
        'Hello ' + u.Name + ',\n\nYour 6-digit verification code is: ' + otpCode + '\n\nValid for 10 minutes.\n\nRP Skill Security Cell',
        '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">' +
          '<h2 style="margin:0 0 10px 0;color:#4f46e5;">🔐 2FA Security Verification Code</h2>' +
          '<p style="font-size:14px;color:#334155;">Hello <strong>' + u.Name + '</strong>, use this code to verify your identity:</p>' +
          '<div style="background:#eef2ff;border:1px dashed #6366f1;border-radius:10px;padding:16px;text-align:center;margin:16px 0;">' +
            '<span style="font-size:26px;font-weight:800;letter-spacing:6px;color:#312e81;">' + otpCode + '</span>' +
          '</div>' +
        '</div>'
      );
      if (waWebhookEnabled && waOtpCode) {
        sendFreeWhatsAppOtpMessage(u.Mobile, u.Name, waOtpCode, 'Account Mobile Verification');
      }
      return {
        success: true,
        emailSent: sent,
        whatsappOtpRequired: waWebhookEnabled,
        message: waWebhookEnabled
          ? ('6-digit Email OTP (' + u.Email + ') & WhatsApp OTP (+91-' + u.Mobile + ') dispatched!')
          : ('6-digit verification OTP sent to ' + u.Email + '. Please check your email inbox.')
      };
    }
  }
  return { success: false, message: 'User account not found for MFA verification.' };
}

function handleVerifyMfaOtp(payload) {
  var userId = String(payload.userId || '').trim();
  var code = String(payload.code || payload.otpCode || '').trim();
  var mobileOtpCode = String(payload.mobileOtpCode || '').trim();
  var identifier = String(payload.identifier || payload.email || '').toLowerCase().trim();
  var mandatoryMobileVer = isMandatoryMobileVerificationEnabled();
  var waWebhookEnabled = mandatoryMobileVer && isWhatsAppWebhookConfigured();

  if (!code && !mobileOtpCode) {
    return { success: false, verified: false, message: 'Please enter the 6-digit verification OTP code.' };
  }
  if (code && !/^\d{6}$/.test(code)) {
    return { success: false, verified: false, message: 'Invalid 6-digit Email OTP format.' };
  }
  if (mobileOtpCode && !/^\d{6}$/.test(mobileOtpCode)) {
    return { success: false, verified: false, message: 'Invalid 6-digit Mobile OTP format.' };
  }

  var cache = DbConnectionManager.getCache();
  if (cache) {
    var pendingRaw = (userId && cache.get('PENDING_SIGNUP_' + userId)) || (identifier && cache.get('PENDING_SIGNUP_EMAIL_' + identifier));
    if (pendingRaw) {
      try {
        var pending = JSON.parse(pendingRaw);
        var pendFailKey = 'OTP_FAIL_MFA_' + pending.userId;
        var expectedOtp = String(cache.get('MFA_OTP_' + pending.userId) || pending.otpCode || '').trim();
        var expectedWaOtp = waWebhookEnabled ? String(cache.get('WA_OTP_' + pending.userId) || pending.waOtpCode || '').trim() : '';
        if (!code || !expectedOtp || code !== expectedOtp) {
          var pTries = (parseInt(cache.get(pendFailKey) || '0', 10) || 0) + 1;
          if (pTries >= 5) {
            cache.removeAll(['MFA_OTP_' + pending.userId, 'WA_OTP_' + pending.userId, pendFailKey]);
            return { success: false, verified: false, message: 'Too many wrong OTP attempts. Code expired — please request a fresh OTP.' };
          }
          cache.put(pendFailKey, String(pTries), 600);
          return { success: false, verified: false, message: 'Invalid or expired 6-digit Email OTP. Please check your inbox.' };
        }
        if (waWebhookEnabled && expectedWaOtp && (!mobileOtpCode || mobileOtpCode !== expectedWaOtp)) {
          var pwTries = (parseInt(cache.get(pendFailKey) || '0', 10) || 0) + 1;
          if (pwTries >= 5) {
            cache.removeAll(['MFA_OTP_' + pending.userId, 'WA_OTP_' + pending.userId, pendFailKey]);
            return { success: false, verified: false, message: 'Too many wrong OTP attempts. Code expired — please request a fresh OTP.' };
          }
          cache.put(pendFailKey, String(pwTries), 600);
          return { success: false, verified: false, message: 'Invalid or missing 6-digit WhatsApp Mobile OTP.' };
        }
        // OTP verified! Now commit the new user row to the USERS Google Sheet with salted SHA-256 password hash
        var sheet = getOrCreateSheet('USERS');
        var existingRowsCheck = getSheetData('USERS');
        var alreadyCommitted = false;
        for (var exIdx = 0; exIdx < existingRowsCheck.length; exIdx++) {
          if (String(existingRowsCheck[exIdx].Email || '').toLowerCase().trim() === String(pending.email || '').toLowerCase().trim()) {
            alreadyCommitted = true;
            break;
          }
        }
        if (!alreadyCommitted) {
          var storedHash = pending.passwordHash || hashPasswordWithSalt(pending.password || '');
          var waVerifiedNow = Boolean(!mandatoryMobileVer || (waWebhookEnabled && expectedWaOtp && mobileOtpCode && mobileOtpCode === expectedWaOtp));
          var verifiedPrefsObj = {
            emailVerified: true,
            mobileVerified: waVerifiedNow,
            mfaEnabled: false,
            verifiedAt: new Date().toISOString()
          };
          appendUserRowClean(sheet, {
            UserID: pending.userId,
            Name: pending.name,
            Email: pending.email,
            Mobile: pending.mobile,
            Password: storedHash,
            Role: pending.role,
            Status: pending.status,
            SessionToken: '-',
            CreatedDate: pending.createdDate,
            AdminPermissions: pending.defaultPerms,
            Batch: normalizeUserBatchesWithFreeTier(pending.batch || 'RP-Trail')
          }, verifiedPrefsObj);
          try { SpreadsheetApp.flush(); } catch (flushSignupErr) {}
          invalidateSheetCache('USERS');
        }

        cache.removeAll([
          'MFA_OTP_' + pending.userId,
          'WA_OTP_' + pending.userId,
          'PENDING_SIGNUP_' + pending.userId,
          'PENDING_SIGNUP_EMAIL_' + pending.email,
          pendFailKey
        ]);

        var regDateFormatted = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'dd MMM yyyy, hh:mm:ss a');
        sendPortalEmailNotification(
          pending.email,
          'Registration Successfully — Welcome to RP Skill | Ranjan Pathshala',
          'Dear ' + pending.name + ',\n\n' +
          'Congratulations! Your registration on RP Skill | Ranjan Pathshala is now complete and your email has been verified.\n\n' +
          '--- YOUR OFFICIAL REGISTERED ACCOUNT SUMMARY ---\n' +
          'User ID: ' + pending.userId + '\n' +
          'Full Name: ' + pending.name + '\n' +
          'Email ID: ' + pending.email + '\n' +
          'Mobile No: ' + pending.mobile + '\n' +
          'Password: Your Preferred Password\n' +
          'Role: ' + String(pending.role || 'user').toUpperCase() + '\n' +
          'Batch: ' + (pending.batch || 'RP-Trail') + '\n' +
          'Account Status: ACTIVE & EMAIL VERIFIED\n' +
          'Registration Date: ' + regDateFormatted + '\n\n' +
          'Best Regards,\nExamination & Academic Cell\nRP Skill | Ranjan Pathshala',
          '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:580px;margin:0 auto;padding:24px;border:1px solid #cbd5e1;border-top:5px solid #10b981;border-radius:14px;background:#ffffff;color:#0f172a;">' +
            '<h2 style="margin:0 0 10px 0;color:#059669;font-size:20px;">🎉 Registration Completed — Welcome to RP Skill | Ranjan Pathshala!</h2>' +
            '<p style="font-size:14px;line-height:1.6;color:#334155;">Dear <strong>' + pending.name + '</strong>, your email verification is complete and your official candidate account is now active:</p>' +
            '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin:16px 0;font-size:13.5px;line-height:1.85;color:#0f172a;">' +
              '<div><strong>User ID:</strong> <code style="background:#e0f2fe;color:#0369a1;padding:2px 8px;border-radius:4px;font-weight:bold;">' + pending.userId + '</code></div>' +
              '<div><strong>Full Name:</strong> ' + pending.name + '</div>' +
              '<div><strong>Email ID:</strong> ' + pending.email + '</div>' +
              '<div><strong>Mobile No:</strong> ' + pending.mobile + '</div>' +
              '<div><strong>Password Security:</strong> Your Preferred Password</div>' +
              '<div><strong>Account Role:</strong> ' + String(pending.role || 'user').toUpperCase() + '</div>' +
              '<div><strong>Assigned Batch:</strong> ' + (pending.batch || 'RP-Trail') + '</div>' +
              '<div><strong>Verification Status:</strong> <span style="color:#059669;font-weight:bold;">VERIFIED &amp; ACTIVE</span></div>' +
              '<div><strong>Registered On:</strong> ' + regDateFormatted + '</div>' +
            '</div>' +
            '<p style="font-size:12.5px;color:#475569;line-height:1.5;">You can log in anytime using your <strong>Email ID / Mobile No</strong> and your chosen password.</p>' +
            '<p style="font-size:12px;color:#64748b;margin-top:18px;">Best Regards,<br><strong>RP Skill | Ranjan Pathshala Team</strong></p>' +
          '</div>'
        );

        handleLogActivity({
          userId: pending.userId,
          userName: pending.name + ' (' + String(pending.role).toUpperCase() + ')',
          activityType: 'NEW_USER_REGISTERED',
          details: 'New user verified 6-digit OTP, hashed account created in Google Sheets, and welcome email sent to: ' + pending.email
        });

        var signupLoginRes = handleLogin({
          identifier: pending.email,
          deviceId: payload.deviceId,
          previousToken: payload.previousToken,
          mfaVerified: true
        }, true);
        signupLoginRes.verified = true;
        signupLoginRes.emailVerified = true;
        return signupLoginRes;
      } catch (pendingErr) {
        return { success: false, verified: false, message: 'Error committing verified registration: ' + pendingErr.toString() };
      }
    }
  }

  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    if ((userId && String(u.UserID) === userId) || (identifier && String(u.Email).toLowerCase().trim() === identifier) || (identifier && String(u.Mobile).trim() === identifier)) {
      var prefs = readUserSettingsFromRow(u, false);
      var mfaFailKey = 'OTP_FAIL_MFA_' + u.UserID;
      var cachedOtp = cache ? cache.get('MFA_OTP_' + u.UserID) : null;
      var cachedWaOtp = cache ? (cache.get('WA_OTP_' + u.UserID) || cache.get('MOB_OTP_' + u.UserID)) : null;

      // Require email OTP if email is not yet verified; never allow static PIN or blank OTP bypass!
      var emailAlreadyVerified = Boolean(prefs && prefs.emailVerified === true);
      if (!emailAlreadyVerified && !code) {
        return { success: false, verified: false, message: 'Please enter the 6-digit Email OTP sent to your registered email.' };
      }

      var emailMatched = Boolean(code && cachedOtp && String(cachedOtp).trim() === code);
      var mobileMatched = Boolean(mobileOtpCode && cachedWaOtp && String(cachedWaOtp).trim() === mobileOtpCode);
      var emailOk = code ? emailMatched : emailAlreadyVerified;
      var mobileOk = mobileOtpCode ? mobileMatched : true;

      if (emailOk && mobileOk && (emailMatched || mobileMatched)) {
        if (cache) {
          var removeKeys = [mfaFailKey, 'SESS_META_' + u.UserID];
          if (emailMatched) removeKeys.push('MFA_OTP_' + u.UserID);
          if (mobileMatched) {
            removeKeys.push('WA_OTP_' + u.UserID);
            removeKeys.push('MOB_OTP_' + u.UserID);
          }
          cache.removeAll(removeKeys);
        }
        try {
          var userSheet = getOrCreateSheet('USERS', true);
          if (emailMatched) prefs.emailVerified = true;
          if (mobileMatched) prefs.mobileVerified = true;
          prefs.mfaEnabled = false;
          prefs.verifiedAt = new Date().toISOString();
          syncUserReadableColumns(userSheet, i + 2, u, prefs);
          invalidateSheetCache('USERS');
        } catch (prefErr) {}

        var loginResult = handleLogin({
          identifier: u.Email,
          deviceId: payload.deviceId,
          previousToken: payload.previousToken,
          mfaVerified: true
        }, true);
        loginResult.verified = true;
        loginResult.emailVerified = Boolean(prefs.emailVerified);
        loginResult.mobileVerified = Boolean(prefs.mobileVerified);
        return loginResult;
      }
      if (cache) {
        var uTries = (parseInt(cache.get(mfaFailKey) || '0', 10) || 0) + 1;
        if (uTries >= 5) {
          cache.removeAll(['MFA_OTP_' + u.UserID, 'WA_OTP_' + u.UserID, 'MOB_OTP_' + u.UserID, mfaFailKey]);
          return { success: false, verified: false, message: 'Too many wrong OTP attempts. Code expired — please request a fresh OTP.' };
        }
        cache.put(mfaFailKey, String(uTries), 600);
      }
      return { success: false, verified: false, message: !emailOk ? 'Invalid or expired 6-digit Email OTP.' : 'Invalid or expired 6-digit WhatsApp Mobile OTP.' };
    }
  }
  return { success: false, verified: false, message: 'User record or pending registration not found.' };
}


var MAX_BATCH_MONITORS_PER_BATCH = 3;

function normalizeBatchMonitorsEntry(rawEntry) {
  if (!rawEntry) return [];
  var rawList = Array.isArray(rawEntry) ? rawEntry : [rawEntry];
  var out = [];
  var seenUids = {};
  for (var i = 0; i < rawList.length; i++) {
    var item = rawList[i];
    if (!item) continue;
    var uid = '';
    var normObj = null;
    if (typeof item === 'object') {
      uid = String(item.userId || item.UserID || '').trim();
      if (!uid) continue;
      normObj = {
        userId: uid,
        userName: String(item.userName || item.name || uid).trim(),
        email: String(item.email || '-').trim(),
        mobile: String(item.mobile || '-').trim(),
        role: String(item.role || 'user').trim(),
        monitorType: String(item.monitorType || item.designation || 'Top-Performing Student Monitor').trim(),
        designation: String(item.designation || item.monitorType || 'Top-Performing Student Monitor').trim(),
        appointedAt: String(item.appointedAt || new Date().toISOString()),
        appointedBy: String(item.appointedBy || 'Admin').trim()
      };
    } else {
      uid = String(item).trim();
      if (!uid) continue;
      normObj = {
        userId: uid,
        userName: uid,
        email: '-',
        mobile: '-',
        role: 'user',
        monitorType: 'Batch Monitor',
        designation: 'Batch Monitor',
        appointedAt: new Date().toISOString(),
        appointedBy: 'Admin'
      };
    }
    var uidLow = uid.toLowerCase();
    if (!seenUids[uidLow]) {
      seenUids[uidLow] = true;
      out.push(normObj);
      if (out.length >= MAX_BATCH_MONITORS_PER_BATCH) break;
    }
  }
  return out;
}

function isUserInBatchMonitorsList(entryOrList, targetUserId) {
  var uidLow = String(targetUserId || '').trim().toLowerCase();
  if (!uidLow) return false;
  var list = normalizeBatchMonitorsEntry(entryOrList);
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].userId || '').trim().toLowerCase() === uidLow) {
      return true;
    }
  }
  return false;
}

function parseBatchMonitorsSettings(settings) {
  try {
    var tabRows = getSheetData('BATCH_MONITORS');
    if (tabRows && tabRows.length > 0) {
      var tabMap = {};
      for (var t = 0; t < tabRows.length; t++) {
        var r = tabRows[t];
        var bName = String(r.BatchName || '').trim();
        var uid = String(r.UserID || '').trim();
        if (!bName || bName === '-' || !uid || uid === '-') continue;
        if (!tabMap[bName]) tabMap[bName] = [];
        tabMap[bName].push({
          userId: uid,
          userName: String(r.UserName && r.UserName !== '-' ? r.UserName : uid),
          email: String(r.Email || '-'),
          mobile: String(r.Mobile || '-'),
          role: 'user',
          monitorType: String(r.Designation && r.Designation !== '-' ? r.Designation : 'Top-Performing Student Monitor'),
          designation: String(r.Designation && r.Designation !== '-' ? r.Designation : 'Top-Performing Student Monitor'),
          appointedBy: String(r.AppointedBy && r.AppointedBy !== '-' ? r.AppointedBy : 'Admin'),
          appointedAt: String(r.AppointedAt && r.AppointedAt !== '-' ? r.AppointedAt : '')
        });
      }
      var normalizedTabMap = {};
      for (var tbk in tabMap) {
        if (!tabMap.hasOwnProperty(tbk)) continue;
        var nList = normalizeBatchMonitorsEntry(tabMap[tbk]);
        if (nList.length > 0) normalizedTabMap[tbk] = nList;
      }
      if (Object.keys(normalizedTabMap).length > 0) return normalizedTabMap;
    }
  } catch (bmErr) {}
  if (Array.isArray(settings)) {
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key).toUpperCase().trim() === 'BATCH_MONITORS_JSON') {
        var parsed = parseReadableSheetData(settings[i].Value, {});
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          var normalizedMap = {};
          for (var bKey in parsed) {
            if (!parsed.hasOwnProperty(bKey)) continue;
            var list = normalizeBatchMonitorsEntry(parsed[bKey]);
            if (list.length > 0) normalizedMap[bKey] = list;
          }
          return normalizedMap;
        }
      }
    }
  }
  return {};
}

function writeBatchMonitorsTabular_(monitorsMap) {
  var rows = [];
  var map = (monitorsMap && typeof monitorsMap === 'object') ? monitorsMap : {};
  for (var bName in map) {
    if (!map.hasOwnProperty(bName)) continue;
    var list = normalizeBatchMonitorsEntry(map[bName]);
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      rows.push({
        'BatchName': bName,
        'UserID': m.userId || '-',
        'UserName': m.userName || m.userId || '-',
        'Email': m.email || '-',
        'Mobile': m.mobile || '-',
        'Designation': m.designation || m.monitorType || 'Top-Performing Student Monitor',
        'AppointedBy': m.appointedBy || 'Admin',
        'AppointedAt': m.appointedAt || new Date().toISOString()
      });
    }
  }
  replaceSheetTabularRows('BATCH_MONITORS', rows);
  removeSettingsKey('BATCH_MONITORS_JSON');
}

function parseBatchGroupMessagesSettings(settings) {
  try {
    var msgRows = getSheetData('BATCH_MESSAGES');
    if (msgRows && msgRows.length > 0) {
      var replyRows = [];
      try { replyRows = getSheetData('BATCH_MESSAGE_REPLIES'); } catch (rErr) {}
      var repliesByMsg = {};
      for (var ri = 0; ri < replyRows.length; ri++) {
        var rr = replyRows[ri];
        var mid = String(rr.MessageID || '').trim();
        if (!mid || mid === '-') continue;
        if (!repliesByMsg[mid]) repliesByMsg[mid] = [];
        repliesByMsg[mid].push({
          replyId: String(rr.ReplyID || ('RPL-' + ri)),
          authorId: String(rr.AuthorID && rr.AuthorID !== '-' ? rr.AuthorID : ''),
          authorName: String(rr.AuthorName && rr.AuthorName !== '-' ? rr.AuthorName : 'Member'),
          authorRole: String(rr.AuthorRole && rr.AuthorRole !== '-' ? rr.AuthorRole : 'Student'),
          message: String(rr.Text && rr.Text !== '-' ? rr.Text : ''),
          timestamp: String(rr.Timestamp && rr.Timestamp !== '-' ? rr.Timestamp : '')
        });
      }
      var optRows = [];
      var voteRows = [];
      try { optRows = getSheetData('BATCH_POLL_OPTIONS'); } catch (oErr) {}
      try { voteRows = getSheetData('BATCH_POLL_VOTES'); } catch (vErr) {}
      var votesByMsgOpt = {};
      for (var vi = 0; vi < voteRows.length; vi++) {
        var vr = voteRows[vi];
        var vKey = String(vr.MessageID || '').trim() + '::' + String(vr.OptionID || '').trim();
        if (!votesByMsgOpt[vKey]) votesByMsgOpt[vKey] = [];
        votesByMsgOpt[vKey].push({
          userId: String(vr.VoterID || '').trim(),
          userName: String(vr.VoterName && vr.VoterName !== '-' ? vr.VoterName : 'Student'),
          votedAt: String(vr.VotedAt && vr.VotedAt !== '-' ? vr.VotedAt : '')
        });
      }
      var optsByMsg = {};
      for (var oi = 0; oi < optRows.length; oi++) {
        var orw = optRows[oi];
        var omid = String(orw.MessageID || '').trim();
        var oid = String(orw.OptionID || '').trim();
        if (!omid || omid === '-') continue;
        if (!optsByMsg[omid]) optsByMsg[omid] = [];
        optsByMsg[omid].push({
          id: oid || ('OPT-' + (optsByMsg[omid].length + 1)),
          text: String(orw.OptionText && orw.OptionText !== '-' ? orw.OptionText : ''),
          order: parseInt(orw.SortOrder || (optsByMsg[omid].length + 1), 10) || (optsByMsg[omid].length + 1),
          votes: votesByMsgOpt[omid + '::' + oid] || []
        });
      }

      var result = [];
      for (var m = msgRows.length - 1; m >= 0; m--) {
        var row = msgRows[m];
        var id = String(row.MessageID || '').trim();
        if (!id || id === '-') continue;
        var vis = String(row.Visibility && row.Visibility !== '-' ? row.Visibility : 'directive').toLowerCase().trim();
        var tag = String(row.Tag && row.Tag !== '-' ? row.Tag : 'discussion');
        var pinned = String(row.Pinned || '').toLowerCase() === 'true' || String(row.Pinned || '').toLowerCase() === 'yes';
        var msgText = String(row.Message && row.Message !== '-' ? row.Message : '');
        var repList = repliesByMsg[id] || [];
        if (repList.length === 0 && row.RepliesJson && row.RepliesJson !== '-' && row.RepliesJson !== '(empty list)') {
          var legacyRep = parseReadableSheetData(row.RepliesJson, []);
          if (Array.isArray(legacyRep)) repList = legacyRep;
        }
        var pOpts = (optsByMsg[id] || []).slice().sort(function(a, b) { return a.order - b.order; }).map(function(o) {
          return { id: o.id, text: o.text, votes: o.votes };
        });
        var ts = String(row.Timestamp && row.Timestamp !== '-' ? row.Timestamp : '');
        result.push({
          id: id,
          batchName: String(row.BatchName && row.BatchName !== '-' ? row.BatchName : 'RP-Trail'),
          authorId: String(row.AuthorID && row.AuthorID !== '-' ? row.AuthorID : ''),
          senderId: String(row.AuthorID && row.AuthorID !== '-' ? row.AuthorID : ''),
          authorName: String(row.AuthorName && row.AuthorName !== '-' ? row.AuthorName : 'Member'),
          senderName: String(row.AuthorName && row.AuthorName !== '-' ? row.AuthorName : 'Member'),
          authorRole: String(row.AuthorRole && row.AuthorRole !== '-' ? row.AuthorRole : 'Student'),
          senderRole: String(row.AuthorRole && row.AuthorRole !== '-' ? row.AuthorRole : 'Student'),
          visibility: vis,
          recipientMonitorId: String(row.RecipientMonitorID && row.RecipientMonitorID !== '-' ? row.RecipientMonitorID : ''),
          studentUserId: String(row.StudentUserID && row.StudentUserID !== '-' ? row.StudentUserID : ''),
          studentUserName: String(row.StudentUserName && row.StudentUserName !== '-' ? row.StudentUserName : ''),
          status: String(row.Status && row.Status !== '-' ? row.Status : (vis === 'private_monitor' ? 'open' : 'published')),
          replies: repList,
          message: msgText,
          messageText: msgText,
          tag: tag,
          msgType: tag,
          pinned: pinned,
          isPinned: pinned,
          pollQuestion: (tag === 'poll' || vis === 'poll') ? msgText : '',
          pollOptions: pOpts,
          pollStartTime: String(row.PollStartTime && row.PollStartTime !== '-' ? row.PollStartTime : ''),
          pollEndTime: String(row.PollEndTime && row.PollEndTime !== '-' ? row.PollEndTime : ''),
          allowMultiple: String(row.AllowMultiple || '').toLowerCase() === 'yes' || String(row.AllowMultiple || '').toLowerCase() === 'true',
          targetWpm: String(row.TargetWPM && row.TargetWPM !== '-' ? row.TargetWPM : ''),
          targetAcc: String(row.TargetAcc && row.TargetAcc !== '-' ? row.TargetAcc : ''),
          targetDeadline: String(row.TargetDeadline && row.TargetDeadline !== '-' ? row.TargetDeadline : ''),
          createdAt: ts,
          timestamp: ts
        });
      }
      if (result.length > 0) return result.slice(0, 150);
    }
  } catch (bgmErr) {}
  if (Array.isArray(settings)) {
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key).toUpperCase().trim() === 'BATCH_GROUP_MESSAGES_JSON') {
        var parsed = parseReadableSheetData(settings[i].Value, []);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  }
  return [];
}

function parseDateSpecificBannersSettings(settings) {
  try {
    var rows = getSheetData('DATE_BANNERS');
    if (rows && rows.length > 0) {
      var list = [];
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        var dt = normalizeSheetDateYmd_(row.Date);
        if (!dt || dt === '-') continue;
        list.push({
          date: dt,
          enabled: String(row.Enabled || 'Yes').toLowerCase() !== 'no' && String(row.Enabled || 'Yes').toLowerCase() !== 'false',
          mode: String(row.Mode && row.Mode !== '-' ? row.Mode : 'image_text'),
          title: String(row.Title && row.Title !== '-' ? row.Title : ''),
          text: String(row.Text && row.Text !== '-' ? row.Text : ''),
          imageUrl: String(row.ImageUrl && row.ImageUrl !== '-' ? row.ImageUrl : ''),
          ctaText: String(row.CtaText && row.CtaText !== '-' ? row.CtaText : ''),
          ctaLink: String(row.CtaLink && row.CtaLink !== '-' ? row.CtaLink : ''),
          updatedAt: String(row.UpdatedAt && row.UpdatedAt !== '-' ? row.UpdatedAt : '')
        });
      }
      if (list.length > 0) return list;
    }
  } catch (dbErr) {}
  if (Array.isArray(settings)) {
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key).toUpperCase().trim() === 'DATE_SPECIFIC_BANNERS_JSON') {
        var parsed = parseReadableSheetData(settings[i].Value, []);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  }
  return [];
}

function _matchLiveTestCategoryToken_(rawVal) {
  var c = String(rawVal || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();
  if (!c || c === 'live' || c === 'livetest' || c === 'scheduled' || c === 'all' || c === 'test' || c === 'exam') return '';
  if (c === 'cbt' || c === 'cbttest' || c === 'cbtmock' || c === 'mcq' || c.indexOf('cbttest') !== -1 || c.indexOf('cbtmock') !== -1 || c.indexOf('mcq') !== -1 || c.indexOf('cbt') === 0) return 'cbttest';
  if (c === 'pitman' || c === 'shorthand' || c === 'pitmanbook' || c.indexOf('pitman') !== -1 || c.indexOf('shorthand') !== -1) return 'pitman';
  if (c === 'audio' || c === 'dictation' || c === 'audiodictation' || c.indexOf('audio') !== -1 || c.indexOf('dictation') !== -1) return 'audio';
  if (c === 'typing' || c === 'typingtest' || c === 'skilltyping' || c.indexOf('typing') !== -1) return 'typingtest';
  return '';
}

function normalizeLiveTestCategoryKey_(rawVal, rowHint, materialsTypeById) {
  var direct = _matchLiveTestCategoryToken_(rawVal);
  if (direct) return direct;
  if (rowHint && typeof rowHint === 'object') {
    var alt = _matchLiveTestCategoryToken_(rowHint.Category || rowHint.category || rowHint.testType || rowHint.Type || rowHint.type);
    if (alt) return alt;
    var rk = String(rowHint.EvalRuleKey || rowHint.evalRuleKey || '').trim();
    if (rk) {
      var fromRk = _matchLiveTestCategoryToken_(rk.split('_')[0] || rk);
      if (fromRk) return fromRk;
    }
    var mid = String(rowHint.MaterialID || rowHint.materialId || '').trim();
    if (mid && materialsTypeById && materialsTypeById[mid]) {
      var fromMat = _matchLiveTestCategoryToken_(materialsTypeById[mid]);
      if (fromMat) return fromMat;
    }
    var ov = rowHint.customOverrides || rowHint;
    if (ov.PitmanImageUrl || ov.pitmanImageUrl) return 'pitman';
    if (ov.VoiceMode || ov.voiceMode || ov.SpeedWpm || ov.speedWpm || ov.FluctuationMode || ov.fluctuationMode) return 'audio';
    var fromTitle = _matchLiveTestCategoryToken_(rowHint.Title || rowHint.title || rowHint.examName);
    if (fromTitle) return fromTitle;
  }
  return '';
}

function parseScheduledLiveTestsSettings(settings) {
  try {
    var rows = getSheetData('SCHEDULED_LIVE_TESTS');
    if (rows && rows.length > 0) {
      var materialsTypeById = null;
      var getMaterialsTypeMap = function() {
        if (materialsTypeById !== null) return materialsTypeById;
        materialsTypeById = {};
        try {
          var mats = getSheetData('MATERIALS');
          for (var m = 0; m < mats.length; m++) {
            var idStr = String(mats[m].ID || '').trim();
            if (idStr) materialsTypeById[idStr] = String(mats[m].Type || '').trim();
          }
        } catch (_mErr) {}
        return materialsTypeById;
      };
      var list = [];
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        var tid = String(row.TestID || '').trim();
        var title = String(row.Title || '').trim();
        if ((!tid || tid === '-') && (!title || title === '-')) continue;

        var cleanStr = function(v, fb) {
          var s = String(v !== undefined && v !== null ? v : '').trim();
          return (!s || s === '-') ? (fb !== undefined ? fb : '') : s;
        };
        var cleanNum = function(v, allowZero) {
          var s = cleanStr(v, '');
          if (s === '') return null;
          var n = Number(s);
          if (isNaN(n)) return null;
          return allowZero ? (n >= 0 ? n : null) : (n > 0 ? n : null);
        };

        var directCat = _matchLiveTestCategoryToken_(cleanStr(row.Category, '') || cleanStr(row.Type, ''));
        var resolvedCat = directCat || normalizeLiveTestCategoryKey_(cleanStr(row.Category, '') || cleanStr(row.Type, ''), row, getMaterialsTypeMap());
        var targetBatchVal = cleanStr(row.TargetBatch, 'ALL');
        if (targetBatchVal.toUpperCase() === 'ALL_BATCHES') targetBatchVal = 'ALL';

        var customOverrides = {};
        var vMode = cleanStr(row.VoiceMode, '');
        var spd = cleanNum(row.SpeedWpm, false);
        var fluct = cleanStr(row.FluctuationMode, '');
        var readMins = cleanNum(row.ReadingTimeMins, true);
        var wFrom = cleanNum(row.WordFrom, false);
        var wTo = cleanNum(row.WordTo, false);
        var pitImg = cleanStr(row.PitmanImageUrl, '');
        var customPass = cleanStr(row.CustomPassage, '');
        if (vMode) customOverrides.voiceMode = vMode;
        if (spd !== null) customOverrides.speedWpm = spd;
        if (fluct) customOverrides.fluctuationMode = fluct;
        if (readMins !== null) customOverrides.readingTimeMinutes = readMins;
        if (wFrom !== null) customOverrides.wordFrom = wFrom;
        if (wTo !== null) customOverrides.wordTo = wTo;
        if (pitImg) customOverrides.pitmanImageUrl = pitImg;
        if (customPass) customOverrides.passageText = customPass;
        var extraOvRaw = cleanStr(row.CustomOverridesJson, '');
        if (extraOvRaw) {
          try {
            var parsedExtraOv = JSON.parse(extraOvRaw);
            if (parsedExtraOv && typeof parsedExtraOv === 'object') {
              for (var ovK in parsedExtraOv) {
                if (parsedExtraOv.hasOwnProperty(ovK) && customOverrides[ovK] === undefined) {
                  customOverrides[ovK] = parsedExtraOv[ovK];
                }
              }
            }
          } catch (_ovErr) {}
        }
        var hasCustomOverrides = Object.keys(customOverrides).length > 0;

        var disMins = cleanNum(row.DisappearAfterMinutes, true);
        var remMins = cleanNum(row.AutoReminderMinutes, true);
        var announcedRaw = cleanStr(row.ResultAnnounced, '').toLowerCase();
        var allowReattemptRaw = cleanStr(row.AllowReattempt, '').toLowerCase();
        var reattemptScopeVal = allowReattemptRaw === 'all'
          ? 'all'
          : ((allowReattemptRaw === 'paid' || allowReattemptRaw === 'yes' || allowReattemptRaw === 'true' || allowReattemptRaw === 'on' || allowReattemptRaw === '1') ? 'paid' : 'off');

        list.push({
          id: tid && tid !== '-' ? tid : ('LT-' + (r + 1)),
          title: title && title !== '-' ? title : 'Live Test',
          category: resolvedCat,
          type: resolvedCat,
          materialId: cleanStr(row.MaterialID, ''),
          evalRuleKey: cleanStr(row.EvalRuleKey, ''),
          targetBatch: targetBatchVal || 'ALL',
          startTime: cleanStr(row.StartTime, ''),
          endTime: cleanStr(row.EndTime, ''),
          durationMins: parseInt(row.DurationMins || 0, 10) || 0,
          resultDisplayMode: cleanStr(row.ResultDisplayMode, 'immediate'),
          resultPublishTime: cleanStr(row.ResultPublishTime, ''),
          disappearAfterMinutes: disMins !== null ? disMins : 60,
          autoReminderMinutes: remMins !== null ? remMins : 15,
          resultAnnounced: announcedRaw === 'yes' || announcedRaw === 'true' || announcedRaw === '1',
          reattemptScope: reattemptScopeVal,
          allowReattempt: reattemptScopeVal !== 'off',
          customOverrides: hasCustomOverrides ? customOverrides : null,
          status: cleanStr(row.Status, 'scheduled'),
          createdAt: cleanStr(row.CreatedAt, ''),
          updatedAt: cleanStr(row.UpdatedAt, '')
        });
      }
      if (list.length > 0) return list;
    }
  } catch (ltErr) {}
  if (Array.isArray(settings)) {
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key).toUpperCase().trim() === 'SCHEDULED_LIVE_TESTS_JSON') {
        var parsed = parseReadableSheetData(settings[i].Value, []);
        if (Array.isArray(parsed)) {
          return parsed.map(function(item) {
            var copy = {};
            for (var k in item) { if (item.hasOwnProperty(k)) copy[k] = item[k]; }
            var cKey = normalizeLiveTestCategoryKey_(copy.category || copy.type, copy, null);
            copy.category = cKey;
            copy.type = cKey;
            return copy;
          });
        }
      }
    }
  }
  return [];
}

function parseInstituteBatchesSettings(settings) {
  try {
    var ibSheet = DbConnectionManager.getSheet('INSTITUTE_BATCHES');
    var hasTabSheet = Boolean(ibSheet && ibSheet.getLastRow() >= 1);
    if (hasTabSheet) {
      var rows = getSheetData('INSTITUTE_BATCHES') || [];
      var list = [];
      var seen = {};
      for (var r = 0; r < rows.length; r++) {
        var bName = String(rows[r].BatchName || '').trim();
        if (!bName || bName === '-' || seen[bName.toLowerCase()]) continue;
        seen[bName.toLowerCase()] = true;
        list.push(bName);
      }
      return list;
    }
  } catch (ibErr) {}
  if (Array.isArray(settings)) {
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key).toUpperCase().trim() === 'INSTITUTE_BATCHES_JSON') {
        var parsed = parseReadableSheetData(settings[i].Value, []);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  }
  return [];
}

function writeInstituteBatchesTabular_(batchesArr, valMap, metaMap) {
  var list = Array.isArray(batchesArr) ? batchesArr : [];
  var vMap = (valMap && typeof valMap === 'object') ? valMap : {};
  var mMap = (metaMap && typeof metaMap === 'object') ? metaMap : {};
  var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  var nowIso = new Date().toISOString();
  var seen = {};
  var tabRows = [];
  for (var i = 0; i < list.length; i++) {
    var bName = String(list[i] || '').trim();
    if (!bName || bName === '-' || seen[bName.toLowerCase()]) continue;
    seen[bName.toLowerCase()] = true;
    var meta = mMap[bName] || {};
    var vDate = (vMap[bName] !== undefined && vMap[bName] !== null) ? String(vMap[bName]).trim() : String(meta.validityDate || '').trim();
    var rawSt = String(meta.enrollmentStatus || meta.status || 'Open').trim().toLowerCase();
    var normSt = (bName.toLowerCase() !== 'rp-trail' && (rawSt === 'closed' || rawSt === 'enrollment_closed')) ? 'Closed' : 'Open';
    var acDate = bName.toLowerCase() === 'rp-trail'
      ? ''
      : normalizeSheetDateYmd_(meta.admissionCloseDate || meta.AdmissionCloseDate || '');
    tabRows.push({
      'BatchName': bName,
      'CreatedAt': String(meta.createdAt || todayIso),
      'ValidityDate': vDate || '-',
      'Status': normSt,
      'AdmissionCloseDate': (acDate && acDate !== '-') ? acDate : '-',
      'UpdatedAt': nowIso
    });
  }
  replaceSheetTabularRows('INSTITUTE_BATCHES', tabRows);
  removeSettingsKey('INSTITUTE_BATCHES_JSON');
  removeSettingsKey('BATCH_VALIDITY_MAP_JSON');
  removeSettingsKey('INSTITUTE_BATCHES_META');
}

function upsertSettingsJsonKey(keyName, jsonValue) {
  var sheet = getOrCreateSheet('SETTINGS');
  var data = sheet.getDataRange().getValues();
  var rowIdx = 0;
  var upperKey = String(keyName).toUpperCase().trim();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]).toUpperCase().trim() === upperKey) {
      rowIdx = i + 1;
      break;
    }
  }
  var safeReadable = formatReadableSheetData(jsonValue, 48500);
  if (rowIdx > 0) {
    sheet.getRange(rowIdx, 2).setValue(safeReadable);
  } else {
    sheet.appendRow([upperKey, safeReadable]);
  }
  invalidateSheetCache('SETTINGS');
}

function handleAppointBatchMonitor(payload) {
  var batchName = String(payload.batchName || payload.batch || '').trim();
  var targetUserId = String(payload.targetUserId || payload.userId || '').trim();
  var userName = sanitizeInput(String(payload.userName || targetUserId));
  var designation = sanitizeInput(String(payload.monitorType || payload.designation || 'Top-Performing Student Monitor'));
  var isMonitor = payload.isMonitor !== false;

  if (!batchName) {
    return { success: false, message: 'Batch name is required.' };
  }

  var settings = getSheetData('SETTINGS');
  var monitorsMap = parseBatchMonitorsSettings(settings) || {};

  var currentList = normalizeBatchMonitorsEntry(monitorsMap[batchName]);
  var nextList = currentList.slice();

  if (Array.isArray(payload.monitorsList)) {
    var cleanPassed = [];
    for (var pIdx = 0; pIdx < payload.monitorsList.length; pIdx++) {
      var item = payload.monitorsList[pIdx];
      if (!item || !item.userId) continue;
      cleanPassed.push({
        userId: String(item.userId).trim(),
        userName: sanitizeInput(String(item.userName || item.name || item.userId)),
        email: String(item.email || '-'),
        mobile: String(item.mobile || '-'),
        role: String(item.role || 'user'),
        monitorType: sanitizeInput(String(item.monitorType || item.designation || 'Top-Performing Student Monitor')),
        designation: sanitizeInput(String(item.designation || item.monitorType || 'Top-Performing Student Monitor')),
        appointedAt: String(item.appointedAt || new Date().toISOString()),
        appointedBy: sanitizeInput(String(item.appointedBy || payload.appointedBy || payload.requesterName || 'Admin'))
      });
    }
    nextList = normalizeBatchMonitorsEntry(cleanPassed);
  } else if (isMonitor && targetUserId) {
    var targetLow = targetUserId.toLowerCase();
    var existingIdx = -1;
    for (var ei = 0; ei < nextList.length; ei++) {
      if (String(nextList[ei].userId || '').trim().toLowerCase() === targetLow) {
        existingIdx = ei;
        break;
      }
    }
    if (existingIdx === -1 && nextList.length >= MAX_BATCH_MONITORS_PER_BATCH) {
      return {
        success: false,
        batchMonitors: monitorsMap,
        batchMonitorsMap: monitorsMap,
        message: 'Maximum ' + MAX_BATCH_MONITORS_PER_BATCH + ' Batch Monitors can be appointed for "' + batchName + '". Remove an existing monitor first.'
      };
    }
    var newMonitorObj = {
      userId: targetUserId,
      userName: userName,
      email: String(payload.email || '-'),
      mobile: String(payload.mobile || '-'),
      role: String(payload.role || 'user'),
      monitorType: designation,
      designation: designation,
      appointedAt: new Date().toISOString(),
      appointedBy: sanitizeInput(String(payload.appointedBy || payload.requesterName || 'Admin'))
    };
    if (existingIdx >= 0) {
      nextList[existingIdx] = newMonitorObj;
    } else {
      nextList.push(newMonitorObj);
    }
  } else {
    if (targetUserId) {
      var remLow = targetUserId.toLowerCase();
      nextList = nextList.filter(function(m) {
        return String(m.userId || '').trim().toLowerCase() !== remLow;
      });
    } else {
      nextList = [];
    }
  }

  if (nextList.length > 0) {
    monitorsMap[batchName] = nextList.slice(0, MAX_BATCH_MONITORS_PER_BATCH);
  } else {
    delete monitorsMap[batchName];
  }

  writeBatchMonitorsTabular_(monitorsMap);

  handleLogActivity({
    userId: payload.requesterId || 'ADMIN',
    userName: payload.appointedBy || payload.requesterName || 'Admin',
    activityType: isMonitor ? 'APPOINT_BATCH_MONITOR' : 'REMOVE_BATCH_MONITOR',
    details: isMonitor
      ? ('Appointed ' + userName + ' (' + targetUserId + ') as ' + designation + ' for batch "' + batchName + '" (' + (monitorsMap[batchName] ? monitorsMap[batchName].length : 0) + '/' + MAX_BATCH_MONITORS_PER_BATCH + ')')
      : ('Removed Batch Monitor ' + (targetUserId ? ('(' + targetUserId + ') ') : '') + 'from batch "' + batchName + '" (' + (monitorsMap[batchName] ? monitorsMap[batchName].length : 0) + '/' + MAX_BATCH_MONITORS_PER_BATCH + ' remaining)')
  });

  // Notify appointed / removed Batch Monitor(s) via Email
  try {
    var monUsers = getSheetData('USERS');
    var findUserEmail = function(uid, fallbackEmail) {
      var fb = String(fallbackEmail || '').trim();
      if (fb && fb !== '-' && fb.indexOf('@') > 0) return fb;
      for (var mu = 0; mu < monUsers.length; mu++) {
        if (String(monUsers[mu].UserID || '').trim().toLowerCase() === String(uid || '').trim().toLowerCase()) {
          return String(monUsers[mu].Email || '').trim();
        }
      }
      return '';
    };
    var monActor = String(payload.appointedBy || payload.requesterName || 'Administrator').trim();
    if (Array.isArray(payload.monitorsList)) {
      var prevIds = {};
      for (var ci = 0; ci < currentList.length; ci++) prevIds[String(currentList[ci].userId || '').toLowerCase()] = currentList[ci];
      var nextIds = {};
      for (var ni = 0; ni < nextList.length; ni++) {
        var nk = String(nextList[ni].userId || '').toLowerCase();
        nextIds[nk] = nextList[ni];
        if (!prevIds[nk]) {
          var emNew = findUserEmail(nextList[ni].userId, nextList[ni].email);
          if (emNew) sendAccountLifecycleEmail_(emNew, nextList[ni].userName || nextList[ni].userId, 'BATCH_MONITOR_APPOINTED', { batch: batchName, designation: nextList[ni].designation || designation, updatedBy: monActor });
        }
      }
      for (var pk in prevIds) {
        if (!nextIds[pk]) {
          var emRem = findUserEmail(prevIds[pk].userId, prevIds[pk].email);
          if (emRem) sendAccountLifecycleEmail_(emRem, prevIds[pk].userName || prevIds[pk].userId, 'BATCH_MONITOR_REMOVED', { batch: batchName, updatedBy: monActor });
        }
      }
    } else if (targetUserId) {
      var monEmail = findUserEmail(targetUserId, payload.email);
      if (monEmail) {
        sendAccountLifecycleEmail_(monEmail, userName, isMonitor ? 'BATCH_MONITOR_APPOINTED' : 'BATCH_MONITOR_REMOVED', {
          batch: batchName,
          designation: designation,
          updatedBy: monActor
        });
      }
    }
  } catch (_monMailErr) {}

  return {
    success: true,
    batchMonitors: monitorsMap,
    batchMonitorsMap: monitorsMap,
    monitorsForBatch: monitorsMap[batchName] || [],
    maxMonitors: MAX_BATCH_MONITORS_PER_BATCH,
    message: isMonitor
      ? ('Appointed ' + userName + ' as Batch Monitor for "' + batchName + '" (' + (monitorsMap[batchName] ? monitorsMap[batchName].length : 0) + '/' + MAX_BATCH_MONITORS_PER_BATCH + ').')
      : ('Removed Batch Monitor for "' + batchName + '" (' + (monitorsMap[batchName] ? monitorsMap[batchName].length : 0) + '/' + MAX_BATCH_MONITORS_PER_BATCH + ' remaining).')
  };
}

function handleSaveBatchGroupMessage(payload) {
  var verifiedActorId = String(payload._verifiedUserId || '').trim();
  var verifiedActorRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isVerifiedStaff = (verifiedActorRole === 'admin' || verifiedActorRole === 'superadmin');

  var batchName = sanitizeInput(String(payload.batchName || payload.batch || 'RP-Trail').trim());
  var senderId = isVerifiedStaff
    ? String(payload.authorId || payload.senderId || payload.userId || verifiedActorId || 'ADMIN').trim()
    : (verifiedActorId || String(payload.authorId || payload.senderId || payload.userId || 'USER').trim());
  var senderName = sanitizeInput(String(payload.authorName || payload.senderName || payload.userName || 'Batch Member'));
  var requestedRole = sanitizeInput(String(payload.authorRole || payload.senderRole || 'Student'));
  var messageText = sanitizeInput(String(payload.message || payload.messageText || '').trim());
  var msgType = sanitizeInput(String(payload.tag || payload.msgType || 'discussion'));
  var visibility = String(payload.visibility || (msgType === 'private_query' ? 'private_monitor' : 'directive')).toLowerCase().trim();
  var isPinned = Boolean(payload.pinned !== undefined ? payload.pinned : payload.isPinned);
  var targetWpm = sanitizeInput(String(payload.targetWpm || '').trim());
  var targetAcc = sanitizeInput(String(payload.targetAcc || '').trim());
  var targetDeadline = sanitizeInput(String(payload.targetDeadline || '').trim());

  if (!messageText || messageText === '-') {
    return { success: false, message: 'Message text cannot be empty.' };
  }

  var settingsRows = getSheetData('SETTINGS');
  var monitorsMap = parseBatchMonitorsSettings(settingsRows) || {};
  var messagesList = parseBatchGroupMessagesSettings(settingsRows) || [];

  var isSuperOrAdmin = isVerifiedStaff;
  var appointedListForBatch = normalizeBatchMonitorsEntry(monitorsMap[batchName]);
  var primaryMonitorForBatch = appointedListForBatch.length > 0 ? appointedListForBatch[0] : null;
  var isMonitorOfTargetBatch = isUserInBatchMonitorsList(appointedListForBatch, senderId);
  var senderRole = isSuperOrAdmin
    ? (requestedRole || (verifiedActorRole === 'superadmin' ? 'Superadmin' : 'Admin'))
    : (isMonitorOfTargetBatch ? 'Batch Monitor' : 'Student');

  // Verify non-admin sender is actually enrolled in or appointed as Batch Monitor for target batchName
  if (!isSuperOrAdmin && !isMonitorOfTargetBatch) {
    var allUsersForCheck = getSheetData('USERS');
    var senderAllowedInBatch = false;
    for (var uChk = 0; uChk < allUsersForCheck.length; uChk++) {
      if (String(allUsersForCheck[uChk].UserID) === String(senderId)) {
        if (!payload.authorName && !payload.senderName && allUsersForCheck[uChk].Name) {
          senderName = sanitizeInput(String(allUsersForCheck[uChk].Name));
        }
        var uBatchesRaw = normalizeUserBatchesWithFreeTier(allUsersForCheck[uChk].Batch || 'RP-Trail')
          .split(',')
          .map(function(b) { return b.trim().toLowerCase(); });
        senderAllowedInBatch = uBatchesRaw.indexOf(String(batchName).toLowerCase()) !== -1;
        break;
      }
    }
    if (!senderAllowedInBatch) {
      return {
        success: false,
        message: 'Access Restricted: You can only post or message inside batches in which you are enrolled or appointed as Batch Monitor.'
      };
    }
  }

  // Support 4 communication channels:
  // 1) 'directive' (Pinned / Official Announcements shown on Dashboard & Batch Hub)
  // 2) 'general_chat' (General Batch Communication shown in Batch Monitor & Communication tab only)
  // 3) 'poll' (Interactive Batch Poll shown in Batch Monitor & Communication tab only)
  // 4) 'private_monitor' (Private 1-to-1 Query to Batch Monitor)
  if (visibility === 'private_monitor' || msgType === 'private_query') {
    visibility = 'private_monitor';
    msgType = 'private_query';
    isPinned = false;
  } else if (msgType === 'poll' || visibility === 'poll' || Array.isArray(payload.pollOptions)) {
    if (!isSuperOrAdmin && !isMonitorOfTargetBatch) {
      return {
        success: false,
        message: 'Permission Denied: Only Batch Monitors, Admins, and Superadmins can create batch polls.'
      };
    }
    visibility = 'poll';
    msgType = 'poll';
  } else if (visibility === 'general_chat' || msgType === 'general_chat' || msgType === 'discussion') {
    if (!isSuperOrAdmin && !isMonitorOfTargetBatch && isPinned) {
      isPinned = false;
    }
    visibility = (isPinned && (isSuperOrAdmin || isMonitorOfTargetBatch)) ? 'directive' : 'general_chat';
  } else {
    if (!isSuperOrAdmin && !isMonitorOfTargetBatch) {
      visibility = 'general_chat';
      isPinned = false;
    } else {
      visibility = 'directive';
    }
  }

  var recipientMonitorId = String(payload.recipientMonitorId || (primaryMonitorForBatch ? primaryMonitorForBatch.userId : 'MONITOR')).trim();
  var recipientMonitorName = sanitizeInput(String(payload.recipientMonitorName || (primaryMonitorForBatch ? primaryMonitorForBatch.userName : 'Appointed Batch Monitor')));
  var studentUserId = (isSuperOrAdmin || isMonitorOfTargetBatch)
    ? String(payload.studentUserId || senderId).trim()
    : senderId;
  var studentUserName = (isSuperOrAdmin || isMonitorOfTargetBatch)
    ? sanitizeInput(String(payload.studentUserName || senderName))
    : senderName;

  var pollOptionsClean = [];
  if (Array.isArray(payload.pollOptions)) {
    for (var pIdx = 0; pIdx < payload.pollOptions.length; pIdx++) {
      var rawOpt = payload.pollOptions[pIdx];
      var optText = typeof rawOpt === 'string' ? rawOpt : (rawOpt && rawOpt.text ? rawOpt.text : '');
      optText = sanitizeInput(String(optText || '').trim());
      if (optText && optText !== '-') {
        pollOptionsClean.push({
          id: (rawOpt && rawOpt.id) ? String(rawOpt.id) : ('OPT-' + (pIdx + 1)),
          text: optText,
          votes: (rawOpt && Array.isArray(rawOpt.votes)) ? rawOpt.votes : []
        });
      }
    }
  }

  var nowIso = payload.createdAt || new Date().toISOString();
  var newMsg = {
    id: String(payload.id || ('BMSG-' + Date.now() + '-' + Math.floor(100 + Math.random() * 899))),
    batchName: batchName,
    authorId: senderId,
    senderId: senderId,
    authorName: senderName,
    senderName: senderName,
    authorRole: senderRole,
    senderRole: senderRole,
    visibility: visibility,
    recipientMonitorId: recipientMonitorId,
    recipientMonitorName: recipientMonitorName,
    studentUserId: studentUserId,
    studentUserName: studentUserName,
    status: visibility === 'private_monitor' ? 'open' : 'published',
    replies: Array.isArray(payload.replies) ? payload.replies : [],
    message: messageText,
    messageText: messageText,
    tag: msgType,
    msgType: msgType,
    pinned: isPinned,
    isPinned: isPinned,
    pollQuestion: msgType === 'poll' ? messageText : '',
    pollOptions: pollOptionsClean,
    pollStartTime: String(payload.pollStartTime || payload.startTime || '').trim(),
    pollEndTime: String(payload.pollEndTime || payload.endTime || '').trim(),
    allowMultiple: Boolean(payload.allowMultiple),
    targetWpm: targetWpm !== '-' ? targetWpm : '',
    targetAcc: targetAcc !== '-' ? targetAcc : '',
    targetDeadline: targetDeadline !== '-' ? targetDeadline : '',
    createdAt: nowIso,
    timestamp: nowIso
  };

  messagesList.unshift(newMsg);
  if (messagesList.length > 150) {
    messagesList = messagesList.slice(0, 150);
  }

  // Persist cleanly to 1-value-per-cell BATCH_MESSAGES (+ BATCH_POLL_OPTIONS if poll)
  try {
    var bSheet = getOrCreateSheet('BATCH_MESSAGES');
    appendMappedSheetRow(bSheet, 'BATCH_MESSAGES', {
      'MessageID': newMsg.id,
      'BatchName': newMsg.batchName,
      'AuthorID': newMsg.authorId,
      'AuthorName': newMsg.authorName,
      'AuthorRole': newMsg.authorRole,
      'Visibility': newMsg.visibility,
      'RecipientMonitorID': newMsg.recipientMonitorId,
      'StudentUserID': newMsg.studentUserId,
      'StudentUserName': newMsg.studentUserName,
      'Tag': newMsg.tag,
      'Pinned': newMsg.pinned ? 'Yes' : 'No',
      'Message': safeSheetCellValue(newMsg.message, 45000),
      'TargetWPM': defaultDash(newMsg.targetWpm),
      'TargetAcc': defaultDash(newMsg.targetAcc),
      'TargetDeadline': defaultDash(newMsg.targetDeadline),
      'Status': newMsg.status,
      'Timestamp': newMsg.timestamp,
      'PollStartTime': defaultDash(newMsg.pollStartTime),
      'PollEndTime': defaultDash(newMsg.pollEndTime),
      'AllowMultiple': newMsg.allowMultiple ? 'Yes' : 'No'
    });
    DbConnectionManager.markDirty('BATCH_MESSAGES');
    invalidateSheetCache('BATCH_MESSAGES');
    if (pollOptionsClean.length > 0) {
      var optSheet = getOrCreateSheet('BATCH_POLL_OPTIONS');
      for (var poIdx = 0; poIdx < pollOptionsClean.length; poIdx++) {
        appendMappedSheetRow(optSheet, 'BATCH_POLL_OPTIONS', {
          'OptionID': pollOptionsClean[poIdx].id,
          'MessageID': newMsg.id,
          'OptionText': pollOptionsClean[poIdx].text,
          'SortOrder': poIdx + 1
        });
      }
      DbConnectionManager.markDirty('BATCH_POLL_OPTIONS');
      invalidateSheetCache('BATCH_POLL_OPTIONS');
    }
    removeSettingsKey('BATCH_GROUP_MESSAGES_JSON');
  } catch (bErr) {}

  handleLogActivity({
    userId: senderId,
    userName: senderName + ' (' + senderRole + ')',
    activityType: visibility === 'private_monitor' ? 'BATCH_MONITOR_PRIVATE_QUERY' : 'BATCH_INSTRUCTOR_DIRECTIVE',
    details: '[' + batchName + '] [' + visibility.toUpperCase() + '] ' + messageText.slice(0, 120)
  });

  if (visibility === 'directive' && isSuperOrAdmin && payload.skipTelegramPing !== true) {
    dispatchServerTelegramNotificationSafe('📣 Official Directive (' + batchName + ')', messageText, 'BATCH DIRECTIVE');
  }

  return {
    success: true,
    newMessage: newMsg,
    batchGroupMessages: isSuperOrAdmin ? messagesList : handleGetBatchGroupMessages({ _verifiedUserId: verifiedActorId, _verifiedRole: verifiedActorRole }).batchGroupMessages,
    message: visibility === 'private_monitor'
      ? ('Private query sent directly to Batch Monitor (' + recipientMonitorName + ')!')
      : 'Instructor directive posted to Main Announcement Feed!'
  };
}

function handleReplyBatchGroupMessage(payload) {
  var verifiedActorId = String(payload._verifiedUserId || '').trim();
  var verifiedActorRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isStaff = (verifiedActorRole === 'admin' || verifiedActorRole === 'superadmin');

  var msgId = String(payload.messageId || payload.msgId || payload.id || '').trim();
  var replyText = sanitizeInput(String(payload.replyText || payload.message || '').trim());
  var replierId = isStaff
    ? String(payload.replierId || payload.userId || verifiedActorId || 'ADMIN').trim()
    : (verifiedActorId || String(payload.replierId || payload.userId || '').trim());
  var replierName = sanitizeInput(String(payload.replierName || payload.userName || 'Batch Member'));
  var requestedReplierRole = sanitizeInput(String(payload.replierRole || payload.userRole || 'Student'));
  var newStatus = String(payload.status || '').toLowerCase().trim();

  if (!msgId) return { success: false, message: 'Message ID is required.' };
  if (!replyText && !newStatus) return { success: false, message: 'Reply message or status update is required.' };

  var replySettings = getSheetData('SETTINGS');
  var messagesList = parseBatchGroupMessagesSettings(replySettings) || [];
  var monitorsMap = parseBatchMonitorsSettings(replySettings) || {};

  var updatedMsg = null;
  var createdReplyObj = null;
  var nowIso = new Date().toISOString();
  for (var m = 0; m < messagesList.length; m++) {
    if (String(messagesList[m].id) === msgId) {
      var targetThread = messagesList[m];
      var msgBatchName = String(targetThread.batchName || targetThread.batch || 'RP-Trail').trim();
      var msgBatchLower = msgBatchName.toLowerCase();
      var isMonitorOfMsgBatch = Boolean(replierId && isUserInBatchMonitorsList(monitorsMap[msgBatchName], replierId));
      if (!isMonitorOfMsgBatch && replierId) {
        var monList = getMonitoredBatchesForUserId(replierId).map(function(b) { return String(b || '').toLowerCase().trim(); });
        isMonitorOfMsgBatch = monList.indexOf(msgBatchLower) !== -1;
      }
      var threadOwnerId = String(targetThread.studentUserId || targetThread.authorId || targetThread.senderId || '').trim();
      var isThreadOwner = Boolean(replierId && threadOwnerId && threadOwnerId === replierId);

      if (!isStaff && !isMonitorOfMsgBatch) {
        if (String(targetThread.visibility || '').toLowerCase() === 'private_monitor') {
          if (!isThreadOwner) {
            return { success: false, unauthorized: true, message: 'Forbidden: Only the thread owner, assigned Batch Monitor, or Admin can reply to this private thread.' };
          }
        } else if (msgBatchLower !== 'all_batches') {
          var usersCheck = getSheetData('USERS');
          var inBatch = false;
          for (var u = 0; u < usersCheck.length; u++) {
            if (String(usersCheck[u].UserID) === replierId) {
              var uBatches = normalizeUserBatchesWithFreeTier(usersCheck[u].Batch || 'RP-Trail')
                .split(',')
                .map(function(b) { return b.trim().toLowerCase(); });
              inBatch = uBatches.indexOf(msgBatchLower) !== -1;
              break;
            }
          }
          if (!inBatch && !isThreadOwner) {
            return { success: false, unauthorized: true, message: 'Forbidden: You can only reply inside batches you belong to.' };
          }
        }
      }

      var replierRole = isStaff
        ? (requestedReplierRole || (verifiedActorRole === 'superadmin' ? 'Superadmin' : 'Admin'))
        : (isMonitorOfMsgBatch ? 'Batch Monitor' : 'Student');

      if (!Array.isArray(targetThread.replies)) {
        targetThread.replies = [];
      }
      if (replyText && replyText !== '-') {
        createdReplyObj = {
          replyId: 'RPL-' + Date.now() + '-' + Math.floor(100 + Math.random() * 899),
          authorId: replierId,
          authorName: replierName,
          authorRole: replierRole,
          message: replyText,
          timestamp: nowIso
        };
        targetThread.replies.push(createdReplyObj);
      }
      if (newStatus === 'resolved' || newStatus === 'open' || newStatus === 'replied') {
        targetThread.status = newStatus;
      } else if (replyText && replyText !== '-') {
        var rRoleLower = String(replierRole).toLowerCase();
        targetThread.status = (rRoleLower.indexOf('monitor') !== -1 || rRoleLower.indexOf('instructor') !== -1 || rRoleLower.indexOf('admin') !== -1) ? 'replied' : 'open';
      }
      targetThread.updatedAt = nowIso;
      updatedMsg = targetThread;
      break;
    }
  }

  if (!updatedMsg) {
    return { success: false, message: 'Query thread not found.' };
  }

  // Persist reply as 1 clean tabular row in BATCH_MESSAGE_REPLIES & update status in BATCH_MESSAGES
  try {
    if (createdReplyObj) {
      var rSheet = getOrCreateSheet('BATCH_MESSAGE_REPLIES');
      appendMappedSheetRow(rSheet, 'BATCH_MESSAGE_REPLIES', {
        'ReplyID': createdReplyObj.replyId,
        'MessageID': msgId,
        'BatchName': String(updatedMsg.batchName || 'RP-Trail'),
        'AuthorID': createdReplyObj.authorId,
        'AuthorName': createdReplyObj.authorName,
        'AuthorRole': createdReplyObj.authorRole,
        'Text': safeSheetCellValue(createdReplyObj.message, 45000),
        'Timestamp': createdReplyObj.timestamp
      });
      DbConnectionManager.markDirty('BATCH_MESSAGE_REPLIES');
      invalidateSheetCache('BATCH_MESSAGE_REPLIES');
    }
    var bSheet = getOrCreateSheet('BATCH_MESSAGES');
    var bHeaders = ensureSheetHeadersCached(bSheet, 'BATCH_MESSAGES');
    var bHdrLower = bHeaders.map(function(h) { return String(h || '').trim().toLowerCase(); });
    var repliesColIdx = bHdrLower.indexOf('repliesjson');
    var statusColIdx = bHdrLower.indexOf('status');
    var bData = bSheet.getDataRange().getValues();
    for (var r = 1; r < bData.length; r++) {
      if (String(bData[r][0]) === msgId) {
        if (repliesColIdx !== -1) bSheet.getRange(r + 1, repliesColIdx + 1).setValue('-');
        if (statusColIdx !== -1) bSheet.getRange(r + 1, statusColIdx + 1).setValue(updatedMsg.status || 'replied');
        DbConnectionManager.markDirty('BATCH_MESSAGES');
        invalidateSheetCache('BATCH_MESSAGES');
        break;
      }
    }
    removeSettingsKey('BATCH_GROUP_MESSAGES_JSON');
  } catch (bErr2) {}

  return {
    success: true,
    updatedMessage: updatedMsg,
    batchGroupMessages: isStaff ? messagesList : handleGetBatchGroupMessages({ _verifiedUserId: verifiedActorId, _verifiedRole: verifiedActorRole }).batchGroupMessages,
    message: 'Reply synced in real time!'
  };
}

function handleGetBatchGroupMessages(payload) {
  payload = payload || {};
  var settings = getSheetData('SETTINGS');
  var batchGroupMessages = parseBatchGroupMessagesSettings(settings);
  var batchMonitors = parseBatchMonitorsSettings(settings);
  var verifiedRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isVerifiedStaff = (verifiedRole === 'admin' || verifiedRole === 'superadmin');
  var reqUserId = isVerifiedStaff
    ? String(payload.userId || payload._verifiedUserId || '').trim()
    : String(payload._verifiedUserId || '').trim();

  if (!isVerifiedStaff) {
    if (!reqUserId) {
      batchGroupMessages = [];
    } else {
      var usersList = getSheetData('USERS');
      var reqUser = null;
      for (var i = 0; i < usersList.length; i++) {
        if (String(usersList[i].UserID) === reqUserId) {
          reqUser = usersList[i];
          break;
        }
      }
      if (!reqUser) {
        batchGroupMessages = [];
      } else {
        var roleLower = String(reqUser.Role || 'user').toLowerCase().trim();
        var isStaff = (roleLower === 'admin' || roleLower === 'superadmin' || roleLower === 'instructor');
        if (!isStaff) {
          var allowedBatchesLower = normalizeUserBatchesWithFreeTier(reqUser.Batch || 'RP-Trail')
            .split(',')
            .map(function(b) { return b.trim().toLowerCase(); })
            .filter(Boolean);
          var monitoredBatchesLower = [];
          for (var bKey in batchMonitors) {
            if (!batchMonitors.hasOwnProperty(bKey)) continue;
            if (isUserInBatchMonitorsList(batchMonitors[bKey], reqUserId)) {
              var lowB = String(bKey).trim().toLowerCase();
              monitoredBatchesLower.push(lowB);
              if (allowedBatchesLower.indexOf(lowB) === -1) allowedBatchesLower.push(lowB);
            }
          }
          batchGroupMessages = batchGroupMessages.filter(function(m) {
            var msgBatch = String(m.batchName || m.batch || 'RP-Trail').trim().toLowerCase();
            if (msgBatch !== 'all_batches' && allowedBatchesLower.indexOf(msgBatch) === -1) return false;
            if (String(m.visibility || '').toLowerCase() === 'private_monitor') {
              var isMonOfBatch = monitoredBatchesLower.indexOf(msgBatch) !== -1;
              var isStudentOwner = String(m.studentUserId || m.authorId || m.senderId || '') === reqUserId;
              return isMonOfBatch || isStudentOwner;
            }
            return true;
          });
        }
      }
    }
  }
  return {
    success: true,
    batchGroupMessages: batchGroupMessages,
    batchMonitors: batchMonitors,
    batchMonitorsMap: batchMonitors,
    serverTimestamp: new Date().toISOString()
  };
}

function handleSaveSettings(payload) {
  payload = payload || {};
  var updatedKeys = [];
  for (var k in payload) {
    if (!Object.prototype.hasOwnProperty.call(payload, k)) continue;
    if (k === 'actorId' || k === 'actorName' || k.indexOf('_verified') === 0) continue;
    var val = payload[k];
    if (val !== null && typeof val === 'object') {
      upsertSettingsJsonKey(k, val);
    } else {
      upsertSettingScalar(k, val);
    }
    updatedKeys.push(k);
  }
  return {
    success: true,
    updatedKeys: updatedKeys,
    message: 'Settings saved successfully.'
  };
}

function handleDeleteBatchGroupMessage(payload) {
  var msgId = String(payload.messageId || payload.msgId || payload.id || '').trim();
  if (!msgId) return { success: false, message: 'Message ID required.' };

  var actorId = String(payload._verifiedUserId || '').trim();
  var actorRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');

  var messagesList = parseBatchGroupMessagesSettings(getSheetData('SETTINGS')) || [];
  var targetMsg = null;
  for (var t = 0; t < messagesList.length; t++) {
    if (String(messagesList[t].id) === msgId) {
      targetMsg = messagesList[t];
      break;
    }
  }
  if (!targetMsg) {
    return { success: false, message: 'Message not found.' };
  }

  var msgSenderId = String(targetMsg.authorId || targetMsg.senderId || targetMsg.userId || '').trim();
  var msgBatchLower = String(targetMsg.batchName || targetMsg.batch || targetMsg.targetBatch || '').toLowerCase().trim();
  var isAuthor = Boolean(actorId && msgSenderId && msgSenderId === actorId);
  var isMonitorForBatch = false;
  if (!isStaff && !isAuthor && actorId && msgBatchLower && msgBatchLower !== 'all_batches') {
    var monitoredBatchesLower = getMonitoredBatchesForUserId(actorId).map(function(b) { return String(b || '').toLowerCase().trim(); });
    isMonitorForBatch = monitoredBatchesLower.indexOf(msgBatchLower) !== -1;
  }

  if (!isStaff && !isAuthor && !isMonitorForBatch) {
    return {
      success: false,
      unauthorized: true,
      message: 'Forbidden: Only an Admin, the assigned Batch Monitor, or the original author can delete this message.'
    };
  }

  var deleteRowsByMsgId = function(sheetName, colIdx) {
    var sh = DbConnectionManager.getSheet(sheetName);
    if (!sh) return;
    var rows = sh.getDataRange().getValues();
    var removed = 0;
    for (var i = rows.length - 1; i >= 1; i--) {
      if (String(rows[i][colIdx] || '').trim() === msgId) {
        sh.deleteRow(i + 1);
        removed++;
      }
    }
    if (removed > 0) {
      DbConnectionManager.markDirty(sheetName);
      invalidateSheetCache(sheetName);
    }
  };
  deleteRowsByMsgId('BATCH_MESSAGES', 0);
  deleteRowsByMsgId('BATCH_MESSAGE_REPLIES', 1);
  deleteRowsByMsgId('BATCH_POLL_OPTIONS', 1);
  deleteRowsByMsgId('BATCH_POLL_VOTES', 1);
  removeSettingsKey('BATCH_GROUP_MESSAGES_JSON');

  messagesList = messagesList.filter(function(m) { return String(m.id) !== msgId; });
  return {
    success: true,
    batchGroupMessages: isStaff ? messagesList : handleGetBatchGroupMessages({ _verifiedUserId: actorId, _verifiedRole: actorRole }).batchGroupMessages,
    message: 'Message removed.'
  };
}

function handleVoteBatchPoll(payload) {
  var pollId = String(payload.pollId || payload.messageId || payload.id || '').trim();
  var optionId = String(payload.optionId || '').trim();
  var hasOptionIdx = payload.optionIndex !== undefined && payload.optionIndex !== null && payload.optionIndex !== '';
  var optionIdx = hasOptionIdx ? parseInt(payload.optionIndex, 10) : -1;
  var actorRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  var voterId = String(isStaff ? (payload.voterId || payload.userId || payload._verifiedUserId || 'STUDENT') : (payload._verifiedUserId || payload.voterId || payload.userId || 'STUDENT')).trim();
  var voterName = sanitizeInput(String(payload.voterName || payload.userName || 'Student'));
  if (!pollId || (!optionId && (!hasOptionIdx || isNaN(optionIdx) || optionIdx < 0))) {
    return { success: false, message: 'Poll ID and Option ID or Option Index are required.' };
  }

  var messagesList = parseBatchGroupMessagesSettings(getSheetData('SETTINGS')) || [];
  var updatedPoll = null;
  var pollWindowError = '';
  for (var m = 0; m < messagesList.length; m++) {
    var msg = messagesList[m];
    if (String(msg.id) === pollId && Array.isArray(msg.pollOptions)) {
      var nowMs = Date.now();
      if (msg.pollStartTime) {
        var startMs = new Date(msg.pollStartTime).getTime();
        if (!isNaN(startMs) && nowMs < startMs) {
          pollWindowError = 'This poll has not started yet. Voting opens at ' + msg.pollStartTime + '.';
          break;
        }
      }
      if (msg.pollEndTime) {
        var endMs = new Date(msg.pollEndTime).getTime();
        if (!isNaN(endMs) && nowMs > endMs) {
          pollWindowError = 'Voting has closed for this poll (ended at ' + msg.pollEndTime + ').';
          break;
        }
      }
      var allowMulti = Boolean(msg.allowMultiple);
      var hasMatchingOptId = false;
      if (optionId) {
        for (var chk = 0; chk < msg.pollOptions.length; chk++) {
          if (String((msg.pollOptions[chk] && msg.pollOptions[chk].id) || '') === optionId) {
            hasMatchingOptId = true;
            break;
          }
        }
      }
      for (var o = 0; o < msg.pollOptions.length; o++) {
        var opt = msg.pollOptions[o];
        if (!Array.isArray(opt.votes)) opt.votes = [];
        var existingIdx = -1;
        for (var v = 0; v < opt.votes.length; v++) {
          var vEntry = opt.votes[v];
          var vUid = typeof vEntry === 'string' ? vEntry : (vEntry && vEntry.userId ? vEntry.userId : '');
          if (String(vUid) === voterId) {
            existingIdx = v;
            break;
          }
        }
        var isTargetOption = hasMatchingOptId ? (String(opt.id || '') === optionId) : (hasOptionIdx && o === optionIdx);
        if (isTargetOption) {
          if (existingIdx !== -1) {
            opt.votes.splice(existingIdx, 1);
          } else {
            opt.votes.push({ userId: voterId, userName: voterName, votedAt: new Date().toISOString() });
          }
        } else if (!allowMulti && existingIdx !== -1) {
          opt.votes.splice(existingIdx, 1);
        }
      }
      msg.updatedAt = new Date().toISOString();
      updatedPoll = msg;
      break;
    }
  }

  if (pollWindowError) {
    return { success: false, message: pollWindowError };
  }
  if (!updatedPoll) {
    return { success: false, message: 'Poll not found.' };
  }

  // Sync updated poll votes cleanly into 1-value-per-cell BATCH_POLL_VOTES
  try {
    var voteSheet = getOrCreateSheet('BATCH_POLL_VOTES');
    var vHeaders = ensureSheetHeadersCached(voteSheet, 'BATCH_POLL_VOTES');
    var existingVotes = voteSheet.getDataRange().getValues();
    var keptVotes = [vHeaders];
    for (var rv = 1; rv < existingVotes.length; rv++) {
      if (String(existingVotes[rv][1] || '').trim() !== pollId) {
        var vPad = existingVotes[rv].slice(0, vHeaders.length);
        while (vPad.length < vHeaders.length) vPad.push('-');
        keptVotes.push(vPad);
      }
    }
    for (var po = 0; po < updatedPoll.pollOptions.length; po++) {
      var pOpt = updatedPoll.pollOptions[po];
      var pVotes = Array.isArray(pOpt.votes) ? pOpt.votes : [];
      for (var pv = 0; pv < pVotes.length; pv++) {
        var ve = pVotes[pv];
        var vUidVal = typeof ve === 'string' ? ve : String(ve.userId || '');
        var vNameVal = typeof ve === 'string' ? 'Student' : String(ve.userName || 'Student');
        var vAtVal = typeof ve === 'string' ? new Date().toISOString() : String(ve.votedAt || new Date().toISOString());
        if (!vUidVal) continue;
        keptVotes.push(['VT-' + pollId + '-' + (pOpt.id || po) + '-' + pv, pollId, String(pOpt.id || ('OPT-' + (po + 1))), vUidVal, vNameVal, vAtVal]);
      }
    }
    writeTabularMatrixSafely_(voteSheet, 'BATCH_POLL_VOTES', keptVotes);
    removeSettingsKey('BATCH_GROUP_MESSAGES_JSON');
  } catch (pvErr) {}

  return {
    success: true,
    updatedPoll: updatedPoll,
    batchGroupMessages: messagesList,
    message: 'Poll vote recorded!'
  };
}

function handleUpdateDateSpecificBanners(payload) {
  var banners = Array.isArray(payload.banners) ? payload.banners : [];
  var nowIso = new Date().toISOString();
  var rows = [];
  for (var i = 0; i < banners.length; i++) {
    var b = banners[i] || {};
    var dt = normalizeSheetDateYmd_(b.date);
    if (!dt) continue;
    rows.push({
      'Date': dt,
      'Enabled': b.enabled !== false ? 'Yes' : 'No',
      'Mode': String(b.mode || 'image_text'),
      'Title': sanitizeInput(String(b.title || '-')),
      'Text': sanitizeInput(String(b.text || '-')),
      'ImageUrl': String(b.imageUrl || '-').trim() || '-',
      'CtaText': sanitizeInput(String(b.ctaText || '-')),
      'CtaLink': String(b.ctaLink || '-').trim() || '-',
      'UpdatedAt': nowIso
    });
  }
  replaceSheetTabularRows('DATE_BANNERS', rows);
  removeSettingsKey('DATE_SPECIFIC_BANNERS_JSON');
  return {
    success: true,
    dateSpecificBanners: banners,
    message: 'Date-specific banners saved successfully.'
  };
}

function handleSaveScheduledLiveTests(payload) {
  var prevSettings = getSheetData('SETTINGS');
  var prevLiveTests = parseScheduledLiveTestsSettings(prevSettings);
  var prevIds = {};
  for (var p = 0; p < prevLiveTests.length; p++) {
    if (prevLiveTests[p] && prevLiveTests[p].id) prevIds[String(prevLiveTests[p].id)] = true;
  }
  var liveTests = Array.isArray(payload.liveTests) ? payload.liveTests : [];
  var nowIso = new Date().toISOString();
  var rows = [];
  var normalizedOut = [];
  for (var i = 0; i < liveTests.length; i++) {
    var lt = liveTests[i] || {};
    var normCat = normalizeLiveTestCategoryKey_(lt.category || lt.type, lt, null);
    var ov = (lt.customOverrides && typeof lt.customOverrides === 'object') ? lt.customOverrides : {};
    var pitImgUrl = String(ov.pitmanImageUrl || '').trim();
    if (pitImgUrl.indexOf('data:image/') === 0) {
      pitImgUrl = offloadBase64ImageToDrive_(pitImgUrl, 'LiveTest_Pitman_Plates', 'LivePitman') || '';
    }
    var customPassageVal = String(ov.passageText || '').trim();
    var targetBatchClean = String(lt.targetBatch || 'ALL').trim() || 'ALL';
    var parsedDisMins = (lt.disappearAfterMinutes !== undefined && lt.disappearAfterMinutes !== null && String(lt.disappearAfterMinutes).trim() !== '')
      ? parseInt(lt.disappearAfterMinutes, 10)
      : 60;
    var disMinsVal = (!isNaN(parsedDisMins) && parsedDisMins >= 0) ? parsedDisMins : 60;
    var remMinsVal = (lt.autoReminderMinutes !== undefined && lt.autoReminderMinutes !== null && String(lt.autoReminderMinutes) !== '')
      ? parseInt(lt.autoReminderMinutes, 10)
      : 15;
    if (isNaN(remMinsVal) || remMinsVal < 0) remMinsVal = 15;

    var testId = String(lt.id || ('LIVE-' + Date.now() + '-' + i)).trim();
    var outOverrides = {};
    if (ov.voiceMode) outOverrides.voiceMode = String(ov.voiceMode).trim();
    if (ov.speedWpm !== undefined && ov.speedWpm !== null && String(ov.speedWpm) !== '') outOverrides.speedWpm = Number(ov.speedWpm);
    if (ov.fluctuationMode) outOverrides.fluctuationMode = String(ov.fluctuationMode).trim();
    if (ov.readingTimeMinutes !== undefined && ov.readingTimeMinutes !== null && String(ov.readingTimeMinutes) !== '') outOverrides.readingTimeMinutes = Number(ov.readingTimeMinutes);
    if (ov.wordFrom !== undefined && ov.wordFrom !== null && String(ov.wordFrom) !== '') outOverrides.wordFrom = Number(ov.wordFrom);
    if (ov.wordTo !== undefined && ov.wordTo !== null && String(ov.wordTo) !== '') outOverrides.wordTo = Number(ov.wordTo);
    if (ov.mediaStartTime !== undefined && ov.mediaStartTime !== null && String(ov.mediaStartTime) !== '') outOverrides.mediaStartTime = String(ov.mediaStartTime).trim();
    if (ov.mediaEndTime !== undefined && ov.mediaEndTime !== null && String(ov.mediaEndTime) !== '') outOverrides.mediaEndTime = String(ov.mediaEndTime).trim();
    if (Array.isArray(ov.mergedAudioTracks) && ov.mergedAudioTracks.length > 0) outOverrides.mergedAudioTracks = ov.mergedAudioTracks;
    if (Array.isArray(ov.combinedParts) && ov.combinedParts.length > 0) outOverrides.combinedParts = ov.combinedParts;
    if (Array.isArray(lt.combinedParts) && lt.combinedParts.length > 0) outOverrides.combinedParts = lt.combinedParts;
    if (pitImgUrl) outOverrides.pitmanImageUrl = formatDriveUrl(pitImgUrl);
    if (customPassageVal) outOverrides.passageText = customPassageVal;
    var extraOvJsonStr = '-';
    try {
      var extraOvCompact = {};
      if (outOverrides.mediaStartTime) extraOvCompact.mediaStartTime = outOverrides.mediaStartTime;
      if (outOverrides.mediaEndTime) extraOvCompact.mediaEndTime = outOverrides.mediaEndTime;
      if (outOverrides.mergedAudioTracks) extraOvCompact.mergedAudioTracks = outOverrides.mergedAudioTracks;
      if (outOverrides.combinedParts) extraOvCompact.combinedParts = outOverrides.combinedParts;
      if (Object.keys(extraOvCompact).length > 0) extraOvJsonStr = safeSheetCellValue(JSON.stringify(extraOvCompact), 48000);
    } catch (_eoErr) {}

    rows.push({
      'TestID': testId,
      'Title': sanitizeInput(String(lt.title || lt.examName || 'Scheduled Live Test')),
      'Category': normCat,
      'Type': normCat,
      'MaterialID': String(lt.materialId || '-'),
      'EvalRuleKey': String(lt.evalRuleKey || '-'),
      'TargetBatch': targetBatchClean,
      'StartTime': String(lt.startTime || '-'),
      'EndTime': String(lt.endTime || '-'),
      'DurationMins': parseInt(lt.durationMins || 0, 10) || 0,
      'ResultDisplayMode': String(lt.resultDisplayMode || 'immediate'),
      'ResultPublishTime': String(lt.resultPublishTime || '-'),
      'DisappearAfterMinutes': disMinsVal,
      'AutoReminderMinutes': remMinsVal,
      'ResultAnnounced': lt.resultAnnounced ? 'Yes' : 'No',
      'AllowReattempt': (String(lt.reattemptScope || '').toLowerCase() === 'all') ? 'All' : ((String(lt.reattemptScope || '').toLowerCase() === 'paid' || lt.allowReattempt) ? 'Paid' : 'No'),
      'VoiceMode': outOverrides.voiceMode || '-',
      'SpeedWpm': outOverrides.speedWpm !== undefined ? outOverrides.speedWpm : '-',
      'FluctuationMode': outOverrides.fluctuationMode || '-',
      'ReadingTimeMins': outOverrides.readingTimeMinutes !== undefined ? outOverrides.readingTimeMinutes : '-',
      'WordFrom': outOverrides.wordFrom !== undefined ? outOverrides.wordFrom : '-',
      'WordTo': outOverrides.wordTo !== undefined ? outOverrides.wordTo : '-',
      'PitmanImageUrl': outOverrides.pitmanImageUrl ? safeSheetCellValue(outOverrides.pitmanImageUrl, 48000) : '-',
      'CustomPassage': outOverrides.passageText ? safeSheetCellValue(sanitizeInput(outOverrides.passageText), 48000) : '-',
      'CustomOverridesJson': extraOvJsonStr,
      'Status': String(lt.status || 'scheduled'),
      'CreatedAt': String(lt.createdAt || nowIso),
      'UpdatedAt': String(lt.updatedAt || nowIso)
    });

    var normReScope = String(lt.reattemptScope || '').toLowerCase() === 'all'
      ? 'all'
      : ((String(lt.reattemptScope || '').toLowerCase() === 'paid' || lt.allowReattempt) ? 'paid' : 'off');
    normalizedOut.push({
      id: testId,
      title: String(lt.title || lt.examName || 'Scheduled Live Test'),
      category: normCat,
      type: normCat,
      combinedParts: Array.isArray(outOverrides.combinedParts) ? outOverrides.combinedParts : [],
      materialId: String(lt.materialId || ''),
      evalRuleKey: String(lt.evalRuleKey || ''),
      targetBatch: targetBatchClean,
      startTime: String(lt.startTime || ''),
      endTime: String(lt.endTime || ''),
      durationMins: parseInt(lt.durationMins || 0, 10) || 0,
      resultDisplayMode: String(lt.resultDisplayMode || 'immediate'),
      resultPublishTime: String(lt.resultPublishTime || ''),
      disappearAfterMinutes: disMinsVal,
      autoReminderMinutes: remMinsVal,
      resultAnnounced: Boolean(lt.resultAnnounced),
      reattemptScope: normReScope,
      allowReattempt: normReScope !== 'off',
      customOverrides: Object.keys(outOverrides).length > 0 ? outOverrides : null,
      status: String(lt.status || 'scheduled'),
      createdAt: String(lt.createdAt || nowIso),
      updatedAt: String(lt.updatedAt || nowIso)
    });
  }
  replaceSheetTabularRows('SCHEDULED_LIVE_TESTS', rows);
  removeSettingsKey('SCHEDULED_LIVE_TESTS_JSON');

  if (payload.skipTelegramPing !== true) {
    var tgCfg = parseTelegramConfigSettings(prevSettings);
    if (tgCfg.autoPingLiveTests !== false) {
      var newlyAdded = [];
      for (var n = 0; n < normalizedOut.length; n++) {
        var ltItem = normalizedOut[n];
        if (ltItem && (!ltItem.id || !prevIds[String(ltItem.id)])) {
          newlyAdded.push(ltItem);
        }
      }
      if (newlyAdded.length > 0) {
        for (var na = 0; na < newlyAdded.length; na++) {
          var addedTest = newlyAdded[na];
          var testTitle = String(addedTest.title || 'Scheduled Live Test');
          var partsNote = (addedTest.customOverrides && Array.isArray(addedTest.customOverrides.combinedParts) && addedTest.customOverrides.combinedParts.length > 1)
            ? ('Combined (' + addedTest.customOverrides.combinedParts.map(function(cp) { return String(cp.category || '').toUpperCase(); }).join(' + ') + ')')
            : (addedTest.category ? addedTest.category.toUpperCase() : 'LIVE');
          var testSchedule = [
            'Type: ' + partsNote,
            addedTest.targetBatch ? ('Batch: ' + addedTest.targetBatch) : '',
            addedTest.startTime ? ('Starts: ' + addedTest.startTime) : ''
          ].filter(Boolean).join(' | ');
          dispatchServerTelegramNotificationSafe('🔴 New Live Test Scheduled: ' + testTitle, testSchedule, 'LIVE TEST', addedTest.targetBatch || 'ALL');
        }
      }
    }
  }

  try { ensureLiveTestRankPublishTrigger_(); } catch (trigErr) {}

  return {
    success: true,
    scheduledLiveTests: normalizedOut,
    message: 'Scheduled Live Tests synced successfully.'
  };
}

function syncExtendedBatchValidityToStudentsServer_(batchName, oldValidYmd, newValidYmd) {
  var cleanBatch = String(batchName || '').trim();
  var batchLow = cleanBatch.toLowerCase();
  var nextYmd = normalizeSheetDateYmd_(newValidYmd);
  var prevYmd = normalizeSheetDateYmd_(oldValidYmd);
  if (prevYmd === '-') prevYmd = '';
  if (!cleanBatch || batchLow === 'rp-trail' || !nextYmd || nextYmd === '-' || !/^\d{4}-\d{2}-\d{2}$/.test(nextYmd)) {
    return 0;
  }
  if (prevYmd && /^\d{4}-\d{2}-\d{2}$/.test(prevYmd) && nextYmd <= prevYmd) {
    return 0;
  }
  var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');

  var ledgerSheet = getOrCreateSheet('FEE_LEDGER');
  var ledgerRows = getSheetData('FEE_LEDGER') || [];
  var tillBatchUserIds = {};
  var ledgerUpdated = false;
  for (var li = 0; li < ledgerRows.length; li++) {
    var lr = ledgerRows[li];
    if (normalizeFeeStatusLabel(lr.Status) !== 'Approved') continue;
    var lrBatchLow = String(lr.Batch || '').trim().toLowerCase();
    if (lrBatchLow !== batchLow) continue;
    var lrFeeType = String(lr.FeeType || '').toLowerCase();
    if (lrFeeType.indexOf('member') !== -1) continue;
    var lrUid = String(lr.UserID || '').trim();
    if (!lrUid) continue;
    var lrPlanStr = String(lr.PlanName || lr.InstallmentLabel || '').toLowerCase();
    var lrValYmd = normalizeSheetDateYmd_(lr.ValidityUntil || '');
    if (lrValYmd === '-') lrValYmd = '';
    var isTillPlan = lrPlanStr.indexOf('till batch') !== -1 || lrPlanStr.indexOf('batch validity') !== -1;
    if (isTillPlan || (prevYmd && lrValYmd === prevYmd)) {
      tillBatchUserIds[lrUid] = true;
      if (!lrValYmd || lrValYmd < nextYmd) {
        try {
          setRowNamedColumns(ledgerSheet, 'FEE_LEDGER', li + 2, { 'ValidityUntil': nextYmd });
          ledgerUpdated = true;
        } catch (_leErr) {}
      }
    }
  }
  if (ledgerUpdated) {
    invalidateSheetCache('FEE_LEDGER');
  }

  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS') || [];
  var extendedUsersCount = 0;
  for (var ui = 0; ui < users.length; ui++) {
    var u = users[ui];
    var roleVal = String(u.Role || 'user').toLowerCase().trim();
    if (roleVal === 'admin' || roleVal === 'superadmin' || isPrimarySuperadminEmail(u.Email)) continue;
    var uid = String(u.UserID || '').trim();
    var prefs = readUserSettingsFromRow(u, false) || {};
    var curBatches = String(u.Batch || '').split(/[,;|]+/).map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean);
    var prevBatches = String(prefs.previousBatch || u.PreviousBatch || '').split(/[,;|]+/).map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean);
    var belongsToBatch = curBatches.indexOf(batchLow) !== -1 || (Boolean(prefs.autoSwitchedToFreeTier) && prevBatches.indexOf(batchLow) !== -1);
    if (!belongsToBatch) continue;

    var curValidYmd = normalizeSheetDateYmd_(prefs.enrollmentValidUntil || (u.BatchValidUntil && u.BatchValidUntil !== '-' ? u.BatchValidUntil : '') || '');
    if (curValidYmd === '-') curValidYmd = '';
    if (prefs.manuallyExpiredByAdmin === true) continue;
    var matchesOldBatchValidity = Boolean(prevYmd && curValidYmd === prevYmd);
    var hasTillPlanReceipt = Boolean(uid && tillBatchUserIds[uid]);
    if (!matchesOldBatchValidity && !hasTillPlanReceipt) continue;
    if (curValidYmd && /^\d{4}-\d{2}-\d{2}$/.test(curValidYmd) && curValidYmd >= nextYmd) continue;

    prefs.enrollmentValidUntil = nextYmd;
    if (prefs.autoSwitchedToFreeTier && nextYmd >= todayIso) {
      var restoredBatchStr = normalizeUserBatchesWithFreeTier((prefs.previousBatch ? (prefs.previousBatch + ', ') : '') + cleanBatch);
      setRowNamedColumns(userSheet, 'USERS', ui + 2, { 'Batch': restoredBatchStr });
      u.Batch = restoredBatchStr;
      prefs.autoSwitchedToFreeTier = false;
    }
    prefs.feeStatus = 'Batch Active (' + cleanBatch + ' extended till ' + nextYmd + ')';
    syncUserReadableColumns(userSheet, ui + 2, u, prefs);
    extendedUsersCount++;
  }
  if (extendedUsersCount > 0) {
    invalidateSheetCache('USERS');
    handleLogActivity({
      userId: 'ADMIN',
      userName: 'System',
      activityType: 'BATCH_VALIDITY_AUTO_EXTENDED',
      details: 'Batch "' + cleanBatch + '" validity increased to ' + nextYmd + ' — automatically extended for ' + extendedUsersCount + ' enrolled student(s).'
    });
  }
  return extendedUsersCount;
}

function handleSaveInstituteBatches(payload) {
  payload = payload || {};
  var rawBatches = Array.isArray(payload.batches) ? payload.batches : [];
  var batches = [];
  var seenBatchCi = {};
  for (var bi = 0; bi < rawBatches.length; bi++) {
    var cleanB = sanitizeInput(String(rawBatches[bi] || '').trim());
    var lowB = cleanB.toLowerCase();
    if (!cleanB || cleanB === '-' || lowB === 'all' || lowB === 'all_batches' || lowB === 'general batch' || lowB === 'free tier' || seenBatchCi[lowB]) continue;
    seenBatchCi[lowB] = true;
    batches.push(cleanB);
  }
  var existingSettings = getSheetData('SETTINGS');
  var prevValMap = parseBatchValidityMapSettings(existingSettings);
  var rawValMap = (payload.batchValidityMap && typeof payload.batchValidityMap === 'object')
    ? payload.batchValidityMap
    : prevValMap;
  var acMap = (payload.batchAdmissionCloseMap && typeof payload.batchAdmissionCloseMap === 'object')
    ? payload.batchAdmissionCloseMap
    : {};
  var rawMetaMap = parseInstituteBatchesMetaSettings(existingSettings);
  var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  var cleanSetCi = {};
  var prunedValMap = {};
  var prunedMetaMap = {};
  var increasedValidityJobs = [];
  for (var i = 0; i < batches.length; i++) {
    var bName = batches[i];
    cleanSetCi[bName.toLowerCase()] = bName;
    var incVal = rawValMap[bName];
    if (incVal === undefined) {
      for (var vk in rawValMap) {
        if (rawValMap.hasOwnProperty(vk) && String(vk || '').trim().toLowerCase() === bName.toLowerCase()) {
          incVal = rawValMap[vk];
          break;
        }
      }
    }
    var existingMeta = rawMetaMap[bName];
    if (!existingMeta) {
      for (var mk in rawMetaMap) {
        if (rawMetaMap.hasOwnProperty(mk) && String(mk || '').trim().toLowerCase() === bName.toLowerCase()) {
          existingMeta = rawMetaMap[mk];
          break;
        }
      }
    }
    var prevValYmd = normalizeSheetDateYmd_(prevValMap[bName] || (existingMeta && existingMeta.validityDate) || '');
    if (prevValYmd === '-') prevValYmd = '';
    var resolvedValYmd = '';
    if (incVal !== undefined) {
      var normValYmd = normalizeSheetDateYmd_(incVal);
      resolvedValYmd = (normValYmd && normValYmd !== '-') ? normValYmd : '';
    } else if (existingMeta && existingMeta.validityDate) {
      var exValYmd = normalizeSheetDateYmd_(existingMeta.validityDate);
      resolvedValYmd = (exValYmd && exValYmd !== '-') ? exValYmd : '';
    }
    if (resolvedValYmd) prunedValMap[bName] = resolvedValYmd;
    if (resolvedValYmd && (!prevValYmd || resolvedValYmd > prevValYmd)) {
      increasedValidityJobs.push({ batchName: bName, oldYmd: prevValYmd, newYmd: resolvedValYmd });
    }

    var incAc = acMap[bName] !== undefined ? normalizeSheetDateYmd_(acMap[bName]) : undefined;
    if (!existingMeta) {
      prunedMetaMap[bName] = {
        name: bName,
        createdAt: todayIso,
        validityDate: resolvedValYmd,
        status: 'Open',
        enrollmentStatus: 'Open',
        admissionCloseDate: (incAc && incAc !== '-') ? incAc : ''
      };
    } else {
      prunedMetaMap[bName] = {
        name: bName,
        createdAt: existingMeta.createdAt || todayIso,
        validityDate: resolvedValYmd,
        status: existingMeta.status || 'Open',
        enrollmentStatus: existingMeta.enrollmentStatus || existingMeta.status || 'Open',
        admissionCloseDate: (incAc !== undefined)
          ? ((incAc && incAc !== '-') ? incAc : '')
          : (existingMeta.admissionCloseDate || '')
      };
    }
  }
  writeInstituteBatchesTabular_(batches, prunedValMap, prunedMetaMap);
  var extendedUsersCount = 0;
  for (var ji = 0; ji < increasedValidityJobs.length; ji++) {
    extendedUsersCount += syncExtendedBatchValidityToStudentsServer_(
      increasedValidityJobs[ji].batchName,
      increasedValidityJobs[ji].oldYmd,
      increasedValidityJobs[ji].newYmd
    );
  }
  var freshSettings = getSheetData('SETTINGS');
  return {
    success: true,
    instituteBatches: batches,
    batchValidityMap: prunedValMap,
    batchMetaMap: parseInstituteBatchesMetaSettings(freshSettings),
    extendedUsersCount: extendedUsersCount,
    message: 'Institute batches & validity schedules saved successfully.' + (extendedUsersCount > 0 ? (' Auto-extended validity for ' + extendedUsersCount + ' enrolled student(s).') : '')
  };
}

function handleRenameInstituteBatch(payload) {
  payload = payload || {};
  var oldName = String(payload.oldBatchName || payload.oldName || '').trim();
  var newName = sanitizeInput(String(payload.newBatchName || payload.newName || oldName).trim());
  var hasValidityParam = payload.validityDate !== undefined;
  var newValidityDate = hasValidityParam ? String(payload.validityDate || '').trim() : '';
  var hasAdmissionCloseParam = payload.admissionCloseDate !== undefined;
  var newAdmissionCloseDate = hasAdmissionCloseParam ? normalizeSheetDateYmd_(payload.admissionCloseDate) : '';
  if (newAdmissionCloseDate === '-') newAdmissionCloseDate = '';
  var rawReqStatus = payload.enrollmentStatus !== undefined ? payload.enrollmentStatus : payload.status;
  var hasStatusParam = rawReqStatus !== undefined && String(rawReqStatus || '').trim() !== '';
  var normReqStatus = hasStatusParam
    ? (String(rawReqStatus || '').trim().toLowerCase() === 'closed' ? 'Closed' : 'Open')
    : '';
  if (!oldName || !newName || newName === '-') {
    return { success: false, message: 'Batch name is required.' };
  }
  if (oldName.toLowerCase() === 'rp-trail') {
    return { success: false, message: 'The default RP-Trail Free Batch cannot be edited.' };
  }
  var isSameName = (oldName === newName);
  if (isSameName && !hasValidityParam && !hasStatusParam && !hasAdmissionCloseParam) {
    return { success: false, message: 'New batch name is identical to the current batch name.' };
  }

  var existingSettings = getSheetData('SETTINGS');
  var batches = parseInstituteBatchesSettings(existingSettings);
  var valMap = parseBatchValidityMapSettings(existingSettings);
  var metaMap = parseInstituteBatchesMetaSettings(existingSettings);
  var oldLow = oldName.toLowerCase();
  var newLow = newName.toLowerCase();

  if (!isSameName) {
    for (var c = 0; c < batches.length; c++) {
      if (String(batches[c]).trim().toLowerCase() === newLow && String(batches[c]).trim().toLowerCase() !== oldLow) {
        return { success: false, message: 'A batch named "' + newName + '" already exists.' };
      }
    }
  }

  var nextBatches = [];
  var replacedInList = false;
  for (var i = 0; i < batches.length; i++) {
    var cur = String(batches[i] || '').trim();
    if (cur.toLowerCase() === oldLow) {
      nextBatches.push(newName);
      replacedInList = true;
    } else if (cur) {
      nextBatches.push(cur);
    }
  }
  if (!replacedInList) nextBatches.push(newName);

  var prevMetaForVal = metaMap[oldName] || metaMap[newName] || {};
  var prevBatchValYmd = normalizeSheetDateYmd_(valMap[oldName] || prevMetaForVal.validityDate || '');
  if (prevBatchValYmd === '-') prevBatchValYmd = '';

  var resolvedValidity = hasValidityParam ? normalizeSheetDateYmd_(newValidityDate) : (valMap[oldName] || '');
  if (resolvedValidity === '-') resolvedValidity = '';
  if (!isSameName && valMap[oldName] !== undefined) {
    delete valMap[oldName];
  }
  if (resolvedValidity) {
    valMap[newName] = resolvedValidity;
  } else {
    delete valMap[newName];
  }

  var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  var prevMeta = metaMap[oldName] || metaMap[newName] || {};
  var prevAcDate = normalizeSheetDateYmd_(prevMeta.admissionCloseDate || '');
  if (prevAcDate === '-') prevAcDate = '';
  var resolvedEnrollmentStatus = hasStatusParam
    ? normReqStatus
    : ((String(prevMeta.enrollmentStatus || prevMeta.status || 'Open').toLowerCase() === 'closed') ? 'Closed' : 'Open');
  var resolvedAdmissionCloseDate = hasAdmissionCloseParam ? newAdmissionCloseDate : prevAcDate;
  if (hasStatusParam && normReqStatus === 'Open' && resolvedAdmissionCloseDate && todayIso > resolvedAdmissionCloseDate && (!hasAdmissionCloseParam || resolvedAdmissionCloseDate === prevAcDate)) {
    resolvedAdmissionCloseDate = '';
  }
  if (!isSameName && metaMap[oldName]) delete metaMap[oldName];
  metaMap[newName] = {
    name: newName,
    createdAt: prevMeta.createdAt || todayIso,
    validityDate: resolvedValidity || '',
    status: resolvedEnrollmentStatus,
    enrollmentStatus: resolvedEnrollmentStatus,
    admissionCloseDate: resolvedAdmissionCloseDate
  };
  writeInstituteBatchesTabular_(nextBatches, valMap, metaMap);
  var freshSettings = getSheetData('SETTINGS');
  var freshMetaMap = parseInstituteBatchesMetaSettings(freshSettings);

  if (isSameName) {
    var extendedCountSame = 0;
    if (resolvedValidity && (!prevBatchValYmd || resolvedValidity > prevBatchValYmd)) {
      extendedCountSame = syncExtendedBatchValidityToStudentsServer_(newName, prevBatchValYmd, resolvedValidity);
    }
    handleLogActivity({
      userId: payload._verifiedUserId || payload.actorId || 'ADMIN',
      userName: payload.actorName || 'Admin/Superadmin',
      activityType: hasStatusParam ? 'BATCH_ENROLLMENT_UPDATED' : 'BATCH_VALIDITY_UPDATED',
      details: 'Updated batch "' + newName + '" -> Validity: ' + (resolvedValidity || 'No Expiry') + ', Admission Close Date: ' + (resolvedAdmissionCloseDate || 'None') + ', Enrollment: ' + resolvedEnrollmentStatus + (extendedCountSame > 0 ? (' | Auto-extended ' + extendedCountSame + ' student(s)') : '')
    });
    return {
      success: true,
      oldBatchName: oldName,
      newBatchName: newName,
      validityDate: resolvedValidity,
      admissionCloseDate: resolvedAdmissionCloseDate,
      enrollmentStatus: resolvedEnrollmentStatus,
      instituteBatches: nextBatches,
      batchValidityMap: valMap,
      batchMetaMap: freshMetaMap,
      updatedUsers: extendedCountSame,
      extendedUsersCount: extendedCountSame,
      updatedMaterials: 0,
      message: 'Batch "' + newName + '" saved (Enrollment: ' + resolvedEnrollmentStatus + (resolvedAdmissionCloseDate ? (', Adm Closes: ' + resolvedAdmissionCloseDate) : '') + ', Validity: ' + (resolvedValidity || 'No Expiry') + ')' + (extendedCountSame > 0 ? (' · Auto-extended for ' + extendedCountSame + ' enrolled student(s).') : '.')
    };
  }

  var replaceCommaBatch = function(rawStr) {
    var s = String(rawStr || '').trim();
    if (!s || s === '-') return s;
    var parts = s.split(',');
    var changed = false;
    var out = parts.map(function(p) {
      var tr = p.trim();
      if (tr.toLowerCase() === oldLow) { changed = true; return newName; }
      return tr;
    }).filter(Boolean);
    return changed ? out.join(', ') : null;
  };

  var replaceInSheetColumn = function(sheetName, colName, isCommaList) {
    var sh = DbConnectionManager.getSheet(sheetName);
    if (!sh) return 0;
    var data = sh.getDataRange().getValues();
    if (data.length <= 1) return 0;
    var hdrs = data[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
    var colIdx = hdrs.indexOf(String(colName).toLowerCase());
    if (colIdx === -1) return 0;
    var count = 0;
    for (var r = 1; r < data.length; r++) {
      var cellVal = String(data[r][colIdx] || '').trim();
      if (!cellVal || cellVal === '-') continue;
      if (isCommaList) {
        var nextVal = replaceCommaBatch(cellVal);
        if (nextVal !== null) {
          sh.getRange(r + 1, colIdx + 1).setValue(nextVal);
          count++;
        }
      } else if (cellVal.toLowerCase() === oldLow) {
        sh.getRange(r + 1, colIdx + 1).setValue(newName);
        count++;
      }
    }
    if (count > 0) {
      DbConnectionManager.markDirty(sheetName);
      invalidateSheetCache(sheetName);
    }
    return count;
  };

  var updatedUsers = replaceInSheetColumn('USERS', 'Batch', true);
  replaceInSheetColumn('USERS', 'PreviousBatch', true);
  replaceInSheetColumn('USERS', 'MemberIncludedBatches', true);
  var updatedMaterials = replaceInSheetColumn('MATERIALS', 'TargetBatch', true);
  replaceInSheetColumn('HOMEWORK', 'TargetBatch', true);
  replaceInSheetColumn('BATCH_MONITORS', 'BatchName', false);
  replaceInSheetColumn('BATCH_MESSAGES', 'BatchName', false);
  replaceInSheetColumn('BATCH_MESSAGE_REPLIES', 'BatchName', false);
  replaceInSheetColumn('SCHEDULED_LIVE_TESTS', 'TargetBatch', true);
  replaceInSheetColumn('FEE_PLANS', 'BatchOrPlanName', false);
  replaceInSheetColumn('FEE_COUPONS', 'ApplicableBatches', true);
  replaceInSheetColumn('FEE_LEDGER', 'Batch', false);

  var extendedCountRenamed = 0;
  if (resolvedValidity && (!prevBatchValYmd || resolvedValidity > prevBatchValYmd)) {
    extendedCountRenamed = syncExtendedBatchValidityToStudentsServer_(newName, prevBatchValYmd, resolvedValidity);
  }

  handleLogActivity({
    userId: payload._verifiedUserId || payload.actorId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'BATCH_RENAMED',
    details: 'Renamed batch "' + oldName + '" -> "' + newName + '" (Updated ' + updatedUsers + ' user(s), ' + updatedMaterials + ' material(s)' + (extendedCountRenamed > 0 ? (', Auto-extended ' + extendedCountRenamed + ' student(s)') : '') + ')'
  });

  return {
    success: true,
    oldBatchName: oldName,
    newBatchName: newName,
    admissionCloseDate: resolvedAdmissionCloseDate,
    enrollmentStatus: resolvedEnrollmentStatus,
    instituteBatches: nextBatches,
    batchValidityMap: valMap,
    batchMetaMap: freshMetaMap,
    updatedUsers: updatedUsers,
    extendedUsersCount: extendedCountRenamed,
    updatedMaterials: updatedMaterials,
    message: 'Batch "' + oldName + '" renamed to "' + newName + '" (' + updatedUsers + ' student(s) & ' + updatedMaterials + ' material(s) updated' + (extendedCountRenamed > 0 ? (', validity extended for ' + extendedCountRenamed + ' student(s)') : '') + ').'
  };
}

function handleToggleBatchEnrollment(payload) {
  payload = payload || {};
  var batchName = String(payload.batchName || payload.batch || '').trim();
  if (!batchName) {
    return { success: false, message: 'Batch name is required.' };
  }
  if (batchName.toLowerCase() === 'rp-trail') {
    return { success: false, message: 'RP-Trail is the permanent free batch and cannot be closed.' };
  }
  var existingSettings = getSheetData('SETTINGS');
  var batches = parseInstituteBatchesSettings(existingSettings);
  var valMap = parseBatchValidityMapSettings(existingSettings);
  var metaMap = parseInstituteBatchesMetaSettings(existingSettings);

  var matchedKey = batchName;
  for (var i = 0; i < batches.length; i++) {
    if (String(batches[i] || '').trim().toLowerCase() === batchName.toLowerCase()) {
      matchedKey = String(batches[i]).trim();
      break;
    }
  }
  if (batches.indexOf(matchedKey) === -1) {
    batches.push(matchedKey);
  }
  var todayIsoToggle = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  var prevMeta = metaMap[matchedKey] || {};
  var prevStatus = String(prevMeta.enrollmentStatus || prevMeta.status || 'Open').trim().toLowerCase();
  var prevAcDate = normalizeSheetDateYmd_(prevMeta.admissionCloseDate || '');
  if (prevAcDate === '-') prevAcDate = '';
  var prevDateClosed = Boolean(prevAcDate && todayIsoToggle > prevAcDate);
  var prevEffClosed = (prevStatus === 'closed' || prevStatus === 'enrollment_closed' || prevDateClosed);

  var reqRaw = String(payload.enrollmentStatus !== undefined ? payload.enrollmentStatus : (payload.status !== undefined ? payload.status : '')).trim().toLowerCase();
  var nextStatus = reqRaw
    ? ((reqRaw === 'closed' || reqRaw === 'enrollment_closed') ? 'Closed' : 'Open')
    : (prevEffClosed ? 'Open' : 'Closed');

  var nextAcDate = payload.admissionCloseDate !== undefined
    ? normalizeSheetDateYmd_(payload.admissionCloseDate)
    : prevAcDate;
  if (nextAcDate === '-') nextAcDate = '';
  if (nextStatus === 'Open' && nextAcDate && todayIsoToggle > nextAcDate) {
    nextAcDate = '';
  }

  metaMap[matchedKey] = {
    name: matchedKey,
    createdAt: prevMeta.createdAt || todayIsoToggle,
    validityDate: (valMap[matchedKey] !== undefined ? valMap[matchedKey] : prevMeta.validityDate) || '',
    status: nextStatus,
    enrollmentStatus: nextStatus,
    admissionCloseDate: nextAcDate
  };
  writeInstituteBatchesTabular_(batches, valMap, metaMap);
  var freshToggleMetaMap = parseInstituteBatchesMetaSettings(getSheetData('SETTINGS'));

  handleLogActivity({
    userId: payload._verifiedUserId || payload.actorId || 'ADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'BATCH_ENROLLMENT_TOGGLED',
    details: 'Set admission for batch "' + matchedKey + '" to ' + nextStatus.toUpperCase() + (nextAcDate ? (' (Close Date: ' + nextAcDate + ')') : '')
  });

  return {
    success: true,
    batchName: matchedKey,
    enrollmentStatus: nextStatus,
    admissionCloseDate: nextAcDate,
    instituteBatches: batches,
    batchValidityMap: valMap,
    batchMetaMap: freshToggleMetaMap,
    message: nextStatus === 'Closed'
      ? ('Admission for "' + matchedKey + '" is now CLOSED to new students.')
      : ('Admission for "' + matchedKey + '" is now OPEN!')
  };
}

function handleBulkUpdateUserBatches(payload) {
  var targetBatch = sanitizeInput(String(payload.batch || payload.batchName || 'RP-Trail').trim());
  var userIds = Array.isArray(payload.userIds) ? payload.userIds.map(function(id) { return String(id).trim(); }) : [];
  if (!userIds.length) {
    return { success: false, message: 'No user IDs provided for bulk batch update.' };
  }
  var idLookup = {};
  for (var u = 0; u < userIds.length; u++) {
    idLookup[userIds[u]] = true;
  }

  var sheet = getOrCreateSheet('USERS');
  var data = sheet.getDataRange().getValues();
  var headers = data[0] || [];
  var nameColIdx = headers.indexOf('Name') + 1 || 2;
  var batchColIdx = headers.indexOf('Batch') + 1;
  if (batchColIdx === 0) {
    batchColIdx = 11;
    sheet.getRange(1, batchColIdx).setValue('Batch');
  }

  var validityDate = sanitizeInput(String(payload.validityDate || payload.enrollmentValidUntil || '').trim());
  var validUntilColIdx = headers.indexOf('BatchValidUntil') + 1;
  var actorLabel = String(payload.actorName || 'Superadmin').trim();

  var updatedCount = 0;
  var generatedInvoices = [];
  for (var i = 1; i < data.length; i++) {
    var uid = String(data[i][0]).trim();
    if (idLookup[uid]) {
      var curBatchVal = String(data[i][batchColIdx - 1] || '');
      var mergedVal = normalizeUserBatchesWithFreeTier(targetBatch + (curBatchVal ? (', ' + curBatchVal) : ''));
      sheet.getRange(i + 1, batchColIdx).setValue(mergedVal);
      if (validityDate && validUntilColIdx > 0) {
        sheet.getRange(i + 1, validUntilColIdx).setValue(validityDate);
      }
      if (payload.skipAutoZeroInvoice !== true) {
        var inv = appendApprovedManualZeroFeeInvoiceServer({
          userId: uid,
          studentName: String(data[i][nameColIdx - 1] || uid),
          batch: targetBatch,
          planName: targetBatch + ' (Manual Allocation)',
          feeType: 'Batch',
          validityDate: validityDate || 'Active (Assigned)',
          actorName: actorLabel
        });
        if (inv && inv.ReceiptNo) generatedInvoices.push(inv);
      }
      try {
        var emailColIdxBulk = headers.indexOf('Email') + 1 || 3;
        var bulkEmail = String(data[i][emailColIdxBulk - 1] || '').trim();
        var bulkName = String(data[i][nameColIdx - 1] || uid).trim();
        if (bulkEmail && bulkEmail.indexOf('@') > 0) {
          sendAccountLifecycleEmail_(bulkEmail, bulkName, 'BATCH_APPROVED_OR_ALLOTTED', {
            batch: targetBatch,
            validityDate: validityDate || 'Active (Assigned)',
            updatedBy: actorLabel
          });
        }
      } catch (_bulkMailErr) {}
      updatedCount++;
    }
  }
  try {
    var bulkCache = DbConnectionManager.getCache();
    if (bulkCache && userIds.length > 0) {
      bulkCache.removeAll(userIds.map(function(x) { return 'SESS_META_' + x; }));
    }
  } catch (_bmErr) {}
  invalidateSheetCache('USERS');
  return {
    success: true,
    updatedCount: updatedCount,
    batch: targetBatch,
    validityDate: validityDate || '',
    generatedInvoices: generatedInvoices,
    message: 'Assigned ' + updatedCount + ' user(s) to batch "' + targetBatch + '"' + (validityDate ? (' (valid until ' + validityDate + ')') : '') + '.'
  };
}

// Multi-Device Cloud Storage Sync for User Preferences, Theme, Weak Words, Daily Goals & 24h Notifications
function handleSyncUserCloudState(payload) {
  var userId = String(payload.userId || '').trim();
  if (!userId || userId === 'GUEST') {
    return { success: false, message: 'Valid userId required for cloud state sync.' };
  }
  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === userId) {
      var rowIndex = i + 2;
      var existingPrefs = readUserSettingsFromRow(users[i], true);
      if (payload.cloudState && typeof payload.cloudState === 'object') {
        for (var k in payload.cloudState) {
          if (k !== 'adminVisiblePassword') existingPrefs[k] = payload.cloudState[k];
        }
      }
      existingPrefs.cloudSyncedAt = new Date().toISOString();
      syncUserReadableColumns(userSheet, rowIndex, users[i], existingPrefs);
      writeUserCloudStateRow(userId, existingPrefs);
      invalidateSheetCache('USERS');
      return {
        success: true,
        userCloudState: existingPrefs,
        syncedAt: existingPrefs.cloudSyncedAt
      };
    }
  }
  return { success: false, message: 'User not found for cloud sync.' };
}

// =========================================================================
// V.4: 1-Click Google Drive Snapshot Backup of All Sheets (RP_Skill_Backup_YYYY-MM-DD)
// =========================================================================
function handleCreateSpreadsheetBackup(payload) {
  try {
    var ss = DbConnectionManager.getSpreadsheet();
    if (!ss) {
      return { success: false, message: 'Active Google Spreadsheet could not be accessed.' };
    }
    var tz = DbConnectionManager.getTimeZone();
    var dateStamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    var timeStamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd_HHmm');
    var backupName = (payload && payload.customBackupName)
      ? sanitizeInput(String(payload.customBackupName).trim())
      : ('RP_Skill_Backup_' + dateStamp + '_' + Utilities.formatDate(new Date(), tz, 'HHmm'));

    var copiedFileUrl = '';
    var copiedFileId = '';
    var folderName = 'RP_Skill_Database_Backups';

    try {
      var file = DriveApp.getFileById(ss.getId());
      var folders = DriveApp.getFoldersByName(folderName);
      var targetFolder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
      var copiedFile = file.makeCopy(backupName, targetFolder);
      copiedFileId = copiedFile.getId();
      copiedFileUrl = copiedFile.getUrl();
    } catch (driveErr) {
      var copiedSs = ss.copy(backupName);
      copiedFileId = copiedSs.getId();
      copiedFileUrl = copiedSs.getUrl();
    }

    var runIsoNow = new Date().toISOString();
    try { upsertSettingsScalarMap({ 'AUTO_BACKUP_LAST_RUN': runIsoNow }); } catch (_buStampErr) {}

    handleLogActivity({
      userId: (payload && payload.actorId) || 'SUPERADMIN',
      userName: (payload && payload.actorName) || 'Admin/Superadmin',
      activityType: 'GOOGLE_DRIVE_SNAPSHOT_BACKUP',
      details: 'Created full Google Spreadsheet snapshot backup "' + backupName + '" (ID: ' + copiedFileId + ')'
    });

    return {
      success: true,
      backupName: backupName,
      backupId: copiedFileId,
      backupUrl: copiedFileUrl,
      timestamp: timeStamp,
      lastRunAt: runIsoNow,
      message: 'Snapshot Backup "' + backupName + '" created in cloud storage!'
    };
  } catch (err) {
    return {
      success: false,
      message: 'Failed to create cloud backup: ' + err.toString()
    };
  }
}

// =========================================================================
// V.1: Automated Daily/Weekly Batch Progress Digest Email & Time-Driven Trigger
// =========================================================================
function handleSendBatchDigestEmail(payload) {
  if (payload && payload.parentEmail && String(payload.parentEmail).indexOf('@') !== -1) {
    var pEmail = String(payload.parentEmail).toLowerCase().trim();
    var actorRole = String(payload._verifiedRole || '').toLowerCase().trim();
    var actorId = String(payload._verifiedUserId || '').trim();
    var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
    if (!isStaff) {
      var usersList = getSheetData('USERS');
      var allowedEmailMatch = false;
      for (var ui = 0; ui < usersList.length; ui++) {
        if (String(usersList[ui].UserID || '').trim() === actorId) {
          var ownEmail = String(usersList[ui].Email || '').toLowerCase().trim();
          var registeredParentEmail = String(usersList[ui].ParentEmail || '').toLowerCase().trim();
          var userSettingsObj = readUserSettingsFromRow(usersList[ui], false);
          var settingsParentEmail = String((userSettingsObj && userSettingsObj.parentEmail) || '').toLowerCase().trim();
          if (pEmail === registeredParentEmail || pEmail === settingsParentEmail || (ownEmail && pEmail === ownEmail)) {
            allowedEmailMatch = true;
          }
          break;
        }
      }
      if (!allowedEmailMatch) {
        return {
          success: false,
          unauthorized: true,
          message: 'Please save this guardian email in your Parent Details profile before sending a weekly summary.'
        };
      }
    }
    var escEmailHtml = function(val) {
      return String(val === null || val === undefined ? '' : val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    };
    var gName = String(payload.guardianName || 'Parent / Guardian').trim();
    var snap = payload.summary || {};
    var sName = String(snap.studentName || 'Student');
    var bName = String(snap.batchName || 'RP-Trail');
    var subj = '📊 Weekly Progress Report for ' + sName + ' — RP Skill | Ranjan Pathshala';
    var plain = 'Dear ' + gName + ',\n\nHere is the weekly progress summary for ' + sName + ' (' + bName + '):\n' +
      '• Weekly Attendance: ' + (snap.attendance || 'N/A') + '\n' +
      '• Tests Completed: ' + (snap.testsCompleted || 0) + '\n' +
      '• Net Speed Growth: ' + (snap.netSpeed || 'N/A') + '\n' +
      '• Average Accuracy: ' + (snap.accuracy || 'N/A') + '\n' +
      '• Batch Rank: ' + (snap.batchRank || 'N/A') + '\n\nBest Regards,\nRP Skill | Ranjan Pathshala';
    var html = '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:580px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">' +
      '<div style="background:linear-gradient(135deg,#059669,#0284c7);color:#fff;padding:16px 20px;">' +
      '<h2 style="margin:0;font-size:17px;">Parent / Guardian Weekly Progress Summary</h2>' +
      '<p style="margin:4px 0 0 0;font-size:12px;opacity:0.9;">Student: ' + escEmailHtml(sName) + ' • Batch: ' + escEmailHtml(bName) + '</p></div>' +
      '<div style="padding:18px 20px;background:#fff;color:#0f172a;line-height:1.7;font-size:13.5px;">' +
      '<p>Dear <strong>' + escEmailHtml(gName) + '</strong>,</p>' +
      '<ul>' +
      '<li><strong>Weekly Attendance:</strong> ' + escEmailHtml(snap.attendance || 'N/A') + '</li>' +
      '<li><strong>Tests Completed:</strong> ' + escEmailHtml(snap.testsCompleted || 0) + '</li>' +
      '<li><strong>Net Speed Growth:</strong> ' + escEmailHtml(snap.netSpeed || 'N/A') + '</li>' +
      '<li><strong>Average Accuracy:</strong> ' + escEmailHtml(snap.accuracy || 'N/A') + '</li>' +
      '<li><strong>Current Batch Rank:</strong> ' + escEmailHtml(snap.batchRank || 'N/A') + '</li>' +
      '</ul>' +
      '<p style="font-size:12px;color:#64748b;margin-top:14px;">Best Regards,<br><strong>RP Skill | Ranjan Pathshala</strong></p></div></div>';
    var sentOk = sendPortalEmailNotification(pEmail, subj, plain, html);
    return {
      success: sentOk,
      parentEmail: pEmail,
      message: sentOk ? ('Weekly Progress Summary emailed to ' + pEmail) : ('Queued Weekly Progress Summary for ' + pEmail)
    };
  }
  var bulkActorRole = String((payload && payload._verifiedRole) || '').toLowerCase().trim();
  if (bulkActorRole !== 'admin' && bulkActorRole !== 'superadmin') {
    return {
      success: false,
      unauthorized: true,
      message: 'Admin privileges required to dispatch bulk batch progress digest emails.'
    };
  }
  var period = (payload && payload.period) ? String(payload.period).toLowerCase() : 'daily';
  var targetBatchFilter = (payload && payload.batch && payload.batch !== 'ALL') ? String(payload.batch).trim() : 'ALL';
  return sendAutomatedBatchProgressDigestEmail(period, targetBatchFilter, payload);
}

function _escapeDailyReportHtml_(str) {
  return String(str === undefined || str === null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _parseUserBatchesListForReport_(rawBatch) {
  var list = String(rawBatch || '').split(/[,;|]+/).map(function(b) {
    var t = String(b || '').trim();
    if (!t || t === '-' || t.toLowerCase() === 'general batch' || t.toLowerCase() === 'free tier') return 'RP-Trail';
    return t;
  }).filter(Boolean);
  return list.length ? list : ['RP-Trail'];
}

function _classifyDailyReportCategory_(att, scheduledLiveTests) {
  var name = String((att && (att.ExamName || att.Title)) || '').toLowerCase();
  var passageTitle = String((att && (att.PassageTitle || att.passageTitle)) || '').toLowerCase();
  var cat = String((att && (att.ExamCategory || att.TestType || att.TabType || att.Category || att.Type || att.sourceType)) || '').toLowerCase();
  var ruleKey = String((att && (att.ExamRuleKey || att.RuleKey || att.ExamRule || att.ruleKey)) || '').toLowerCase();
  var notes = String((att && att.AdditionalNotes) || '').toLowerCase();
  var rawLiveId = String((att && (att.LiveTestID || att.liveTestId || att.LiveTestId)) || '').trim();
  var hasValidLiveId = Boolean(rawLiveId && rawLiveId !== '-' && rawLiveId.toLowerCase() !== 'none' && rawLiveId.toLowerCase() !== 'null' && rawLiveId.toLowerCase() !== 'false');
  if ((att && (att.IsLiveTest === true || att.isLiveTest === true || String(att.IsLiveTest || att.isLiveTest || '').toLowerCase() === 'true' || hasValidLiveId)) ||
      notes.indexOf('livetestid:') !== -1 ||
      name.indexOf('[live test]') !== -1 || name.indexOf('live test') !== -1 ||
      passageTitle.indexOf('[live test]') !== -1 || passageTitle.indexOf('live test') !== -1 ||
      cat.indexOf('live') !== -1) {
    return 'live';
  }
  if (Array.isArray(scheduledLiveTests) && scheduledLiveTests.length > 0 && att) {
    var attMatId = String(att.materialId || att.MaterialID || '').trim();
    var tsNorm = String(att.Timestamp || att.Date || '').trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2');
    var attMs = new Date(tsNorm).getTime();
    for (var lti = 0; lti < scheduledLiveTests.length; lti++) {
      var lt = scheduledLiveTests[lti];
      if (!lt) continue;
      var ltId = String(lt.id || '').trim().toLowerCase();
      var ltTitle = String(lt.title || '').trim().toLowerCase();
      var ltMatId = String(lt.materialId || '').trim();
      var sMs = lt.startTime ? new Date(lt.startTime).getTime() : 0;
      var eMs = lt.endTime ? (new Date(lt.endTime).getTime() + 1800000) : 0;
      var withinWindow = (!sMs || isNaN(sMs) || isNaN(attMs)) ? true : (attMs >= (sMs - 600000) && (!eMs || attMs <= eMs));
      if (ltId && (name.indexOf(ltId) !== -1 || passageTitle.indexOf(ltId) !== -1)) return 'live';
      if (withinWindow && ltTitle && ltTitle.length >= 3 && (name.indexOf(ltTitle) !== -1 || passageTitle === ltTitle || passageTitle.indexOf(ltTitle) !== -1)) {
        return 'live';
      }
      if (withinWindow && ltMatId && attMatId && ltMatId === attMatId && !isNaN(attMs) && sMs > 0) {
        return 'live';
      }
    }
  }
  if ((att && (att.isCbtExam === true || String(att.IsCbtExam || att.isCbtExam || '').toLowerCase() === 'true' || String(att.IsCbtExam || '').toLowerCase() === 'yes')) ||
      cat.indexOf('cbt') !== -1 || cat.indexOf('mcq') !== -1 || ruleKey.indexOf('cbt') !== -1 ||
      /\bcbt\b|\bmcq\b|computer\s*based/.test(name)) {
    return 'cbt';
  }
  if (cat.indexOf('pitman') !== -1 || cat.indexOf('shorthand') !== -1 || ruleKey.indexOf('pitman') !== -1 ||
      /\bpitman\b|shorthand\s*(plate|book|test|drill)|outline\s*test/.test(name)) {
    return 'pitman';
  }
  if (cat.indexOf('audio') !== -1 || cat.indexOf('dictation') !== -1 || cat.indexOf('steno') !== -1 ||
      ruleKey.indexOf('audio') !== -1 || ruleKey.indexOf('steno') !== -1 ||
      /\baudio\b|dictation|transcri|\bsteno\b|shorthand/.test(name)) {
    return 'audio';
  }
  if (cat.indexOf('learning') !== -1 || cat.indexOf('studio') !== -1 ||
      name.indexOf('learning exercise') !== -1 || name.indexOf('learning typing') !== -1 || name.indexOf('touch-typing') !== -1) {
    return 'learning';
  }
  return 'typing';
}

function _buildDailyCategoryReportArtifacts_(attemptsList, studentsList, userBatchMap, scopeLabel, dateStr, periodLabel, scheduledLiveTests) {
  var catDefs = [
    { key: 'audio', label: 'Audio Dictation', icon: '🎧', color: '#0284c7' },
    { key: 'pitman', label: 'Pitman Shorthand', icon: '✍️', color: '#7c3aed' },
    { key: 'typing', label: 'Skill Typing Test', icon: '⌨️', color: '#2563eb' },
    { key: 'learning', label: 'Learning Typing', icon: '📘', color: '#059669' },
    { key: 'cbt', label: 'CBT MCQ Exam', icon: '📝', color: '#d97706' },
    { key: 'live', label: 'Scheduled Live Tests', icon: '🔴', color: '#dc2626' }
  ];

  var liveTitleById = {};
  if (Array.isArray(scheduledLiveTests)) {
    for (var lIdx = 0; lIdx < scheduledLiveTests.length; lIdx++) {
      var ltItem = scheduledLiveTests[lIdx];
      if (ltItem && ltItem.id && ltItem.title) {
        liveTitleById[String(ltItem.id).trim()] = String(ltItem.title).trim();
      }
    }
  }

  var buckets = {};
  for (var c = 0; c < catDefs.length; c++) {
    buckets[catDefs[c].key] = {
      def: catDefs[c],
      attempts: [],
      userSet: {},
      sumSpeed: 0,
      sumAcc: 0,
      sumMarks: 0
    };
  }

  var activeUserSet = {};
  for (var i = 0; i < attemptsList.length; i++) {
    var att = attemptsList[i];
    var uid = String(att.UserID || '').trim();
    if (uid) activeUserSet[uid] = true;
    var catKey = _classifyDailyReportCategory_(att, scheduledLiveTests);
    var bkt = buckets[catKey] || buckets.typing;
    var wpm = parseFloat(att.NetSpeed || att.WPM || 0) || 0;
    var acc = parseFloat(att.AccuracyPercentage !== undefined ? att.AccuracyPercentage : (att.Accuracy || 0)) || 0;
    var marks = parseFloat(att.MarksObtained !== undefined && att.MarksObtained !== '' && att.MarksObtained !== '-' ? att.MarksObtained : (att.CorrectWords || 0)) || 0;
    var totMarks = parseFloat(att.TotalMarks !== undefined && att.TotalMarks !== '' && att.TotalMarks !== '-' ? att.TotalMarks : (att.TotalWord || 100)) || 100;
    var uBatches = (uid && userBatchMap[uid]) ? userBatchMap[uid].join(', ') : String(att.Batch || 'RP-Trail');
    var isCbtAttempt = Boolean(
      att.isCbtExam === true ||
      String(att.IsCbtExam || att.isCbtExam || '').toLowerCase() === 'yes' ||
      String(att.IsCbtExam || att.isCbtExam || '').toLowerCase() === 'true' ||
      String(att.SpeedUnit || '').toLowerCase() === 'marks'
    );
    var rawExamLabel = String(att.ExamName || 'Test').trim();
    var rawPassLabel = String(att.PassageTitle || '').trim();
    var rawLtId = String(att.LiveTestID || att.liveTestId || att.LiveTestId || '').trim();
    if (catKey === 'live') {
      var mappedLtTitle = (rawLtId && liveTitleById[rawLtId]) ? liveTitleById[rawLtId] : '';
      if (mappedLtTitle && rawExamLabel.toLowerCase().indexOf(mappedLtTitle.toLowerCase()) === -1) {
        rawExamLabel = mappedLtTitle + ' (' + rawExamLabel + ')';
      } else if (rawPassLabel && rawPassLabel !== '-' && rawExamLabel.toLowerCase().indexOf(rawPassLabel.toLowerCase()) === -1) {
        rawExamLabel = rawPassLabel + ' (' + rawExamLabel + ')';
      }
    }
    bkt.attempts.push({
      userId: uid,
      name: String(att.UserName || uid || 'Student').trim(),
      batch: uBatches,
      examName: rawExamLabel,
      isCbt: isCbtAttempt,
      wpm: Math.round(wpm * 10) / 10,
      accuracy: Math.round(acc * 10) / 10,
      marks: Math.round(marks * 100) / 100,
      totalMarks: Math.round(totMarks * 100) / 100
    });
    if (uid) bkt.userSet[uid] = true;
    bkt.sumSpeed += wpm;
    bkt.sumAcc += acc;
    bkt.sumMarks += marks;
  }

  var participatingCount = 0;
  var missedList = [];
  for (var s = 0; s < studentsList.length; s++) {
    var stu = studentsList[s];
    var sId = String(stu.UserID || '').trim();
    if (activeUserSet[sId]) {
      participatingCount++;
    } else {
      missedList.push(String(stu.Name || sId) + ' (' + String(stu.Batch || 'RP-Trail') + ')');
    }
  }

  var categorySummary = [];
  var htmlSections = [];
  var tgLines = [
    '<b>📊 RP Skill ' + escapeTelegramHtml(periodLabel) + ' All-Test Report</b>',
    '📅 <b>Date:</b> ' + escapeTelegramHtml(dateStr) + ' | 🎯 <b>Scope:</b> ' + escapeTelegramHtml(scopeLabel),
    '👥 <b>Active Students:</b> ' + participatingCount + '/' + studentsList.length + ' | 🧪 <b>Total Tests:</b> ' + attemptsList.length,
    ''
  ];

  for (var k = 0; k < catDefs.length; k++) {
    var def = catDefs[k];
    var b = buckets[def.key];
    var cnt = b.attempts.length;
    var uniqueCnt = Object.keys(b.userSet).length;
    var avgWpm = cnt > 0 ? Math.round((b.sumSpeed / cnt) * 10) / 10 : 0;
    var avgAcc = cnt > 0 ? Math.round((b.sumAcc / cnt) * 10) / 10 : 0;
    var avgMarks = cnt > 0 ? Math.round((b.sumMarks / cnt) * 100) / 100 : 0;

    b.attempts.sort(function(x, y) {
      if (def.key === 'cbt' || (def.key === 'live' && x.isCbt && y.isCbt)) {
        if (y.marks !== x.marks) return y.marks - x.marks;
        return y.accuracy - x.accuracy;
      }
      if (y.accuracy !== x.accuracy) return y.accuracy - x.accuracy;
      if (y.wpm !== x.wpm) return y.wpm - x.wpm;
      return y.marks - x.marks;
    });
    var topRows = b.attempts.slice(0, 8);

    categorySummary.push({
      category: def.key,
      label: def.label,
      attemptsCount: cnt,
      uniqueStudents: uniqueCnt,
      avgWpm: avgWpm,
      avgAccuracy: avgAcc,
      avgMarks: avgMarks
    });

    if (cnt === 0) {
      tgLines.push(def.icon + ' <b>' + escapeTelegramHtml(def.label) + ':</b> 0 tests');
      continue;
    }

    var metricSummaryTg = def.key === 'cbt'
      ? (cnt + ' tests · ' + uniqueCnt + ' students · Avg ' + avgMarks + ' Marks')
      : (cnt + ' tests · ' + uniqueCnt + ' students · Avg ' + avgWpm + ' WPM (' + avgAcc + '%)');
    tgLines.push(def.icon + ' <b>' + escapeTelegramHtml(def.label) + '</b> — ' + escapeTelegramHtml(metricSummaryTg));

    var rowsHtml = topRows.map(function(row, idx) {
      var showMarksMode = (def.key === 'cbt' || row.isCbt);
      return '<tr>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;">#' + (idx + 1) + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">' + _escapeDailyReportHtml_(row.name) + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#475569;">' + _escapeDailyReportHtml_(row.batch) + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#334155;">' + _escapeDailyReportHtml_(row.examName.slice(0, 56)) + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;color:' + def.color + ';">' + (showMarksMode ? (row.marks + ' / ' + row.totalMarks + ' Marks') : (row.wpm + ' WPM')) + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#059669;">' + (def.key === 'cbt' ? (row.marks + ' Marks') : (row.accuracy + '%')) + '</td>' +
      '</tr>';
    }).join('');

    htmlSections.push(
      '<div style="margin-top:16px;border:1px solid #e2e8f0;border-top:3px solid ' + def.color + ';border-radius:10px;overflow:hidden;">' +
        '<div style="background:#f8fafc;padding:9px 12px;display:flex;justify-content:space-between;align-items:center;">' +
          '<strong style="font-size:13.5px;color:#0f172a;">' + def.icon + ' ' + _escapeDailyReportHtml_(def.label) + '</strong>' +
          '<span style="font-size:11.5px;font-weight:700;color:' + def.color + ';">' + cnt + ' Submissions · ' + uniqueCnt + ' Students · ' + (def.key === 'cbt' ? ('Avg ' + avgMarks + ' Marks') : ('Avg ' + avgWpm + ' WPM · ' + avgAcc + '% Acc')) + '</span>' +
        '</div>' +
        '<table style="width:100%;border-collapse:collapse;font-size:12px;">' +
          '<thead><tr style="background:#f1f5f9;color:#475569;text-align:left;">' +
            '<th style="padding:6px 8px;">Rank</th><th style="padding:6px 8px;">Student</th><th style="padding:6px 8px;">Batch</th><th style="padding:6px 8px;">Test</th><th style="padding:6px 8px;">' + (def.key === 'cbt' ? 'Marks Obtained' : (def.key === 'live' ? 'Net Speed / Marks' : 'Net Speed')) + '</th><th style="padding:6px 8px;">' + (def.key === 'cbt' ? 'Total Marks' : 'Accuracy') + '</th>' +
          '</tr></thead><tbody>' + rowsHtml + '</tbody>' +
        '</table>' +
      '</div>'
    );
  }

  var overviewTableRows = categorySummary.map(function(cs) {
    return '<tr>' +
      '<td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;">' + _escapeDailyReportHtml_(cs.label) + '</td>' +
      '<td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:center;font-weight:800;">' + cs.attemptsCount + '</td>' +
      '<td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:center;">' + cs.uniqueStudents + '</td>' +
      '<td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:center;">' + (cs.category === 'cbt' ? (cs.avgMarks + ' Marks') : (cs.avgWpm + ' WPM')) + '</td>' +
      '<td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:center;color:#059669;font-weight:700;">' + (cs.category === 'cbt' ? (cs.avgMarks + ' Marks') : (cs.avgAccuracy + '%')) + '</td>' +
    '</tr>';
  }).join('');

  var missedHtml = missedList.length === 0
    ? '<p style="color:#059669;font-weight:700;font-size:12.5px;margin:6px 0 0;">All enrolled students in this scope attempted at least one test today!</p>'
    : '<p style="font-size:12px;color:#b45309;line-height:1.5;margin:6px 0 0;">' + _escapeDailyReportHtml_(missedList.slice(0, 35).join(', ')) + (missedList.length > 35 ? (' (+' + (missedList.length - 35) + ' more)') : '') + '</p>';

  // For Telegram PDF reports: NEVER include individual student names under "Students Without Submission Today"
  var missedHtmlTelegram = missedList.length === 0
    ? '<p style="color:#059669;font-weight:700;font-size:12.5px;margin:6px 0 0;">All enrolled students in this scope attempted at least one test today!</p>'
    : '<p style="font-size:12px;color:#64748b;line-height:1.5;margin:6px 0 0;"><strong>' + missedList.length + '</strong> student(s) have not submitted a test today. <em>(Student names are hidden in Telegram PDF reports.)</em></p>';

  var buildReportShellHtml_ = function(missedBlockHtml) {
    return '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:720px;margin:0 auto;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;background:#ffffff;">' +
      '<div style="background:linear-gradient(135deg,#1e3a8a 0%,#4f46e5 55%,#0d9488 100%);color:#ffffff;padding:18px 22px;">' +
        '<h2 style="margin:0;font-size:18px;">RP Skill | Ranjan Pathshala — ' + _escapeDailyReportHtml_(periodLabel) + ' Category-Wise Test Report</h2>' +
        '<p style="margin:5px 0 0;font-size:12px;opacity:0.92;">Date: ' + _escapeDailyReportHtml_(dateStr) + ' &bull; Scope: ' + _escapeDailyReportHtml_(scopeLabel) + '</p>' +
      '</div>' +
      '<div style="padding:18px 20px;color:#1e293b;">' +
        '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px;font-size:12.5px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;">' +
          '<span><strong>Students Tracked:</strong> ' + studentsList.length + '</span> &nbsp;|&nbsp; ' +
          '<span><strong>Active Today:</strong> ' + participatingCount + '</span> &nbsp;|&nbsp; ' +
          '<span><strong>Total Submissions:</strong> ' + attemptsList.length + '</span>' +
        '</div>' +
        '<h3 style="margin:0 0 8px;font-size:14px;color:#1e40af;">Category-Wise Summary</h3>' +
        '<table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">' +
          '<thead><tr style="background:#eef2ff;color:#1e3a8a;">' +
            '<th style="padding:7px 10px;text-align:left;">Category</th><th style="padding:7px 10px;text-align:center;">Tests</th><th style="padding:7px 10px;text-align:center;">Students</th><th style="padding:7px 10px;text-align:center;">Avg Speed/Marks</th><th style="padding:7px 10px;text-align:center;">Avg Acc</th>' +
          '</tr></thead><tbody>' + overviewTableRows + '</tbody>' +
        '</table>' +
        (htmlSections.length > 0 ? htmlSections.join('') : '<p style="margin-top:14px;font-size:12.5px;color:#64748b;">No test submissions recorded for this date &amp; scope yet.</p>') +
        '<div style="margin-top:16px;padding-top:12px;border-top:1px dashed #cbd5e1;">' +
          '<strong style="font-size:13px;color:#b45309;">Students Without Submission Today (' + missedList.length + ')</strong>' +
          missedBlockHtml +
        '</div>' +
      '</div>' +
    '</div>';
  };

  var htmlBody = buildReportShellHtml_(missedHtml);
  var telegramHtmlBody = buildReportShellHtml_(missedHtmlTelegram);

  var telegramText = tgLines.join('\n');
  if (telegramText.length > 3800) telegramText = telegramText.slice(0, 3780) + '\n...';

  return {
    participatingCount: participatingCount,
    totalStudents: studentsList.length,
    totalSubmissions: attemptsList.length,
    missedCount: missedList.length,
    categorySummary: categorySummary,
    htmlBody: htmlBody,
    telegramHtmlBody: telegramHtmlBody,
    telegramText: telegramText
  };
}

function handleSendDailyCategoryTestReport(payload) {
  payload = payload || {};
  var period = payload.period ? String(payload.period).toLowerCase() : 'daily';
  var batchFilter = (payload.batch && payload.batch !== 'ALL') ? String(payload.batch).trim() : 'ALL';
  return sendAutomatedBatchProgressDigestEmail(period, batchFilter, payload);
}

function sendAutomatedBatchProgressDigestEmail(periodOpt, batchFilterOpt, payloadOpt) {
  if (!DbConnectionManager._openedAt) {
    return runWithScriptLockAndDb_(25000, function() {
      return sendAutomatedBatchProgressDigestEmail(periodOpt, batchFilterOpt, payloadOpt);
    });
  }
  var isDirectTrigger = false;
  try {
    var period = (typeof periodOpt === 'string' && periodOpt) ? periodOpt : 'daily';
    var periodLabel = period === 'weekly' ? 'Weekly' : 'Daily';
    var batchFilter = (typeof batchFilterOpt === 'string' && batchFilterOpt) ? batchFilterOpt : 'ALL';
    var users = getSheetData('USERS');
    var history = getSheetData('TEST_HISTORY');
    var settings = getSheetData('SETTINGS');
    var monitorsMap = parseBatchMonitorsSettings(settings);
    var tgCfg = parseTelegramConfigSettings(settings);
    var scheduledLiveTests = parseScheduledLiveTestsSettings(settings);
    var tz = DbConnectionManager.getTimeZone();
    var targetDateStr = (payloadOpt && payloadOpt.date && /^\d{4}-\d{2}-\d{2}$/.test(String(payloadOpt.date).trim()))
      ? String(payloadOpt.date).trim()
      : Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    var cutoffMs = Date.now() - (period === 'weekly' ? 7 * 86400000 : 86400000);

    var userById = {};
    var userBatchMap = {};
    for (var ui = 0; ui < users.length; ui++) {
      var uRow = users[ui];
      var uId = String(uRow.UserID || '').trim();
      if (!uId) continue;
      userById[uId] = uRow;
      userBatchMap[uId] = _parseUserBatchesListForReport_(uRow.Batch);
    }

    var allRecentAttempts = history.filter(function(h) {
      var dStr = String(h.Date || h.TypingDate || h.Timestamp || '').slice(0, 10);
      if (period === 'daily') {
        if (dStr === targetDateStr) return true;
        var tsD = new Date(h.Timestamp || h.Date || 0);
        if (!isNaN(tsD.getTime())) {
          return Utilities.formatDate(tsD, tz, 'yyyy-MM-dd') === targetDateStr;
        }
        return false;
      }
      var ts = new Date(h.Timestamp || h.Date || 0).getTime();
      return !isNaN(ts) && ts >= cutoffMs;
    });

    var filterStudentsByBatchList = function(allowedBatchesLower) {
      return users.filter(function(u) {
        var role = String(u.Role || 'user').toLowerCase().trim();
        if (role === 'superadmin' || role === 'admin') return false;
        if (!allowedBatchesLower || allowedBatchesLower.length === 0) return true;
        var uBatches = _parseUserBatchesListForReport_(u.Batch);
        for (var bi = 0; bi < uBatches.length; bi++) {
          if (allowedBatchesLower.indexOf(uBatches[bi].toLowerCase()) !== -1) return true;
        }
        return false;
      });
    };

    var filterAttemptsByAllowedBatches = function(allowedBatchesLower) {
      if (!allowedBatchesLower || allowedBatchesLower.length === 0) return allRecentAttempts.slice();
      return allRecentAttempts.filter(function(att) {
        var uid = String(att.UserID || '').trim();
        var uBatches = (uid && userBatchMap[uid]) ? userBatchMap[uid] : _parseUserBatchesListForReport_(att.Batch);
        for (var bi = 0; bi < uBatches.length; bi++) {
          if (allowedBatchesLower.indexOf(uBatches[bi].toLowerCase()) !== -1) return true;
        }
        return false;
      });
    };

    // 1. Complete All-Batch (or filtered batch) Category-Wise Report for Admins & Superadmins
    var adminAllowed = batchFilter !== 'ALL' ? [batchFilter.toLowerCase()] : null;
    var adminStudents = filterStudentsByBatchList(adminAllowed);
    var adminAttempts = filterAttemptsByAllowedBatches(adminAllowed);
    var adminScopeLabel = batchFilter !== 'ALL' ? ('Batch: ' + batchFilter) : 'All Batches (Complete Portal)';
    var adminDigest = _buildDailyCategoryReportArtifacts_(adminAttempts, adminStudents, userBatchMap, adminScopeLabel, targetDateStr, periodLabel, scheduledLiveTests);

    var adminEmailsMap = {};
    var adminRolesMap = {};
    for (var aIdx = 0; aIdx < users.length; aIdx++) {
      var aUsr = users[aIdx];
      var aRole = String(aUsr.Role || '').toLowerCase().trim();
      var aEmail = String(aUsr.Email || '').toLowerCase().trim();
      if ((aRole === 'superadmin' || aRole === 'admin') && aEmail && aEmail.indexOf('@') !== -1) {
        adminEmailsMap[aEmail] = String(aUsr.Name || 'Admin').trim();
        adminRolesMap[aEmail] = aRole;
      }
    }

    var buildDailyReportPdfBlob_ = function(digestObj, scopeStr, isTelegramOpt) {
      var cleanScope = String(scopeStr || 'Portal').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
      var cleanDate = String(targetDateStr || '').replace(/[^0-9-]/g, '') || 'Today';
      var pdfFileName = 'RP_Skill_' + periodLabel.replace(/[^a-zA-Z0-9]/g, '') + '_Report_' + cleanScope + '_' + cleanDate + '.pdf';
      var bodyMarkup = (isTelegramOpt && digestObj && digestObj.telegramHtmlBody)
        ? String(digestObj.telegramHtmlBody)
        : String((digestObj && digestObj.htmlBody) || '');
      var fullReportHtml = '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 portrait;margin:10mm;}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}body{font-family:Arial,Helvetica,sans-serif;margin:0;padding:8px;color:#0f172a;background:#ffffff;}</style></head><body>'
        + bodyMarkup
        + '<p style="margin-top:12px;font-size:10px;color:#64748b;text-align:center;">Generated officially by RP Skill | Ranjan Pathshala</p></body></html>';
      return Utilities.newBlob(fullReportHtml, 'text/html', pdfFileName.replace(/\.pdf$/i, '.html'))
        .getAs('application/pdf')
        .setName(pdfFileName);
    };

    var buildDailyReportEmailCoverHtml_ = function(recipientEmail, recipientName, explicitRole, scopeStr, digestObj) {
      var g = buildRoleTaggedGreetingParts_(recipientEmail, recipientName, explicitRole);
      return '<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:620px;">'
        + g.htmlBanner
        + '<div style="background:linear-gradient(135deg,#1e1b4b,#2563eb,#0d9488);color:#ffffff;padding:16px 20px;border-radius:10px;">'
        + '<h2 style="margin:0;font-size:18px;">RP Skill | Ranjan Pathshala</h2>'
        + '<p style="margin:4px 0 0;font-size:13px;opacity:0.92;">Official ' + escapeTelegramHtml(periodLabel) + ' Category-Wise Test Report (PDF Attached)</p>'
        + '</div>'
        + '<p style="margin-top:14px;">Please find attached the official <strong>' + escapeTelegramHtml(periodLabel) + ' Progress Report PDF</strong> for <strong>' + escapeTelegramHtml(scopeStr) + '</strong> (' + escapeTelegramHtml(targetDateStr) + ').</p>'
        + '<p style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px 14px;font-size:13px;">'
        + '<strong>Participating Students:</strong> ' + (digestObj ? digestObj.participatingCount : 0) + ' / ' + (digestObj ? digestObj.totalStudents : 0)
        + ' &nbsp;|&nbsp; <strong>Total Submissions:</strong> ' + (digestObj ? digestObj.totalSubmissions : 0)
        + '</p>'
        + '<p style="font-size:12px;color:#64748b;">The complete category-wise breakdown is provided inside the attached PDF document.</p>'
        + '</div>';
    };

    var savedDigestChannel = 'both';
    for (var dcIdx = 0; dcIdx < settings.length; dcIdx++) {
      if (String(settings[dcIdx].Key || '').toUpperCase().trim() === 'DAILY_DIGEST_CHANNEL') {
        var dcVal = String(settings[dcIdx].Value || '').toLowerCase().trim();
        if (dcVal === 'both' || dcVal === 'telegram' || dcVal === 'email') savedDigestChannel = dcVal;
        break;
      }
    }
    var reqChanRaw = (payloadOpt && payloadOpt.deliveryChannel) ? String(payloadOpt.deliveryChannel).toLowerCase().trim() : '';
    var deliveryChannel = (reqChanRaw === 'both' || reqChanRaw === 'telegram' || reqChanRaw === 'email') ? reqChanRaw : savedDigestChannel;
    var sendEmailEnabled = (deliveryChannel === 'both' || deliveryChannel === 'email') && (!payloadOpt || payloadOpt.forceEmail !== false);
    var sendTelegramEnabled = (deliveryChannel === 'both' || deliveryChannel === 'telegram') && (!payloadOpt || payloadOpt.forceTelegram !== false);

    var adminEmailList = Object.keys(adminEmailsMap);
    var adminSubject = '📊 RP Skill ' + periodLabel + ' All-Test Category Report (PDF) — ' + targetDateStr + (batchFilter !== 'ALL' ? ' [' + batchFilter + ']' : '');
    var adminPdfBlob = null;
    if (sendEmailEnabled) {
      try {
        adminPdfBlob = buildDailyReportPdfBlob_(adminDigest, batchFilter !== 'ALL' ? batchFilter : 'All_Batches', false);
      } catch (_adminPdfErr) {}
    }
    var adminEmailsSent = 0;
    if (sendEmailEnabled) {
      for (var ae = 0; ae < adminEmailList.length; ae++) {
        try {
          if (adminPdfBlob) {
            var aEm = adminEmailList[ae];
            var aScopeTxt = batchFilter !== 'ALL' ? ('Batch: ' + batchFilter) : 'All Portal Batches';
            var aGreet = buildRoleTaggedGreetingParts_(aEm, adminEmailsMap[aEm] || 'Admin', adminRolesMap[aEm] || 'admin');
            MailApp.sendEmail({
              to: aEm,
              subject: adminSubject,
              body: aGreet.plainLine + '\n\nRP Skill ' + periodLabel + ' Category-Wise Test Report PDF (' + targetDateStr + ') is attached.\nScope: ' + aScopeTxt + '\nParticipating: ' + adminDigest.participatingCount + '/' + adminDigest.totalStudents + '\nTotal Submissions: ' + adminDigest.totalSubmissions,
              htmlBody: buildDailyReportEmailCoverHtml_(aEm, adminEmailsMap[aEm] || 'Admin', adminRolesMap[aEm] || 'admin', aScopeTxt, adminDigest),
              attachments: [adminPdfBlob]
            });
            adminEmailsSent++;
          }
        } catch (_adminMailErr) {}
      }
    }

    // 2. STRICTLY BATCH-SCOPED Category-Wise PDF Reports for Batch Monitors (ONLY authorized batches!)
    var monitorScopeByEmail = {};
    for (var bKey in monitorsMap) {
      if (!monitorsMap.hasOwnProperty(bKey)) continue;
      var cleanBatchKey = String(bKey || '').trim();
      if (!cleanBatchKey) continue;
      if (batchFilter !== 'ALL' && cleanBatchKey.toLowerCase() !== batchFilter.toLowerCase()) continue;
      var monList = normalizeBatchMonitorsEntry(monitorsMap[bKey]);
      for (var mlIdx = 0; mlIdx < monList.length; mlIdx++) {
        var mon = monList[mlIdx];
        if (!mon || !mon.userId) continue;
        var mUser = userById[String(mon.userId).trim()];
        if (!mUser) continue;
        var mEmail = String(mUser.Email || '').toLowerCase().trim();
        if (!mEmail || mEmail.indexOf('@') === -1) continue;
        if (adminEmailsMap[mEmail]) continue;
        if (!monitorScopeByEmail[mEmail]) {
          monitorScopeByEmail[mEmail] = {
            name: String(mUser.Name || 'Batch Monitor').trim(),
            batches: [],
            batchesLower: {}
          };
        }
        var bLow = cleanBatchKey.toLowerCase();
        if (!monitorScopeByEmail[mEmail].batchesLower[bLow]) {
          monitorScopeByEmail[mEmail].batchesLower[bLow] = true;
          monitorScopeByEmail[mEmail].batches.push(cleanBatchKey);
        }
      }
    }

    var monitorEmailsSent = 0;
    if (sendEmailEnabled) {
      var monitorEmailKeys = Object.keys(monitorScopeByEmail);
      for (var me = 0; me < monitorEmailKeys.length; me++) {
        var monEm = monitorEmailKeys[me];
        var monInfo = monitorScopeByEmail[monEm];
        var allowedLowerList = Object.keys(monInfo.batchesLower);
        if (!allowedLowerList.length) continue;
        var monStudents = filterStudentsByBatchList(allowedLowerList);
        var monAttempts = filterAttemptsByAllowedBatches(allowedLowerList);
        var monScopeLabel = 'Authorized Batch(es): ' + monInfo.batches.join(', ');
        var monDigest = _buildDailyCategoryReportArtifacts_(monAttempts, monStudents, userBatchMap, monScopeLabel, targetDateStr, periodLabel, scheduledLiveTests);
        var monSubject = '📊 RP Skill ' + periodLabel + ' Batch Monitor Report (PDF) [' + monInfo.batches.join(', ') + '] — ' + targetDateStr;
        try {
          var monPdfBlob = buildDailyReportPdfBlob_(monDigest, monInfo.batches.join('_'), false);
          if (monPdfBlob) {
            var monGreet = buildRoleTaggedGreetingParts_(monEm, monInfo.name || 'Batch Monitor', 'batch_monitor');
            MailApp.sendEmail({
              to: monEm,
              subject: monSubject,
              body: monGreet.plainLine + '\n\nRP Skill ' + periodLabel + ' Category-Wise Report PDF for ' + monInfo.batches.join(', ') + ' (' + targetDateStr + ') is attached.\nParticipating: ' + monDigest.participatingCount + '/' + monDigest.totalStudents + '\nTotal Submissions: ' + monDigest.totalSubmissions,
              htmlBody: buildDailyReportEmailCoverHtml_(monEm, monInfo.name || 'Batch Monitor', 'batch_monitor', monScopeLabel, monDigest),
              attachments: [monPdfBlob]
            });
            monitorEmailsSent++;
          }
        } catch (_monMailErr) {}
      }
    }

    // 3. Telegram Dispatch (STRICTLY PDF Document Form ONLY — NEVER raw text; student names hidden in "Without Submission Today"):
    var sendDailyReportPdfToTelegram_ = function(targetChatId, digestObj, scopeStr) {
      try {
        var pdfBlob = buildDailyReportPdfBlob_(digestObj, scopeStr, true);
        var caption = [
          '📊 <b>RP Skill ' + escapeTelegramHtml(periodLabel) + ' Report (PDF)</b>',
          '📅 <b>Date:</b> ' + escapeTelegramHtml(targetDateStr) + ' | 🎯 <b>Scope:</b> ' + escapeTelegramHtml(scopeStr),
          '👥 <b>Active:</b> ' + digestObj.participatingCount + '/' + digestObj.totalStudents + ' | 🧪 <b>Submissions:</b> ' + digestObj.totalSubmissions
        ].join('\n');
        return sendTelegramDocumentPdf_(botToken, targetChatId, pdfBlob, caption);
      } catch (_dailyPdfErr) {
        return { success: false, message: 'Daily report PDF generation failed: ' + _dailyPdfErr.toString() };
      }
    };

    var telegramSentCount = 0;
    var botToken = getSecureTelegramBotToken();
    var allowTgSend = Boolean(sendTelegramEnabled && botToken && (tgCfg.autoSendEnabled || (payloadOpt && payloadOpt.forceTelegram !== false)));
    if (allowTgSend) {
      var dispatchedChats = {};
      if (batchFilter === 'ALL' && (tgCfg.chatId || tgCfg.channelLink)) {
        var commonChatId = normalizeTelegramChatId(tgCfg.chatId, tgCfg.channelLink);
        if (commonChatId) {
          dispatchedChats[commonChatId.toLowerCase()] = true;
          var tgResCommon = sendDailyReportPdfToTelegram_(commonChatId, adminDigest, 'All_Batches');
          if (tgResCommon && tgResCommon.success) telegramSentCount++;
        }
      }
      var batchChannels = Array.isArray(tgCfg.batchChannels) ? tgCfg.batchChannels : [];
      for (var tc = 0; tc < batchChannels.length; tc++) {
        var bc = batchChannels[tc];
        if (!bc || bc.enabled === false) continue;
        var bcName = String(bc.batchName || '').trim();
        if (!bcName) continue;
        if (batchFilter !== 'ALL' && bcName.toLowerCase() !== batchFilter.toLowerCase()) continue;
        var bcChatId = normalizeTelegramChatId(bc.chatId, bc.channelLink);
        if (!bcChatId || dispatchedChats[bcChatId.toLowerCase()]) continue;
        dispatchedChats[bcChatId.toLowerCase()] = true;
        var bcStudents = filterStudentsByBatchList([bcName.toLowerCase()]);
        var bcAttempts = filterAttemptsByAllowedBatches([bcName.toLowerCase()]);
        var bcDigest = _buildDailyCategoryReportArtifacts_(bcAttempts, bcStudents, userBatchMap, 'Batch: ' + bcName, targetDateStr, periodLabel, scheduledLiveTests);
        var tgResBatch = sendDailyReportPdfToTelegram_(bcChatId, bcDigest, bcName);
        if (tgResBatch && tgResBatch.success) telegramSentCount++;
      }
    }

    handleLogActivity({
      userId: (payloadOpt && (payloadOpt._verifiedUserId || payloadOpt.actorId)) || 'SYSTEM_TRIGGER',
      userName: (payloadOpt && payloadOpt.actorName) || 'Automated Daily Report Engine',
      activityType: 'DAILY_CATEGORY_TEST_REPORT',
      details: 'Dispatched ' + periodLabel + ' Category-Wise Test Report [' + deliveryChannel.toUpperCase() + '] (' + targetDateStr + ') — Admins: ' + adminEmailsSent + ', Scoped Batch Monitors: ' + monitorEmailsSent + ', Telegram Channels: ' + telegramSentCount
    });

    return {
      success: true,
      date: targetDateStr,
      deliveryChannel: deliveryChannel,
      adminEmailsSent: adminEmailsSent,
      monitorEmailsSent: monitorEmailsSent,
      telegramSentCount: telegramSentCount,
      sentCount: adminEmailsSent + monitorEmailsSent,
      participatingCount: adminDigest.participatingCount,
      totalStudents: adminDigest.totalStudents,
      recentSubmissionsCount: adminDigest.totalSubmissions,
      categorySummary: adminDigest.categorySummary,
      message: periodLabel + ' Report [' + deliveryChannel.toUpperCase() + '] sent! Admins: ' + adminEmailsSent + ', Monitors: ' + monitorEmailsSent + ', Telegram: ' + telegramSentCount + ' channel(s).'
    };
  } catch (err) {
    return {
      success: false,
      message: 'Error generating daily category report: ' + err.toString()
    };
  } finally {
    if (isDirectTrigger) {
      DbConnectionManager.close();
    }
  }
}

function runScheduledDailyCategoryDigestTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    var settings = getSheetData('SETTINGS') || [];
    var ch = 'both';
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key || '').toUpperCase().trim() === 'DAILY_DIGEST_CHANNEL') {
        var val = String(settings[i].Value || '').toLowerCase().trim();
        if (val === 'both' || val === 'telegram' || val === 'email') ch = val;
        break;
      }
    }
    return sendAutomatedBatchProgressDigestEmail('daily', 'ALL', {
      deliveryChannel: ch,
      forceTelegram: ch !== 'email',
      forceEmail: ch !== 'telegram',
      actorId: 'SYSTEM_TRIGGER',
      actorName: 'Automated Daily Report Engine'
    });
  });
}

function runScheduledDailyTelegramDigestTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    var settings = getSheetData('SETTINGS') || [];
    var tgOn = true;
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key || '').toUpperCase().trim() === 'DAILY_DIGEST_TG_ENABLED') {
        var sv = String(settings[i].Value || '').toLowerCase().trim();
        if (sv === 'false' || sv === 'no' || sv === '0') tgOn = false;
        break;
      }
    }
    if (!tgOn) return { skipped: true, reason: 'Daily Telegram report paused.' };
    return sendAutomatedBatchProgressDigestEmail('daily', 'ALL', {
      deliveryChannel: 'telegram',
      forceTelegram: true,
      forceEmail: false,
      actorId: 'SYSTEM_TRIGGER',
      actorName: 'Automated Daily Telegram Trigger'
    });
  });
}

function runScheduledDailyEmailDigestTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    var settings = getSheetData('SETTINGS') || [];
    var emOn = true;
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key || '').toUpperCase().trim() === 'DAILY_DIGEST_EMAIL_ENABLED') {
        var sv = String(settings[i].Value || '').toLowerCase().trim();
        if (sv === 'false' || sv === 'no' || sv === '0') emOn = false;
        break;
      }
    }
    if (!emOn) return { skipped: true, reason: 'Daily Email report paused.' };
    return sendAutomatedBatchProgressDigestEmail('daily', 'ALL', {
      deliveryChannel: 'email',
      forceTelegram: false,
      forceEmail: true,
      actorId: 'SYSTEM_TRIGGER',
      actorName: 'Automated Daily Email Trigger'
    });
  });
}

function handleSetupDailyDigestTrigger(payload) {
  try {
    payload = payload || {};
    var parseHhMm = function(strVal, defHr, defMin, optHr, optMin) {
      var rH = (optHr !== undefined && !isNaN(parseInt(optHr, 10))) ? parseInt(optHr, 10) : defHr;
      var rM = (optMin !== undefined && !isNaN(parseInt(optMin, 10))) ? parseInt(optMin, 10) : defMin;
      if (strVal && /^\d{2}:\d{2}$/.test(String(strVal).trim())) {
        var tp = String(strVal).trim().split(':');
        rH = parseInt(tp[0], 10);
        rM = parseInt(tp[1], 10);
      }
      var cH = isNaN(rH) ? defHr : Math.max(0, Math.min(23, rH));
      var cM = isNaN(rM) ? defMin : Math.max(0, Math.min(59, rM));
      return { hour: cH, minute: cM, label: String(cH).padStart(2, '0') + ':' + String(cM).padStart(2, '0') };
    };

    var reqChan = String(payload.deliveryChannel || 'both').toLowerCase().trim();
    var deliveryChannel = (reqChan === 'both' || reqChan === 'telegram' || reqChan === 'email') ? reqChan : 'both';
    var tgEnabled = (payload.telegramEnabled !== undefined) ? Boolean(payload.telegramEnabled) : (deliveryChannel !== 'email');
    var emailEnabled = (payload.emailEnabled !== undefined) ? Boolean(payload.emailEnabled) : (deliveryChannel !== 'telegram');

    var tgSlot = parseHhMm(payload.telegramTime || payload.timeStr, 23, 50, payload.telegramHour !== undefined ? payload.telegramHour : payload.hour, payload.telegramMinute !== undefined ? payload.telegramMinute : payload.minute);
    var emSlot = parseHhMm(payload.emailTime || payload.timeStr, 23, 55, payload.emailHour !== undefined ? payload.emailHour : payload.hour, payload.emailMinute !== undefined ? payload.emailMinute : payload.minute);

    var effectiveChan = (tgEnabled && emailEnabled) ? 'both' : (tgEnabled ? 'telegram' : (emailEnabled ? 'email' : deliveryChannel));
    upsertSettingsScalarMap({
      'DAILY_DIGEST_TIME': tgSlot.label,
      'DAILY_DIGEST_TG_TIME': tgSlot.label,
      'DAILY_DIGEST_EMAIL_TIME': emSlot.label,
      'DAILY_DIGEST_CHANNEL': effectiveChan,
      'DAILY_DIGEST_TG_ENABLED': tgEnabled ? 'Yes' : 'No',
      'DAILY_DIGEST_EMAIL_ENABLED': emailEnabled ? 'Yes' : 'No'
    });

    var existing = ScriptApp.getProjectTriggers();
    for (var i = 0; i < existing.length; i++) {
      var hFn = existing[i].getHandlerFunction();
      if (hFn === 'sendAutomatedBatchProgressDigestEmail' || hFn === 'runScheduledDailyCategoryDigestTrigger' || hFn === 'runScheduledDailyTelegramDigestTrigger' || hFn === 'runScheduledDailyEmailDigestTrigger') {
        ScriptApp.deleteTrigger(existing[i]);
      }
    }
    if (tgEnabled) {
      ScriptApp.newTrigger('runScheduledDailyTelegramDigestTrigger')
        .timeBased()
        .everyDays(1)
        .atHour(tgSlot.hour)
        .nearMinute(tgSlot.minute)
        .create();
    }
    if (emailEnabled) {
      ScriptApp.newTrigger('runScheduledDailyEmailDigestTrigger')
        .timeBased()
        .everyDays(1)
        .atHour(emSlot.hour)
        .nearMinute(emSlot.minute)
        .create();
    }

    handleLogActivity({
      userId: (payload && (payload._verifiedUserId || payload.actorId)) || 'SUPERADMIN',
      userName: (payload && payload.actorName) || 'Admin/Superadmin',
      activityType: 'DIGEST_TRIGGER_CONFIGURED',
      details: 'Daily Report Schedule — Telegram: ' + (tgEnabled ? tgSlot.label : 'Paused') + ' | Email: ' + (emailEnabled ? emSlot.label : 'Paused')
    });

    return {
      success: true,
      hour: tgSlot.hour,
      minute: tgSlot.minute,
      timeStr: tgSlot.label,
      telegramEnabled: tgEnabled,
      telegramTime: tgSlot.label,
      emailEnabled: emailEnabled,
      emailTime: emSlot.label,
      deliveryChannel: effectiveChan,
      scheduledAt: 'TG: ' + (tgEnabled ? tgSlot.label : 'Paused') + ' | Email: ' + (emailEnabled ? emSlot.label : 'Paused'),
      message: 'Daily Auto-Send saved (Telegram: ' + (tgEnabled ? tgSlot.label : 'Paused') + ' | Email: ' + (emailEnabled ? emSlot.label : 'Paused') + ')!'
    };
  } catch (err) {
    return {
      success: false,
      message: 'Could not schedule automatic task: ' + err.toString()
    };
  }
}

function runScheduledWeeklyEmailReportTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    var settings = getSheetData('SETTINGS') || [];
    var autoOn = true;
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key || '').toUpperCase().trim() === 'AUTO_WEEKLY_REPORT_TO_ALL') {
        var sv = String(settings[i].Value || '').toLowerCase().trim();
        if (sv === 'false' || sv === 'no' || sv === '0') autoOn = false;
        break;
      }
    }
    if (!autoOn) return { skipped: true, reason: 'Weekly Email auto report paused.' };
    return handleSendWeeklyReportToAll({ period: 'weekly', autoSendEnabled: true, emailAutoSendEnabled: true, telegramAutoSendEnabled: false, actorId: 'SYSTEM_TRIGGER', actorName: 'Weekly Email Auto Report Trigger' });
  });
}

function runScheduledWeeklyTelegramReportTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    var settings = getSheetData('SETTINGS') || [];
    var tgOn = true;
    for (var i = 0; i < settings.length; i++) {
      if (String(settings[i].Key || '').toUpperCase().trim() === 'AUTO_WEEKLY_REPORT_TELEGRAM') {
        var sv = String(settings[i].Value || '').toLowerCase().trim();
        if (sv === 'false' || sv === 'no' || sv === '0') tgOn = false;
        break;
      }
    }
    if (!tgOn) return { skipped: true, reason: 'Weekly Telegram auto report paused.' };
    return handleSendWeeklyReportToAll({ period: 'weekly', autoSendEnabled: true, emailAutoSendEnabled: false, telegramAutoSendEnabled: true, actorId: 'SYSTEM_TRIGGER', actorName: 'Weekly Telegram Auto Report Trigger' });
  });
}

function runScheduledWeeklyProgressReportTrigger() {
  return runScheduledWeeklyEmailReportTrigger();
}

function handleSendWeeklyReportToAll(payload) {
  try {
    payload = payload || {};
    if (payload.autoScheduleOnly) {
      var emailEnabled = (payload.emailAutoSendEnabled !== undefined)
        ? Boolean(payload.emailAutoSendEnabled)
        : (payload.autoSendEnabled !== undefined ? Boolean(payload.autoSendEnabled) : true);
      var tgEnabled = (payload.telegramAutoSendEnabled !== undefined)
        ? Boolean(payload.telegramAutoSendEnabled)
        : true;

      var parseWkSlot = function(timeVal, optH, optM, defH, defM) {
        var str = (timeVal && /^\d{2}:\d{2}$/.test(String(timeVal).trim())) ? String(timeVal).trim() : '';
        var p = str ? str.split(':') : [];
        var h = (optH !== undefined && !isNaN(parseInt(optH, 10))) ? Math.max(0, Math.min(23, parseInt(optH, 10))) : (p[0] !== undefined ? parseInt(p[0], 10) : defH);
        var m = (optM !== undefined && !isNaN(parseInt(optM, 10))) ? Math.max(0, Math.min(59, parseInt(optM, 10))) : (p[1] !== undefined ? parseInt(p[1], 10) : defM);
        return { hour: h, minute: m, label: String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') };
      };

      var emailSlot = parseWkSlot(payload.weeklyEmailTime || payload.weeklyTime, payload.weeklyHour, payload.weeklyMinute, 18, 0);
      var tgSlot = parseWkSlot(payload.weeklyTelegramTime, payload.weeklyTelegramHour, payload.weeklyTelegramMinute, 18, 15);

      upsertSettingsScalarMap({
        'AUTO_WEEKLY_REPORT_TO_ALL': emailEnabled ? 'true' : 'false',
        'AUTO_WEEKLY_REPORT_TIME': emailSlot.label,
        'AUTO_WEEKLY_REPORT_TELEGRAM': tgEnabled ? 'true' : 'false',
        'AUTO_WEEKLY_REPORT_TG_TIME': tgSlot.label
      });

      var exWkTriggers = ScriptApp.getProjectTriggers();
      for (var wi = 0; wi < exWkTriggers.length; wi++) {
        var fnName = exWkTriggers[wi].getHandlerFunction();
        if (fnName === 'runScheduledWeeklyProgressReportTrigger' || fnName === 'runScheduledWeeklyEmailReportTrigger' || fnName === 'runScheduledWeeklyTelegramReportTrigger') {
          ScriptApp.deleteTrigger(exWkTriggers[wi]);
        }
      }
      if (emailEnabled) {
        ScriptApp.newTrigger('runScheduledWeeklyEmailReportTrigger')
          .timeBased()
          .onWeekDay(ScriptApp.WeekDay.SUNDAY)
          .atHour(emailSlot.hour)
          .nearMinute(emailSlot.minute)
          .create();
      }
      if (tgEnabled) {
        ScriptApp.newTrigger('runScheduledWeeklyTelegramReportTrigger')
          .timeBased()
          .onWeekDay(ScriptApp.WeekDay.SUNDAY)
          .atHour(tgSlot.hour)
          .nearMinute(tgSlot.minute)
          .create();
      }
      return {
        success: true,
        emailAutoSendEnabled: emailEnabled,
        telegramAutoSendEnabled: tgEnabled,
        weeklyTime: emailSlot.label,
        weeklyEmailTime: emailSlot.label,
        weeklyTelegramTime: tgSlot.label,
        message: 'Weekly Auto-Send updated — Sunday Email: ' + (emailEnabled ? emailSlot.label : 'Paused') + ' | Telegram: ' + (tgEnabled ? tgSlot.label : 'Paused') + '.'
      };
    }

    var reqChan = String(payload.deliveryChannel || '').toLowerCase().trim();
    var doEmailDispatch = (reqChan === 'email' || reqChan === 'both')
      ? true
      : (reqChan === 'telegram' ? false : (payload.emailAutoSendEnabled !== false));
    var doTelegramDispatch = (reqChan === 'telegram' || reqChan === 'both')
      ? true
      : (reqChan === 'email' ? false : (payload.telegramAutoSendEnabled !== false));

    var users = getSheetData('USERS');
    var history = getSheetData('TEST_HISTORY');
    var tz = DbConnectionManager.getTimeZone();
    var todayStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    var cutoffMs = Date.now() - (7 * 86400000);

    var sentCount = 0;
    var stoppedEarlyReason = '';

    if (doEmailDispatch) {
      var weeklyAttempts = history.filter(function(h) {
        var ts = new Date(h.Timestamp || h.Date || 0).getTime();
        return !isNaN(ts) && ts >= cutoffMs;
      });

      var statsByUser = {};
      for (var i = 0; i < weeklyAttempts.length; i++) {
        var att = weeklyAttempts[i];
        var uid = String(att.UserID || '').trim();
        if (!uid) continue;
        if (!statsByUser[uid]) {
          statsByUser[uid] = { tests: 0, bestWpm: 0, sumAcc: 0, accCount: 0, daysSet: {} };
        }
        statsByUser[uid].tests++;
        var wpm = parseFloat(att.NetSpeed || 0) || 0;
        var acc = parseFloat(att.AccuracyPercentage || 0) || 0;
        if (wpm > statsByUser[uid].bestWpm) statsByUser[uid].bestWpm = wpm;
        if (acc > 0) {
          statsByUser[uid].sumAcc += acc;
          statsByUser[uid].accCount++;
        }
        var dKey = String(att.Date || att.Timestamp || '').slice(0, 10);
        if (dKey) statsByUser[uid].daysSet[dKey] = true;
      }

      var runStartMs = Date.now();
      for (var u = 0; u < users.length; u++) {
        if ((Date.now() - runStartMs) > 230000) {
          stoppedEarlyReason = 'Paused safely before Apps Script time limit';
          break;
        }
        try {
          if (MailApp.getRemainingDailyQuota() <= 5) {
            stoppedEarlyReason = 'Paused safely to preserve remaining daily email quota';
            break;
          }
        } catch (_qErr) {}
        var usr = users[u];
        var status = String(usr.Status || 'active').toLowerCase();
        var email = String(usr.Email || '').trim().toLowerCase();
        if (status === 'blocked' || !email || email.indexOf('@') === -1) continue;

        var uidKey = String(usr.UserID || '').trim();
        var st = statsByUser[uidKey] || { tests: 0, bestWpm: 0, sumAcc: 0, accCount: 0, daysSet: {} };
        var presentDays = Object.keys(st.daysSet).length;
        var avgAcc = st.accCount > 0 ? (st.sumAcc / st.accCount).toFixed(1) : '0.0';
        var batchName = String(usr.Batch || 'RP-Trail');
        var studentName = String(usr.Name || 'Student');

        var safeBatchName = escapeTelegramHtml(batchName);
        var safeStudentName = escapeTelegramHtml(studentName);
        var subj = '📈 Weekly Progress Summary — ' + studentName + ' (' + batchName + ') | RP Skill';
        var htmlMsg = '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">' +
          '<div style="background:linear-gradient(135deg,#059669,#0284c7);color:#fff;padding:16px 20px;">' +
          '<h2 style="margin:0;font-size:17px;">RP Skill | Ranjan Pathshala — Weekly Progress Report</h2>' +
          '<p style="margin:4px 0 0 0;font-size:12px;opacity:0.9;">Week Ending: ' + todayStr + ' • Batch: ' + safeBatchName + '</p>' +
          '</div>' +
          '<div style="padding:18px 20px;background:#fff;color:#0f172a;font-size:13.5px;line-height:1.7;">' +
          '<p>Dear Parent / Guardian &amp; <strong>' + safeStudentName + '</strong>,</p>' +
          '<p>Here is the automated 7-day skill &amp; CBT performance summary:</p>' +
          '<table style="width:100%;border-collapse:collapse;margin:10px 0 12px;font-size:13px;">' +
          '<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Weekly Attendance</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:700;color:#0f766e;">' + presentDays + ' / 7 Days</td></tr>' +
          '<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Tests Completed This Week</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:700;color:#1d4ed8;">' + st.tests + '</td></tr>' +
          '<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Peak Net Speed</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:700;color:#2563eb;">' + Math.round(st.bestWpm) + ' WPM</td></tr>' +
          '<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Average Accuracy</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:700;color:#059669;">' + avgAcc + '%</td></tr>' +
          '</table>' +
          '<p style="font-size:12px;color:#64748b;margin-top:14px;">— Automated Weekly Reporting Cell, RP Skill | Ranjan Pathshala</p>' +
          '</div></div>';

        if (sendPortalEmailNotification(email, subj, 'RP Skill Weekly Progress Report for ' + studentName, htmlMsg)) {
          sentCount++;
        }
      }
    }

    var digestDeliveryChan = (doEmailDispatch && doTelegramDispatch) ? 'both' : (doTelegramDispatch ? 'telegram' : 'email');
    if (doEmailDispatch || doTelegramDispatch) {
      sendAutomatedBatchProgressDigestEmail('weekly', 'ALL', {
        deliveryChannel: digestDeliveryChan,
        forceEmail: doEmailDispatch,
        forceTelegram: doTelegramDispatch,
        actorId: (payload && payload.actorId) || 'ADMIN',
        actorName: (payload && payload.actorName) || 'Weekly Progress Dispatch'
      });
    }

    var chanSummaryLabel = digestDeliveryChan === 'both'
      ? ('Student/Parent Emails: ' + sentCount + ' • Telegram PDF: Sent')
      : (digestDeliveryChan === 'telegram'
          ? 'Telegram PDF Only: Sent'
          : ('Email Only — Student/Parent Emails: ' + sentCount));

    return {
      success: true,
      deliveryChannel: digestDeliveryChan,
      sentCount: sentCount,
      stoppedEarlyReason: stoppedEarlyReason || undefined,
      message: 'Weekly Report Dispatched (' + chanSummaryLabel + ')' + (stoppedEarlyReason ? (' (' + stoppedEarlyReason + ')') : '')
    };
  } catch (err) {
    return {
      success: false,
      message: 'Failed to send weekly reports: ' + err.toString()
    };
  }
}

// =========================================================================
// V.2: ENTERPRISE UPGRADE HANDLERS (ARCHIVAL, FEE LEDGER, AUDIT DIFFS, CSV ONBOARDING, TELEGRAM WEBHOOK, FRANCHISE BRANCHES)
// =========================================================================

// 1. Automated Monthly Sheet Archival & Sharding for TEST_HISTORY (>90 days) — Batch Atomic Write
function handleArchiveOldTestHistoryRows(payload) {
  var rawDays = payload && (
    payload.daysThreshold !== undefined ? payload.daysThreshold :
    (payload.retentionDays !== undefined ? payload.retentionDays : payload.olderThanDays)
  );
  var daysThreshold = rawDays ? Math.max(15, parseInt(rawDays, 10) || 90) : 90;
  var cutoffMs = Date.now() - (daysThreshold * 86400000);
  var mainSheet = getOrCreateSheet('TEST_HISTORY');
  var archiveSheet = getOrCreateSheet('TEST_HISTORY_ARCHIVE');
  if (!mainSheet || !archiveSheet) {
    return { success: false, message: 'Unable to access TEST_HISTORY or TEST_HISTORY_ARCHIVE sheet.' };
  }

  var data = mainSheet.getDataRange().getValues();
  if (data.length <= 1) {
    return { success: true, archivedCount: 0, remainingCount: 0, message: 'No rows in TEST_HISTORY to archive.' };
  }

  var headers = data[0];
  var archiveHeaders = ensureSheetHeadersCached(archiveSheet, 'TEST_HISTORY_ARCHIVE');
  if (!archiveHeaders || !archiveHeaders.length) archiveHeaders = SHEET_SCHEMAS['TEST_HISTORY_ARCHIVE'];
  var hdrLower = headers.map(function(h) { return String(h || '').trim().toLowerCase(); });
  var idxTimestamp = hdrLower.indexOf('timestamp');
  var idxDate = hdrLower.indexOf('date');
  var idxTypingDate = hdrLower.indexOf('typingdate');
  var keptRows = [headers];
  var archivedRows = [];
  var nowIso = new Date().toISOString();

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var tsVal = (idxTimestamp !== -1 ? row[idxTimestamp] : '') || (idxDate !== -1 ? row[idxDate] : '') || (idxTypingDate !== -1 ? row[idxTypingDate] : '') || '';
    var parsedTs = new Date(tsVal).getTime();
    if (!isNaN(parsedTs) && parsedTs > 0 && parsedTs < cutoffMs) {
      var rowByLower = {};
      for (var hc = 0; hc < hdrLower.length; hc++) {
        if (hdrLower[hc]) rowByLower[hdrLower[hc]] = row[hc];
      }
      var archRow = [];
      for (var ac = 0; ac < archiveHeaders.length; ac++) {
        var ahKey = String(archiveHeaders[ac] || '').trim().toLowerCase();
        if (ahKey === 'archivedat') {
          archRow.push(nowIso);
        } else {
          archRow.push(rowByLower[ahKey] !== undefined ? rowByLower[ahKey] : '-');
        }
      }
      archivedRows.push(archRow);
    } else {
      keptRows.push(row);
    }
  }

  var archivedCount = archivedRows.length;
  if (archivedCount > 0) {
    var archStartRow = Math.max(2, archiveSheet.getLastRow() + 1);
    archiveSheet.getRange(archStartRow, 1, archivedCount, archiveHeaders.length).setValues(archivedRows);
    writeTabularMatrixSafely_(mainSheet, 'TEST_HISTORY', keptRows);
    invalidateSheetCache('TEST_HISTORY_ARCHIVE');
  }

  try { upsertSettingsScalarMap({ 'HISTORY_ARCHIVAL_LAST_RUN': nowIso }); } catch (_haStampErr) {}

  handleLogActivity({
    userId: (payload && payload.actorId) || 'SUPERADMIN',
    userName: (payload && payload.actorName) || 'Admin/Superadmin',
    activityType: 'SHEET_ARCHIVAL_SHARDING',
    details: 'Archived ' + archivedCount + ' TEST_HISTORY row(s) older than ' + daysThreshold + ' days into TEST_HISTORY_ARCHIVE.'
  });

  return {
    success: true,
    archivedCount: archivedCount,
    remainingCount: keptRows.length - 1,
    daysThreshold: daysThreshold,
    lastRunAt: nowIso,
    message: 'Archived ' + archivedCount + ' historical test record(s) older than ' + daysThreshold + ' days into TEST_HISTORY_ARCHIVE (' + (keptRows.length - 1) + ' active rows retained).'
  };
}

// 1B. Automated Monthly Sheet Archival for ACTIVITY_LOGS (>90 days)
function runMonthlyActivityLogsArchivalTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    return handleArchiveOldActivityLogs({
      retentionDays: 90,
      actorId: 'SYSTEM_TRIGGER',
      actorName: 'Monthly Archival Trigger'
    });
  });
}

function handleArchiveOldActivityLogs(payload) {
  payload = payload || {};
  var rawDays = payload.retentionDays !== undefined ? payload.retentionDays :
    (payload.daysThreshold !== undefined ? payload.daysThreshold : payload.keepRecentDays);
  var retentionDays = rawDays ? Math.max(7, parseInt(rawDays, 10) || 90) : 90;
  var cutoffMs = Date.now() - (retentionDays * 86400000);
  var mainSheet = getOrCreateSheet('ACTIVITY_LOGS');
  var archiveSheet = getOrCreateSheet('ACTIVITY_LOGS_ARCHIVE');
  if (!mainSheet || !archiveSheet) {
    return { success: false, message: 'Unable to access ACTIVITY_LOGS or ACTIVITY_LOGS_ARCHIVE sheet.' };
  }

  var data = mainSheet.getDataRange().getValues();
  var nowIso = new Date().toISOString();
  if (data.length <= 1) {
    upsertSettingsScalarMap({
      'ACTIVITY_ARCHIVAL_LAST_RUN': nowIso,
      'ACTIVITY_ARCHIVAL_LAST_COUNT': 0,
      'ACTIVITY_ARCHIVAL_RETENTION_DAYS': retentionDays,
      'ACTIVITY_ARCHIVAL_ACTIVE_COUNT': 0
    });
    removeSettingsKey('ACTIVITY_ARCHIVAL_META_JSON');
    return {
      success: true,
      archivedCount: 0,
      remainingCount: 0,
      activeLogCount: 0,
      lastRunAt: nowIso,
      retentionDays: retentionDays,
      message: 'No rows in ACTIVITY_LOGS to archive.'
    };
  }

  var headers = data[0];
  var keptRows = [headers];
  var rowsToArchive = [];
  var expectedCols = SHEET_SCHEMAS['ACTIVITY_LOGS'].length;

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var tsVal = row[5] || '';
    var parsedTs = new Date(tsVal).getTime();
    if (!isNaN(parsedTs) && parsedTs > 0 && parsedTs < cutoffMs) {
      var archRow = row.slice(0, expectedCols);
      while (archRow.length < expectedCols) archRow.push('-');
      archRow.push(nowIso);
      rowsToArchive.push(archRow);
    } else {
      keptRows.push(row);
    }
  }

  var archivedCount = rowsToArchive.length;
  if (archivedCount > 0) {
    var archStartRow = Math.max(2, archiveSheet.getLastRow() + 1);
    archiveSheet.getRange(archStartRow, 1, archivedCount, expectedCols + 1).setValues(rowsToArchive);
    writeTabularMatrixSafely_(mainSheet, 'ACTIVITY_LOGS', keptRows);
    DbConnectionManager.markDirty('ACTIVITY_LOGS_ARCHIVE');
    invalidateSheetCache('ACTIVITY_LOGS_ARCHIVE');
  }

  var activeRemaining = Math.max(0, keptRows.length - 1);
  upsertSettingsScalarMap({
    'ACTIVITY_ARCHIVAL_LAST_RUN': nowIso,
    'ACTIVITY_ARCHIVAL_LAST_COUNT': archivedCount,
    'ACTIVITY_ARCHIVAL_RETENTION_DAYS': retentionDays,
    'ACTIVITY_ARCHIVAL_ACTIVE_COUNT': activeRemaining
  });
  removeSettingsKey('ACTIVITY_ARCHIVAL_META_JSON');

  handleLogActivity({
    userId: payload.actorId || 'SUPERADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'ACTIVITY_LOGS_ARCHIVAL',
    details: 'Archived ' + archivedCount + ' ACTIVITY_LOGS row(s) older than ' + retentionDays + ' days into ACTIVITY_LOGS_ARCHIVE (' + activeRemaining + ' active rows retained).'
  });

  return {
    success: true,
    archivedCount: archivedCount,
    remainingCount: activeRemaining,
    activeLogCount: activeRemaining,
    lastRunAt: nowIso,
    retentionDays: retentionDays,
    message: 'Archived ' + archivedCount + ' activity log(s) older than ' + retentionDays + ' days into ACTIVITY_LOGS_ARCHIVE (' + activeRemaining + ' active rows retained).'
  };
}

function handleGetActivityArchivalStatus(payload) {
  var triggerInstalled = false;
  try {
    var triggers = ScriptApp.getProjectTriggers();
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === 'runMonthlyActivityLogsArchivalTrigger') {
        triggerInstalled = true;
        break;
      }
    }
  } catch (e) {}

  var activeLogs = getSheetData('ACTIVITY_LOGS');
  var settings = getSheetData('SETTINGS');
  var meta = { lastRunAt: '', lastArchivedCount: 0, retentionDays: 90 };
  var hasScalarArch = false;
  for (var s = 0; s < settings.length; s++) {
    var sk = String(settings[s].Key || '').toUpperCase().trim();
    var sv = settings[s].Value;
    if (sk === 'ACTIVITY_ARCHIVAL_LAST_RUN' && sv && sv !== '-') { meta.lastRunAt = String(sv); hasScalarArch = true; }
    else if (sk === 'ACTIVITY_ARCHIVAL_LAST_COUNT' && sv !== '' && sv !== '-') { meta.lastArchivedCount = Number(sv) || 0; hasScalarArch = true; }
    else if (sk === 'ACTIVITY_ARCHIVAL_RETENTION_DAYS' && sv !== '' && sv !== '-') { meta.retentionDays = Number(sv) || 90; hasScalarArch = true; }
    else if (!hasScalarArch && sk === 'ACTIVITY_ARCHIVAL_META_JSON') {
      var parsed = parseReadableSheetData(sv, null);
      if (parsed && typeof parsed === 'object') meta = parsed;
    }
  }

  return {
    success: true,
    triggerInstalled: triggerInstalled,
    activeLogCount: activeLogs.length,
    lastArchivedCount: Number(meta.lastArchivedCount || 0) || 0,
    lastRunAt: String(meta.lastRunAt || ''),
    retentionDays: Number(meta.retentionDays || 90) || 90
  };
}

function handleSetupMonthlyActivityArchivalTrigger(payload) {
  payload = payload || {};
  var enableTrigger = payload.enabled !== false;
  try {
    var existing = ScriptApp.getProjectTriggers();
    for (var i = 0; i < existing.length; i++) {
      if (existing[i].getHandlerFunction() === 'runMonthlyActivityLogsArchivalTrigger') {
        ScriptApp.deleteTrigger(existing[i]);
      }
    }
    if (enableTrigger) {
      ScriptApp.newTrigger('runMonthlyActivityLogsArchivalTrigger')
        .timeBased()
        .onMonthDay(1)
        .atHour(3)
        .create();
    }
    handleLogActivity({
      userId: payload.actorId || 'SUPERADMIN',
      userName: payload.actorName || 'Admin/Superadmin',
      activityType: 'ACTIVITY_ARCHIVAL_TRIGGER',
      details: enableTrigger
        ? 'Installed monthly ACTIVITY_LOGS archival trigger (1st of every month at 3:00 AM, >90 days retention).'
        : 'Disabled monthly ACTIVITY_LOGS archival trigger.'
    });
    return {
      success: true,
      triggerInstalled: enableTrigger,
      message: enableTrigger
        ? 'Monthly Activity Logs Archival trigger scheduled (1st of every month at 3:00 AM)!'
        : 'Monthly Activity Logs Archival trigger disabled.'
    };
  } catch (err) {
    return {
      success: false,
      message: 'Could not configure monthly archival trigger: ' + err.toString()
    };
  }
}

// =========================================================================
// V.5: UNIFIED AUTO-SCHEDULED SYSTEM AUTOMATIONS (Backup, History/Log Archival & Live Reminders)
// =========================================================================
function runScheduledCloudSpreadsheetBackupTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    var res = handleCreateSpreadsheetBackup({
      actorId: 'SYSTEM_TRIGGER',
      actorName: 'Auto Cloud Backup Trigger'
    });
    if (res && res.success) {
      upsertSettingsScalarMap({
        'AUTO_BACKUP_LAST_RUN': new Date().toISOString(),
        'AUTO_BACKUP_LAST_NAME': String(res.backupName || '')
      });
    }
    return res;
  });
}

function runScheduledTestHistoryArchivalTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    var res = handleArchiveOldTestHistoryRows({
      daysThreshold: 90,
      actorId: 'SYSTEM_TRIGGER',
      actorName: 'Monthly History Archival Trigger'
    });
    upsertSettingsScalarMap({
      'HISTORY_ARCHIVAL_LAST_RUN': new Date().toISOString(),
      'HISTORY_ARCHIVAL_LAST_COUNT': Number((res && res.archivedCount) || 0)
    });
    return res;
  });
}

function runScheduledLiveTestAutoReminderTrigger() {
  return runWithScriptLockAndDb_(25000, function() {
    var res = handleDispatchLiveTestAutoReminder({
      liveTestId: '',
      minutesBefore: 15,
      autoTrigger: true
    });
    try {
      handlePublishLiveTestRankList({ _verifiedUserRole: 'superadmin', force: false });
    } catch (_pubErr) {}
    upsertSettingsScalarMap({
      'LIVE_REMINDER_TRIGGER_LAST_RUN': new Date().toISOString()
    });
    return res;
  });
}

function handleGetSystemAutomationStatus(payload) {
  var status = {
    cloudBackup: { enabled: false, frequency: 'off', lastRunAt: '', manualDateTime: '', savedInSheets: false, triggerActive: false },
    testHistoryArchival: { enabled: false, frequency: 'off', lastRunAt: '', manualDateTime: '', savedInSheets: false, triggerActive: false },
    activityLogArchival: { enabled: false, frequency: 'off', lastRunAt: '', manualDateTime: '', savedInSheets: false, triggerActive: false },
    liveTestReminders: { enabled: false, frequency: 'off', lastRunAt: '', manualDateTime: '', savedInSheets: false, triggerActive: false }
  };

  var settings = getSheetData('SETTINGS') || [];
  var sMap = {};
  var sRawMap = {};
  for (var s = 0; s < settings.length; s++) {
    var sk = String(settings[s].Key || '').toUpperCase().trim();
    if (sk) {
      sRawMap[sk] = settings[s].Value;
      sMap[sk] = String(settings[s].Value || '').trim();
    }
  }

  var tzAuto = DbConnectionManager.getTimeZone();
  var hydrateTaskFromSheets = function(taskObj, freqKey, lastRunKey, manualDtKey) {
    var savedFreq = String(sMap[freqKey] || '').toLowerCase().trim();
    taskObj.lastRunAt = sMap[lastRunKey] || '';
    taskObj.manualDateTime = extractDateTimeLocalFromSheetValue_(sRawMap[manualDtKey], tzAuto) || '';
    if (savedFreq && savedFreq !== 'off' && savedFreq !== '-') {
      taskObj.frequency = savedFreq;
      taskObj.enabled = true;
      taskObj.savedInSheets = true;
    }
  };

  hydrateTaskFromSheets(status.cloudBackup, 'AUTO_BACKUP_FREQ', 'AUTO_BACKUP_LAST_RUN', 'AUTO_BACKUP_MANUAL_DT');
  hydrateTaskFromSheets(status.testHistoryArchival, 'HISTORY_ARCHIVAL_FREQ', 'HISTORY_ARCHIVAL_LAST_RUN', 'HISTORY_ARCHIVAL_MANUAL_DT');
  hydrateTaskFromSheets(status.activityLogArchival, 'ACTIVITY_ARCHIVAL_FREQ', 'ACTIVITY_ARCHIVAL_LAST_RUN', 'ACTIVITY_ARCHIVAL_MANUAL_DT');
  hydrateTaskFromSheets(status.liveTestReminders, 'LIVE_REMINDER_FREQ', 'LIVE_REMINDER_TRIGGER_LAST_RUN', 'LIVE_REMINDER_MANUAL_DT');

  var triggerWarning = '';
  try {
    var triggers = ScriptApp.getProjectTriggers();
    for (var i = 0; i < triggers.length; i++) {
      var fn = triggers[i].getHandlerFunction();
      if (fn === 'runScheduledCloudSpreadsheetBackupTrigger') {
        status.cloudBackup.enabled = true;
        status.cloudBackup.triggerActive = true;
        if (!status.cloudBackup.frequency || status.cloudBackup.frequency === 'off') {
          status.cloudBackup.frequency = 'weekly';
        }
      } else if (fn === 'runScheduledTestHistoryArchivalTrigger') {
        status.testHistoryArchival.enabled = true;
        status.testHistoryArchival.triggerActive = true;
        if (!status.testHistoryArchival.frequency || status.testHistoryArchival.frequency === 'off') {
          status.testHistoryArchival.frequency = 'monthly';
        }
      } else if (fn === 'runMonthlyActivityLogsArchivalTrigger') {
        status.activityLogArchival.enabled = true;
        status.activityLogArchival.triggerActive = true;
        if (!status.activityLogArchival.frequency || status.activityLogArchival.frequency === 'off') {
          status.activityLogArchival.frequency = 'monthly';
        }
      } else if (fn === 'runScheduledLiveTestAutoReminderTrigger') {
        status.liveTestReminders.enabled = true;
        status.liveTestReminders.triggerActive = true;
        if (!status.liveTestReminders.frequency || status.liveTestReminders.frequency === 'off') {
          status.liveTestReminders.frequency = 'every_15m';
        }
      }
    }
  } catch (err) {
    triggerWarning = 'Saved schedules loaded from Google Sheets. To sync Apps Script background triggers, run authorizeSystemAutomationTriggers() once inside the Apps Script Editor (' + err.toString() + ').';
  }

  return {
    success: true,
    automations: status,
    triggerWarning: triggerWarning
  };
}

function handleConfigureSystemAutomationTriggers(payload) {
  payload = payload || {};
  var task = String(payload.task || '').trim();
  var enabled = payload.enabled !== false;
  var frequency = String(payload.frequency || '').toLowerCase().trim();
  var manualDateTimeRaw = String(payload.manualDateTime || '').trim();
  var manualDateTimeIso = String(payload.manualDateTimeIso || manualDateTimeRaw).trim();

  var handlerMap = {
    cloudBackup: 'runScheduledCloudSpreadsheetBackupTrigger',
    testHistoryArchival: 'runScheduledTestHistoryArchivalTrigger',
    activityLogArchival: 'runMonthlyActivityLogsArchivalTrigger',
    liveTestReminders: 'runScheduledLiveTestAutoReminderTrigger'
  };
  var freqKeyMap = {
    cloudBackup: 'AUTO_BACKUP_FREQ',
    testHistoryArchival: 'HISTORY_ARCHIVAL_FREQ',
    activityLogArchival: 'ACTIVITY_ARCHIVAL_FREQ',
    liveTestReminders: 'LIVE_REMINDER_FREQ'
  };
  var manualKeyMap = {
    cloudBackup: 'AUTO_BACKUP_MANUAL_DT',
    testHistoryArchival: 'HISTORY_ARCHIVAL_MANUAL_DT',
    activityLogArchival: 'ACTIVITY_ARCHIVAL_MANUAL_DT',
    liveTestReminders: 'LIVE_REMINDER_MANUAL_DT'
  };
  var handlerFn = handlerMap[task];
  if (!handlerFn) {
    return { success: false, message: 'Unknown automation task: ' + task };
  }

  var label = '';
  var settingsUpdate = {};
  var normalizedFreq = 'off';
  var targetDt = null;

  if (enabled && frequency !== 'off') {
    if (frequency === 'manual_datetime') {
      targetDt = new Date(manualDateTimeIso || manualDateTimeRaw);
      if (isNaN(targetDt.getTime()) || targetDt.getTime() <= Date.now() + 30000) {
        return { success: false, message: 'Please provide a valid future Date & Time for manual scheduling.' };
      }
      normalizedFreq = 'manual_datetime';
      settingsUpdate[freqKeyMap[task]] = 'manual_datetime';
      settingsUpdate[manualKeyMap[task]] = manualDateTimeRaw || targetDt.toISOString();
      label = 'Scheduled ' + task + ' for manual run on ' + (manualDateTimeRaw ? manualDateTimeRaw.replace('T', ' ') : targetDt.toISOString()) + '.';
    } else if (task === 'cloudBackup') {
      normalizedFreq = (frequency === 'monthly') ? 'monthly' : 'weekly';
      settingsUpdate['AUTO_BACKUP_FREQ'] = normalizedFreq;
      settingsUpdate['AUTO_BACKUP_MANUAL_DT'] = '';
      label = normalizedFreq === 'monthly'
        ? 'Monthly Cloud Backup enabled (1st of every month at 2:00 AM).'
        : 'Weekly Cloud Backup enabled (Every Sunday at 2:00 AM).';
    } else if (task === 'testHistoryArchival') {
      normalizedFreq = 'monthly';
      settingsUpdate['HISTORY_ARCHIVAL_FREQ'] = 'monthly';
      settingsUpdate['HISTORY_ARCHIVAL_MANUAL_DT'] = '';
      label = 'Monthly Test History Archival (>90d) enabled (1st of every month at 3:00 AM).';
    } else if (task === 'activityLogArchival') {
      normalizedFreq = 'monthly';
      settingsUpdate['ACTIVITY_ARCHIVAL_FREQ'] = 'monthly';
      settingsUpdate['ACTIVITY_ARCHIVAL_MANUAL_DT'] = '';
      label = 'Monthly Activity Log Archival (>90d) enabled (1st of every month at 4:00 AM).';
    } else if (task === 'liveTestReminders') {
      normalizedFreq = (frequency === 'every_30m') ? 'every_30m' : 'every_15m';
      var minsStep = (normalizedFreq === 'every_30m') ? 30 : 15;
      settingsUpdate['LIVE_REMINDER_FREQ'] = normalizedFreq;
      settingsUpdate['LIVE_REMINDER_MANUAL_DT'] = '';
      label = 'Auto Live Test Reminder & Result Publisher enabled (Checks every ' + minsStep + ' minutes).';
    }
  } else {
    normalizedFreq = 'off';
    settingsUpdate[freqKeyMap[task]] = 'off';
    settingsUpdate[manualKeyMap[task]] = '';
    label = 'Auto-schedule disabled for ' + task + '.';
  }

  // Always persist schedule into Google Sheets SETTINGS first so settings are never lost
  upsertSettingsScalarMap(settingsUpdate);

  var triggerWarning = '';
  try {
    var existing = ScriptApp.getProjectTriggers();
    for (var i = 0; i < existing.length; i++) {
      if (existing[i].getHandlerFunction() === handlerFn) {
        ScriptApp.deleteTrigger(existing[i]);
      }
    }
    if (normalizedFreq !== 'off') {
      if (normalizedFreq === 'manual_datetime' && targetDt) {
        ScriptApp.newTrigger(handlerFn).timeBased().at(targetDt).create();
      } else if (task === 'cloudBackup') {
        if (normalizedFreq === 'monthly') {
          ScriptApp.newTrigger(handlerFn).timeBased().onMonthDay(1).atHour(2).create();
        } else {
          ScriptApp.newTrigger(handlerFn).timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(2).create();
        }
      } else if (task === 'testHistoryArchival') {
        ScriptApp.newTrigger(handlerFn).timeBased().onMonthDay(1).atHour(3).create();
      } else if (task === 'activityLogArchival') {
        ScriptApp.newTrigger(handlerFn).timeBased().onMonthDay(1).atHour(4).create();
      } else if (task === 'liveTestReminders') {
        var stepMins = (normalizedFreq === 'every_30m') ? 30 : 15;
        ScriptApp.newTrigger(handlerFn).timeBased().everyMinutes(stepMins).create();
      }
    }
  } catch (err) {
    triggerWarning = 'Schedule saved in Google Sheets, but Apps Script background trigger needs one-time authorization: open Apps Script Editor and run authorizeSystemAutomationTriggers() once.';
  }

  handleLogActivity({
    userId: payload.actorId || 'SUPERADMIN',
    userName: payload.actorName || 'Admin/Superadmin',
    activityType: 'SYSTEM_AUTOMATION_SCHEDULE',
    details: label + (triggerWarning ? ' [Trigger pending authorization]' : '')
  });

  var fresh = handleGetSystemAutomationStatus({});
  return {
    success: true,
    message: triggerWarning ? (label + ' ' + triggerWarning) : label,
    triggerWarning: triggerWarning,
    automations: fresh.automations
  };
}

// Run this once from the Apps Script Editor to authorize & install all saved Automation Triggers from SETTINGS
function authorizeSystemAutomationTriggers() {
  var isDirect = !DbConnectionManager._openedAt;
  if (isDirect) DbConnectionManager.open();
  try {
    var statusRes = handleGetSystemAutomationStatus({});
    var autos = (statusRes && statusRes.automations) || {};
    var tasks = ['cloudBackup', 'testHistoryArchival', 'activityLogArchival', 'liveTestReminders'];
    var synced = [];
    for (var i = 0; i < tasks.length; i++) {
      var tk = tasks[i];
      var cfg = autos[tk] || {};
      var res = handleConfigureSystemAutomationTriggers({
        task: tk,
        enabled: cfg.frequency && cfg.frequency !== 'off',
        frequency: cfg.frequency || 'off',
        manualDateTime: cfg.manualDateTime || '',
        actorId: 'APPS_SCRIPT_EDITOR',
        actorName: 'One-Time Trigger Authorizer'
      });
      synced.push(tk + ':' + (res && res.success ? (cfg.frequency || 'off') : 'err'));
    }
    return { success: true, synced: synced };
  } finally {
    if (isDirect) DbConnectionManager.close();
  }
}

// 2. Batch Fee Installment Ledger & Automated Receipt Generator
function handleSaveFeeInstallmentRecord(payload) {
  var sheet = getOrCreateSheet('FEE_LEDGER');
  var ledgerHeaders = ensureSheetHeadersCached(sheet, 'FEE_LEDGER');
  var receiptNo = String(payload.receiptNo || ('RPS-RCPT-' + Date.now().toString().slice(-6))).trim();
  var userId = sanitizeInput(payload.userId || payload.studentId || '-');
  var studentName = sanitizeInput(payload.studentName || 'Student');
  var batch = sanitizeInput(payload.batch || payload.batchName || 'RP-Trail');
  var branch = sanitizeInput(payload.branch || 'Main Headquarter Branch');
  var installmentNo = sanitizeInput(String(payload.installmentNo || '1st Installment'));
  var amountPaid = Number(payload.amountPaid || 0) || 0;
  var dueAmount = Number(payload.dueAmount !== undefined ? payload.dueAmount : (payload.balanceDue || 0)) || 0;
  var paymentMode = sanitizeInput(payload.paymentMode || 'UPI / Online');
  var validityUntil = sanitizeInput(payload.validityUntil || payload.validUntil || '-');
  var issuedBy = sanitizeInput(payload.issuedBy || 'Admin');
  var nowIso = new Date().toISOString();
  var feeType = sanitizeInput(payload.feeType || 'Batch');
  var planName = sanitizeInput(payload.planName || installmentNo);
  var utrVal = sanitizeInput(String(payload.utr || payload.transactionId || ('ADMIN-' + receiptNo)).trim());
  var totalPlanFee = Number(payload.totalPlanFee !== undefined ? payload.totalPlanFee : (amountPaid + dueAmount)) || (amountPaid + dueAmount);

  var rowMap = {
    'ReceiptNo': receiptNo,
    'UserID': userId,
    'StudentName': studentName,
    'Batch': batch,
    'Branch': branch,
    'AmountPaid': amountPaid,
    'PaymentMode': paymentMode,
    'ValidityUntil': validityUntil,
    'IssuedBy': issuedBy,
    'Timestamp': nowIso,
    'FeeType': feeType,
    'PlanName': planName,
    'ValidityDays': Number(payload.validityDays || 0) || '-',
    'UTR': utrVal,
    'Status': 'Approved',
    'Remarks': sanitizeInput(payload.remarks || 'Admin Recorded Installment'),
    'ReviewedBy': issuedBy,
    'ReviewedAt': nowIso,
    'CouponCode': sanitizeInput(payload.couponCode || '-'),
    'DiscountAmount': Number(payload.discountAmount || 0) || 0,
    'TotalPlanFee': totalPlanFee,
    'InstallmentLabel': installmentNo,
    'RemainingBalance': dueAmount
  };
  var rowArr = [];
  for (var h = 0; h < ledgerHeaders.length; h++) {
    var col = String(ledgerHeaders[h] || '').trim();
    rowArr.push(rowMap[col] !== undefined ? rowMap[col] : '-');
  }
  sheet.appendRow(rowArr);
  invalidateSheetCache('FEE_LEDGER');

  return {
    success: true,
    receiptNo: receiptNo,
    message: 'Fee installment receipt ' + receiptNo + ' recorded in FEE_LEDGER.'
  };
}

function handleGetFeeInstallmentLedger() {
  var rows = getSheetData('FEE_LEDGER');
  return { success: true, ledger: rows };
}

// 3. Role-Based Granular Audit Log Diff Viewer

function handleGetGranularAuditDiffs() {
  var rows = getSheetData('AUDIT_DIFF_LOGS');
  return { success: true, diffs: rows };
}

// 4. Bulk Student CSV Onboarding & Automated Welcome Credentials + Email/Mobile Verification Flow
function handleBulkOnboardStudentsCsv(payload) {
  var students = Array.isArray(payload.students) ? payload.students : [];
  if (students.length === 0) {
    return { success: false, message: 'No student records provided for bulk onboarding.' };
  }
  var requireVerification = (payload.requireVerification !== false);
  var userSheet = getOrCreateSheet('USERS');
  var existingUsers = getSheetData('USERS');
  var existingEmails = {};
  for (var i = 0; i < existingUsers.length; i++) {
    existingEmails[String(existingUsers[i].Email || '').toLowerCase().trim()] = true;
  }

  var createdCount = 0;
  var emailedCount = 0;
  var skippedCount = 0;
  var createdList = [];

  for (var s = 0; s < Math.min(students.length, 200); s++) {
    var item = students[s] || {};
    var name = sanitizeInput(String(item.name || item.Name || '').trim());
    var email = String(item.email || item.Email || '').toLowerCase().trim();
    var rawMob = String(item.mobile || item.Mobile || '').replace(/[^0-9]/g, '');
    var mobile = rawMob.length >= 10 ? rawMob.slice(-10) : '';
    var batch = sanitizeInput(String(item.batch || item.Batch || 'RP-Trail').trim());
    var branch = String(item.branch || item.Branch || 'Main Branch').trim();
    var validUntil = String(item.enrollmentValidUntil || item.validUntil || '').trim();
    var password = String(item.password || item.Password || ('RP@' + Math.floor(1000 + Math.random() * 9000))).trim();

    if (!name || name === '-' || !email || email.indexOf('@') === -1) {
      skippedCount++;
      continue;
    }
    if (existingEmails[email]) {
      skippedCount++;
      continue;
    }

    var userId = (item.userId && String(item.userId).trim().indexOf('@') === -1)
      ? sanitizeInput(String(item.userId).trim())
      : ('USR-' + (existingUsers.length + createdCount + 1) + '-' + Math.floor(1000 + Math.random() * 9000));
    var prefsObj = {
      emailVerified: !requireVerification,
      mobileVerified: !requireVerification,
      requiresContactVerification: requireVerification,
      mfaEnabled: false,
      branch: branch,
      onboardedViaCsv: true,
      mustChangePassword: true
    };
    if (validUntil) prefsObj.enrollmentValidUntil = validUntil;
    appendUserRowClean(userSheet, {
      UserID: userId,
      Name: name,
      Email: email,
      Mobile: mobile || '-',
      Password: hashPasswordWithSalt(password),
      Role: 'user',
      Status: 'active',
      SessionToken: '-',
      CreatedDate: new Date().toISOString(),
      AdminPermissions: '-',
      Batch: normalizeUserBatchesWithFreeTier(batch)
    }, prefsObj);
    existingEmails[email] = true;
    createdCount++;
    createdList.push({ userId: userId, name: name, email: email, mobile: mobile, batch: batch, branch: branch, requireVerification: requireVerification });
    if (payload.skipAutoZeroInvoice !== true) {
      var csvBatches = normalizeUserBatchesWithFreeTier(batch).split(',').map(function(b) { return b.trim(); }).filter(Boolean);
      for (var cb = 0; cb < csvBatches.length; cb++) {
        var cbLow = csvBatches[cb].toLowerCase();
        if (cbLow !== 'rp-trail' && cbLow !== 'free tier' && cbLow !== 'general batch') {
          appendApprovedManualZeroFeeInvoiceServer({
            userId: userId,
            studentName: name,
            batch: csvBatches[cb],
            planName: csvBatches[cb] + ' (CSV Onboarding)',
            feeType: 'Batch',
            validityDate: validUntil || 'Active (Assigned)',
            actorName: String(payload.actorName || 'Superadmin').trim()
          });
        }
      }
    }

    if (payload.sendWelcomeEmail !== false && emailedCount < 45) {
      var verifyNote = requireVerification
        ? '\n\nIMPORTANT — First Login Verification:\nWhen you sign in for the first time, please verify both your Email ID and your 10-digit Mobile Number using the 6-digit OTP verification prompt (you can also enter or update your Mobile Number right inside that verification popup before verifying).'
        : '';
      var sent = sendPortalEmailNotification(
        email,
        'Welcome to RP Skill | Ranjan Pathshala — Account Created & Verification Steps',
        'Hello ' + name + ',\n\nYour student account has been created for Batch: ' + batch + ' (' + branch + ').\n\nLogin ID: ' + email + '\nTemporary Password: ' + password + '\nRegistered Mobile: ' + (mobile || 'To be added & verified on first login') + '\nUser ID: ' + userId + verifyNote + '\n\nSecurity Notice: Please change this temporary password after your first login.\n\nBest Regards,\nRP Skill | Ranjan Pathshala'
      );
      if (sent) emailedCount++;
    }
  }

  invalidateSheetCache('USERS');
  return {
    success: true,
    createdCount: createdCount,
    emailedCount: emailedCount,
    skippedCount: skippedCount,
    requireVerification: requireVerification,
    createdStudents: createdList,
    message: 'Bulk onboarded ' + createdCount + ' student(s) (' + (requireVerification ? 'Email & Mobile OTP verification required on first login' : 'Pre-verified') + '; ' + emailedCount + ' welcome emails dispatched, ' + skippedCount + ' skipped).'
  };
}

// 5. Telegram Bot Webhook Integration (Common Channel + Per-Batch Channels; Bot Token strictly in Script Properties)
function handleSaveTelegramWebhookConfig(payload) {
  payload = payload || {};
  var isClear = Boolean(payload.clearConfig === true);
  var cfg = null;
  if (isClear) {
    saveSecureTelegramBotToken('', true);
    writeTelegramBatchChannelsTabular_([]);
    cfg = {
      hasBotToken: false,
      chatId: '',
      channelLink: '',
      batchChannels: [],
      autoSendEnabled: false,
      telegramAutoTime: '',
      emailAutoSendEnabled: false,
      emailAutoTime: '',
      enabled: false,
      autoPingHomework: true,
      autoPingLiveTests: true,
      updatedAt: new Date().toISOString()
    };
  } else {
    var existingCfg = parseTelegramConfigSettings(getSheetData('SETTINGS'));
    var incomingBotToken = String(payload.botToken || '').replace(/\s+/g, '').trim();
    if (incomingBotToken) {
      saveSecureTelegramBotToken(incomingBotToken, false);
    }
    var hasToken = Boolean(getSecureTelegramBotToken());

    var rawLinkIn = payload.deleteCommonChannel ? '' : (payload.channelLink !== undefined ? payload.channelLink : existingCfg.channelLink);
    var rawChatIn = payload.deleteCommonChannel ? '' : (payload.chatId !== undefined ? payload.chatId : existingCfg.chatId);
    var normLink = normalizeTelegramChannelLink(rawLinkIn, rawChatIn);
    var normChatId = normalizeTelegramChatId(rawChatIn, normLink);
    normLink = normalizeTelegramChannelLink(normLink, normChatId);

    // Handle per-batch Telegram channels (full array OR single upsert / single delete)
    var updatedBatchChannels = Array.isArray(existingCfg.batchChannels) ? existingCfg.batchChannels.slice() : [];
    if (Array.isArray(payload.batchChannels)) {
      updatedBatchChannels = writeTelegramBatchChannelsTabular_(payload.batchChannels);
    } else if (payload.deleteBatchChannelId || payload.deleteBatchName) {
      var delId = String(payload.deleteBatchChannelId || '').trim().toLowerCase();
      var delBatch = String(payload.deleteBatchName || '').trim().toLowerCase();
      updatedBatchChannels = updatedBatchChannels.filter(function(c) {
        if (delId && String(c.id || '').trim().toLowerCase() === delId) return false;
        if (delBatch && String(c.batchName || '').trim().toLowerCase() === delBatch) return false;
        return true;
      });
      updatedBatchChannels = writeTelegramBatchChannelsTabular_(updatedBatchChannels);
    } else if (payload.upsertBatchChannel && typeof payload.upsertBatchChannel === 'object') {
      var up = payload.upsertBatchChannel;
      var upBatch = String(up.batchName || '').trim();
      var upLink = normalizeTelegramChannelLink(up.channelLink || '', up.chatId || '');
      var upChat = normalizeTelegramChatId(up.chatId || '', upLink);
      if (upBatch && (upLink || upChat)) {
        var foundIdx = -1;
        for (var bi = 0; bi < updatedBatchChannels.length; bi++) {
          if ((up.id && String(updatedBatchChannels[bi].id) === String(up.id)) ||
              String(updatedBatchChannels[bi].batchName || '').toLowerCase() === upBatch.toLowerCase()) {
            foundIdx = bi;
            break;
          }
        }
        var rec = {
          id: (foundIdx >= 0 && updatedBatchChannels[foundIdx].id) ? updatedBatchChannels[foundIdx].id : ('TGCH-' + Date.now()),
          batchName: upBatch,
          label: String(up.label || (upBatch + ' Channel')).trim(),
          channelLink: upLink,
          chatId: upChat,
          enabled: up.enabled !== false
        };
        if (foundIdx >= 0) updatedBatchChannels[foundIdx] = rec;
        else updatedBatchChannels.push(rec);
        updatedBatchChannels = writeTelegramBatchChannelsTabular_(updatedBatchChannels);
      }
    }

    var hasAnyTarget = Boolean(normChatId || normLink || updatedBatchChannels.length > 0);
    var tgAutoTimeClean = (payload.telegramAutoTime !== undefined)
      ? (/^\d{2}:\d{2}$/.test(String(payload.telegramAutoTime).trim()) ? String(payload.telegramAutoTime).trim() : '')
      : (existingCfg.telegramAutoTime || '');
    var emailAutoTimeClean = (payload.emailAutoTime !== undefined)
      ? (/^\d{2}:\d{2}$/.test(String(payload.emailAutoTime).trim()) ? String(payload.emailAutoTime).trim() : '')
      : (existingCfg.emailAutoTime || '');
    cfg = {
      hasBotToken: hasToken,
      chatId: normChatId,
      channelLink: normLink,
      batchChannels: updatedBatchChannels,
      autoSendEnabled: payload.autoSendEnabled !== undefined ? Boolean(payload.autoSendEnabled) : existingCfg.autoSendEnabled,
      telegramAutoTime: tgAutoTimeClean,
      emailAutoSendEnabled: payload.emailAutoSendEnabled !== undefined ? Boolean(payload.emailAutoSendEnabled) : (existingCfg.emailAutoSendEnabled !== undefined ? Boolean(existingCfg.emailAutoSendEnabled) : true),
      emailAutoTime: emailAutoTimeClean,
      enabled: payload.enabled !== undefined ? Boolean(payload.enabled) : hasAnyTarget,
      autoPingHomework: payload.autoPingHomework !== undefined ? Boolean(payload.autoPingHomework) : existingCfg.autoPingHomework,
      autoPingLiveTests: payload.autoPingLiveTests !== undefined ? Boolean(payload.autoPingLiveTests) : existingCfg.autoPingLiveTests,
      updatedAt: new Date().toISOString()
    };
  }
  upsertSettingsScalarMap({
    'TELEGRAM_HAS_BOT_TOKEN': cfg.hasBotToken ? 'Yes' : 'No',
    'TELEGRAM_CHAT_ID': cfg.chatId || '-',
    'TELEGRAM_CHANNEL_LINK': cfg.channelLink || '-',
    'TELEGRAM_AUTO_SEND': cfg.autoSendEnabled ? 'Yes' : 'No',
    'TELEGRAM_AUTO_TIME': cfg.telegramAutoTime || '-',
    'EMAIL_AUTO_SEND_ENABLED': cfg.emailAutoSendEnabled ? 'Yes' : 'No',
    'EMAIL_AUTO_TIME': cfg.emailAutoTime || '-',
    'TELEGRAM_ENABLED': cfg.enabled ? 'Yes' : 'No',
    'TELEGRAM_AUTO_PING_HOMEWORK': cfg.autoPingHomework ? 'Yes' : 'No',
    'TELEGRAM_AUTO_PING_LIVETESTS': cfg.autoPingLiveTests ? 'Yes' : 'No',
    'TELEGRAM_UPDATED_AT': cfg.updatedAt
  });
  removeSettingsKey('TELEGRAM_WEBHOOK_CONFIG_JSON');
  return {
    success: true,
    hasBotToken: cfg.hasBotToken,
    telegramConfig: cfg,
    message: isClear
      ? 'Telegram configuration & Bot Token cleared from server.'
      : 'Telegram & Email Auto-Send configuration saved successfully.'
  };
}

function handleSendTelegramBatchWebhookAlert(payload) {
  payload = payload || {};
  var reqChan = String(payload.deliveryChannel || 'telegram').toLowerCase().trim();
  if (reqChan !== 'email' && reqChan !== 'telegram' && reqChan !== 'both') reqChan = 'telegram';
  var sendTelegram = (reqChan === 'telegram' || reqChan === 'both');
  var sendEmail = (reqChan === 'email' || reqChan === 'both');

  var settings = getSheetData('SETTINGS');
  var savedCfg = parseTelegramConfigSettings(settings);
  var secureToken = getSecureTelegramBotToken();
  var botToken = String(payload.botToken || secureToken || '').replace(/\s+/g, '').trim();
  var alertText = String((payload.text || payload.messageText) || '📢 New Live Test / Homework Alert on RP Skill | Ranjan Pathshala!').trim();

  var sentList = [];
  var failList = [];
  var lastCode = 200;
  var lastDesc = '';
  var lastMsgId = undefined;

  if (sendTelegram) {
    if (!botToken) {
      failList.push('Telegram Bot Token is missing in server Script Properties');
      if (!sendEmail) {
        return {
          success: false,
          simulated: true,
          deliveryChannel: reqChan,
          message: 'Telegram Bot Token is missing in server Script Properties. Save your Bot Token first.'
        };
      }
    } else if (!/^\d{5,}:[A-Za-z0-9_-]{15,}$/.test(botToken)) {
      failList.push('Invalid Telegram Bot Token format');
      if (!sendEmail) {
        return {
          success: false,
          deliveryChannel: reqChan,
          message: 'Invalid Telegram Bot Token format. Expected format from @BotFather: 123456789:ABCdef...'
        };
      }
    } else {
      var targetChats = [];
      if (payload.chatId) {
        var singleChat = normalizeTelegramChatId(payload.chatId, payload.channelLink || '');
        if (singleChat) targetChats.push({ chatId: singleChat, label: payload.targetBatch || singleChat });
      } else if (payload.targetBatch) {
        targetChats = resolveTelegramTargetsForBatch_(savedCfg, payload.targetBatch);
      } else {
        var fallbackChat = normalizeTelegramChatId(savedCfg.chatId, savedCfg.channelLink);
        if (fallbackChat) targetChats.push({ chatId: fallbackChat, label: 'Common Channel' });
      }

      if (!targetChats.length) {
        failList.push('Telegram Channel Chat ID is not configured');
        if (!sendEmail) {
          return {
            success: false,
            simulated: true,
            deliveryChannel: reqChan,
            message: 'Telegram Channel Chat ID (@channelusername or -100...) is not configured. For private channels, enter numeric Chat ID starting with -100.'
          };
        }
      } else {
        var tgUrl = 'https://api.telegram.org/bot' + botToken + '/sendMessage';
        var tgRequests = [];
        for (var idx = 0; idx < targetChats.length; idx++) {
          tgRequests.push({
            url: tgUrl,
            method: 'post',
            contentType: 'application/json',
            payload: JSON.stringify({
              chat_id: targetChats[idx].chatId,
              text: alertText,
              parse_mode: 'HTML',
              disable_web_page_preview: true
            }),
            muteHttpExceptions: true
          });
        }
        var tgResponses = [];
        try {
          tgResponses = tgRequests.length > 1
            ? UrlFetchApp.fetchAll(tgRequests)
            : [UrlFetchApp.fetch(tgUrl, tgRequests[0])];
        } catch (batchErr) {
          for (var fi = 0; fi < tgRequests.length; fi++) {
            try { tgResponses.push(UrlFetchApp.fetch(tgUrl, tgRequests[fi])); } catch (_se) { tgResponses.push(null); }
          }
        }
        for (var rIdx = 0; rIdx < targetChats.length; rIdx++) {
          var chatId = targetChats[rIdx].chatId;
          try {
            var res = tgResponses[rIdx];
            if (!res) {
              failList.push(chatId + ' (Network Error)');
              continue;
            }
            var code = res.getResponseCode();
            var bodyText = res.getContentText() || '';
            var parsedTg = {};
            try { parsedTg = JSON.parse(bodyText); } catch (je) {}
            if ((code < 200 || code >= 300 || parsedTg.ok === false) &&
                parsedTg.description && String(parsedTg.description).toLowerCase().indexOf('parse entities') !== -1) {
              res = UrlFetchApp.fetch(tgUrl, {
                method: 'post',
                contentType: 'application/json',
                payload: JSON.stringify({
                  chat_id: chatId,
                  text: alertText.replace(/<[^>]+>/g, ''),
                  disable_web_page_preview: true
                }),
                muteHttpExceptions: true
              });
              code = res.getResponseCode();
              bodyText = res.getContentText() || '';
              try { parsedTg = JSON.parse(bodyText); } catch (je2) {}
            }
            lastCode = code;
            lastDesc = parsedTg.description || '';
            var ok = (code >= 200 && code < 300 && parsedTg.ok !== false);
            if (ok) {
              sentList.push(chatId);
              if (parsedTg.result && parsedTg.result.message_id) lastMsgId = parsedTg.result.message_id;
            } else {
              failList.push(chatId + ' (' + (parsedTg.description || ('HTTP ' + code)) + ')');
            }
          } catch (err) {
            failList.push(chatId + ' (' + err.toString() + ')');
          }
        }
        if (!payload._skipLog && (sentList.length > 0 || failList.length > 0)) {
          try {
            handleLogActivity({
              userId: payload.actorId || 'SYSTEM',
              userName: payload.actorName || 'Telegram Bot',
              activityType: sentList.length > 0 ? 'TELEGRAM_BROADCAST_SENT' : 'TELEGRAM_BROADCAST_FAILED',
              details: 'Sent: ' + (sentList.join(', ') || 'None') + (failList.length ? (' | Failed: ' + failList.join('; ')) : '') + ' | ' + alertText.replace(/<[^>]+>/g, '').slice(0, 90)
            });
          } catch (logErr) {}
        }
      }
    }
  }

  var emailedCount = 0;
  var emailErrors = [];
  if (sendEmail) {
    try {
      var targetBatchClean = String(payload.targetBatch || '').trim();
      var targetBatchLow = targetBatchClean.toLowerCase();
      var isAllTargets = (!targetBatchClean || targetBatchLow === 'all' || targetBatchLow === 'all_batches' || targetBatchLow === '-');
      var plainAlertBody = alertText.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
      var safeHtmlAlertBody = escapeTelegramHtml(plainAlertBody).replace(/\n/g, '<br>');
      var batchLabelEmail = isAllTargets ? 'All Active Batches' : targetBatchClean;
      var emailSubject = String(payload.subject || ('📢 Batch Alert — ' + batchLabelEmail + ' | RP Skill')).trim().slice(0, 160);
      var allUsers = getSheetData('USERS') || [];
      var recipientMap = {};
      var recipientEmails = [];
      for (var ui = 0; ui < allUsers.length; ui++) {
        var u = allUsers[ui] || {};
        if (String(u.Status || 'active').toLowerCase() === 'blocked') continue;
        var em = String(u.Email || '').trim().toLowerCase();
        if (!em || em.indexOf('@') === -1 || recipientMap[em]) continue;
        if (!isAllTargets) {
          var uBatchStr = String(u.Batch || '').toLowerCase();
          var uRoleLow = String(u.Role || '').toLowerCase();
          var inBatch = uBatchStr.split(/[,;|]+/).some(function(b) { return b.trim() === targetBatchLow; });
          if (!inBatch && uRoleLow !== 'superadmin' && uRoleLow !== 'admin') continue;
        }
        recipientMap[em] = true;
        recipientEmails.push(em);
      }

      if (recipientEmails.length > 0) {
        var htmlBulkEmail = '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:620px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">'
          + '<div style="background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#fff;padding:16px 20px;">'
          + '<h2 style="margin:0;font-size:17px;">📢 Official Portal Alert — RP Skill | Ranjan Pathshala</h2>'
          + '<div style="font-size:12px;opacity:0.92;margin-top:4px;">Batch: ' + escapeTelegramHtml(batchLabelEmail) + '</div>'
          + '</div>'
          + '<div style="padding:18px 20px;background:#fff;color:#0f172a;font-size:14px;line-height:1.7;">'
          + '<p style="margin-top:0;">Hello <strong>RP Skill Member</strong>,</p>'
          + '<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:14px 16px;margin:12px 0;">' + safeHtmlAlertBody + '</div>'
          + '<p style="font-size:12px;color:#64748b;margin-bottom:0;">— Official Communication Cell, RP Skill | Ranjan Pathshala</p>'
          + '</div></div>';
        var senderAddr = '';
        try { senderAddr = String(Session.getEffectiveUser().getEmail() || '').trim(); } catch (_seErr) {}
        var chunkSize = 40;
        for (var ci = 0; ci < recipientEmails.length; ci += chunkSize) {
          try {
            if (MailApp.getRemainingDailyQuota() <= 5) {
              emailErrors.push('Paused safely to preserve daily email quota');
              break;
            }
          } catch (_qErr) {}
          var chunk = recipientEmails.slice(ci, ci + chunkSize);
          try {
            if (chunk.length === 1) {
              if (sendPortalEmailNotification(chunk[0], emailSubject, plainAlertBody, htmlBulkEmail)) {
                emailedCount += 1;
              }
            } else {
              var toField = (senderAddr && senderAddr.indexOf('@') > 0) ? senderAddr : chunk[0];
              var bccList = (senderAddr && senderAddr.indexOf('@') > 0) ? chunk : chunk.slice(1);
              MailApp.sendEmail({
                to: toField,
                bcc: bccList.join(','),
                subject: emailSubject,
                body: plainAlertBody + '\n\n— RP Skill | Ranjan Pathshala',
                htmlBody: htmlBulkEmail
              });
              emailedCount += chunk.length;
            }
          } catch (chunkErr) {
            emailErrors.push(chunkErr.toString());
          }
        }
      }
    } catch (emErr) {
      emailErrors.push(emErr.toString());
    }
  }

  var overallOk = (sendTelegram && sentList.length > 0) || (sendEmail && (emailedCount > 0 || emailErrors.length === 0));
  var msgParts = [];
  if (sendTelegram) {
    msgParts.push(sentList.length > 0
      ? ('Telegram Sent To ' + sentList.join(', '))
      : ('Telegram Failed: ' + (failList.join('; ') || lastDesc || 'Check Bot Configuration')));
  }
  if (sendEmail) {
    msgParts.push('Email Sent To ' + emailedCount + ' Recipient(s)' + (emailErrors.length ? (' (' + emailErrors[0] + ')') : ''));
  }

  return {
    success: overallOk,
    deliveryChannel: reqChan,
    statusCode: lastCode,
    description: lastDesc,
    sentChannels: sentList,
    failedChannels: failList,
    emailedCount: emailedCount,
    emailErrors: emailErrors,
    messageId: lastMsgId,
    message: msgParts.join(' • ')
  };
}

// 6. Multi-Branch / Franchise Center Sub-Tenant Support
function handleSaveFranchiseBranches(payload) {
  var branches = Array.isArray(payload.branches) ? payload.branches : [];
  var nowIso = new Date().toISOString();
  var rows = [];
  var cleanOut = [];
  for (var i = 0; i < branches.length; i++) {
    var b = branches[i] || {};
    var bCode = sanitizeInput(String(b.code || b.branchCode || ('BR-' + (i + 1))).trim());
    var bName = sanitizeInput(String(b.name || b.branchName || '').trim());
    if (!bName && !bCode) continue;
    var assignedBatchesArr = Array.isArray(b.assignedBatches)
      ? b.assignedBatches.map(function(x) { return sanitizeInput(String(x || '').trim()); }).filter(Boolean)
      : String(b.assignedBatches || '').split(/[,;|]+/).map(function(x) { return sanitizeInput(x.trim()); }).filter(Boolean);
    var statusStr = sanitizeInput(String(b.status || 'Active').trim()) || 'Active';
    var addrStr = sanitizeInput(String(b.address || '').trim());
    var cityStr = sanitizeInput(String(b.city || b.location || '').trim());
    var mgrStr = sanitizeInput(String(b.manager || b.managerName || '').trim());
    var contactStr = sanitizeInput(String(b.contact || b.mobile || '').trim());
    var activeCount = parseInt(b.activeStudents || 0, 10) || 0;
    var createdAtStr = String(b.createdAt || nowIso);
    rows.push({
      'BranchCode': bCode,
      'BranchName': bName || bCode,
      'City': cityStr || '-',
      'ManagerName': mgrStr || '-',
      'Contact': contactStr || '-',
      'ActiveStudents': activeCount,
      'AssignedBatches': assignedBatchesArr.length ? assignedBatchesArr.join(', ') : '-',
      'Address': addrStr || '-',
      'Status': statusStr,
      'CreatedAt': createdAtStr
    });
    cleanOut.push({
      code: bCode,
      name: bName || bCode,
      city: cityStr,
      manager: mgrStr,
      contact: contactStr,
      activeStudents: activeCount,
      assignedBatches: assignedBatchesArr,
      address: addrStr,
      status: statusStr,
      createdAt: createdAtStr
    });
  }
  replaceSheetTabularRows('FRANCHISE_BRANCHES', rows);
  removeSettingsKey('FRANCHISE_BRANCHES_JSON');
  return { success: true, branches: cleanOut, message: 'Franchise Center Sub-Tenant branches saved.' };
}

function handleGetFranchiseBranches() {
  try {
    var rows = getSheetData('FRANCHISE_BRANCHES');
    if (rows && rows.length > 0) {
      var list = [];
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        if ((!row.BranchCode || row.BranchCode === '-') && (!row.BranchName || row.BranchName === '-')) continue;
        var rawAssigned = String(row.AssignedBatches && row.AssignedBatches !== '-' ? row.AssignedBatches : '').trim();
        list.push({
          code: String(row.BranchCode && row.BranchCode !== '-' ? row.BranchCode : ('BR-' + (r + 1))),
          name: String(row.BranchName && row.BranchName !== '-' ? row.BranchName : ''),
          city: String(row.City && row.City !== '-' ? row.City : ''),
          manager: String(row.ManagerName && row.ManagerName !== '-' ? row.ManagerName : ''),
          contact: String(row.Contact && row.Contact !== '-' ? row.Contact : ''),
          activeStudents: parseInt(row.ActiveStudents || 0, 10) || 0,
          assignedBatches: rawAssigned ? rawAssigned.split(/[,;|]+/).map(function(x) { return x.trim(); }).filter(Boolean) : [],
          address: String(row.Address && row.Address !== '-' ? row.Address : ''),
          status: String(row.Status && row.Status !== '-' ? row.Status : 'Active'),
          createdAt: String(row.CreatedAt && row.CreatedAt !== '-' ? row.CreatedAt : '')
        });
      }
      return { success: true, branches: list };
    }
  } catch (fbErr) {}
  var settings = getSheetData('SETTINGS');
  for (var i = 0; i < settings.length; i++) {
    if (String(settings[i].Key || '').toUpperCase().trim() === 'FRANCHISE_BRANCHES_JSON' && settings[i].Value && settings[i].Value !== '-') {
      return { success: true, branches: parseReadableSheetData(settings[i].Value, []) };
    }
  }
  return { success: true, branches: [] };
}

// =========================================================================
// 7. SHORTHAND NOTEBOOK PAD PHOTO SUBMISSIONS (Student -> Monitor / Admin / Superadmin)
// =========================================================================
function getMonitoredBatchesForUserId(userId) {
  var uid = String(userId || '').trim();
  if (!uid) return [];
  var settings = getSheetData('SETTINGS');
  var monitorsMap = parseBatchMonitorsSettings(settings);
  var batches = [];
  for (var batchName in monitorsMap) {
    if (!monitorsMap.hasOwnProperty(batchName)) continue;
    if (isUserInBatchMonitorsList(monitorsMap[batchName], uid)) {
      batches.push(String(batchName).trim());
    }
  }
  return batches;
}

function getOrCreateDriveMediaSubfolder(subFolderName) {
  if (typeof DriveApp === 'undefined') return null;
  var rootName = 'RP_Skill_Media_Vault';
  var rootIter = DriveApp.getFoldersByName(rootName);
  var rootFolder = rootIter.hasNext() ? rootIter.next() : DriveApp.createFolder(rootName);
  if (!subFolderName) return rootFolder;
  var subIter = rootFolder.getFoldersByName(subFolderName);
  return subIter.hasNext() ? subIter.next() : rootFolder.createFolder(subFolderName);
}

function saveShorthandPadImageToDriveOrSheet(dataUrl, padId, userId, returnMeta) {
  var raw = String(dataUrl || '').trim();
  if (!raw) return returnMeta ? { url: '', driveFileId: '', driveError: 'Empty image payload' } : '';
  if (raw.indexOf('http://') === 0 || raw.indexOf('https://') === 0) {
    return returnMeta ? { url: raw, driveFileId: '', driveError: '' } : raw;
  }

  // Store high-clarity notebook photos in dedicated Drive vault folder (RP_Skill_Media_Vault/Shorthand_Pads)
  var driveError = '';
  try {
    var commaIdx = raw.indexOf(',');
    var mimeType = 'image/jpeg';
    var base64Body = raw;
    if (raw.indexOf('data:') === 0 && commaIdx !== -1) {
      var headerPart = raw.substring(5, commaIdx);
      var semiIdx = headerPart.indexOf(';');
      if (semiIdx !== -1) {
        mimeType = headerPart.substring(0, semiIdx).trim() || 'image/jpeg';
      }
      base64Body = raw.substring(commaIdx + 1);
    }
    base64Body = String(base64Body || '').replace(/\s+/g, '');
    if (base64Body && typeof DriveApp !== 'undefined') {
      var ext = mimeType.indexOf('png') !== -1 ? 'png' : (mimeType.indexOf('webp') !== -1 ? 'webp' : 'jpg');
      var bytes = Utilities.base64Decode(base64Body);
      var safeUid = String(userId || 'USER').replace(/[^a-zA-Z0-9_-]/g, '');
      var blob = Utilities.newBlob(bytes, mimeType, padId + '_' + safeUid + '.' + ext);
      var file = null;
      try {
        var folder = getOrCreateDriveMediaSubfolder('Shorthand_Pads');
        file = folder.createFile(blob);
      } catch (subErr) {
        file = DriveApp.createFile(blob);
      }
      if (file) {
        try {
          file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        } catch (shareErr) {}
        var fid = file.getId();
        var driveViewUrl = 'https://drive.google.com/file/d/' + fid + '/view';
        return returnMeta ? { url: driveViewUrl, driveFileId: fid, driveError: '' } : driveViewUrl;
      }
    }
  } catch (driveErr) {
    driveError = String(driveErr && driveErr.message ? driveErr.message : driveErr);
  }

  // Fallback to compressed inline image only if DriveApp authorization is unavailable and size fits Sheet cell limit
  if (raw.length > 48000) {
    return returnMeta ? { url: '', driveFileId: '', driveError: driveError || 'Drive upload unavailable and image exceeds Sheet 48KB cell limit.' } : '';
  }
  return returnMeta ? { url: raw, driveFileId: '', driveError: driveError } : raw;
}

function handleUploadShorthandPad(payload) {
  var userId = String(payload._verifiedUserId || payload.userId || '').trim();
  if (!userId) {
    return { success: false, message: 'Authentication required to upload shorthand notebook photo.' };
  }
  var imageData = String(payload.imageDataUrl || payload.imageUrl || '').trim();
  if (!imageData) {
    return { success: false, message: 'Please capture or select a shorthand notebook photo before uploading.' };
  }

  var usersList = getSheetData('USERS');
  var userName = sanitizeInput(String(payload.userName || 'Student').trim());
  var userBatch = sanitizeInput(String(payload.batch || 'RP-Trail').trim());
  for (var i = 0; i < usersList.length; i++) {
    if (String(usersList[i].UserID || '').trim() === userId) {
      if (usersList[i].Name) userName = String(usersList[i].Name).trim();
      if (usersList[i].Batch && String(usersList[i].Batch).trim() !== '-') {
        userBatch = String(usersList[i].Batch).trim();
      }
      break;
    }
  }

  var padId = 'PAD-' + Date.now() + '-' + Math.floor(Math.random() * 900 + 100);
  var saveRes = saveShorthandPadImageToDriveOrSheet(imageData, padId, userId, true);
  var storedImage = saveRes && saveRes.url ? saveRes.url : '';
  var driveFileId = saveRes && saveRes.driveFileId ? saveRes.driveFileId : '';
  var driveError = saveRes && saveRes.driveError ? saveRes.driveError : '';
  if (!storedImage) {
    return {
      success: false,
      driveError: driveError,
      message: 'Could not save shorthand photo to cloud storage (' + (driveError || 'Cloud storage authorization needed') + ').'
    };
  }

  var materialId = sanitizeInput(String(payload.materialId || '-').trim());
  var materialTitle = sanitizeInput(String(payload.materialTitle || 'Dictation Practice').trim());
  var diagnosisTag = sanitizeInput(String(payload.diagnosisTag || 'Pending Mentor Review').trim());
  var notes = sanitizeInput(String(payload.notes || '').trim()).slice(0, 600);
  var submittedAt = new Date().toISOString();

  var sheet = getOrCreateSheet('SHORTHAND_PADS');
  appendMappedSheetRow(sheet, 'SHORTHAND_PADS', {
    'PadID': padId,
    'UserID': userId,
    'UserName': userName,
    'Batch': userBatch,
    'MaterialID': materialId,
    'MaterialTitle': materialTitle,
    'DiagnosisTag': diagnosisTag,
    'Notes': notes || '-',
    'ImageDataOrUrl': storedImage,
    'SubmittedAt': submittedAt,
    'ReviewStatus': 'Pending Review',
    'ReviewedBy': '-',
    'ReviewerRole': '-',
    'ReviewerRemarks': '-',
    'ReviewedAt': '-'
  });
  try { SpreadsheetApp.flush(); } catch (flushErr) {}
  invalidateSheetCache('SHORTHAND_PADS');

  handleLogActivity({
    userId: userId,
    userName: userName,
    activityType: 'SHORTHAND_PAD_UPLOAD',
    details: 'Uploaded shorthand notebook pad photo for "' + materialTitle + '" (' + userBatch + ') [' + diagnosisTag + ']' + (driveFileId ? (' [DriveID:' + driveFileId + ']') : '')
  });

  return {
    success: true,
    driveFileId: driveFileId,
    photoUrl: storedImage,
    driveWarning: driveError || '',
    pad: {
      PadID: padId,
      UserID: userId,
      UserName: userName,
      Batch: userBatch,
      MaterialID: materialId,
      MaterialTitle: materialTitle,
      DiagnosisTag: diagnosisTag,
      Notes: notes || '',
      ImageDataOrUrl: storedImage,
      SubmittedAt: submittedAt,
      ReviewStatus: 'Pending Review',
      ReviewedBy: '',
      ReviewerRole: '',
      ReviewerRemarks: '',
      ReviewedAt: ''
    },
    message: driveFileId
      ? 'Shorthand notebook photo saved to Google Drive & Google Sheet! Your Batch Monitor & Admin can now inspect it.'
      : 'Shorthand notebook photo saved to Google Sheet! (Re-authorize Drive scope in Apps Script if you also want Drive folder copies.)'
  };
}

function handleGetShorthandPads(payload) {
  var userId = String(payload._verifiedUserId || payload.userId || '').trim();
  var role = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isAdminOrSuper = (role === 'admin' || role === 'superadmin');
  var monitoredBatches = getMonitoredBatchesForUserId(userId);
  var monitoredBatchesLower = monitoredBatches.map(function(b) { return b.toLowerCase(); });
  var isBatchMonitor = monitoredBatchesLower.length > 0;
  var filterBatch = String(payload.batch || '').trim().toLowerCase();

  var daysWindow = Math.max(0, parseInt(payload.daysWindow || 0, 10) || 0);
  var cutoffMs = daysWindow > 0 ? (Date.now() - daysWindow * 24 * 60 * 60 * 1000) : 0;

  var allRows = getSheetData('SHORTHAND_PADS');
  var filtered = [];
  for (var i = allRows.length - 1; i >= 0; i--) {
    var row = allRows[i];
    if (!row || !row.PadID) continue;
    if (cutoffMs > 0) {
      var subTs = new Date(row.SubmittedAt || 0).getTime();
      if (isNaN(subTs) || subTs < cutoffMs) continue;
    }
    var rowUid = String(row.UserID || '').trim();
    var rowBatchList = String(row.Batch || 'RP-Trail').split(',').map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean);

    var canView = false;
    if (isAdminOrSuper) {
      canView = true;
    } else if (rowUid === userId) {
      canView = true;
    } else if (isBatchMonitor) {
      for (var m = 0; m < rowBatchList.length; m++) {
        if (monitoredBatchesLower.indexOf(rowBatchList[m]) !== -1) {
          canView = true;
          break;
        }
      }
    }
    if (!canView) continue;

    if (filterBatch && filterBatch !== 'all' && filterBatch !== 'all_batches') {
      if (rowBatchList.indexOf(filterBatch) === -1) continue;
    }

    filtered.push({
      PadID: String(row.PadID || ''),
      UserID: rowUid,
      UserName: String(row.UserName || 'Student'),
      Batch: String(row.Batch || 'RP-Trail'),
      MaterialID: String(row.MaterialID || ''),
      MaterialTitle: String(row.MaterialTitle || 'Dictation Practice'),
      DiagnosisTag: String(row.DiagnosisTag || 'Pending Mentor Review'),
      Notes: (row.Notes && row.Notes !== '-') ? String(row.Notes) : '',
      ImageDataOrUrl: String(row.ImageDataOrUrl || ''),
      SubmittedAt: String(row.SubmittedAt || ''),
      ReviewStatus: String(row.ReviewStatus || 'Pending Review'),
      ReviewedBy: (row.ReviewedBy && row.ReviewedBy !== '-') ? String(row.ReviewedBy) : '',
      ReviewerRole: (row.ReviewerRole && row.ReviewerRole !== '-') ? String(row.ReviewerRole) : '',
      ReviewerRemarks: (row.ReviewerRemarks && row.ReviewerRemarks !== '-') ? String(row.ReviewerRemarks) : '',
      ReviewedAt: (row.ReviewedAt && row.ReviewedAt !== '-') ? String(row.ReviewedAt) : ''
    });
  }

  var totalCount = filtered.length;
  var page = Math.max(1, parseInt(payload.page || 1, 10) || 1);
  var pageSize = Math.min(200, Math.max(10, parseInt(payload.pageSize || payload.limit || 50, 10) || 50));
  var start = (page - 1) * pageSize;
  var pagedResults = filtered.slice(start, start + pageSize);

  return {
    success: true,
    pads: pagedResults,
    totalCount: totalCount,
    page: page,
    pageSize: pageSize,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    hasMore: (start + pageSize) < totalCount,
    canReview: isAdminOrSuper || isBatchMonitor,
    viewerRole: isAdminOrSuper ? role : (isBatchMonitor ? 'monitor' : 'student'),
    monitoredBatches: monitoredBatches
  };
}

function handleReviewShorthandPad(payload) {
  var reviewerId = String(payload._verifiedUserId || '').trim();
  var role = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isAdminOrSuper = (role === 'admin' || role === 'superadmin');
  var monitoredBatchesLower = getMonitoredBatchesForUserId(reviewerId).map(function(b) { return b.toLowerCase(); });

  var padId = String(payload.padId || '').trim();
  var reviewStatus = sanitizeInput(String(payload.reviewStatus || 'Reviewed').trim());
  var reviewRemarks = sanitizeInput(String(payload.reviewRemarks || '').trim()).slice(0, 800);
  if (!padId) {
    return { success: false, message: 'Missing Shorthand Pad submission ID.' };
  }

  var sheet = getOrCreateSheet('SHORTHAND_PADS');
  var data = sheet.getDataRange().getValues();
  var reviewerName = sanitizeInput(String(payload.reviewerName || reviewerId).trim());
  var usersList = getSheetData('USERS');
  for (var u = 0; u < usersList.length; u++) {
    if (String(usersList[u].UserID || '').trim() === reviewerId && usersList[u].Name) {
      reviewerName = String(usersList[u].Name).trim();
      break;
    }
  }

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === padId) {
      var targetBatches = String(data[i][3] || '').split(',').map(function(b) { return b.trim().toLowerCase(); }).filter(Boolean);
      var isMonitorForTarget = false;
      for (var m = 0; m < targetBatches.length; m++) {
        if (monitoredBatchesLower.indexOf(targetBatches[m]) !== -1) {
          isMonitorForTarget = true;
          break;
        }
      }
      if (!isAdminOrSuper && !isMonitorForTarget) {
        return { success: false, message: 'Only the assigned Batch Monitor, Admin, or Superadmin can review this shorthand submission.' };
      }

      var roleLabel = role === 'superadmin' ? 'Superadmin' : (role === 'admin' ? 'Admin' : 'Batch Monitor');
      var nowIso = new Date().toISOString();
      setRowNamedColumns(sheet, 'SHORTHAND_PADS', i + 1, {
        'ReviewStatus': reviewStatus || 'Reviewed',
        'ReviewedBy': reviewerName,
        'ReviewerRole': roleLabel,
        'ReviewRemarks': reviewRemarks || '-',
        'ReviewedAt': nowIso
      });
      invalidateSheetCache('SHORTHAND_PADS');

      handleLogActivity({
        userId: reviewerId,
        userName: reviewerName,
        activityType: 'SHORTHAND_PAD_REVIEW',
        details: roleLabel + ' reviewed shorthand pad ' + padId + ' (' + reviewStatus + ')'
      });

      return {
        success: true,
        message: 'Shorthand pad review saved successfully.',
        reviewedAt: nowIso,
        reviewedBy: reviewerName,
        reviewerRole: roleLabel
      };
    }
  }
  return { success: false, message: 'Shorthand pad submission not found.' };
}

function handleDeleteShorthandPad(payload) {
  var actorId = String(payload._verifiedUserId || '').trim();
  var role = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isAdminOrSuper = (role === 'admin' || role === 'superadmin');
  var monitoredBatchesLower = getMonitoredBatchesForUserId(actorId).map(function(b) { return b.toLowerCase(); });
  var padId = String(payload.padId || '').trim();
  if (!padId) return { success: false, message: 'Missing PadID.' };

  var sheet = getOrCreateSheet('SHORTHAND_PADS');
  var data = sheet.getDataRange().getValues();
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][0] || '').trim() === padId) {
      var ownerId = String(data[i][1] || '').trim();
      var targetBatches = String(data[i][3] || '').split(',').map(function(b) { return b.trim().toLowerCase(); }).filter(Boolean);
      var isMonitorForTarget = targetBatches.some(function(b) { return monitoredBatchesLower.indexOf(b) !== -1; });
      if (!isAdminOrSuper && ownerId !== actorId && !isMonitorForTarget) {
        return { success: false, message: 'Permission denied to delete this shorthand pad submission.' };
      }
      sheet.deleteRow(i + 1);
      invalidateSheetCache('SHORTHAND_PADS');
      return { success: true, message: 'Shorthand pad submission deleted.' };
    }
  }
  return { success: false, message: 'Shorthand pad submission not found.' };
}

// =========================================================================
// BATCH VALIDITY AUTO-FREE-TIER ENGINE, ADMIN LIVE TEST RANKS & BULK CONTACT VERIFICATION
// =========================================================================

function enforceBatchValidityAutoFreeTierForRow(userRow, rowIndex, userSheet, userPrefs) {
  var rawB = String((userRow && userRow.Batch) || '').trim();
  var currentBatch = (!rawB || rawB === '-' || rawB.toLowerCase() === 'general batch' || rawB.toLowerCase() === 'free tier') ? 'RP-Trail' : rawB;
  if (!userRow || !userPrefs || typeof userPrefs !== 'object') {
    return { switched: false, batch: currentBatch };
  }
  var roleVal = String(userRow.Role || 'user').toLowerCase().trim();
  if (roleVal === 'admin' || roleVal === 'superadmin' || isPrimarySuperadminEmail(userRow.Email)) {
    return { switched: false, batch: currentBatch };
  }
  var validUntil = String(userPrefs.enrollmentValidUntil || (userRow.BatchValidUntil && userRow.BatchValidUntil !== '-' ? userRow.BatchValidUntil : '') || '').trim();
  if (!validUntil || validUntil === '-') {
    return { switched: false, batch: currentBatch };
  }
  var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  if (todayIso > validUntil) {
    if (currentBatch.toLowerCase() !== 'rp-trail') {
      userPrefs.previousBatch = currentBatch;
      userPrefs.autoSwitchedToFreeTier = true;
      userPrefs.autoSwitchedAt = new Date().toISOString();
      var targetUid = String(userRow.UserID || '').trim();
      var applySwitch_ = function() {
        var liveSheet = userSheet || getOrCreateSheet('USERS');
        var liveRowIdx = rowIndex;
        if (targetUid && liveSheet) {
          var liveUsers = getSheetData('USERS');
          liveRowIdx = -1;
          for (var lu = 0; lu < liveUsers.length; lu++) {
            if (String(liveUsers[lu].UserID || '').trim() === targetUid) {
              liveRowIdx = lu + 2;
              break;
            }
          }
        }
        if (liveSheet && liveRowIdx >= 2) {
          setRowNamedColumns(liveSheet, 'USERS', liveRowIdx, { 'Batch': 'RP-Trail' });
          syncUserReadableColumns(liveSheet, liveRowIdx, userRow, userPrefs);
          invalidateSheetCache('USERS');
        }
        try {
          handleLogActivity({
            userId: targetUid,
            userName: String(userRow.Name || 'Student'),
            activityType: 'BATCH_VALIDITY_AUTO_FREE_TIER',
            details: 'Enrollment validity (' + validUntil + ') expired. Auto-switched from "' + currentBatch + '" to "RP-Trail".'
          });
        } catch (e2) {}
      };
      try {
        if (DbConnectionManager.isWriteLocked()) {
          applySwitch_();
        } else {
          runWithScriptLockAndDb_(6000, applySwitch_);
        }
      } catch (e) {}
      return { switched: true, batch: 'RP-Trail', previousBatch: currentBatch };
    }
  }
  return { switched: false, batch: currentBatch };
}

function sweepExpiredBatchValiditiesToFreeTier() {
  var doSweep_ = function() {
    var userSheet = getOrCreateSheet('USERS');
    var users = getSheetData('USERS');
    if (!users.length) return 0;
    var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
    var switchedCount = 0;
    for (var i = 0; i < users.length; i++) {
      var u = users[i];
      var roleVal = String(u.Role || 'user').toLowerCase().trim();
      var emailVal = String(u.Email || '').toLowerCase().trim();
      if (roleVal === 'admin' || roleVal === 'superadmin' || isPrimarySuperadminEmail(emailVal)) continue;
      var prefs = readUserSettingsFromRow(u, false);
      var validUntil = String(prefs.enrollmentValidUntil || '').trim();
      if (!validUntil || validUntil === '-') continue;
      var rawB = String(u.Batch || '').trim();
      var curBatch = (!rawB || rawB === '-' || rawB.toLowerCase() === 'general batch' || rawB.toLowerCase() === 'free tier') ? 'RP-Trail' : rawB;
      if (todayIso > validUntil && curBatch.toLowerCase() !== 'rp-trail') {
        prefs.previousBatch = curBatch;
        prefs.autoSwitchedToFreeTier = true;
        prefs.autoSwitchedAt = new Date().toISOString();
        setRowNamedColumns(userSheet, 'USERS', i + 2, { 'Batch': 'RP-Trail' });
        syncUserReadableColumns(userSheet, i + 2, u, prefs);
        switchedCount++;
      }
    }
    if (switchedCount > 0) {
      invalidateSheetCache('USERS');
    }
    return switchedCount;
  };
  if (DbConnectionManager.isWriteLocked()) {
    return doSweep_();
  }
  var lockRes = runWithScriptLockAndDb_(8000, doSweep_);
  return (typeof lockRes === 'number') ? lockRes : 0;
}

function handleApplyEnrollmentValidity(payload) {
  var target = String(payload.target || 'ALL_STUDENTS').trim();
  var days = parseInt(payload.days, 10);
  var explicitDate = normalizeSheetDateYmd_(payload.validUntil || '');
  if (explicitDate === '-') explicitDate = '';
  var autoFreeTier = (payload.autoFreeTier !== false);
  var restoreBatchIfExtended = (payload.restoreBatchIfExtended !== false);
  var todayIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  var yesterdayIso = Utilities.formatDate(new Date(Date.now() - 86400000), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');

  var validUntilIso = explicitDate;
  if (!isNaN(days) && days <= 0 && (!validUntilIso || validUntilIso >= todayIso)) {
    validUntilIso = yesterdayIso;
  } else if (!validUntilIso && !isNaN(days)) {
    var dt = new Date(Date.now() + days * 86400000);
    validUntilIso = Utilities.formatDate(dt, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  }
  if (!validUntilIso) {
    return { success: false, message: 'Please specify validity days or an expiry date.' };
  }
  var isExpiredNow = (todayIso > validUntilIso) || (!isNaN(days) && days <= 0);

  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  var cache = DbConnectionManager.getCache();
  var cacheKeysToRemove = [];
  var updatedCount = 0;
  var autoFreeCount = 0;

  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    var uid = String(u.UserID || '').trim();
    var emailVal = String(u.Email || '').toLowerCase().trim();
    var roleVal = String(u.Role || 'user').toLowerCase().trim();
    var rawBatchCell = String(u.Batch || '').trim();
    var curBatch = (!rawBatchCell || rawBatchCell === '-' || rawBatchCell.toLowerCase() === 'general batch' || rawBatchCell.toLowerCase() === 'free tier') ? 'RP-Trail' : rawBatchCell;
    if (roleVal === 'admin' || roleVal === 'superadmin' || isPrimarySuperadminEmail(emailVal)) continue;

    var prefs = readUserSettingsFromRow(u, false);
    var match = false;
    if (target === 'ALL_STUDENTS') {
      match = true;
    } else if (target.indexOf('BATCH::') === 0) {
      var targetBatch = target.replace('BATCH::', '').trim().toLowerCase();
      var curBatchList = curBatch.toLowerCase().split(',').map(function(x) { return x.trim(); });
      var prevBatchList = String(prefs.previousBatch || u.PreviousBatch || '').toLowerCase().split(',').map(function(x) { return x.trim(); });
      match = curBatchList.indexOf(targetBatch) !== -1 || (Boolean(prefs.autoSwitchedToFreeTier) && prevBatchList.indexOf(targetBatch) !== -1);
    } else if (target.indexOf('USER::') === 0) {
      match = (uid === target.replace('USER::', '').trim());
    }
    if (!match) continue;

    prefs.enrollmentValidUntil = validUntilIso;
    prefs.autoFreeTierOnExpiry = autoFreeTier;
    if (roleVal === 'member') {
      prefs.membershipValidUntil = validUntilIso;
    }

    if (isExpiredNow) {
      prefs.manuallyExpiredByAdmin = true;
      prefs.feeStatus = 'Expired (' + validUntilIso + ') → RP-Trail';
      if (autoFreeTier) {
        if (curBatch.toLowerCase() !== 'rp-trail') {
          prefs.previousBatch = curBatch;
        }
        prefs.autoSwitchedToFreeTier = true;
        prefs.autoSwitchedAt = new Date().toISOString();
        setRowNamedColumns(userSheet, 'USERS', i + 2, { 'Batch': 'RP-Trail' });
        u.Batch = 'RP-Trail';
        autoFreeCount++;
      }
    } else {
      prefs.manuallyExpiredByAdmin = false;
      if (restoreBatchIfExtended && prefs.autoSwitchedToFreeTier && prefs.previousBatch && curBatch.toLowerCase() === 'rp-trail') {
        var restoredB = normalizeUserBatchesWithFreeTier(prefs.previousBatch);
        setRowNamedColumns(userSheet, 'USERS', i + 2, { 'Batch': restoredB });
        u.Batch = restoredB;
      }
      prefs.autoSwitchedToFreeTier = false;
      prefs.feeStatus = (roleVal === 'member' ? 'Member Active' : 'Batch Active') + ' (Valid till ' + validUntilIso + ')';
    }

    syncUserReadableColumns(userSheet, i + 2, u, prefs);
    if (uid) cacheKeysToRemove.push('SESS_META_' + uid);
    updatedCount++;
  }

  if (cache && cacheKeysToRemove.length > 0) {
    try { cache.removeAll(cacheKeysToRemove); } catch (_cErr) {}
  }
  invalidateSheetCache('USERS');
  handleLogActivity({
    userId: String(payload._verifiedUserId || 'ADMIN'),
    userName: String(payload.actorName || 'Admin'),
    activityType: 'ENROLLMENT_VALIDITY_UPDATE',
    details: 'Applied validity until ' + validUntilIso + ' to ' + updatedCount + ' student(s) (Target: ' + target + ', Auto-RP-Trail switched: ' + autoFreeCount + ').'
  });

  return {
    success: true,
    updatedCount: updatedCount,
    autoFreeCount: autoFreeCount,
    validUntil: validUntilIso,
    isExpiredNow: isExpiredNow,
    message: isExpiredNow
      ? ('Validity expired (' + validUntilIso + ') for ' + updatedCount + ' student(s)' + (autoFreeCount > 0 ? (' — ' + autoFreeCount + ' account(s) switched to RP-Trail Free Tier.') : '.'))
      : ('Validity set until ' + validUntilIso + ' for ' + updatedCount + ' student(s).')
  };
}

function handleGetAdminLiveTestRanks(payload) {
  var liveTestId = String(payload.liveTestId || '').trim();
  var batchFilter = String(payload.batch || 'ALL').trim().toLowerCase();
  var settings = getSheetData('SETTINGS');
  var liveTests = parseScheduledLiveTestsSettings(settings);
  var selectedTest = null;
  for (var i = 0; i < liveTests.length; i++) {
    if (String(liveTests[i].id || '') === liveTestId) {
      selectedTest = liveTests[i];
      break;
    }
  }
  if (!selectedTest && liveTests.length > 0 && !liveTestId) {
    selectedTest = liveTests[0];
  }
  var allHistory = getSheetData('TEST_HISTORY');
  var usersList = getSheetData('USERS');
  var userBatchMap = {};
  var userNameMap = {};
  for (var u = 0; u < usersList.length; u++) {
    var uid = String(usersList[u].UserID || '');
    userBatchMap[uid] = String(usersList[u].Batch || 'RP-Trail');
    userNameMap[uid] = String(usersList[u].Name || uid);
  }

  var targetTitle = selectedTest ? String(selectedTest.title || '').toLowerCase().trim() : '';
  var targetMatTitle = selectedTest ? String(selectedTest.materialTitle || '').toLowerCase().trim() : '';
  var startMs = (selectedTest && selectedTest.startTime) ? new Date(selectedTest.startTime).getTime() : 0;
  var endMs = (selectedTest && selectedTest.endTime) ? (new Date(selectedTest.endTime).getTime() + 1800000) : 0;

  var bestByUser = {};
  for (var h = 0; h < allHistory.length; h++) {
    var row = allHistory[h];
    var examName = String(row.ExamName || '').toLowerCase().trim();
    var matched = false;
    if (selectedTest) {
      if (liveTestId && String(row.LiveTestID || '').trim() === liveTestId) matched = true;
      else if (liveTestId && examName.indexOf(liveTestId.toLowerCase()) !== -1) matched = true;
      else if (targetTitle && examName.indexOf(targetTitle) !== -1) matched = true;
      else if (targetMatTitle && examName.indexOf(targetMatTitle) !== -1) {
        if (!startMs || isNaN(startMs)) {
          matched = true;
        } else {
          var tsNormalized = String(row.Timestamp || '').trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2');
          var rowMs = new Date(tsNormalized).getTime();
          if (!isNaN(rowMs) && rowMs >= (startMs - 600000) && (!endMs || rowMs <= endMs)) {
            matched = true;
          }
        }
      }
    } else {
      matched = examName.indexOf('live') !== -1;
    }
    if (!matched) continue;

    var rowUid = String(row.UserID || row.UserName || '');
    var uBatch = userBatchMap[rowUid] || 'RP-Trail';
    if (batchFilter && batchFilter !== 'all') {
      if (uBatch.toLowerCase().indexOf(batchFilter) === -1) continue;
    }

    var acc = parseFloat(row.AccuracyPercentage !== undefined ? row.AccuracyPercentage : (row.Accuracy || 0)) || 0;
    var wpm = parseFloat(row.NetSpeed !== undefined ? row.NetSpeed : (row.SpeedWPM || row.GrossSpeed || 0)) || 0;
    var grossWpm = parseFloat(row.GrossSpeed || wpm || 0) || 0;
    var wrongTypedVal = parseFloat(row.WrongTyped || 0) || 0;
    var wordLeftVal = parseFloat(row.WordLeft || 0) || 0;
    var extraTypedVal = parseFloat(row.ExtraTyped || 0) || 0;
    var computedErrs = wrongTypedVal + wordLeftVal + extraTypedVal;
    var errs = row.TotalErrors !== undefined && row.TotalErrors !== '' && row.TotalErrors !== '-'
      ? (parseFloat(row.TotalErrors || 0) || 0)
      : computedErrs;
    var correctWordsVal = parseFloat(row.CorrectWords !== undefined ? row.CorrectWords : 0) || 0;
    var marksObtVal = parseFloat(row.MarksObtained !== undefined ? row.MarksObtained : acc) || 0;
    var totalMarksVal = parseFloat(row.TotalMarks !== undefined ? row.TotalMarks : 100) || 100;
    var timeUsedVal = String((row.TimeUsed && row.TimeUsed !== '-') ? row.TimeUsed : ((row.TimeTaken && row.TimeTaken !== '-') ? row.TimeTaken : '-')).trim();
    var resolvedDisplayName = String(row.UserName || userNameMap[rowUid] || rowUid);
    var resolvedTime = String(row.Timestamp || '');
    var candidateObj = {
      userId: rowUid,
      name: resolvedDisplayName,
      userName: resolvedDisplayName,
      batch: uBatch,
      examName: String(row.ExamName || ''),
      testType: String(row.ExamCategory || row.TestType || ''),
      accuracy: acc,
      speedWpm: wpm,
      netSpeed: wpm,
      grossSpeed: grossWpm,
      correctWords: correctWordsVal,
      wrongTyped: wrongTypedVal,
      wordLeft: wordLeftVal,
      extraTyped: extraTypedVal,
      totalErrors: errs,
      fullMistakes: parseFloat(row.FullMistakes || 0) || 0,
      halfMistakes: parseFloat(row.HalfMistakes || 0) || 0,
      marksObtained: marksObtVal,
      totalMarks: totalMarksVal,
      timeUsed: timeUsedVal,
      status: String(row.Status || ''),
      submittedAt: resolvedTime,
      timestamp: resolvedTime
    };

    var isCbtRankRow = String(row.ExamCategory || row.TestType || '').toLowerCase() === 'cbt' ||
      String(row.ExamName || '').toLowerCase().indexOf('cbt') !== -1 ||
      (selectedTest && String(selectedTest.category || selectedTest.type || '').toLowerCase() === 'cbttest');
    var prev = bestByUser[rowUid];
    if (!prev ||
        (isCbtRankRow
          ? (candidateObj.marksObtained > prev.marksObtained || (candidateObj.marksObtained === prev.marksObtained && candidateObj.accuracy > prev.accuracy))
          : (candidateObj.accuracy > prev.accuracy || (candidateObj.accuracy === prev.accuracy && candidateObj.speedWpm > prev.speedWpm)))) {
      bestByUser[rowUid] = candidateObj;
    }
  }

  var ranked = [];
  for (var key in bestByUser) {
    if (bestByUser.hasOwnProperty(key)) ranked.push(bestByUser[key]);
  }
  var isCbtContestSort = selectedTest && String(selectedTest.category || selectedTest.type || '').toLowerCase() === 'cbttest';
  ranked.sort(function(a, b) {
    if (isCbtContestSort) {
      if (b.marksObtained !== a.marksObtained) return b.marksObtained - a.marksObtained;
      if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
      return a.totalErrors - b.totalErrors;
    }
    if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
    if (b.speedWpm !== a.speedWpm) return b.speedWpm - a.speedWpm;
    return a.totalErrors - b.totalErrors;
  });
  for (var r = 0; r < ranked.length; r++) {
    ranked[r].rank = r + 1;
  }

  return {
    success: true,
    liveTest: selectedTest,
    totalParticipants: ranked.length,
    ranks: ranked
  };
}

function getAllSuperadminEmailsForReports_() {
  var list = [];
  var seen = {};
  var addEmail = function(e) {
    var clean = String(e || '').toLowerCase().trim();
    if (!clean || clean.indexOf('@') === -1 || seen[clean]) return;
    seen[clean] = true;
    list.push(clean);
  };
  addEmail(getPrimarySuperadminEmail());
  try {
    var users = getSheetData('USERS');
    for (var i = 0; i < users.length; i++) {
      var role = String(users[i].Role || '').toLowerCase().trim();
      var st = String(users[i].Status || '').toLowerCase().trim();
      if (role === 'superadmin' && st !== 'suspended' && st !== 'rejected') {
        addEmail(users[i].Email);
      }
    }
  } catch (e) {}
  return list;
}

function handleSaveLiveRankAutoConfig(payload) {
  payload = payload || {};
  var telegramEnabled = payload.telegramEnabled !== undefined ? Boolean(payload.telegramEnabled) : true;
  var emailEnabled = payload.emailEnabled !== undefined ? Boolean(payload.emailEnabled) : true;
  var telegramTime = (payload.telegramTime && /^\d{2}:\d{2}$/.test(String(payload.telegramTime).trim())) ? String(payload.telegramTime).trim() : '';
  var emailTime = (payload.emailTime && /^\d{2}:\d{2}$/.test(String(payload.emailTime).trim())) ? String(payload.emailTime).trim() : '';

  upsertSettingsScalarMap({
    'AUTO_SEND_LIVETEST_RANK_TELEGRAM': telegramEnabled ? 'true' : 'false',
    'AUTO_SEND_LIVETEST_RANK_EMAIL': emailEnabled ? 'true' : 'false',
    'LIVETEST_RANK_TELEGRAM_TIME': telegramTime || '-',
    'LIVETEST_RANK_EMAIL_TIME': emailTime || '-'
  });
  ensureLiveTestRankPublishTrigger_();

  return {
    success: true,
    liveRankAutoConfig: {
      telegramEnabled: telegramEnabled,
      telegramTime: telegramTime,
      emailEnabled: emailEnabled,
      emailTime: emailTime
    },
    message: 'Live Test Rank Auto-Send updated — Telegram: ' + (telegramEnabled ? (telegramTime || 'Immediate') : 'Paused') + ' | Participant Email: ' + (emailEnabled ? (emailTime || 'Immediate') : 'Paused')
  };
}

function hasReachedLiveRankScheduleTime_(endMs, scheduleHhMm, tz) {
  if (!scheduleHhMm || !/^\d{2}:\d{2}$/.test(String(scheduleHhMm).trim())) return true;
  if (Date.now() - endMs > 18 * 3600000) return true;
  var nowHhMm = Utilities.formatDate(new Date(), tz, 'HH:mm');
  return nowHhMm >= String(scheduleHhMm).trim();
}

function publishSingleEndedLiveTestRankList_(lt, forceRepublish, telegramOnly, deliveryChannel) {
  if (!lt || !lt.id) return { skipped: true, reason: 'Invalid live test.' };
  var testId = String(lt.id).trim();
  var endMs = lt.endTime ? new Date(lt.endTime).getTime() : 0;
  var nowMs = Date.now();
  if (!forceRepublish && (!endMs || isNaN(endMs) || nowMs < endMs)) {
    return { skipped: true, reason: 'Live test has not ended yet.' };
  }

  var chan = String(deliveryChannel || (telegramOnly ? 'telegram' : 'both')).toLowerCase().trim();
  if (chan !== 'email' && chan !== 'telegram' && chan !== 'both') chan = 'both';
  var wantTg = (chan === 'both' || chan === 'telegram');
  var wantEm = (chan === 'both' || chan === 'email');

  var settings = getSheetData('SETTINGS');
  var tgAutoEnabled = true;
  var emailAutoEnabled = true;
  var tgSchedTime = '';
  var emailSchedTime = '';
  for (var si = 0; si < settings.length; si++) {
    var sk = String(settings[si].Key || '').toUpperCase().trim();
    var sv = String(settings[si].Value || '').trim();
    var svLow = sv.toLowerCase();
    var isFalseS = (svLow === 'false' || svLow === 'no' || svLow === '0');
    if (sk === 'AUTO_SEND_LIVETEST_RANK_TELEGRAM') tgAutoEnabled = !isFalseS;
    else if (sk === 'AUTO_SEND_LIVETEST_RANK_EMAIL') emailAutoEnabled = !isFalseS;
    else if (sk === 'LIVETEST_RANK_TELEGRAM_TIME') {
      var parsedTgT = extractHhMmFromSheetValue_(settings[si].Value);
      if (parsedTgT) tgSchedTime = parsedTgT;
    } else if (sk === 'LIVETEST_RANK_EMAIL_TIME') {
      var parsedEmT = extractHhMmFromSheetValue_(settings[si].Value);
      if (parsedEmT) emailSchedTime = parsedEmT;
    }
  }

  var tz = DbConnectionManager.getTimeZone();
  var props = PropertiesService.getScriptProperties();
  var propKey = 'RP_LT_RANK_PUB_' + testId;
  var tgPropKey = 'RP_LT_RANK_PUB_TG_' + testId;
  var emPropKey = 'RP_LT_RANK_PUB_EM_' + testId;

  var shouldSendTg = forceRepublish
    ? wantTg
    : Boolean(wantTg && tgAutoEnabled && !props.getProperty(tgPropKey) && !props.getProperty(propKey) && hasReachedLiveRankScheduleTime_(endMs, tgSchedTime, tz));
  var shouldSendEmail = forceRepublish
    ? wantEm
    : Boolean(wantEm && emailAutoEnabled && !props.getProperty(emPropKey) && hasReachedLiveRankScheduleTime_(endMs, emailSchedTime, tz));

  if (!shouldSendTg && !shouldSendEmail) {
    return {
      skipped: true,
      alreadyPublished: Boolean(props.getProperty(tgPropKey) || props.getProperty(emPropKey) || props.getProperty(propKey)),
      reason: 'Live test rank auto-send is paused, awaiting scheduled time, or already dispatched.'
    };
  }

  var targetBatchRaw = String(lt.targetBatch || 'ALL').trim() || 'ALL';
  var lowTarget = targetBatchRaw.toLowerCase();
  var isAllBatch = (!targetBatchRaw || targetBatchRaw === '-' || lowTarget === 'all' || lowTarget === 'all_batches');
  var rankRes = handleGetAdminLiveTestRanks({
    liveTestId: testId,
    batch: isAllBatch ? 'ALL' : targetBatchRaw
  });
  var ranks = (rankRes && Array.isArray(rankRes.ranks)) ? rankRes.ranks : [];

  var endLabel = Utilities.formatDate(new Date(endMs), tz, 'dd MMM yyyy, hh:mm a');
  var startLabel = lt.startTime ? Utilities.formatDate(new Date(lt.startTime), tz, 'dd MMM yyyy, hh:mm a') : '-';
  var generatedAtLabel = Utilities.formatDate(new Date(), tz, 'dd MMM yyyy, hh:mm a');
  var batchDisplay = isAllBatch ? 'All-India Open (Common)' : targetBatchRaw;
  var testTitle = String(lt.title || 'Scheduled Live Test').trim();
  var catUpper = String(lt.category || lt.type || 'LIVE').toUpperCase();
  var isCbtLive = String(lt.category || lt.type || '').toLowerCase() === 'cbttest';

  // Executive KPI Metrics for Official Rank PDF & Summary Cards (No full rank list in message bodies)
  var qualifiedCount = 0;
  var metricSum = 0;
  var accSum = 0;
  for (var mIdx = 0; mIdx < ranks.length; mIdx++) {
    var mRow = ranks[mIdx];
    if (String(mRow.status || '').toUpperCase() === 'PASSED') qualifiedCount++;
    metricSum += isCbtLive ? Number(mRow.marksObtained || 0) : Number(mRow.speedWpm || 0);
    accSum += Number(mRow.accuracy || 0);
  }
  var passRatePct = ranks.length > 0 ? ((qualifiedCount / ranks.length) * 100).toFixed(1) : '0.0';
  var avgScoreLabel = ranks.length > 0
    ? (isCbtLive ? ((metricSum / ranks.length).toFixed(2) + ' Marks') : ((metricSum / ranks.length).toFixed(1) + ' WPM (' + (accSum / ranks.length).toFixed(1) + '% Acc)'))
    : '—';
  var topPerfLabel = ranks.length > 0
    ? (isCbtLive
        ? (Number(ranks[0].marksObtained || 0).toFixed(2) + ' / ' + Number(ranks[0].totalMarks || 100).toFixed(2))
        : (Number(ranks[0].speedWpm || 0).toFixed(1) + ' WPM • ' + Number(ranks[0].accuracy || 0).toFixed(1) + '%'))
    : '—';

  // Build Branded PDF for Live Test Final Rank List (sent as PDF document to Telegram & PDF attachment to Email)
  var htmlRows = '';
  if (ranks.length === 0) {
    htmlRows = '<tr><td colspan="' + (isCbtLive ? 9 : 10) + '" style="padding:14px; text-align:center; color:#64748b;">No submissions were recorded during this live test window.</td></tr>';
  } else {
    for (var k = 0; k < ranks.length; k++) {
      var row = ranks[k];
      var rankNum = Number(row.rank || (k + 1));
      var rowBg = rankNum === 1 ? '#fef9c3' : (rankNum === 2 ? '#f1f5f9' : (rankNum === 3 ? '#ffedd5' : (k % 2 === 0 ? '#ffffff' : '#f8fafc')));
      var rankBadge = rankNum === 1 ? '🥇 #1' : (rankNum === 2 ? '🥈 #2' : (rankNum === 3 ? '🥉 #3' : ('#' + rankNum)));
      var isPassedRow = String(row.status || '').toUpperCase() === 'PASSED';
      if (isCbtLive) {
        htmlRows += '<tr style="border-bottom:1px solid #e2e8f0; background:' + rowBg + '; page-break-inside:avoid;">'
          + '<td style="padding:8px; font-weight:800; text-align:center; color:#1d4ed8; white-space:nowrap;">' + rankBadge + '</td>'
          + '<td style="padding:8px; font-weight:700; color:#0f172a;">' + escapeTelegramHtml(row.userName || row.userId) + '</td>'
          + '<td style="padding:8px; color:#334155;">' + escapeTelegramHtml(row.batch || '-') + '</td>'
          + '<td style="padding:8px; text-align:right; font-weight:800; color:#6d28d9;">' + Number(row.marksObtained || 0).toFixed(2) + ' / ' + Number(row.totalMarks || 100).toFixed(2) + '</td>'
          + '<td style="padding:8px; text-align:right; color:#059669; font-weight:700;">' + Math.round(Number(row.correctWords || 0)) + '</td>'
          + '<td style="padding:8px; text-align:right; color:#dc2626;">' + Number(row.wrongTyped || 0) + '</td>'
          + '<td style="padding:8px; text-align:center; white-space:nowrap;">' + escapeTelegramHtml(row.timeUsed || '-') + '</td>'
          + '<td style="padding:8px; color:#475569; font-size:10px;">' + escapeTelegramHtml(row.submittedAt || '-') + '</td>'
          + '<td style="padding:8px; font-weight:800; color:' + (isPassedRow ? '#047857' : '#b91c1c') + ';">' + escapeTelegramHtml(row.status || '-') + '</td>'
          + '</tr>';
      } else {
        htmlRows += '<tr style="border-bottom:1px solid #e2e8f0; background:' + rowBg + '; page-break-inside:avoid;">'
          + '<td style="padding:8px; font-weight:800; text-align:center; color:#1d4ed8; white-space:nowrap;">' + rankBadge + '</td>'
          + '<td style="padding:8px; font-weight:700; color:#0f172a;">' + escapeTelegramHtml(row.userName || row.userId) + '</td>'
          + '<td style="padding:8px; color:#334155;">' + escapeTelegramHtml(row.batch || '-') + '</td>'
          + '<td style="padding:8px; text-align:right; font-weight:800; color:#1d4ed8;">' + Number(row.speedWpm || 0).toFixed(1) + '</td>'
          + '<td style="padding:8px; text-align:right; font-weight:700; color:#059669;">' + Number(row.accuracy || 0).toFixed(2) + '%</td>'
          + '<td style="padding:8px; text-align:right;">' + Math.round(Number(row.correctWords || 0)) + '</td>'
          + '<td style="padding:8px; text-align:right; color:#dc2626;">' + Number(row.totalErrors || 0) + ' (F:' + Number(row.fullMistakes || 0) + '/H:' + Number(row.halfMistakes || 0) + ')</td>'
          + '<td style="padding:8px; text-align:center; white-space:nowrap;">' + escapeTelegramHtml(row.timeUsed || '-') + '</td>'
          + '<td style="padding:8px; color:#475569; font-size:10px;">' + escapeTelegramHtml(row.submittedAt || '-') + '</td>'
          + '<td style="padding:8px; font-weight:800; color:' + (isPassedRow ? '#047857' : '#b91c1c') + ';">' + escapeTelegramHtml(row.status || '-') + '</td>'
          + '</tr>';
      }
    }
  }

  var tableHeadHtml = isCbtLive
    ? '<tr><th style="text-align:center;">Rank</th><th>Student Name</th><th>Batch</th><th style="text-align:right;">Marks Obtained</th><th style="text-align:right;">Correct</th><th style="text-align:right;">Wrong</th><th style="text-align:center;">Time Used</th><th>Submitted At</th><th>Status</th></tr>'
    : '<tr><th style="text-align:center;">Rank</th><th>Student Name</th><th>Batch</th><th style="text-align:right;">Net WPM</th><th style="text-align:right;">Accuracy</th><th style="text-align:right;">Correct</th><th style="text-align:right;">Errors</th><th style="text-align:center;">Time Used</th><th>Submitted At</th><th>Status</th></tr>';

  var rankPdfFileName = 'RP_Skill_Live_Result_' + String(testTitle || 'RankList').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 44) + '.pdf';
  var rankPdfHtml = '<!doctype html><html><head><meta charset="utf-8"><style>'
    + '@page{size:A4 landscape;margin:10mm;}'
    + '*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}'
    + 'body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:0;padding:8px;background:#ffffff;}'
    + 'h1{margin:0;font-size:18px;color:#fff;letter-spacing:0.3px;}'
    + 'table.rank-tbl{width:100%;border-collapse:collapse;font-size:11px;margin-top:12px;border:1px solid #cbd5e1;}'
    + 'table.rank-tbl thead{display:table-header-group;}'
    + 'table.rank-tbl tr{page-break-inside:avoid;}'
    + 'table.rank-tbl th{background:#1e3a8a;color:#fff;padding:9px 8px;text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:0.4px;}'
    + 'table.kpi-tbl{width:100%;border-collapse:separate;border-spacing:8px 0;margin:10px -8px 4px;}'
    + 'table.kpi-tbl td{width:25%;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;vertical-align:top;}'
    + '.kpi-lbl{font-size:9.5px;font-weight:700;text-transform:uppercase;color:#64748b;letter-spacing:0.4px;}'
    + '.kpi-val{font-size:15px;font-weight:800;color:#0f172a;margin-top:4px;}'
    + '</style></head><body>'
    + '<div style="background:#1e3a8a;color:#fff;padding:16px 20px;border-radius:10px;">'
    + '<h1>RP SKILL | RANJAN PATHSHALA — OFFICIAL LIVE TEST MERIT &amp; RANK SHEET</h1>'
    + '<div style="font-size:11.5px;margin-top:6px;opacity:0.94;line-height:1.5;">'
    + '<strong>Test:</strong> ' + escapeTelegramHtml(testTitle) + ' (' + escapeTelegramHtml(catUpper) + ') &nbsp;|&nbsp; '
    + '<strong>Batch:</strong> ' + escapeTelegramHtml(batchDisplay) + ' &nbsp;|&nbsp; '
    + '<strong>Window:</strong> ' + escapeTelegramHtml(startLabel + ' → ' + endLabel)
    + '</div></div>'
    + '<table class="kpi-tbl"><tr>'
    + '<td><div class="kpi-lbl">Total Submissions</div><div class="kpi-val" style="color:#1d4ed8;">' + ranks.length + '</div></td>'
    + '<td><div class="kpi-lbl">Qualified / Pass Rate</div><div class="kpi-val" style="color:#047857;">' + qualifiedCount + ' (' + passRatePct + '%)</div></td>'
    + '<td><div class="kpi-lbl">Top Score</div><div class="kpi-val" style="color:#6d28d9;">' + escapeTelegramHtml(topPerfLabel) + '</div></td>'
    + '<td><div class="kpi-lbl">Batch Average</div><div class="kpi-val" style="color:#0f172a;">' + escapeTelegramHtml(avgScoreLabel) + '</div></td>'
    + '</tr></table>'
    + '<table class="rank-tbl"><thead>' + tableHeadHtml + '</thead><tbody>'
    + htmlRows + '</tbody></table>'
    + '<div style="margin-top:12px;padding-top:8px;border-top:1px solid #e2e8f0;font-size:10px;color:#64748b;display:flex;justify-content:space-between;">'
    + '<span>Official Verified Merit Sheet • RP Skill | Ranjan Pathshala Portal</span>'
    + '<span> &nbsp;|&nbsp; Published: ' + escapeTelegramHtml(generatedAtLabel) + '</span>'
    + '</div>'
    + '</body></html>';

  var rankPdfBlob = null;
  try {
    rankPdfBlob = Utilities.newBlob(rankPdfHtml, 'text/html', rankPdfFileName.replace(/\.pdf$/i, '.html'))
      .getAs('application/pdf')
      .setName(rankPdfFileName);
  } catch (_rankPdfErr) {
    rankPdfBlob = null;
  }

  // 1. Batch Telegram Publication (Sent as Official PDF Document via sendDocument; NO inline rank list in caption)
  var tgSentChannels = [];
  var tgErrors = [];
  if (shouldSendTg) {
    var tgCfg = parseTelegramConfigSettings(settings);
    var tgTargets = resolveTelegramTargetsForBatch_(tgCfg, isAllBatch ? 'ALL' : targetBatchRaw, false);

    if (tgTargets.length > 0 && getSecureTelegramBotToken()) {
      var tgBotTok = getSecureTelegramBotToken();
      var captionLines = [
        '🏆 <b>OFFICIAL LIVE TEST RESULT (PDF)</b>',
        '📌 <b>Test:</b> ' + escapeTelegramHtml(testTitle) + ' (' + escapeTelegramHtml(catUpper) + ')',
        '🎯 <b>Batch:</b> ' + escapeTelegramHtml(batchDisplay),
        '⏰ <b>Window:</b> ' + escapeTelegramHtml(startLabel + ' → ' + endLabel),
        '👥 <b>Submissions:</b> ' + ranks.length + ' &nbsp;|&nbsp; ✅ <b>Qualified:</b> ' + qualifiedCount + ' (' + passRatePct + '%)',
        '📄 <i>Open the attached Official Rank List PDF for the complete merit sheet.</i>'
      ];
      var tgPdfCaption = captionLines.join('\n').slice(0, 1000);

      for (var t = 0; t < tgTargets.length; t++) {
        var tgt = tgTargets[t];
        var tgSendRes = rankPdfBlob
          ? sendTelegramDocumentPdf_(tgBotTok, tgt.chatId, rankPdfBlob, tgPdfCaption)
          : { success: false, message: 'Live Test Rank List PDF blob unavailable.' };
        if (tgSendRes && tgSendRes.success) {
          tgSentChannels.push(tgt.label + ' (' + tgt.chatId + ')');
        } else {
          tgErrors.push(tgt.label + ': ' + ((tgSendRes && tgSendRes.message) || 'PDF send failed'));
        }
      }
    } else if (!isAllBatch) {
      tgErrors.push('No Telegram channel configured for batch "' + targetBatchRaw + '" or Common fallback.');
    } else {
      tgErrors.push('Common Telegram channel or Bot Token not configured.');
    }
  }

  // 2. Superadmin Email Report (Executive Summary ONLY in body; complete rank sheet ONLY in attached PDF)
  var superadminEmails = shouldSendEmail ? getAllSuperadminEmailsForReports_() : [];
  var emailedTo = [];
  var emailErrors = [];
  var participantEmailedCount = 0;

  if (shouldSendEmail && superadminEmails.length > 0) {
    var subject = '🏆 Live Test Official Result (PDF): ' + testTitle + ' [' + batchDisplay + '] (' + ranks.length + ' Submissions)';
    var superadminSummaryPlain = [
      'LIVE TEST OFFICIAL RESULT & RANK LIST (PDF ATTACHED)',
      'Test: ' + testTitle + ' (' + catUpper + ')',
      'Scheduled Batch: ' + batchDisplay,
      'Window: ' + startLabel + ' -> ' + endLabel,
      'Total Submissions: ' + ranks.length + ' | Qualified: ' + qualifiedCount + ' (' + passRatePct + '%)',
      'Batch Average: ' + avgScoreLabel,
      '',
      'Please open the attached Official Rank List PDF to view the complete merit & rank sheet.'
    ].join('\n');
    var htmlBody = '<div style="font-family:Segoe UI,Arial,sans-serif; color:#0f172a; max-width:660px;">'
      + '<div style="background:linear-gradient(135deg,#1e1b4b,#2563eb,#0d9488);color:#fff;padding:18px 20px;border-radius:10px;margin-bottom:14px;">'
      + '<h2 style="margin:0 0 4px;font-size:18px;">🏆 Official Live Test Result (PDF Attached)</h2>'
      + '<div style="font-size:13px;opacity:0.94;">' + escapeTelegramHtml(testTitle) + ' (' + escapeTelegramHtml(catUpper) + ') • Batch: ' + escapeTelegramHtml(batchDisplay) + '</div>'
      + '</div>'
      + '<table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 12px;"><tr>'
      + '<td style="width:33%;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:10px 12px;"><div style="font-size:10px;font-weight:700;color:#1e40af;text-transform:uppercase;">Submissions</div><div style="font-size:18px;font-weight:800;color:#1d4ed8;margin-top:3px;">' + ranks.length + '</div></td>'
      + '<td style="width:33%;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;padding:10px 12px;"><div style="font-size:10px;font-weight:700;color:#065f46;text-transform:uppercase;">Qualified</div><div style="font-size:18px;font-weight:800;color:#047857;margin-top:3px;">' + qualifiedCount + ' (' + passRatePct + '%)</div></td>'
      + '<td style="width:34%;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;"><div style="font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;">Batch Average</div><div style="font-size:14px;font-weight:800;color:#0f172a;margin-top:5px;">' + escapeTelegramHtml(avgScoreLabel) + '</div></td>'
      + '</tr></table>'
      + '<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:14px 16px;font-size:13px;line-height:1.7;color:#1e293b;">'
      + '<div><strong>Test Window:</strong> ' + escapeTelegramHtml(startLabel + ' → ' + endLabel) + '</div>'
      + '<div style="margin-top:6px;color:#334155;">The complete official merit &amp; rank sheet is exclusively inside the attached <strong>Official Rank List PDF</strong>.</div>'
      + '</div>'
      + '<p style="margin-top:12px; font-size:11px; color:#64748b;">Channel Mode: ' + escapeTelegramHtml(chan.toUpperCase()) + ' • Telegram PDF: ' + escapeTelegramHtml(tgSentChannels.length > 0 ? tgSentChannels.join(', ') : (shouldSendTg ? (tgErrors.join('; ') || 'Not Sent') : 'Email Only')) + '</p>'
      + '</div>';

    for (var se = 0; se < superadminEmails.length; se++) {
      try {
        var saEm = superadminEmails[se];
        var saGreet = buildRoleTaggedGreetingParts_(saEm, 'Superadmin', 'superadmin');
        var mailOpts = {
          to: saEm,
          subject: subject,
          body: saGreet.plainLine + '\n\n' + superadminSummaryPlain,
          htmlBody: saGreet.htmlBanner + htmlBody
        };
        if (rankPdfBlob) mailOpts.attachments = [rankPdfBlob];
        MailApp.sendEmail(mailOpts);
        emailedTo.push(saEm);
      } catch (mailErr) {
        emailErrors.push(superadminEmails[se] + ': ' + mailErr.toString());
      }
    }
  }

  var partPropKey = 'RP_LT_PARTICIPANT_MAIL_' + testId;
  if (shouldSendEmail && ranks.length > 0 && (forceRepublish || !props.getProperty(partPropKey))) {
    try {
      var allUsersRows = getSheetData('USERS') || [];
      var usersByUid = {};
      for (var ui = 0; ui < allUsersRows.length; ui++) {
        var uRow = allUsersRows[ui];
        var uidStr = String(uRow.UserID || '').trim();
        if (uidStr) usersByUid[uidStr] = uRow;
      }
      var partSentEmails = {};
      var partStartMs = Date.now();
      for (var pk = 0; pk < ranks.length; pk++) {
        if ((Date.now() - partStartMs) > 210000) break;
        try {
          if (MailApp.getRemainingDailyQuota() <= 5) break;
        } catch (_pqErr) {}
        var pRow = ranks[pk];
        var pUid = String(pRow.userId || '').trim();
        var uRec = usersByUid[pUid];
        if (!uRec) continue;
        if (String(uRec.Status || 'active').toLowerCase() === 'blocked') continue;
        var pEmail = String(uRec.Email || '').trim().toLowerCase();
        if (!pEmail || pEmail.indexOf('@') === -1 || partSentEmails[pEmail]) continue;
        partSentEmails[pEmail] = true;

        var pName = String(pRow.userName || uRec.Name || 'Student').trim();
        var pGreet = buildRoleTaggedGreetingParts_(pEmail, pName, 'user');
        var pPassed = String(pRow.status || '').toUpperCase() === 'PASSED';
        var scoreMetricRows = isCbtLive
          ? ('<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Marks Obtained</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:800;color:#6d28d9;">' + Number(pRow.marksObtained || 0).toFixed(2) + ' / ' + Number(pRow.totalMarks || 100).toFixed(2) + '</td></tr>'
             + '<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Correct / Wrong</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:700;">' + Math.round(Number(pRow.correctWords || 0)) + ' Correct • ' + Number(pRow.wrongTyped || 0) + ' Wrong</td></tr>')
          : ('<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Net Speed</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:800;color:#1d4ed8;">' + Number(pRow.speedWpm || 0).toFixed(1) + ' WPM</td></tr>'
             + '<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Accuracy</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:800;color:#059669;">' + Number(pRow.accuracy || 0).toFixed(2) + '%</td></tr>');
        var partSubj = '🏆 Live Test Official Result & Rank PDF: ' + testTitle + ' (Your Rank: #' + pRow.rank + ' of ' + ranks.length + ')';
        var partHtml = '<div style="font-family:Segoe UI,Arial,sans-serif; color:#0f172a; max-width:640px;">'
          + pGreet.htmlBanner
          + '<div style="background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#fff;padding:16px 20px;border-radius:10px;margin-bottom:14px;">'
          + '<h2 style="margin:0 0 4px;font-size:17px;">🏆 Official Live Test Scorecard &amp; Rank PDF</h2>'
          + '<div style="font-size:13px;opacity:0.94;">' + escapeTelegramHtml(testTitle) + ' (' + escapeTelegramHtml(catUpper) + ') • Batch: ' + escapeTelegramHtml(batchDisplay) + '</div>'
          + '</div>'
          + '<p style="font-size:14px;color:#0f172a;margin:0 0 10px;">Your live test evaluation has been finalized. Your individual rank summary is below, and the full <strong>Official Rank List PDF</strong> is attached:</p>'
          + '<table style="width:100%;border-collapse:collapse;font-size:13.5px;margin-bottom:12px;">'
          + '<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#eff6ff;"><strong>Your Official Rank</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:800;color:#1e40af;font-size:15px;">#' + pRow.rank + ' out of ' + ranks.length + '</td></tr>'
          + scoreMetricRows
          + '<tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Time Used &amp; Status</strong></td><td style="padding:8px 10px;border:1px solid #e2e8f0;">' + escapeTelegramHtml(pRow.timeUsed || '-') + ' • <strong style="color:' + (pPassed ? '#047857' : '#b91c1c') + ';">' + escapeTelegramHtml(pRow.status || '-') + '</strong></td></tr>'
          + '</table>'
          + '<p style="font-size:12px;color:#64748b;margin-bottom:0;">Keep practicing on RP Skill | Ranjan Pathshala Portal!</p>'
          + '</div>';
        var partMailOpts = {
          to: pEmail,
          subject: partSubj,
          body: pGreet.plainLine + '\n\nLive Test Result Published: ' + testTitle + '\nYour Rank: #' + pRow.rank + ' / ' + ranks.length + '\n\nPlease see the attached Official Rank List PDF.\n\nRP Skill | Ranjan Pathshala',
          htmlBody: partHtml
        };
        if (rankPdfBlob) partMailOpts.attachments = [rankPdfBlob];
        try {
          MailApp.sendEmail(partMailOpts);
          participantEmailedCount++;
        } catch (_pmErr) {}
      }
      props.setProperty(partPropKey, new Date().toISOString());
    } catch (_partLoopErr) {}
  }

  var nowPublishedIso = new Date().toISOString();
  if (shouldSendTg && tgSentChannels.length > 0) {
    props.setProperty(tgPropKey, nowPublishedIso);
    props.setProperty(propKey, nowPublishedIso);
  }
  if (shouldSendEmail && (emailedTo.length > 0 || participantEmailedCount > 0 || ranks.length === 0)) {
    props.setProperty(emPropKey, nowPublishedIso);
  }
  try {
    handleLogActivity({
      userId: 'SYSTEM',
      userName: 'Live Test Rank Publisher',
      userRole: 'SYSTEM',
      activityType: chan === 'telegram' ? 'LIVE_TEST_TELEGRAM_RESENT' : (chan === 'email' ? 'LIVE_TEST_EMAIL_RESENT' : 'LIVE_TEST_RANK_PUBLISHED'),
      details: 'Channel=' + chan.toUpperCase() + ' for "' + testTitle + '" (Batch: ' + batchDisplay + ', ' + ranks.length + ' participants) | Telegram: ' + (tgSentChannels.join(', ') || 'Skipped') + ' | Emails: ' + (emailedTo.length + participantEmailedCount)
    });
  } catch (logErr) {}

  var tgOk = tgSentChannels.length > 0;
  var emOk = (emailedTo.length > 0 || participantEmailedCount > 0 || ranks.length === 0);
  var overallSuccess = chan === 'telegram' ? tgOk : (chan === 'email' ? emOk : (tgOk || emOk));
  var finalMsg = '';
  if (chan === 'telegram') {
    finalMsg = tgOk
      ? ('✅ Live Test Result PDF Sent To Telegram (' + tgSentChannels.join(', ') + ') • ' + ranks.length + ' Participant(s).')
      : ('⚠️ Telegram PDF Send Failed: ' + (tgErrors[0] || 'Check Telegram Bot & Channel Configuration.'));
  } else if (chan === 'email') {
    finalMsg = emOk
      ? ('✅ Live Test Result PDF Sent Via Email • Admin Emails: ' + emailedTo.length + ' • Participant Emails: ' + participantEmailedCount + '.')
      : ('⚠️ Email PDF Send Failed: ' + (emailErrors[0] || 'Check MailApp Quota & Recipient Emails.'));
  } else {
    finalMsg = 'Rank List Published (' + ranks.length + ' Participants). Telegram: ' + (tgSentChannels.length ? tgSentChannels.join(', ') : (tgErrors[0] || 'Paused/Skipped')) + ' | Participant Emails Sent: ' + participantEmailedCount;
  }

  return {
    success: overallSuccess,
    deliveryChannel: chan,
    liveTestId: testId,
    title: testTitle,
    targetBatch: batchDisplay,
    totalParticipants: ranks.length,
    qualifiedCount: qualifiedCount,
    telegramSentChannels: tgSentChannels,
    telegramErrors: tgErrors,
    emailedTo: emailedTo,
    participantEmailedCount: participantEmailedCount,
    emailErrors: emailErrors,
    message: finalMsg
  };
}

function handlePublishLiveTestRankList(payload) {
  payload = payload || {};
  var verifiedRole = String(payload._verifiedUserRole || payload._verifiedRole || '').toLowerCase().trim();
  var isAdminCaller = (verifiedRole === 'admin' || verifiedRole === 'superadmin');
  var forceRepublish = isAdminCaller && Boolean(payload.force === true);
  var telegramOnly = isAdminCaller && Boolean(payload.telegramOnly === true);
  var reqChan = String(payload.deliveryChannel || (telegramOnly ? 'telegram' : 'both')).toLowerCase().trim();
  if (!isAdminCaller || (reqChan !== 'email' && reqChan !== 'telegram' && reqChan !== 'both')) {
    reqChan = telegramOnly ? 'telegram' : 'both';
  }
  var requestedId = String(payload.liveTestId || '').trim();

  var settings = getSheetData('SETTINGS');
  var liveTests = parseScheduledLiveTestsSettings(settings);
  if (requestedId) {
    var found = null;
    for (var i = 0; i < liveTests.length; i++) {
      if (String(liveTests[i].id || '').trim() === requestedId) {
        found = liveTests[i];
        break;
      }
    }
    if (!found) {
      return { success: false, message: 'Scheduled Live Test not found.' };
    }
    var singleRes = publishSingleEndedLiveTestRankList_(found, forceRepublish, reqChan === 'telegram', reqChan);
    if (!isAdminCaller) {
      return {
        success: Boolean(singleRes && (singleRes.success || singleRes.alreadyPublished)),
        alreadyPublished: Boolean(singleRes && singleRes.alreadyPublished)
      };
    }
    return singleRes.skipped
      ? { success: Boolean(singleRes.alreadyPublished), skipped: true, message: singleRes.reason }
      : singleRes;
  }

  var published = [];
  for (var j = 0; j < liveTests.length; j++) {
    var lt = liveTests[j];
    var eMs = lt && lt.endTime ? new Date(lt.endTime).getTime() : 0;
    if (!eMs || isNaN(eMs)) continue;
    var ageMs = Date.now() - eMs;
    if (ageMs >= 0 && ageMs <= 48 * 3600000) {
      var r = publishSingleEndedLiveTestRankList_(lt, forceRepublish, reqChan === 'telegram', reqChan);
      if (r && r.success) published.push(r);
    }
  }
  return {
    success: true,
    deliveryChannel: reqChan,
    publishedCount: published.length,
    message: published.length > 0
      ? ('Published Rank Lists (' + reqChan.toUpperCase() + ') For ' + published.length + ' Ended Live Test(s).')
      : 'No newly ended Live Tests pending rank publication.'
  };
}

function checkAndPublishEndedLiveTestsTrigger() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return;
  try {
    DbConnectionManager.open();
    initSheetsOnce();
    handlePublishLiveTestRankList({ _verifiedUserRole: 'superadmin', force: false });
  } catch (e) {
    Logger.log('checkAndPublishEndedLiveTestsTrigger error: ' + e.toString());
  } finally {
    try { DbConnectionManager.close(); } catch (ce) {}
    try { lock.releaseLock(); } catch (le) {}
  }
}

function ensureLiveTestRankPublishTrigger_() {
  try {
    var triggers = ScriptApp.getProjectTriggers();
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === 'checkAndPublishEndedLiveTestsTrigger') {
        return true;
      }
    }
    ScriptApp.newTrigger('checkAndPublishEndedLiveTestsTrigger')
      .timeBased()
      .everyMinutes(10)
      .create();
    return true;
  } catch (e) {
    return false;
  }
}

function handleUpdateOwnContactBeforeVerify(payload) {
  var actorId = String(payload._verifiedUserId || payload.userId || '').trim();
  var newEmail = String(payload.email || '').toLowerCase().trim();
  var newMobile = String(payload.mobile || '').replace(/[^0-9]/g, '').slice(-10);
  if (!actorId) return { success: false, message: 'User session required.' };

  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  var targetIdx = -1;
  for (var i = 0; i < users.length; i++) {
    var rUid = String(users[i].UserID || '').trim();
    var rEmail = String(users[i].Email || '').toLowerCase().trim();
    if (rUid === actorId) {
      targetIdx = i;
    } else if (newEmail && rEmail === newEmail) {
      return { success: false, message: 'This email address is already registered to another account.' };
    }
  }
  if (targetIdx < 0) return { success: false, message: 'Account record not found.' };

  var u = users[targetIdx];
  var targetRowIdx = targetIdx + 2;
  var curEmail = String(u.Email || '').toLowerCase().trim();
  var curMobile = String(u.Mobile || '').replace(/[^0-9]/g, '').slice(-10);
  var prefs = readUserSettingsFromRow(u, false);

  if (newEmail && newEmail.indexOf('@') !== -1 && newEmail !== curEmail) {
    setRowNamedColumns(userSheet, 'USERS', targetRowIdx, { 'Email': newEmail });
    prefs.emailVerified = false;
    curEmail = newEmail;
    u.Email = newEmail;
  }
  if (newMobile && newMobile.length === 10 && newMobile !== curMobile) {
    setRowNamedColumns(userSheet, 'USERS', targetRowIdx, { 'Mobile': newMobile });
    prefs.mobileVerified = false;
    curMobile = newMobile;
    u.Mobile = newMobile;
  }
  syncUserReadableColumns(userSheet, targetRowIdx, u, prefs);
  invalidateSheetCache('USERS');

  return {
    success: true,
    email: curEmail,
    mobile: curMobile,
    emailVerified: Boolean(prefs.emailVerified),
    mobileVerified: Boolean(prefs.mobileVerified),
    message: 'Contact details updated. Please send & verify OTP now.'
  };
}

function handleSendMobileVerificationOtp(payload) {
  var actorId = String(payload._verifiedUserId || payload.userId || '').trim();
  var mobileInput = String(payload.mobile || '').replace(/[^0-9]/g, '').slice(-10);
  if (!actorId) return { success: false, message: 'User session required.' };

  var userSheet = getOrCreateSheet('USERS');
  var uHeaders = ensureSheetHeadersCached(userSheet, 'USERS');
  var uidColIdx = uHeaders.indexOf('UserID') !== -1 ? uHeaders.indexOf('UserID') : 0;
  var nameColIdx = uHeaders.indexOf('Name') !== -1 ? uHeaders.indexOf('Name') : 1;
  var emailColIdx = uHeaders.indexOf('Email') !== -1 ? uHeaders.indexOf('Email') : 2;
  var mobColIdx = uHeaders.indexOf('Mobile') !== -1 ? uHeaders.indexOf('Mobile') : 3;
  var data = userSheet.getDataRange().getValues();
  var userRow = null;
  var rowIdx = -1;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][uidColIdx] || '').trim() === actorId) {
      userRow = data[i];
      rowIdx = i + 1;
      break;
    }
  }
  if (!userRow) return { success: false, message: 'Account not found.' };

  var existingMobile = String(userRow[mobColIdx] || '').replace(/[^0-9]/g, '').slice(-10);
  var targetMobile = mobileInput.length === 10 ? mobileInput : existingMobile;
  if (targetMobile.length !== 10) {
    return { success: false, message: 'Please enter a valid 10-digit Mobile Number first.' };
  }
  if (mobileInput.length === 10 && mobileInput !== existingMobile) {
    userSheet.getRange(rowIdx, mobColIdx + 1).setValue(mobileInput);
    invalidateSheetCache('USERS');
  }

  var otp = String(Math.floor(100000 + Math.random() * 900000));
  var cache = DbConnectionManager.getCache();
  if (cache) {
    cache.put('MOB_OTP_' + actorId, otp, 600);
    cache.put('WA_OTP_' + actorId, otp, 600);
  }

  var channel = 'email_fallback';
  if (isWhatsAppWebhookConfigured()) {
    var waSent = sendFreeWhatsAppOtpMessage(targetMobile, String(userRow[nameColIdx] || 'Student'), otp, 'Mobile Number Verification');
    if (waSent && waSent.webhookDispatched === true) channel = 'whatsapp';
  }
  if (channel !== 'whatsapp') {
    var userEmail = String(userRow[emailColIdx] || '').toLowerCase().trim();
    sendPortalEmailNotification(
      userEmail,
      'Mobile Number Verification OTP (+91-' + targetMobile + ') — RP Skill | Ranjan Pathshala',
      'Hello ' + String(userRow[nameColIdx] || 'Student') + ',\n\nYou requested Mobile Number verification for +91-' + targetMobile + '.\n\nYour 6-digit Mobile Verification OTP is: ' + otp + '\n\nEnter this OTP in the Mobile Verification box on the portal to confirm +91-' + targetMobile + '.\n\nValid for 10 minutes.\nRP Skill | Ranjan Pathshala'
    );
  }

  return {
    success: true,
    channel: channel,
    mobile: targetMobile,
    message: channel === 'whatsapp'
      ? ('6-digit Mobile OTP sent via WhatsApp to +91-' + targetMobile + '.')
      : ('6-digit Mobile Verification OTP for +91-' + targetMobile + ' has been sent to your registered email (' + String(userRow[2] || '') + ') because WhatsApp gateway is not configured or unreachable.')
  };
}

function handleVerifyMobileOtp(payload) {
  var actorId = String(payload._verifiedUserId || payload.userId || '').trim();
  var code = String(payload.otpCode || payload.code || '').trim();
  var mobileInput = String(payload.mobile || '').replace(/[^0-9]/g, '').slice(-10);
  if (!actorId || !/^\d{6}$/.test(code)) {
    return { success: false, verified: false, message: 'Please enter a valid 6-digit Mobile OTP.' };
  }
  var cache = DbConnectionManager.getCache();
  var mobFailKey = 'OTP_FAIL_MOB_' + actorId;
  var expected = cache ? (cache.get('MOB_OTP_' + actorId) || cache.get('WA_OTP_' + actorId)) : null;
  if (!expected || String(expected).trim() !== code) {
    if (cache) {
      var mTries = (parseInt(cache.get(mobFailKey) || '0', 10) || 0) + 1;
      if (mTries >= 5) {
        cache.removeAll(['MOB_OTP_' + actorId, 'WA_OTP_' + actorId, mobFailKey]);
        return { success: false, verified: false, message: 'Too many wrong OTP attempts. Code expired — please request a fresh code.' };
      }
      cache.put(mobFailKey, String(mTries), 600);
    }
    return { success: false, verified: false, message: 'Invalid or expired Mobile OTP. Please request a fresh code.' };
  }

  var userSheet = getOrCreateSheet('USERS', true);
  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID || '').trim() === actorId) {
      var prefs = readUserSettingsFromRow(users[i], false);
      prefs.mobileVerified = true;
      prefs.mobileVerifiedAt = new Date().toISOString();
      if (prefs.emailVerified) {
        prefs.requiresContactVerification = false;
      }
      if (mobileInput.length === 10) {
        setRowNamedColumns(userSheet, 'USERS', i + 2, { 'Mobile': mobileInput });
        users[i].Mobile = mobileInput;
      }
      syncUserReadableColumns(userSheet, i + 2, users[i], prefs);
      invalidateSheetCache('USERS');
      if (cache) {
        cache.removeAll(['MOB_OTP_' + actorId, 'WA_OTP_' + actorId, mobFailKey, 'SESS_META_' + actorId]);
      }
      return {
        success: true,
        verified: true,
        mobileVerified: true,
        emailVerified: Boolean(prefs.emailVerified),
        mobile: mobileInput.length === 10 ? mobileInput : String(users[i].Mobile || ''),
        message: 'Mobile Number verified successfully!'
      };
    }
  }
  return { success: false, verified: false, message: 'User record not found.' };
}

function handleSendBulkVerificationReminders(payload) {
  var users = getSheetData('USERS');
  var sentCount = 0;
  var pendingCount = 0;
  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    var roleVal = String(u.Role || 'user').toLowerCase().trim();
    if (roleVal === 'admin' || roleVal === 'superadmin' || isPrimarySuperadminEmail(u.Email)) continue;
    var prefs = readUserSettingsFromRow(u, false);
    if (prefs.emailVerified === true && prefs.mobileVerified === true) continue;
    pendingCount++;
    if (sentCount < 45 && u.Email && String(u.Email).indexOf('@') !== -1) {
      var missingList = [];
      if (prefs.emailVerified !== true) missingList.push('Email ID');
      if (prefs.mobileVerified !== true) missingList.push('Mobile Number');
      var ok = sendPortalEmailNotification(
        u.Email,
        'Action Required: Verify Your ' + missingList.join(' & ') + ' — RP Skill | Ranjan Pathshala',
        'Hello ' + String(u.Name || 'Student') + ',\n\nYour ' + missingList.join(' & ') + ' verification is currently pending on RP Skill | Ranjan Pathshala.\n\nPlease sign in to your account and open the "Verify Email & Mobile" prompt on your Dashboard to enter/confirm your details and complete OTP verification.\n\nBest Regards,\nRP Skill | Ranjan Pathshala'
      );
      if (ok) sentCount++;
    }
  }
  return {
    success: true,
    pendingCount: pendingCount,
    sentCount: sentCount,
    message: 'Dispatched ' + sentCount + ' verification reminder email(s) (' + pendingCount + ' pending account(s) detected).'
  };
}

// =========================================================================
// 8. 30-DAY BATCH LEADERBOARD, GOOGLE DRIVE AUDIO STORAGE,
//    SHORTHAND PAD ANNOTATIONS & BATCH VALIDITY MAP
// =========================================================================

function parseBatchValidityMapSettings(settingsData) {
  try {
    var ibSheet = DbConnectionManager.getSheet('INSTITUTE_BATCHES');
    if (ibSheet && ibSheet.getLastRow() >= 1) {
      var tabRows = getSheetData('INSTITUTE_BATCHES') || [];
      var tabMap = {};
      for (var t = 0; t < tabRows.length; t++) {
        var bn = String(tabRows[t].BatchName || '').trim();
        var vd = normalizeSheetDateYmd_(tabRows[t].ValidityDate);
        if (bn && bn !== '-' && vd && vd !== '-') tabMap[bn] = vd;
      }
      return tabMap;
    }
  } catch (bvErr) {}
  var rows = settingsData || getSheetData('SETTINGS');
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].Key || '').toUpperCase().trim() === 'BATCH_VALIDITY_MAP_JSON') {
      var parsed = parseReadableSheetData(rows[i].Value, {});
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    }
  }
  return {};
}

function handleSaveBatchValidityMap(payload) {
  var mapObj = (payload && payload.batchValidityMap && typeof payload.batchValidityMap === 'object')
    ? payload.batchValidityMap
    : {};
  var settings = getSheetData('SETTINGS');
  var batches = parseInstituteBatchesSettings(settings);
  var prevValMap = parseBatchValidityMapSettings(settings);
  var metaMap = parseInstituteBatchesMetaSettings(settings);
  var allowedCi = {};
  for (var bi = 0; bi < batches.length; bi++) {
    var bn = String(batches[bi] || '').trim();
    if (bn) allowedCi[bn.toLowerCase()] = bn;
  }
  var cleanValMap = {};
  var increasedJobs = [];
  for (var bk in mapObj) {
    if (!mapObj.hasOwnProperty(bk)) continue;
    var cleanB = String(bk || '').trim();
    var canon = allowedCi[cleanB.toLowerCase()];
    if (!canon) continue;
    var vd = normalizeSheetDateYmd_(mapObj[bk]);
    if (vd && vd !== '-') {
      cleanValMap[canon] = vd;
      if (!metaMap[canon]) metaMap[canon] = { name: canon };
      var prevVd = normalizeSheetDateYmd_(prevValMap[canon] || metaMap[canon].validityDate || '');
      if (prevVd === '-') prevVd = '';
      metaMap[canon].validityDate = vd;
      if (!prevVd || vd > prevVd) {
        increasedJobs.push({ batchName: canon, oldYmd: prevVd, newYmd: vd });
      }
    }
  }
  for (var mk in metaMap) {
    if (metaMap.hasOwnProperty(mk) && !cleanValMap[mk]) {
      metaMap[mk].validityDate = '';
    }
  }
  writeInstituteBatchesTabular_(batches, cleanValMap, metaMap);
  var extendedUsersCount = 0;
  for (var ji = 0; ji < increasedJobs.length; ji++) {
    extendedUsersCount += syncExtendedBatchValidityToStudentsServer_(
      increasedJobs[ji].batchName,
      increasedJobs[ji].oldYmd,
      increasedJobs[ji].newYmd
    );
  }
  return {
    success: true,
    batchValidityMap: cleanValMap,
    batchMetaMap: metaMap,
    extendedUsersCount: extendedUsersCount,
    message: 'Batch validity schedules saved successfully.' + (extendedUsersCount > 0 ? (' Auto-extended validity for ' + extendedUsersCount + ' enrolled student(s).') : '')
  };
}

function handleUploadAudioToDrive(payload) {
  payload = payload || {};
  var rawData = String(payload.audioDataUrl || payload.base64Data || '').trim();
  var fileName = sanitizeInput(String(payload.fileName || ('Dictation_' + Date.now() + '.mp3')).trim()).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!rawData) {
    return { success: false, message: 'Audio file data is required for Google Drive upload.' };
  }
  if (typeof DriveApp === 'undefined') {
    return { success: false, message: 'Cloud storage service is not authorized yet.' };
  }
  try {
    var mimeType = String(payload.mimeType || 'audio/mpeg').trim();
    var base64Body = rawData;
    var match = rawData.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      mimeType = match[1];
      base64Body = match[2];
    }
    var bytes = Utilities.base64Decode(base64Body);
    var blob = Utilities.newBlob(bytes, mimeType, fileName);
    var folder = getOrCreateDriveMediaSubfolder('Dictation_Audio');
    var file = folder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {}
    var fileId = file.getId();
    var streamUrl = 'https://docs.google.com/uc?export=download&id=' + fileId;
    var previewUrl = 'https://drive.google.com/file/d/' + fileId + '/view';
    handleLogActivity({
      userId: String(payload._verifiedUserId || 'ADMIN'),
      userName: String(payload.requesterName || 'Administrator'),
      activityType: 'DRIVE_AUDIO_UPLOAD',
      details: 'Uploaded dictation audio "' + fileName + '" directly to Google Drive Vault (File ID: ' + fileId + ').'
    });
    return {
      success: true,
      fileId: fileId,
      fileName: fileName,
      streamUrl: streamUrl,
      previewUrl: previewUrl,
      message: 'Audio file uploaded to Google Drive Vault (RP_Skill_Media_Vault/Dictation_Audio) with fast streaming link!'
    };
  } catch (err) {
    return { success: false, message: 'Google Drive audio upload failed: ' + err.toString() };
  }
}

function handleUploadImageToDrive(payload) {
  payload = payload || {};
  var rawData = String(payload.imageDataUrl || payload.base64Data || '').trim();
  var folderName = sanitizeInput(String(payload.folderName || 'Dashboard_Banners').trim()).replace(/[^a-zA-Z0-9_-]/g, '_') || 'Dashboard_Banners';
  var fileName = sanitizeInput(String(payload.fileName || ('Banner_' + Date.now() + '.jpg')).trim()).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!rawData) {
    return { success: false, message: 'Image data is required for Google Drive upload.' };
  }
  if (typeof DriveApp === 'undefined') {
    return { success: false, message: 'Cloud storage service is not authorized yet.' };
  }
  try {
    var mimeType = String(payload.mimeType || 'image/jpeg').trim();
    var base64Body = rawData;
    var match = rawData.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      mimeType = match[1];
      base64Body = match[2];
    }
    var bytes = Utilities.base64Decode(base64Body);
    var blob = Utilities.newBlob(bytes, mimeType, fileName);
    var folder = getOrCreateDriveMediaSubfolder(folderName);
    var file = folder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {}
    var fileId = file.getId();
    var imageUrl = 'https://lh3.googleusercontent.com/d/' + fileId + '=s1600';
    var viewUrl = 'https://drive.google.com/file/d/' + fileId + '/view';
    handleLogActivity({
      userId: String(payload._verifiedUserId || 'ADMIN'),
      userName: String(payload.requesterName || 'Administrator'),
      activityType: 'DRIVE_IMAGE_UPLOAD',
      details: 'Uploaded image "' + fileName + '" to Google Drive (' + folderName + ', File ID: ' + fileId + ').'
    });
    return {
      success: true,
      fileId: fileId,
      fileName: fileName,
      imageUrl: imageUrl,
      viewUrl: viewUrl,
      message: 'Photo uploaded cleanly to Google Drive!'
    };
  } catch (err) {
    return { success: false, message: 'Google Drive image upload failed: ' + err.toString() };
  }
}

function handleUploadFileToDrive(payload) {
  payload = payload || {};
  var rawData = String(payload.fileDataUrl || payload.base64Data || payload.imageDataUrl || payload.audioDataUrl || '').trim();
  var folderName = sanitizeInput(String(payload.folderName || 'Portal_Materials').trim()).replace(/[^a-zA-Z0-9_-]/g, '_') || 'Portal_Materials';
  var fileName = sanitizeInput(String(payload.fileName || ('Material_' + Date.now())).trim()).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!rawData) {
    return { success: false, message: 'File data is required for Google Drive upload.' };
  }
  if (typeof DriveApp === 'undefined') {
    return { success: false, message: 'Cloud storage service is not authorized yet.' };
  }
  try {
    var mimeType = String(payload.mimeType || 'application/octet-stream').trim();
    var base64Body = rawData;
    var match = rawData.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      mimeType = match[1];
      base64Body = match[2];
    }
    var bytes = Utilities.base64Decode(base64Body);
    var blob = Utilities.newBlob(bytes, mimeType, fileName);
    var folder = getOrCreateDriveMediaSubfolder(folderName);
    var file = folder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {}
    var fileId = file.getId();
    var isImg = mimeType.toLowerCase().indexOf('image/') === 0;
    var isAud = mimeType.toLowerCase().indexOf('audio/') === 0;
    var previewUrl = 'https://drive.google.com/file/d/' + fileId + '/preview';
    var viewUrl = 'https://drive.google.com/file/d/' + fileId + '/view';
    var streamUrl = 'https://docs.google.com/uc?export=download&id=' + fileId;
    var imageUrl = 'https://lh3.googleusercontent.com/d/' + fileId + '=s1600';
    var resolvedUrl = isImg ? imageUrl : (isAud ? streamUrl : previewUrl);
    handleLogActivity({
      userId: String(payload._verifiedUserId || 'ADMIN'),
      userName: String(payload.requesterName || 'Administrator'),
      activityType: 'DRIVE_FILE_UPLOAD',
      details: 'Uploaded file "' + fileName + '" (' + mimeType + ') to Google Drive Vault (' + folderName + ', File ID: ' + fileId + ').'
    });
    return {
      success: true,
      fileId: fileId,
      fileName: fileName,
      mimeType: mimeType,
      url: resolvedUrl,
      previewUrl: previewUrl,
      viewUrl: viewUrl,
      streamUrl: streamUrl,
      imageUrl: imageUrl,
      message: 'File uploaded to Google Drive Vault (RP_Skill_Media_Vault/' + folderName + ')!'
    };
  } catch (err) {
    return { success: false, message: 'Google Drive file upload failed: ' + err.toString() };
  }
}

function handleSaveParentDetails(payload) {
  payload = payload || {};
  var actorId = String(payload._verifiedUserId || payload.userId || '').trim();
  if (!actorId) return { success: false, message: 'User session required to save Parent/Guardian details.' };

  var parentName = sanitizeInput(String(payload.parentName || '').trim());
  var parentMobile = String(payload.parentMobile || '').replace(/[^0-9]/g, '').slice(-10);
  var parentEmail = String(payload.parentEmail || '').toLowerCase().trim();
  if (parentMobile && parentMobile.length !== 10) {
    return { success: false, message: 'Parent Mobile Number must be 10 digits (or leave blank to use your own details).' };
  }

  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID || '').trim() === actorId) {
      var prefs = readUserSettingsFromRow(users[i], false);
      prefs.parentName = parentName;
      prefs.parentMobile = parentMobile;
      prefs.parentEmail = parentEmail;
      if (payload.weeklyOptIn !== undefined) prefs.parentWeeklyOptIn = Boolean(payload.weeklyOptIn);
      var uName = String(users[i].Name || '');
      var uEmail = String(users[i].Email || '');
      var uMob = (users[i].Mobile && String(users[i].Mobile) !== '-') ? String(users[i].Mobile) : '';
      syncUserReadableColumns(userSheet, i + 2, users[i], prefs);
      invalidateSheetCache('USERS');
      return {
        success: true,
        parentName: parentName || uName,
        parentMobile: parentMobile || uMob,
        parentEmail: parentEmail || uEmail,
        parentIsFallback: !(parentName || parentMobile || parentEmail),
        message: (parentName || parentMobile || parentEmail)
          ? 'Parent / Guardian details saved successfully to Google Sheets!'
          : 'Parent details cleared — defaulting to your own Student details.'
      };
    }
  }
  return { success: false, message: 'User account not found.' };
}

function handleGetBatchLeaderboard(payload) {
  payload = payload || {};
  var daysWindow = Math.min(365, Math.max(1, parseInt(payload.daysWindow || 30, 10) || 30));
  var requestedBatch = String(payload.batch || payload.batchName || '').trim();
  var cutoffMs = Date.now() - (daysWindow * 24 * 60 * 60 * 1000);
  var callerId = String(payload._verifiedUserId || payload.userId || '').trim();
  var callerRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isCallerAdmin = (callerRole === 'admin' || callerRole === 'superadmin');

  var users = getSheetData('USERS');
  var todayYmd = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  var userMap = {};
  var batchesSet = {};
  var callerBatches = [];
  for (var u = 0; u < users.length; u++) {
    var usr = users[u];
    var uid = String(usr.UserID || '').trim();
    if (!uid) continue;
    var uRoleLow = String(usr.Role || 'user').toLowerCase().trim();
    var uPrefs = readUserSettingsFromRow(usr, false);
    var uBatchList = String(usr.Batch || 'RP-Trail').split(',').map(function(b) {
      var t = b.trim();
      if (!t || t === '-' || t.toLowerCase() === 'general batch' || t.toLowerCase() === 'free tier') return 'RP-Trail';
      return t;
    }).filter(Boolean);
    if (!uBatchList.length) uBatchList = ['RP-Trail'];

    // Hide expired paid batches from Leaderboard for non-admin accounts whose batch/membership validity has ended
    if (uRoleLow !== 'admin' && uRoleLow !== 'superadmin') {
      var batchValidStr = normalizeSheetDateYmd_((usr.BatchValidUntil && usr.BatchValidUntil !== '-') ? usr.BatchValidUntil : (uPrefs.enrollmentValidUntil || ''));
      var memValidStr = normalizeSheetDateYmd_((usr.MembershipValidUntil && usr.MembershipValidUntil !== '-') ? usr.MembershipValidUntil : (uPrefs.membershipValidUntil || ''));
      var hasActiveMember = (uRoleLow === 'member') && (!memValidStr || !/^\d{4}-\d{2}-\d{2}$/.test(memValidStr) || memValidStr >= todayYmd);
      var isBatchExpired = Boolean(batchValidStr && /^\d{4}-\d{2}-\d{2}$/.test(batchValidStr) && batchValidStr < todayYmd);
      if (isBatchExpired && !hasActiveMember) {
        uBatchList = ['RP-Trail'];
      }
    }

    uBatchList.forEach(function(b) { batchesSet[b] = true; });
    if (uid === callerId) {
      callerBatches = uBatchList.slice();
    }
    userMap[uid] = {
      userId: uid,
      name: String(usr.Name || uid),
      role: uRoleLow,
      batches: uBatchList
    };
  }

  // Strictly scope non-admin callers to their own active (non-expired) enrolled batch(es),
  // and for admins restrict dropdown batches strictly to INSTITUTE_BATCHES + RP-Trail
  var allowedBatchesLower = null;
  if (!isCallerAdmin) {
    if (!callerBatches.length) callerBatches = ['RP-Trail'];
    allowedBatchesLower = callerBatches.map(function(b) { return b.toLowerCase(); });
    batchesSet = {};
    callerBatches.forEach(function(b) { batchesSet[b] = true; });
  } else {
    batchesSet = { 'RP-Trail': true };
    var officialBatches = parseInstituteBatchesSettings(getSheetData('SETTINGS'));
    for (var obIdx = 0; obIdx < officialBatches.length; obIdx++) {
      var obName = String(officialBatches[obIdx] || '').trim();
      if (obName && obName.toLowerCase() !== 'general batch' && obName.toLowerCase() !== 'free tier') {
        batchesSet[obName] = true;
      }
    }
  }

  var history = getSheetData('TEST_HISTORY');
  var aggByBatchUser = {};

  for (var i = 0; i < history.length; i++) {
    var row = history[i];
    if (!row || !row.UserID) continue;
    var rawDate = row.Date || row.Timestamp || '';
    var rowMs = new Date(rawDate).getTime();
    if (isNaN(rowMs) || rowMs < cutoffMs) continue;

    var hUid = String(row.UserID).trim();
    var uInfo = userMap[hUid] || { userId: hUid, name: String(row.UserName || hUid), role: 'user', batches: ['RP-Trail'] };
    var wpm = parseFloat(row.NetSpeed || row.WPM || row.GrossSpeed || 0) || 0;
    var acc = parseFloat(row.AccuracyPercentage !== undefined ? row.AccuracyPercentage : (row.Accuracy || 0)) || 0;
    if (wpm <= 0 && acc <= 0) continue;

    var userBatches = uInfo.batches;
    for (var bIdx = 0; bIdx < userBatches.length; bIdx++) {
      var bName = userBatches[bIdx];
      if (allowedBatchesLower && allowedBatchesLower.indexOf(bName.toLowerCase()) === -1) {
        continue;
      }
      if (requestedBatch && requestedBatch !== 'ALL' && bName.toLowerCase() !== requestedBatch.toLowerCase()) {
        continue;
      }
      var compositeKey = bName + '::' + hUid;
      if (!aggByBatchUser[compositeKey]) {
        aggByBatchUser[compositeKey] = {
          userId: hUid,
          userName: uInfo.name,
          batch: bName,
          testsCount: 0,
          totalWpm: 0,
          totalAcc: 0,
          bestWpm: 0,
          bestAcc: 0,
          lastTestDate: ''
        };
      }
      var bucket = aggByBatchUser[compositeKey];
      bucket.testsCount += 1;
      bucket.totalWpm += wpm;
      bucket.totalAcc += acc;
      if (wpm > bucket.bestWpm) bucket.bestWpm = wpm;
      if (acc > bucket.bestAcc) bucket.bestAcc = acc;
      if (!bucket.lastTestDate || rowMs > new Date(bucket.lastTestDate).getTime()) {
        bucket.lastTestDate = String(rawDate);
      }
    }
  }

  var grouped = {};
  var flatLeaderboard = [];
  for (var key in aggByBatchUser) {
    if (!aggByBatchUser.hasOwnProperty(key)) continue;
    var rec = aggByBatchUser[key];
    var avgWpm = Math.round((rec.totalWpm / rec.testsCount) * 10) / 10;
    var avgAcc = Math.round((rec.totalAcc / rec.testsCount) * 10) / 10;
    var score = Math.round(((avgAcc * 0.55) + (Math.min(120, avgWpm) * 0.45)) * 100) / 100;
    if (!grouped[rec.batch]) grouped[rec.batch] = [];
    var rowItem = {
      userId: rec.userId,
      name: rec.userName,
      userName: rec.userName,
      batch: rec.batch,
      testsCount: rec.testsCount,
      avgWpm: avgWpm,
      avgAcc: avgAcc,
      avgAccuracy: avgAcc,
      bestWpm: Math.round(rec.bestWpm * 10) / 10,
      bestAccuracy: Math.round(rec.bestAcc * 10) / 10,
      compositeScore: score,
      lastTestDate: rec.lastTestDate
    };
    grouped[rec.batch].push(rowItem);
    flatLeaderboard.push(rowItem);
  }

  var sortFn = function(a, b) {
    if (b.compositeScore !== a.compositeScore) return b.compositeScore - a.compositeScore;
    if (b.avgAccuracy !== a.avgAccuracy) return b.avgAccuracy - a.avgAccuracy;
    if (b.avgWpm !== a.avgWpm) return b.avgWpm - a.avgWpm;
    return b.testsCount - a.testsCount;
  };

  var rankingsByBatch = {};
  for (var batchKey in grouped) {
    if (!grouped.hasOwnProperty(batchKey)) continue;
    grouped[batchKey].sort(sortFn);
    rankingsByBatch[batchKey] = grouped[batchKey].map(function(entry, idx) {
      entry.rank = idx + 1;
      return entry;
    });
  }

  flatLeaderboard.sort(sortFn);
  var leaderboard = flatLeaderboard.map(function(entry, idx) {
    return {
      rank: idx + 1,
      userId: entry.userId,
      name: entry.name,
      userName: entry.userName,
      batch: entry.batch,
      testsCount: entry.testsCount,
      avgWpm: entry.avgWpm,
      avgAcc: entry.avgAcc,
      avgAccuracy: entry.avgAccuracy,
      bestWpm: entry.bestWpm,
      bestAccuracy: entry.bestAccuracy,
      compositeScore: entry.compositeScore,
      lastTestDate: entry.lastTestDate
    };
  });

  return {
    success: true,
    daysWindow: daysWindow,
    batches: Object.keys(batchesSet).sort(),
    leaderboard: leaderboard,
    rankingsByBatch: rankingsByBatch,
    generatedAt: new Date().toISOString()
  };
}

function readShorthandAnnotationsMap_() {
  var map = {};
  try {
    var rows = getSheetData('SHORTHAND_ANNOTATIONS');
    if (rows && rows.length > 0) {
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        var pk = String(row.PadKey || '').trim();
        if (!pk || pk === '-') continue;
        var remarks = String(row.Remarks && row.Remarks !== '-' ? row.Remarks : '');
        var revName = String(row.ReviewerName && row.ReviewerName !== '-' ? row.ReviewerName : 'Faculty');
        var rawStrokesStr = String(row.StrokesJson && row.StrokesJson !== '-' ? row.StrokesJson : '');
        var parsedStrokes = [];
        if (rawStrokesStr) {
          try {
            var tmpSt = JSON.parse(rawStrokesStr);
            if (Array.isArray(tmpSt)) parsedStrokes = tmpSt;
          } catch (_psErr) {}
        }
        map[pk] = {
          padKey: pk,
          padId: String(row.PadID && row.PadID !== '-' ? row.PadID : ''),
          testId: String(row.TestID && row.TestID !== '-' ? row.TestID : ''),
          studentId: String(row.StudentID && row.StudentID !== '-' ? row.StudentID : ''),
          reviewerId: String(row.ReviewerID && row.ReviewerID !== '-' ? row.ReviewerID : ''),
          reviewerName: revName,
          AnnotatedBy: revName,
          reviewerRole: String(row.ReviewerRole && row.ReviewerRole !== '-' ? row.ReviewerRole : 'monitor'),
          overlayUrl: String(row.OverlayUrl && row.OverlayUrl !== '-' ? row.OverlayUrl : ''),
          remarks: remarks,
          FeedbackNote: remarks,
          strokesCount: Number(row.StrokesCount || 0) || 0,
          strokes: parsedStrokes,
          StrokesJson: rawStrokesStr,
          annotationSummary: String(row.AnnotationSummary && row.AnnotationSummary !== '-' ? row.AnnotationSummary : ''),
          pinNotes: [],
          updatedAt: String(row.UpdatedAt && row.UpdatedAt !== '-' ? row.UpdatedAt : '')
        };
      }
      if (Object.keys(map).length > 0) return map;
    }
  } catch (saErr) {}
  var settings = getSheetData('SETTINGS');
  for (var i = 0; i < settings.length; i++) {
    if (String(settings[i].Key || '').toUpperCase().trim() === 'SHORTHAND_PAD_ANNOTATIONS_JSON') {
      var leg = parseReadableSheetData(settings[i].Value, {});
      if (leg && typeof leg === 'object' && !Array.isArray(leg)) return leg;
    }
  }
  return map;
}

function handleSaveShorthandPadAnnotation(payload) {
  payload = payload || {};
  var actorId = String(payload._verifiedUserId || '').trim();
  var actorRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  var padKey = String(payload.padKey || payload.testResultId || payload.padId || payload.testId || '').trim();
  if (!padKey) {
    return { success: false, message: 'Pad or Test ID is required to save annotations.' };
  }
  // Resolve authoritative owner & batch from stored records instead of trusting client-supplied studentId
  var resolvedOwnerId = '';
  var resolvedBatchesLower = [];
  try {
    var padsRows = getSheetData('SHORTHAND_PADS') || [];
    for (var pi = 0; pi < padsRows.length; pi++) {
      var pRow = padsRows[pi];
      var pId = String(pRow.PadID || pRow.padId || '').trim();
      var pTestId = String(pRow.TestID || pRow.testId || '').trim();
      if ((pId && pId === padKey) || (pTestId && pTestId === padKey) || (payload.padId && pId === String(payload.padId).trim())) {
        resolvedOwnerId = String(pRow.UserID || pRow.userId || '').trim();
        resolvedBatchesLower = String(pRow.Batch || pRow.batch || '').split(',').map(function(b) { return b.trim().toLowerCase(); }).filter(Boolean);
        break;
      }
    }
    if (!resolvedOwnerId) {
      var histRows = getSheetData('TEST_HISTORY') || [];
      for (var hi = 0; hi < histRows.length; hi++) {
        var hRow = histRows[hi];
        var hId = String(hRow.HistoryID || hRow.ID || hRow.TestID || '').trim();
        if (hId && (hId === padKey || (payload.testResultId && hId === String(payload.testResultId).trim()))) {
          resolvedOwnerId = String(hRow.UserID || hRow.userId || '').trim();
          resolvedBatchesLower = String(hRow.Batch || hRow.batch || '').split(',').map(function(b) { return b.trim().toLowerCase(); }).filter(Boolean);
          break;
        }
      }
    }
  } catch (lookupErr) {}

  var targetStudentId = resolvedOwnerId || (isStaff ? String(payload.studentId || '').trim() : '');
  var isOwner = Boolean(actorId && resolvedOwnerId && actorId === resolvedOwnerId);
  var isMonitor = false;
  if (!isStaff && !isOwner && actorId) {
    var monitoredList = getMonitoredBatchesForUserId(actorId).map(function(b) { return String(b || '').trim().toLowerCase(); }).filter(Boolean);
    if (monitoredList.length > 0 && resolvedBatchesLower.length > 0) {
      isMonitor = resolvedBatchesLower.some(function(b) { return monitoredList.indexOf(b) !== -1; });
    }
  }
  if (!isStaff && !isMonitor && !isOwner) {
    return { success: false, unauthorized: true, message: 'Forbidden: Only Admins, the assigned Batch Monitor, or the verified pad owner can annotate this shorthand pad.' };
  }
  var overlayUrl = '';
  if (payload.overlayDataUrl && String(payload.overlayDataUrl).indexOf('data:image/') === 0) {
    overlayUrl = saveShorthandPadImageToDriveOrSheet(payload.overlayDataUrl, 'ANN_' + padKey, actorId);
  } else if (payload.overlayUrl) {
    overlayUrl = String(payload.overlayUrl).trim();
  }
  var cleanRemarks = sanitizeInput(String(payload.feedbackNote || payload.remarks || '').trim()).slice(0, 1000);
  var reviewerLabel = sanitizeInput(String(payload.annotatedBy || payload.reviewerName || payload.requesterName || actorId));
  var nowIso = new Date().toISOString();
  var rawStrokesArr = Array.isArray(payload.strokes) ? payload.strokes.slice(0, 250) : [];
  var strokesJsonVal = '';
  if (rawStrokesArr.length > 0) {
    try {
      strokesJsonVal = safeSheetCellValue(JSON.stringify(rawStrokesArr), 42000);
    } catch (_stSerErr) {
      strokesJsonVal = '';
    }
  }
  var savedObj = {
    padKey: padKey,
    padId: String(payload.padId || ''),
    testId: String(payload.testResultId || payload.testId || ''),
    studentId: targetStudentId || actorId,
    reviewerId: actorId,
    reviewerName: reviewerLabel,
    AnnotatedBy: reviewerLabel,
    reviewerRole: isStaff ? actorRole : (isMonitor ? 'monitor' : 'student'),
    overlayUrl: overlayUrl,
    remarks: cleanRemarks,
    FeedbackNote: cleanRemarks,
    strokesCount: Number(payload.strokesCount || rawStrokesArr.length) || 0,
    strokes: rawStrokesArr,
    StrokesJson: strokesJsonVal,
    annotationSummary: sanitizeInput(String(payload.annotationSummary || '').trim()).slice(0, 400),
    pinNotes: [],
    updatedAt: nowIso
  };
  var map = readShorthandAnnotationsMap_();
  map[padKey] = savedObj;
  var rows = [];
  for (var mk in map) {
    if (!map.hasOwnProperty(mk) || !map[mk]) continue;
    var it = map[mk];
    var rowStrokesStr = it.StrokesJson || (Array.isArray(it.strokes) && it.strokes.length ? safeSheetCellValue(JSON.stringify(it.strokes.slice(0, 250)), 42000) : '');
    rows.push({
      'PadKey': mk,
      'PadID': it.padId || '-',
      'TestID': it.testId || '-',
      'StudentID': it.studentId || '-',
      'ReviewerID': it.reviewerId || '-',
      'ReviewerName': it.reviewerName || it.AnnotatedBy || '-',
      'ReviewerRole': it.reviewerRole || 'monitor',
      'OverlayUrl': it.overlayUrl || '-',
      'Remarks': it.remarks || it.FeedbackNote || '-',
      'StrokesCount': Number(it.strokesCount || 0) || 0,
      'AnnotationSummary': it.annotationSummary || '-',
      'UpdatedAt': it.updatedAt || nowIso,
      'StrokesJson': rowStrokesStr || '-'
    });
  }
  replaceSheetTabularRows('SHORTHAND_ANNOTATIONS', rows);
  removeSettingsKey('SHORTHAND_PAD_ANNOTATIONS_JSON');
  return {
    success: true,
    annotation: savedObj,
    message: 'Shorthand pad annotation & mentor notes saved!'
  };
}

function handleGetShorthandPadAnnotations(payload) {
  payload = payload || {};
  var actorId = String(payload._verifiedUserId || '').trim();
  var actorRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  var isMonitor = !isStaff && actorId ? (getMonitoredBatchesForUserId(actorId).length > 0) : false;
  var lookupKeys = [
    String(payload.padKey || '').trim(),
    String(payload.testResultId || '').trim(),
    String(payload.padId || '').trim(),
    String(payload.testId || '').trim()
  ].filter(Boolean);
  var map = readShorthandAnnotationsMap_();
  if (lookupKeys.length > 0) {
    var matched = null;
    for (var k = 0; k < lookupKeys.length; k++) {
      if (map[lookupKeys[k]]) {
        matched = map[lookupKeys[k]];
        break;
      }
    }
    if (matched) {
      if (!isStaff && !isMonitor && actorId && matched.studentId && String(matched.studentId) !== actorId && String(matched.reviewerId || '') !== actorId) {
        return { success: true, annotation: null, annotations: [] };
      }
      if (!matched.FeedbackNote) matched.FeedbackNote = matched.remarks || '';
      if (!matched.AnnotatedBy) matched.AnnotatedBy = matched.reviewerName || 'Faculty';
    }
    return {
      success: true,
      annotation: matched || null,
      annotations: matched ? [matched] : []
    };
  }
  var allList = [];
  var filteredMap = {};
  for (var mk in map) {
    if (map.hasOwnProperty(mk) && map[mk]) {
      var item = map[mk];
      if (!isStaff && !isMonitor && actorId) {
        if (String(item.studentId || '') !== actorId && String(item.reviewerId || '') !== actorId) {
          continue;
        }
      }
      if (!item.FeedbackNote) item.FeedbackNote = item.remarks || '';
      if (!item.AnnotatedBy) item.AnnotatedBy = item.reviewerName || 'Faculty';
      allList.push(item);
      filteredMap[mk] = item;
    }
  }
  return { success: true, annotations: allList, annotationsMap: (isStaff || isMonitor) ? map : filteredMap };
}

// =========================================================================
// BATCH FEE & MEMBER ALL-ACCESS PASS FEE SYSTEM (UPI/QR + FEE LEDGER)
// =========================================================================
function inferFeeBillingCycleLabel(rawCycle, rawName, validityDays) {
  var c = String(rawCycle || '').trim();
  if (c) {
    var cLow = c.toLowerCase();
    if (cLow.indexOf('till batch') !== -1 || cLow.indexOf('batch validity') !== -1 || cLow.indexOf('till validity') !== -1) {
      return 'Till Batch Validity';
    }
    return c;
  }
  var nm = String(rawName || '').toLowerCase();
  if (nm.indexOf('till batch') !== -1 || nm.indexOf('batch validity') !== -1 || nm.indexOf('till validity') !== -1) {
    return 'Till Batch Validity';
  }
  var d = parseInt(validityDays || 0, 10) || 0;
  if (nm.indexOf('month') !== -1 || d === 28 || d === 30 || d === 31) return 'Monthly';
  if (nm.indexOf('quarter') !== -1 || nm.indexOf('3 month') !== -1 || d === 90 || d === 91 || d === 92) return 'Quarterly';
  if (nm.indexOf('half') !== -1 || nm.indexOf('6 month') !== -1 || d === 180 || d === 182 || d === 183) return 'Half-Yearly';
  if (nm.indexOf('annual') !== -1 || nm.indexOf('year') !== -1 || nm.indexOf('12 month') !== -1 || d >= 360) return 'Annual';
  return 'Custom';
}

function resolveBatchValidityDateServer_(batchName, settingsData) {
  var target = String(batchName || '').trim().toLowerCase();
  if (!target || target === 'rp-trail') return '';
  var vMap = parseBatchValidityMapSettings(settingsData);
  for (var vk in vMap) {
    if (vMap.hasOwnProperty(vk) && String(vk || '').trim().toLowerCase() === target) {
      var ymd = normalizeSheetDateYmd_(vMap[vk]);
      if (ymd && ymd !== '-') return ymd;
    }
  }
  var metaMap = parseInstituteBatchesMetaSettings(settingsData);
  for (var mk in metaMap) {
    if (metaMap.hasOwnProperty(mk) && String(mk || '').trim().toLowerCase() === target) {
      var mYmd = normalizeSheetDateYmd_(metaMap[mk] && metaMap[mk].validityDate);
      if (mYmd && mYmd !== '-') return mYmd;
    }
  }
  return '';
}

function computeDaysUntilYmdServer_(ymd) {
  var clean = normalizeSheetDateYmd_(ymd);
  if (!clean || clean === '-' || !/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 0;
  var endMs = new Date(clean + 'T23:59:59').getTime();
  if (isNaN(endMs)) return 0;
  return Math.max(1, Math.ceil((endMs - Date.now()) / 86400000));
}

function normalizeMemberBillingOptionsServer(mp, fallbackIdx) {
  var rawOpts = Array.isArray(mp.billingOptions) ? mp.billingOptions : (Array.isArray(mp.plans) ? mp.plans : []);
  var clean = [];
  for (var i = 0; i < rawOpts.length; i++) {
    var opt = rawOpts[i] || {};
    var amt = Math.max(0, Number(opt.amount !== undefined ? opt.amount : (opt.fee !== undefined ? opt.fee : 0)) || 0);
    var vDays = Math.max(1, parseInt(opt.validityDays || 30, 10) || 30);
    var label = sanitizeInput(String(opt.label || opt.name || '').trim()).slice(0, 60);
    var cycle = sanitizeInput(inferFeeBillingCycleLabel(opt.cycle, label, vDays)).slice(0, 32);
    if (!label) label = cycle === 'Custom' ? ('Option ' + (i + 1)) : cycle;
    var note = sanitizeInput(String(opt.note || opt.description || '').trim()).slice(0, 200);
    clean.push({
      id: sanitizeInput(String(opt.id || ('mo-' + (fallbackIdx || 0) + '-' + (i + 1)))),
      cycle: cycle,
      label: label,
      amount: amt,
      validityDays: vDays,
      note: note,
      allowInstallments: Boolean(opt.allowInstallments),
      installmentCount: Math.max(2, Math.min(4, parseInt(opt.installmentCount || 2, 10) || 2)),
      firstInstallmentPercent: Math.max(20, Math.min(80, parseInt(opt.firstInstallmentPercent || 50, 10) || 50))
    });
  }
  if (!clean.length) {
    var baseAmt = Math.max(0, Number(mp.amount !== undefined ? mp.amount : (mp.fee !== undefined ? mp.fee : 0)) || 0);
    var baseDays = Math.max(1, parseInt(mp.validityDays || 365, 10) || 365);
    var baseCycle = inferFeeBillingCycleLabel(mp.cycle, mp.name, baseDays);
    clean.push({
      id: 'mo-' + (fallbackIdx || 0) + '-1',
      cycle: baseCycle,
      label: baseCycle === 'Custom' ? 'Standard' : baseCycle,
      amount: baseAmt,
      validityDays: baseDays,
      note: '',
      allowInstallments: Boolean(mp.allowInstallments),
      installmentCount: 2,
      firstInstallmentPercent: Math.max(20, Math.min(80, parseInt(mp.firstInstallmentPercent || 50, 10) || 50))
    });
  }
  return clean;
}

function writeFeeConfigTabular_(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  var nowIso = cfg.updatedAt || new Date().toISOString();
  upsertSettingsScalarMap({
    'FEE_UPI_ID': cfg.upiId || '-',
    'FEE_PAYEE_NAME': cfg.payeeName || 'RP Skill | Ranjan Pathshala',
    'FEE_QR_URL': cfg.qrImageUrl || '-',
    'FEE_INSTRUCTIONS': cfg.paymentInstructions || '-',
    'FEE_MEMBER_FEE': Number(cfg.memberFee || 0) || 0,
    'FEE_MEMBER_DAYS': parseInt(cfg.memberValidityDays || 365, 10) || 365,
    'FEE_MEMBER_DESC': cfg.memberDescription || '-',
    'FEE_CONFIG_UPDATED_AT': nowIso
  });

  var planRows = [];
  var batchPlansObj = (cfg.batchPlans && typeof cfg.batchPlans === 'object') ? cfg.batchPlans : {};
  for (var bName in batchPlansObj) {
    if (!batchPlansObj.hasOwnProperty(bName)) continue;
    var bpList = Array.isArray(batchPlansObj[bName]) ? batchPlansObj[bName] : [];
    for (var bi = 0; bi < bpList.length; bi++) {
      var bp = bpList[bi] || {};
      var bpModsStr = Array.isArray(bp.allowedModules)
        ? (bp.allowedModules.indexOf('none') !== -1 ? 'NONE' : (bp.allowedModules.length > 0 && bp.allowedModules.length < 7 ? bp.allowedModules.join(', ') : 'ALL'))
        : (String(bp.allowedModules || '').trim() || 'ALL');
      planRows.push({
        'PlanID': String(bp.id || ('bp-' + bName.replace(/[^a-zA-Z0-9]/g, '') + '-' + (bi + 1))),
        'PlanCategory': 'BATCH',
        'BatchOrPlanName': bName,
        'OptionID': String(bp.id || ('bp-opt-' + (bi + 1))),
        'Cycle': String(bp.cycle || 'Monthly'),
        'OptionLabel': String(bp.name || 'Standard Plan'),
        'Amount': Number(bp.amount || 0) || 0,
        'ValidityDays': parseInt(bp.validityDays || 30, 10) || 30,
        'AllowInstallments': bp.allowInstallments ? 'Yes' : 'No',
        'InstallmentCount': parseInt(bp.installmentCount || 2, 10) || 2,
        'FirstInstallmentPercent': parseInt(bp.firstInstallmentPercent || 50, 10) || 50,
        'AccessScope': 'BATCH_ONLY',
        'IncludedBatches': bName,
        'IncludeUpcoming': 'No',
        'AllowedModules': bpModsStr,
        'Description': String(bp.note || bp.description || '-'),
        'UpdatedAt': nowIso
      });
    }
  }
  var memPlansArr = Array.isArray(cfg.memberPlans) ? cfg.memberPlans : [];
  for (var mi = 0; mi < memPlansArr.length; mi++) {
    var mp = memPlansArr[mi] || {};
    var mOpts = Array.isArray(mp.billingOptions) && mp.billingOptions.length > 0
      ? mp.billingOptions
      : [{ id: 'mo-' + (mi + 1) + '-1', cycle: inferFeeBillingCycleLabel('', 'Annual', mp.validityDays || 365), label: 'Standard', amount: mp.amount || 0, validityDays: mp.validityDays || 365, note: '', allowInstallments: false, installmentCount: 2, firstInstallmentPercent: 50 }];
    var mBatchesStr = Array.isArray(mp.includedBatches) ? mp.includedBatches.join(', ') : String(mp.includedBatches || '');
    var mModulesStr = Array.isArray(mp.allowedModules)
      ? (mp.allowedModules.indexOf('none') !== -1 ? 'NONE' : (mp.allowedModules.length > 0 && mp.allowedModules.length < 7 ? mp.allowedModules.join(', ') : 'ALL'))
      : (String(mp.allowedModules || '').trim() || 'ALL');
    for (var oi = 0; oi < mOpts.length; oi++) {
      var opt = mOpts[oi] || {};
      planRows.push({
        'PlanID': String(mp.id || ('mp-' + (mi + 1))),
        'PlanCategory': 'MEMBER',
        'BatchOrPlanName': String(mp.name || ('Member Pass ' + (mi + 1))),
        'OptionID': String(opt.id || ('mo-' + (mi + 1) + '-' + (oi + 1))),
        'Cycle': String(opt.cycle || 'Annual'),
        'OptionLabel': String(opt.label || opt.cycle || 'Standard'),
        'Amount': Number(opt.amount || 0) || 0,
        'ValidityDays': parseInt(opt.validityDays || 365, 10) || 365,
        'AllowInstallments': opt.allowInstallments ? 'Yes' : 'No',
        'InstallmentCount': parseInt(opt.installmentCount || 2, 10) || 2,
        'FirstInstallmentPercent': parseInt(opt.firstInstallmentPercent || 50, 10) || 50,
        'AccessScope': String(mp.accessScope || 'ALL_PAST_CURRENT_UPCOMING'),
        'IncludedBatches': mBatchesStr || '-',
        'IncludeUpcoming': mp.includeUpcoming ? 'Yes' : 'No',
        'AllowedModules': mModulesStr || 'ALL',
        'Description': String(opt.note || mp.description || '-'),
        'UpdatedAt': nowIso
      });
    }
  }
  replaceSheetTabularRows('FEE_PLANS', planRows);

  var couponRows = [];
  var couponsArr = Array.isArray(cfg.coupons) ? cfg.coupons : [];
  for (var ci = 0; ci < couponsArr.length; ci++) {
    var cp = couponsArr[ci] || {};
    var cCode = String(cp.code || '').trim().toUpperCase();
    if (!cCode) continue;
    couponRows.push({
      'Code': cCode,
      'DiscountType': String(cp.discountType || 'FLAT'),
      'Value': Number(cp.value || 0) || 0,
      'AppliesTo': String(cp.appliesTo || 'ALL'),
      'ApplicableBatches': Array.isArray(cp.applicableBatches) ? (cp.applicableBatches.join(', ') || '-') : (String(cp.applicableBatches || '-') || '-'),
      'MinAmount': Number(cp.minAmount || 0) || 0,
      'MaxUses': parseInt(cp.maxUses || 0, 10) || 0,
      'UsedCount': parseInt(cp.usedCount || 0, 10) || 0,
      'ValidUntil': String(cp.validUntil || '-'),
      'Active': cp.active !== false ? 'Yes' : 'No',
      'Note': String(cp.note || '-'),
      'UpdatedAt': nowIso
    });
  }
  replaceSheetTabularRows('FEE_COUPONS', couponRows);
  removeSettingsKey('FEE_CONFIG_SETTINGS');
}

function parseFeeConfigSettings(settings) {
  var def = {
    upiId: '',
    payeeName: 'RP Skill | Ranjan Pathshala',
    qrImageUrl: '',
    paymentInstructions: 'Scan the UPI QR or pay via UPI app, then enter your 12-digit UTR / Transaction Reference below for quick Admin approval.',
    memberFee: 0,
    memberValidityDays: 365,
    memberDescription: 'All-Access Pass: Unlocks institute batches, dictations, Pitman books, typing tests, live exams & CBT mocks.',
    batchFees: {},
    batchPlans: {},
    memberPlans: [],
    coupons: []
  };
  var kv = {};
  if (Array.isArray(settings)) {
    for (var si = 0; si < settings.length; si++) {
      var sk = String(settings[si].Key || '').toUpperCase().trim();
      if (sk.indexOf('FEE_') === 0) kv[sk] = settings[si].Value;
    }
  }
  var tabPlanRows = [];
  var tabCouponRows = [];
  try { tabPlanRows = getSheetData('FEE_PLANS') || []; } catch (fpErr) {}
  try { tabCouponRows = getSheetData('FEE_COUPONS') || []; } catch (fcErr) {}
  var hasTabularFee = Boolean(
    tabPlanRows.length > 0 || tabCouponRows.length > 0 ||
    kv.FEE_UPI_ID !== undefined || kv.FEE_PAYEE_NAME !== undefined || kv.FEE_CONFIG_UPDATED_AT !== undefined
  );
  if (hasTabularFee) {
    var cleanVal = function(v, fb) {
      var s = String(v === undefined || v === null ? '' : v).trim();
      return (s && s !== '-') ? s : fb;
    };
    var isYes = function(v) {
      var s = String(v || '').toLowerCase().trim();
      return v === true || s === 'yes' || s === 'true' || s === '1';
    };
    var tBatchPlans = {};
    var tBatchFees = {};
    var memById = {};
    var memOrder = [];
    for (var pr = 0; pr < tabPlanRows.length; pr++) {
      var r = tabPlanRows[pr];
      var cat = String(r.PlanCategory || '').toUpperCase().trim();
      var nameKey = cleanVal(r.BatchOrPlanName, '');
      if (!nameKey) continue;
      if (cat === 'BATCH') {
        if (nameKey.toLowerCase() === 'rp-trail') continue;
        if (!tBatchPlans[nameKey]) tBatchPlans[nameKey] = [];
        var bAmt = Math.max(0, Number(r.Amount || 0) || 0);
        var bDays = Math.max(1, parseInt(r.ValidityDays || 30, 10) || 30);
        var bNote = cleanVal(r.Description, '');
        var rawBpMods = cleanVal(r.AllowedModules, 'ALL');
        var parsedBpMods = rawBpMods.toUpperCase() === 'ALL'
          ? []
          : (rawBpMods.toUpperCase() === 'NONE'
              ? ['none']
              : rawBpMods.split(/[,;|]+/).map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean));
        var bpItem = {
          id: cleanVal(r.OptionID, cleanVal(r.PlanID, 'bp-' + (pr + 1))),
          cycle: cleanVal(r.Cycle, inferFeeBillingCycleLabel('', cleanVal(r.OptionLabel, 'Standard Plan'), bDays)),
          name: cleanVal(r.OptionLabel, 'Standard Plan'),
          amount: bAmt,
          validityDays: bDays,
          note: bNote,
          description: bNote,
          allowInstallments: isYes(r.AllowInstallments),
          installmentCount: Math.max(2, Math.min(4, parseInt(r.InstallmentCount || 2, 10) || 2)),
          firstInstallmentPercent: Math.max(20, Math.min(80, parseInt(r.FirstInstallmentPercent || 50, 10) || 50)),
          allowedModules: parsedBpMods
        };
        tBatchPlans[nameKey].push(bpItem);
        if (!tBatchFees[nameKey]) {
          tBatchFees[nameKey] = {
            amount: bpItem.amount,
            validityDays: bpItem.validityDays,
            note: bpItem.note,
            description: bpItem.description,
            allowInstallments: bpItem.allowInstallments,
            allowedModules: bpItem.allowedModules
          };
        }
      } else if (cat === 'MEMBER') {
        var pid = cleanVal(r.PlanID, 'mp-' + nameKey);
        if (!memById[pid]) {
          var mScope = cleanVal(r.AccessScope, 'ALL_PAST_CURRENT_UPCOMING').toUpperCase();
          var incB = cleanVal(r.IncludedBatches, '').split(',').map(function(x) { return x.trim(); }).filter(Boolean);
          var rawMods = cleanVal(r.AllowedModules, 'ALL');
          var parsedMods = rawMods.toUpperCase() === 'ALL'
            ? []
            : (rawMods.toUpperCase() === 'NONE'
                ? ['none']
                : rawMods.split(/[,;|]+/).map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean));
          memById[pid] = {
            id: pid,
            name: nameKey,
            amount: Math.max(0, Number(r.Amount || 0) || 0),
            validityDays: Math.max(1, parseInt(r.ValidityDays || 365, 10) || 365),
            billingOptions: [],
            accessScope: mScope,
            includedBatches: incB,
            includeUpcoming: isYes(r.IncludeUpcoming) || mScope === 'ALL_PAST_CURRENT_UPCOMING' || mScope === 'CURRENT_AND_UPCOMING',
            allowedModules: parsedMods,
            description: cleanVal(r.Description, '')
          };
          memOrder.push(memById[pid]);
        }
        memById[pid].billingOptions.push({
          id: cleanVal(r.OptionID, 'mo-' + (pr + 1)),
          cycle: cleanVal(r.Cycle, 'Annual'),
          label: cleanVal(r.OptionLabel, cleanVal(r.Cycle, 'Standard')),
          amount: Math.max(0, Number(r.Amount || 0) || 0),
          validityDays: Math.max(1, parseInt(r.ValidityDays || 365, 10) || 365),
          note: cleanVal(r.Description, ''),
          allowInstallments: isYes(r.AllowInstallments),
          installmentCount: Math.max(2, Math.min(4, parseInt(r.InstallmentCount || 2, 10) || 2)),
          firstInstallmentPercent: Math.max(20, Math.min(80, parseInt(r.FirstInstallmentPercent || 50, 10) || 50))
        });
      }
    }
    var tCoupons = [];
    for (var cr = 0; cr < tabCouponRows.length; cr++) {
      var crow = tabCouponRows[cr];
      var cCode = cleanVal(crow.Code, '').toUpperCase();
      if (!cCode) continue;
      tCoupons.push({
        code: cCode,
        discountType: cleanVal(crow.DiscountType, 'FLAT').toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FLAT',
        value: Math.max(0, Number(crow.Value || 0) || 0),
        appliesTo: cleanVal(crow.AppliesTo, 'ALL').toUpperCase(),
        applicableBatches: cleanVal(crow.ApplicableBatches, '').split(',').map(function(x) { return x.trim(); }).filter(Boolean),
        minAmount: Math.max(0, Number(crow.MinAmount || 0) || 0),
        maxUses: Math.max(0, parseInt(crow.MaxUses || 0, 10) || 0),
        usedCount: Math.max(0, parseInt(crow.UsedCount || 0, 10) || 0),
        validUntil: cleanVal(crow.ValidUntil, ''),
        active: String(crow.Active || 'Yes').toLowerCase() !== 'no' && String(crow.Active || 'Yes').toLowerCase() !== 'false',
        note: cleanVal(crow.Note, '')
      });
    }
    var firstM = memOrder.length ? memOrder[0] : null;
    return {
      upiId: cleanVal(kv.FEE_UPI_ID, ''),
      payeeName: cleanVal(kv.FEE_PAYEE_NAME, def.payeeName),
      qrImageUrl: cleanVal(kv.FEE_QR_URL, ''),
      paymentInstructions: cleanVal(kv.FEE_INSTRUCTIONS, def.paymentInstructions),
      memberFee: firstM ? firstM.amount : (Number(kv.FEE_MEMBER_FEE || 0) || 0),
      memberValidityDays: firstM ? firstM.validityDays : Math.max(1, parseInt(kv.FEE_MEMBER_DAYS || 365, 10) || 365),
      memberDescription: firstM ? (firstM.description || def.memberDescription) : cleanVal(kv.FEE_MEMBER_DESC, def.memberDescription),
      batchFees: tBatchFees,
      batchPlans: tBatchPlans,
      memberPlans: memOrder,
      coupons: tCoupons
    };
  }
  if (!Array.isArray(settings)) return def;
  for (var i = 0; i < settings.length; i++) {
    if (String(settings[i].Key || '').toUpperCase().trim() === 'FEE_CONFIG_SETTINGS') {
      var parsed = parseReadableSheetData(settings[i].Value, {});
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        var batchFeesObj = (parsed.batchFees && typeof parsed.batchFees === 'object' && !Array.isArray(parsed.batchFees)) ? parsed.batchFees : {};
        var rawBatchPlansObj = (parsed.batchPlans && typeof parsed.batchPlans === 'object' && !Array.isArray(parsed.batchPlans)) ? parsed.batchPlans : {};
        var batchPlansObj = {};
        for (var bpk in rawBatchPlansObj) {
          if (!rawBatchPlansObj.hasOwnProperty(bpk)) continue;
          var cleanBpk = String(bpk || '').trim();
          if (!cleanBpk || cleanBpk.toLowerCase() === 'rp-trail') continue;
          var bpList = Array.isArray(rawBatchPlansObj[bpk]) ? rawBatchPlansObj[bpk] : [];
          var normBpList = [];
          for (var bi = 0; bi < bpList.length; bi++) {
            var bp = bpList[bi] || {};
            var bpAmt = Math.max(0, Number(bp.amount !== undefined ? bp.amount : (bp.fee !== undefined ? bp.fee : 0)) || 0);
            var bpDays = Math.max(1, parseInt(bp.validityDays || 30, 10) || 30);
            var bpName = String(bp.name || ('Plan ' + (bi + 1))).trim();
            var bpCycle = inferFeeBillingCycleLabel(bp.cycle, bpName, bpDays);
            var bpNote = String(bp.note || bp.description || '').trim();
            var bpModsLegacy = Array.isArray(bp.allowedModules)
              ? bp.allowedModules.map(function(x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean)
              : [];
            normBpList.push({
              id: String(bp.id || ('bp-' + cleanBpk.replace(/[^a-zA-Z0-9]/g, '') + '-' + (bi + 1))),
              cycle: bpCycle,
              name: bpName || (bpCycle === 'Custom' ? 'Standard Plan' : (bpCycle + ' Plan')),
              amount: bpAmt,
              validityDays: bpDays,
              note: bpNote,
              description: bpNote,
              allowInstallments: Boolean(bp.allowInstallments),
              installmentCount: Math.max(2, Math.min(4, parseInt(bp.installmentCount || 2, 10) || 2)),
              firstInstallmentPercent: Math.max(20, Math.min(80, parseInt(bp.firstInstallmentPercent || 50, 10) || 50)),
              allowedModules: bpModsLegacy
            });
          }
          if (normBpList.length) batchPlansObj[cleanBpk] = normBpList;
        }
        for (var bk in batchFeesObj) {
          if (!batchFeesObj.hasOwnProperty(bk)) continue;
          var cleanBk = String(bk || '').trim();
          if (!cleanBk || cleanBk.toLowerCase() === 'rp-trail') continue;
          if (!Array.isArray(batchPlansObj[cleanBk]) || !batchPlansObj[cleanBk].length) {
            var bf = batchFeesObj[bk];
            var amt = (typeof bf === 'object' && bf !== null) ? Math.max(0, Number(bf.amount !== undefined ? bf.amount : (bf.fee || 0)) || 0) : Math.max(0, Number(bf) || 0);
            var vDays = (typeof bf === 'object' && bf !== null) ? Math.max(1, parseInt(bf.validityDays || 30, 10) || 30) : 30;
            var desc = (typeof bf === 'object' && bf !== null) ? String(bf.description || bf.note || '').trim() : '';
            if (amt > 0 || desc || (typeof bf === 'object' && bf !== null && bf.amount !== undefined)) {
              batchPlansObj[cleanBk] = [{
                id: 'bp-' + cleanBk.replace(/[^a-zA-Z0-9]/g, '') + '-1',
                cycle: inferFeeBillingCycleLabel('', 'Standard Plan', vDays),
                name: 'Standard Plan',
                amount: amt,
                validityDays: vDays,
                note: desc,
                description: desc,
                allowInstallments: Boolean(typeof bf === 'object' && bf !== null && bf.allowInstallments),
                installmentCount: 2,
                firstInstallmentPercent: 50
              }];
            }
          }
        }
        var rawMemberPlans = Array.isArray(parsed.memberPlans) ? parsed.memberPlans : [];
        var memberPlansArr = [];
        for (var mi = 0; mi < rawMemberPlans.length; mi++) {
          var mp = rawMemberPlans[mi] || {};
          var mpName = String(mp.name || '').trim();
          if (!mpName) continue;
          var mpScope = String(mp.accessScope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase().trim();
          var mpBatches = Array.isArray(mp.includedBatches)
            ? mp.includedBatches.map(function(x) { return String(x || '').trim(); }).filter(Boolean)
            : String(mp.includedBatches || '').split(',').map(function(x) { return x.trim(); }).filter(Boolean);
          var opts = normalizeMemberBillingOptionsServer(mp, mi + 1);
          memberPlansArr.push({
            id: String(mp.id || ('mp-' + (mi + 1))),
            name: mpName,
            amount: opts[0].amount,
            validityDays: opts[0].validityDays,
            billingOptions: opts,
            accessScope: mpScope,
            includedBatches: mpBatches,
            includeUpcoming: Boolean(mp.includeUpcoming === true || mpScope === 'ALL_PAST_CURRENT_UPCOMING' || mpScope === 'CURRENT_AND_UPCOMING'),
            description: String(mp.description || '').trim()
          });
        }
        if (!memberPlansArr.length && (Number(parsed.memberFee) || 0) > 0) {
          var legDays = Math.max(1, parseInt(parsed.memberValidityDays || 365, 10) || 365);
          var legAmt = Number(parsed.memberFee) || 0;
          memberPlansArr = [{
            id: 'mp-default',
            name: 'Member All-Access Pass',
            amount: legAmt,
            validityDays: legDays,
            billingOptions: [{
              id: 'mo-default-1',
              cycle: inferFeeBillingCycleLabel('', 'Annual', legDays),
              label: inferFeeBillingCycleLabel('', 'Annual', legDays),
              amount: legAmt,
              validityDays: legDays,
              note: '',
              allowInstallments: false,
              installmentCount: 2,
              firstInstallmentPercent: 50
            }],
            accessScope: 'ALL_PAST_CURRENT_UPCOMING',
            includedBatches: [],
            includeUpcoming: true,
            description: String(parsed.memberDescription || def.memberDescription)
          }];
        }
        var couponsArr = Array.isArray(parsed.coupons) ? parsed.coupons : [];
        var firstMem = memberPlansArr.length ? memberPlansArr[0] : null;
        return {
          upiId: String(parsed.upiId || '').trim(),
          payeeName: String(parsed.payeeName || def.payeeName).trim(),
          qrImageUrl: String(parsed.qrImageUrl || '').trim(),
          paymentInstructions: String(parsed.paymentInstructions || def.paymentInstructions).trim(),
          memberFee: firstMem ? (Number(firstMem.amount) || 0) : (Number(parsed.memberFee) || 0),
          memberValidityDays: firstMem ? (parseInt(String(firstMem.validityDays || 365), 10) || 365) : Math.max(1, parseInt(String(parsed.memberValidityDays || 365), 10) || 365),
          memberDescription: firstMem ? String(firstMem.description || def.memberDescription) : String(parsed.memberDescription || def.memberDescription).trim(),
          batchFees: batchFeesObj,
          batchPlans: batchPlansObj,
          memberPlans: memberPlansArr,
          coupons: couponsArr
        };
      }
    }
  }
  return def;
}

function evaluateFeeCouponServer(feeCfg, rawCode, feeType, baseAmount, targetBatch) {
  var code = String(rawCode || '').trim().toUpperCase();
  var amt = Math.max(0, Number(baseAmount) || 0);
  if (!code) return { valid: false, discountAmount: 0, netAmount: amt, message: 'Please enter a coupon code.' };
  var coupons = (feeCfg && Array.isArray(feeCfg.coupons)) ? feeCfg.coupons : [];
  var match = null;
  for (var i = 0; i < coupons.length; i++) {
    if (String(coupons[i].code || '').trim().toUpperCase() === code) {
      match = coupons[i];
      break;
    }
  }
  if (!match) return { valid: false, discountAmount: 0, netAmount: amt, message: 'Coupon code "' + code + '" not found.' };
  if (match.active === false) return { valid: false, discountAmount: 0, netAmount: amt, message: 'Coupon "' + code + '" is currently inactive.' };
  var todayStr = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
  if (match.validUntil && /^\d{4}-\d{2}-\d{2}$/.test(String(match.validUntil)) && String(match.validUntil) < todayStr) {
    return { valid: false, discountAmount: 0, netAmount: amt, message: 'Coupon "' + code + '" expired on ' + match.validUntil + '.' };
  }
  var maxUses = parseInt(String(match.maxUses || 0), 10) || 0;
  var usedCount = parseInt(String(match.usedCount || 0), 10) || 0;
  if (maxUses > 0 && usedCount >= maxUses) {
    return { valid: false, discountAmount: 0, netAmount: amt, message: 'Coupon "' + code + '" has reached its maximum usage limit.' };
  }
  var applies = String(match.appliesTo || 'ALL').toUpperCase().trim();
  var fType = String(feeType || 'batch').toLowerCase().trim() === 'member' ? 'MEMBER' : 'BATCH';
  if (applies !== 'ALL' && applies !== fType) {
    return { valid: false, discountAmount: 0, netAmount: amt, message: 'Coupon "' + code + '" only applies to ' + applies + ' plans.' };
  }
  var restrictedBatches = Array.isArray(match.applicableBatches)
    ? match.applicableBatches.map(function(b) { return String(b || '').trim(); }).filter(Boolean)
    : String(match.applicableBatches || '').split(',').map(function(b) { return b.trim(); }).filter(Boolean);
  if (restrictedBatches.length > 0 && fType === 'BATCH') {
    var tbLower = String(targetBatch || '').trim().toLowerCase();
    var allowedLower = restrictedBatches.map(function(b) { return b.toLowerCase(); });
    if (!tbLower || allowedLower.indexOf(tbLower) === -1) {
      return { valid: false, discountAmount: 0, netAmount: amt, message: 'Coupon "' + code + '" is only valid for: ' + restrictedBatches.join(', ') + '.' };
    }
  }
  var minAmt = Math.max(0, Number(match.minAmount) || 0);
  if (minAmt > 0 && amt < minAmt) {
    return { valid: false, discountAmount: 0, netAmount: amt, message: 'Minimum fee of Rs. ' + minAmt + ' required for coupon "' + code + '".' };
  }
  var dType = String(match.discountType || 'FLAT').toUpperCase().trim();
  var val = Math.max(0, Number(match.value) || 0);
  var discount = dType === 'PERCENT' ? Math.round((amt * Math.min(100, val)) / 100) : Math.round(val);
  discount = Math.max(0, Math.min(amt, discount));
  var net = Math.max(0, amt - discount);
  return {
    valid: true,
    code: code,
    discountType: dType,
    value: val,
    discountAmount: discount,
    netAmount: net,
    message: 'Coupon "' + code + '" applied! Saved Rs. ' + discount + '.'
  };
}

function handleValidateFeeCoupon(payload) {
  payload = payload || {};
  var settings = getSheetData('SETTINGS');
  var feeCfg = parseFeeConfigSettings(settings);
  var reqBatch = String(payload.batchName || payload.batch || payload.targetBatch || '').trim();
  var res = evaluateFeeCouponServer(feeCfg, payload.couponCode || payload.code, payload.feeType || 'batch', payload.baseAmount || payload.amount || 0, reqBatch);
  return {
    success: res.valid,
    valid: res.valid,
    code: res.code || '',
    discountAmount: res.discountAmount || 0,
    netAmount: res.netAmount || 0,
    message: res.message
  };
}

function handleGetFeeConfig() {
  var settings = getSheetData('SETTINGS');
  return {
    success: true,
    feeConfig: parseFeeConfigSettings(settings),
    instituteBatches: parseInstituteBatchesSettings(settings),
    batchMetaMap: parseInstituteBatchesMetaSettings(settings)
  };
}

function handleSaveFeeConfig(payload) {
  payload = payload || {};
  var incoming = payload.feeConfig || payload;
  var cleanBatchPlans = {};
  var cleanBatchFees = {};

  if (incoming.batchPlans && typeof incoming.batchPlans === 'object' && !Array.isArray(incoming.batchPlans)) {
    for (var bpKey in incoming.batchPlans) {
      if (!incoming.batchPlans.hasOwnProperty(bpKey)) continue;
      var cleanKey = String(bpKey || '').trim();
      if (!cleanKey || cleanKey.toLowerCase() === 'rp-trail') continue;
      var arr = Array.isArray(incoming.batchPlans[bpKey]) ? incoming.batchPlans[bpKey] : [];
      var cleanArr = [];
      for (var p = 0; p < arr.length; p++) {
        var pl = arr[p] || {};
        var amt = Math.max(0, Number(pl.amount !== undefined ? pl.amount : (pl.fee || 0)) || 0);
        var pName = sanitizeInput(String(pl.name || ('Plan ' + (p + 1))).trim()).slice(0, 80);
        if (!pName && amt <= 0) continue;
        var pDays = Math.max(1, parseInt(pl.validityDays || 30, 10) || 30);
        var pCycle = sanitizeInput(inferFeeBillingCycleLabel(pl.cycle, pName, pDays)).slice(0, 32);
        var pNote = sanitizeInput(String(pl.note || pl.description || '').trim()).slice(0, 220);
        var pMods = Array.isArray(pl.allowedModules)
          ? pl.allowedModules.map(function(x) { return sanitizeInput(String(x || '').trim().toLowerCase()); }).filter(Boolean)
          : (String(pl.allowedModules || '').trim().toUpperCase() === 'ALL'
              ? []
              : (String(pl.allowedModules || '').trim().toUpperCase() === 'NONE'
                  ? ['none']
                  : String(pl.allowedModules || '').split(/[,;|]+/).map(function(x) { return sanitizeInput(x.trim().toLowerCase()); }).filter(Boolean)));
        if (pMods.indexOf('none') !== -1) {
          pMods = ['none'];
        } else if (pMods.length >= 7) {
          pMods = [];
        }
        cleanArr.push({
          id: sanitizeInput(String(pl.id || ('bp-' + Date.now() + '-' + p))),
          cycle: pCycle,
          name: pName || (pCycle === 'Custom' ? 'Standard Plan' : (pCycle + ' Plan')),
          amount: amt,
          validityDays: pDays,
          note: pNote,
          description: pNote,
          allowInstallments: Boolean(pl.allowInstallments),
          installmentCount: Math.max(2, Math.min(4, parseInt(pl.installmentCount || 2, 10) || 2)),
          firstInstallmentPercent: Math.max(20, Math.min(80, parseInt(pl.firstInstallmentPercent || pl.firstInstallmentPct || 50, 10) || 50)),
          allowedModules: pMods
        });
      }
      if (cleanArr.length) {
        cleanBatchPlans[cleanKey] = cleanArr;
        cleanBatchFees[cleanKey] = {
          amount: cleanArr[0].amount,
          validityDays: cleanArr[0].validityDays,
          note: cleanArr[0].note,
          description: cleanArr[0].description,
          allowInstallments: cleanArr[0].allowInstallments,
          allowedModules: cleanArr[0].allowedModules || []
        };
      }
    }
  } else if (incoming.batchFees && typeof incoming.batchFees === 'object' && !Array.isArray(incoming.batchFees)) {
    for (var bName in incoming.batchFees) {
      if (!incoming.batchFees.hasOwnProperty(bName)) continue;
      var cleanB = String(bName || '').trim();
      if (!cleanB || cleanB.toLowerCase() === 'rp-trail') continue;
      var entry = incoming.batchFees[bName];
      var bAmt = (typeof entry === 'object' && entry !== null) ? Math.max(0, Number(entry.amount !== undefined ? entry.amount : (entry.fee || 0)) || 0) : Math.max(0, Number(entry) || 0);
      var bDays = (typeof entry === 'object' && entry !== null) ? Math.max(1, parseInt(entry.validityDays || 30, 10) || 30) : 30;
      var bDesc = (typeof entry === 'object' && entry !== null) ? sanitizeInput(String(entry.note || entry.description || '').trim()).slice(0, 200) : '';
      cleanBatchFees[cleanB] = { amount: bAmt, validityDays: bDays, note: bDesc, description: bDesc };
      cleanBatchPlans[cleanB] = [{
        id: 'bp-' + cleanB.replace(/[^a-zA-Z0-9]/g, '') + '-1',
        cycle: inferFeeBillingCycleLabel('', 'Standard Plan', bDays),
        name: 'Standard Plan',
        amount: bAmt,
        validityDays: bDays,
        note: bDesc,
        description: bDesc,
        allowInstallments: false,
        installmentCount: 2,
        firstInstallmentPercent: 50
      }];
    }
  }

  var cleanMemberPlans = [];
  if (Array.isArray(incoming.memberPlans)) {
    for (var m = 0; m < incoming.memberPlans.length; m++) {
      var mp = incoming.memberPlans[m] || {};
      var mName = sanitizeInput(String(mp.name || ('Member Tier ' + (m + 1))).trim()).slice(0, 90);
      if (!mName) continue;
      var mScope = String(mp.accessScope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase().trim();
      var mBatches = Array.isArray(mp.includedBatches)
        ? mp.includedBatches.map(function(x) { return sanitizeInput(String(x || '').trim()); }).filter(Boolean)
        : String(mp.includedBatches || '').split(',').map(function(x) { return sanitizeInput(x.trim()); }).filter(Boolean);
      var mModules = Array.isArray(mp.allowedModules)
        ? mp.allowedModules.map(function(x) { return sanitizeInput(String(x || '').trim().toLowerCase()); }).filter(Boolean)
        : (String(mp.allowedModules || '').trim().toUpperCase() === 'ALL'
            ? []
            : (String(mp.allowedModules || '').trim().toUpperCase() === 'NONE'
                ? ['none']
                : String(mp.allowedModules || '').split(/[,;|]+/).map(function(x) { return sanitizeInput(x.trim().toLowerCase()); }).filter(Boolean)));
      if (mModules.indexOf('none') !== -1) {
        mModules = ['none'];
      } else if (mModules.length >= 7) {
        mModules = [];
      }
      var cleanOpts = normalizeMemberBillingOptionsServer(mp, m + 1);
      cleanMemberPlans.push({
        id: sanitizeInput(String(mp.id || ('mp-' + Date.now() + '-' + m))),
        name: mName,
        amount: cleanOpts[0].amount,
        validityDays: cleanOpts[0].validityDays,
        billingOptions: cleanOpts,
        accessScope: mScope,
        includedBatches: mBatches,
        includeUpcoming: Boolean(mp.includeUpcoming === true || mScope === 'ALL_PAST_CURRENT_UPCOMING' || mScope === 'CURRENT_AND_UPCOMING'),
        allowedModules: mModules,
        description: sanitizeInput(String(mp.description || '').trim()).slice(0, 260)
      });
    }
  } else if ((Number(incoming.memberFee) || 0) > 0) {
    var legMDays = Math.max(1, parseInt(incoming.memberValidityDays || 365, 10) || 365);
    var legMAmt = Math.max(0, Number(incoming.memberFee) || 0);
    cleanMemberPlans.push({
      id: 'mp-default',
      name: 'Member All-Access Pass',
      amount: legMAmt,
      validityDays: legMDays,
      billingOptions: [{
        id: 'mo-default-1',
        cycle: inferFeeBillingCycleLabel('', 'Annual', legMDays),
        label: inferFeeBillingCycleLabel('', 'Annual', legMDays),
        amount: legMAmt,
        validityDays: legMDays,
        note: '',
        allowInstallments: false,
        installmentCount: 2,
        firstInstallmentPercent: 50
      }],
      accessScope: 'ALL_PAST_CURRENT_UPCOMING',
      includedBatches: [],
      includeUpcoming: true,
      description: sanitizeInput(String(incoming.memberDescription || 'All-Access Pass: Unlocks all institute batches.').trim()).slice(0, 260)
    });
  }

  var existingCfg = parseFeeConfigSettings(getSheetData('SETTINGS'));
  var existingUsedMap = {};
  if (existingCfg && Array.isArray(existingCfg.coupons)) {
    for (var ec = 0; ec < existingCfg.coupons.length; ec++) {
      var eCode = String(existingCfg.coupons[ec].code || '').trim().toUpperCase();
      if (eCode) existingUsedMap[eCode] = parseInt(existingCfg.coupons[ec].usedCount || 0, 10) || 0;
    }
  }

  var cleanCoupons = [];
  if (Array.isArray(incoming.coupons)) {
    var seenCodes = {};
    for (var c = 0; c < incoming.coupons.length; c++) {
      var cp = incoming.coupons[c] || {};
      var cCode = sanitizeInput(String(cp.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')).slice(0, 32);
      if (!cCode || seenCodes[cCode]) continue;
      seenCodes[cCode] = true;
      var cType = String(cp.discountType || 'FLAT').toUpperCase().trim() === 'PERCENT' ? 'PERCENT' : 'FLAT';
      var cVal = Math.max(0, Number(cp.value) || 0);
      if (cType === 'PERCENT') cVal = Math.min(100, cVal);
      var cApplies = String(cp.appliesTo || 'ALL').toUpperCase().trim();
      if (cApplies !== 'BATCH' && cApplies !== 'MEMBER') cApplies = 'ALL';
      var cBatches = Array.isArray(cp.applicableBatches)
        ? cp.applicableBatches.map(function(b) { return sanitizeInput(String(b || '').trim()); }).filter(Boolean)
        : String(cp.applicableBatches || '').split(',').map(function(b) { return sanitizeInput(b.trim()); }).filter(Boolean);
      cleanCoupons.push({
        code: cCode,
        discountType: cType,
        value: cVal,
        appliesTo: cApplies,
        applicableBatches: cBatches,
        minAmount: Math.max(0, Number(cp.minAmount) || 0),
        maxUses: Math.max(0, parseInt(String(cp.maxUses || 0), 10) || 0),
        usedCount: Math.max(existingUsedMap[cCode] || 0, parseInt(String(cp.usedCount || 0), 10) || 0),
        validUntil: sanitizeInput(String(cp.validUntil || '').trim()).slice(0, 10),
        active: cp.active !== false,
        note: sanitizeInput(String(cp.note || '').trim()).slice(0, 160)
      });
    }
  } else if (existingCfg && Array.isArray(existingCfg.coupons)) {
    cleanCoupons = existingCfg.coupons;
  }

  var primaryMem = cleanMemberPlans.length ? cleanMemberPlans[0] : null;
  var cfg = {
    upiId: sanitizeInput(String(incoming.upiId || '').trim()),
    payeeName: sanitizeInput(String(incoming.payeeName || 'RP Skill | Ranjan Pathshala').trim()),
    qrImageUrl: sanitizeInput(String(incoming.qrImageUrl || '').trim()),
    paymentInstructions: sanitizeInput(String(incoming.paymentInstructions || '').trim()).slice(0, 400),
    memberFee: primaryMem ? primaryMem.amount : Math.max(0, Number(incoming.memberFee) || 0),
    memberValidityDays: primaryMem ? primaryMem.validityDays : Math.max(1, parseInt(incoming.memberValidityDays || 365, 10) || 365),
    memberDescription: primaryMem ? primaryMem.description : sanitizeInput(String(incoming.memberDescription || '').trim()).slice(0, 300),
    batchFees: cleanBatchFees,
    batchPlans: cleanBatchPlans,
    memberPlans: cleanMemberPlans,
    coupons: cleanCoupons,
    updatedAt: new Date().toISOString()
  };
  writeFeeConfigTabular_(cfg);
  try {
    var userSheetSync = DbConnectionManager.getSheet('USERS');
    var usersSync = getSheetData('USERS') || [];
    var syncedPermCount = 0;
    for (var usi = 0; usi < usersSync.length; usi++) {
      var uRow = usersSync[usi];
      var uRole = String(uRow.Role || 'user').toLowerCase().trim();
      if (uRole === 'admin' || uRole === 'superadmin') continue;
      var uPrefsSync = readUserSettingsFromRow(uRow, false);
      var curTabsStr = String(uRow.StudentTabPermissions || uPrefsSync.allowedPortalTabs || 'ALL').trim();
      var computedTabs = computeUserAllowedTabsFromBatchesServer_(
        uRow.Batch || '',
        cfg,
        curTabsStr,
        uRole,
        uPrefsSync.membershipPlan || uRow.MembershipPlan || ''
      );
      if (computedTabs && computedTabs !== curTabsStr) {
        uPrefsSync.allowedPortalTabs = computedTabs;
        uRow.StudentTabPermissions = computedTabs;
        if (userSheetSync) {
          syncUserReadableColumns(userSheetSync, usi + 2, uRow, uPrefsSync);
          syncedPermCount++;
        }
      }
    }
    if (syncedPermCount > 0) {
      invalidateSheetCache('USERS');
    }
  } catch (_syncPermErr) {}
  handleLogActivity({
    userId: payload._verifiedUserId || 'ADMIN',
    userName: payload.actorName || 'Admin',
    activityType: 'FEE_CONFIG_UPDATED',
    details: 'Updated Fee Configuration (Member Plans: ' + cleanMemberPlans.length + ', Batch Plans: ' + Object.keys(cleanBatchPlans).length + ', Coupons: ' + cleanCoupons.length + ', UPI: ' + (cfg.upiId || 'Not Set') + ')'
  });
  var freshSettings = getSheetData('SETTINGS');
  return {
    success: true,
    feeConfig: cfg,
    instituteBatches: parseInstituteBatchesSettings(freshSettings),
    batchMetaMap: parseInstituteBatchesMetaSettings(freshSettings),
    message: 'UPI/QR, Batch Plans, Member Plans & Coupons saved successfully!'
  };
}

function handleSubmitStudentFeePayment(payload) {
  payload = payload || {};
  var verifiedRole = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var isStaffCaller = (verifiedRole === 'admin' || verifiedRole === 'superadmin');
  var userId = (isStaffCaller && payload.userId)
    ? String(payload.userId).trim()
    : String(payload._verifiedUserId || payload.userId || '').trim();
  if (!userId) return { success: false, message: 'User authentication required.' };
  var feeType = String(payload.feeType || 'batch').toLowerCase().trim() === 'member' ? 'Member' : 'Batch';
  var planName = sanitizeInput(String(payload.planName || (feeType === 'Member' ? 'Member All-Access Pass' : 'Standard Batch Plan')).trim()).slice(0, 90);
  var validityDays = Math.max(1, parseInt(payload.validityDays || (feeType === 'Member' ? 365 : 30), 10) || 30);
  var targetBatch = feeType === 'Member'
    ? ('Member Tier: ' + planName)
    : sanitizeInput(String(payload.batchName || payload.batch || '').trim());
  if (feeType === 'Batch' && !targetBatch) {
    return { success: false, message: 'Please select a batch to pay for.' };
  }

  var amountPaid = Math.max(0, Number(payload.amountPaid !== undefined ? payload.amountPaid : (payload.amount || 0)) || 0);
  var rawRemarksInput = String(payload.remarks || payload.notes || '').trim();
  var hasZeroFeeFlag = Boolean(payload.isZeroFeeRequest === true || rawRemarksInput.indexOf('[₹0_FREE]') !== -1);

  // Server-side Coupon Validation & Plan Fee Check BEFORE enforcing UTR / positive amount
  var settings = getSheetData('SETTINGS');
  var feeCfg = parseFeeConfigSettings(settings);
  if (feeType === 'Batch' && !isStaffCaller) {
    var bMetaMapCheck = parseInstituteBatchesMetaSettings(settings);
    var closedMetaEntry = bMetaMapCheck[targetBatch];
    if (!closedMetaEntry) {
      for (var mkCheck in bMetaMapCheck) {
        if (bMetaMapCheck.hasOwnProperty(mkCheck) && String(mkCheck || '').trim().toLowerCase() === targetBatch.toLowerCase()) {
          closedMetaEntry = bMetaMapCheck[mkCheck];
          break;
        }
      }
    }
    var todayFeeIso = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
    var entryManualClosed = Boolean(closedMetaEntry && String(closedMetaEntry.enrollmentStatus || closedMetaEntry.status || 'Open').toLowerCase() === 'closed');
    var entryCloseDate = closedMetaEntry ? normalizeSheetDateYmd_(closedMetaEntry.admissionCloseDate || '') : '';
    if (entryCloseDate === '-') entryCloseDate = '';
    var entryDateClosed = Boolean(!entryManualClosed && entryCloseDate && todayFeeIso > entryCloseDate);
    var isBatchClosedServer = entryManualClosed || entryDateClosed;
    if (isBatchClosedServer) {
      var isBalancePayment = false;
      var preLedgerCheck = getSheetData('FEE_LEDGER');
      for (var blIdx = 0; blIdx < preLedgerCheck.length; blIdx++) {
        var blr = preLedgerCheck[blIdx];
        if (String(blr.UserID || '') === userId &&
            String(blr.Batch || '').trim().toLowerCase() === targetBatch.toLowerCase() &&
            normalizeFeeStatusLabel(blr.Status) === 'Approved' &&
            Number(blr.RemainingBalance !== undefined && blr.RemainingBalance !== '' ? blr.RemainingBalance : (blr.DueAmount || 0)) > 0) {
          isBalancePayment = true;
          break;
        }
      }
      if (!isBalancePayment) {
        return {
          success: false,
          enrollmentClosed: true,
          message: entryDateClosed
            ? ('Admissions for batch "' + targetBatch + '" closed after ' + entryCloseDate + '.')
            : ('Admission for batch "' + targetBatch + '" is currently closed manually by Admin.')
        };
      }
    }
  }
  var configuredFee = null;
  var reqBillingCycle = String(payload.billingCycle || '').toLowerCase().trim();
  var reqMainPlanName = String(payload.mainPlanName || '').toLowerCase().trim();
  if (feeType === 'Batch' && feeCfg) {
    var bPlansList = (feeCfg.batchPlans && Array.isArray(feeCfg.batchPlans[targetBatch])) ? feeCfg.batchPlans[targetBatch] : [];
    var matchedBp = null;
    for (var bpi = 0; bpi < bPlansList.length; bpi++) {
      var candBp = bPlansList[bpi];
      if (!candBp) continue;
      if (String(candBp.name || '').toLowerCase().trim() === planName.toLowerCase().trim() ||
          (reqBillingCycle && String(candBp.cycle || '').toLowerCase().trim() === reqBillingCycle)) {
        matchedBp = candBp;
        break;
      }
    }
    if (!matchedBp && bPlansList.length === 1) matchedBp = bPlansList[0];
    if (reqBillingCycle === 'till batch validity' || (matchedBp && String(matchedBp.cycle || '').toLowerCase().trim() === 'till batch validity') || planName.toLowerCase().indexOf('till batch') !== -1) {
      var bvYmd = resolveBatchValidityDateServer_(targetBatch, settings);
      var bvDays = computeDaysUntilYmdServer_(bvYmd);
      if (bvDays > 0) validityDays = bvDays;
    }
    if (matchedBp && matchedBp.amount !== undefined && !isNaN(Number(matchedBp.amount))) {
      configuredFee = Math.max(0, Number(matchedBp.amount));
    } else if (feeCfg.batchFees && feeCfg.batchFees[targetBatch]) {
      var bf = feeCfg.batchFees[targetBatch];
      var bfRaw = (bf && bf.amount !== undefined) ? bf.amount : (bf && bf.fee !== undefined ? bf.fee : undefined);
      if (bfRaw !== undefined && bfRaw !== '' && !isNaN(Number(bfRaw))) {
        configuredFee = Math.max(0, Number(bfRaw));
      }
    }
  } else if (feeType === 'Member' && feeCfg && Array.isArray(feeCfg.memberPlans)) {
    var normPlanLow = planName.toLowerCase().trim();
    for (var mfi = 0; mfi < feeCfg.memberPlans.length; mfi++) {
      var mPlan = feeCfg.memberPlans[mfi];
      if (!mPlan) continue;
      var mNameLow = String(mPlan.name || '').toLowerCase().trim();
      var isPlanMatch = (mNameLow && (mNameLow === normPlanLow || mNameLow === reqMainPlanName || normPlanLow.indexOf(mNameLow + ' —') === 0 || normPlanLow.indexOf(mNameLow + ' -') === 0));
      if (!isPlanMatch) continue;
      var mOpts = Array.isArray(mPlan.billingOptions) ? mPlan.billingOptions : [];
      var matchedOpt = null;
      for (var moi = 0; moi < mOpts.length; moi++) {
        var mo = mOpts[moi];
        var moLabelLow = String(mo.label || mo.cycle || '').toLowerCase().trim();
        if ((reqBillingCycle && (String(mo.cycle || '').toLowerCase().trim() === reqBillingCycle || moLabelLow === reqBillingCycle)) ||
            (moLabelLow && normPlanLow.indexOf(moLabelLow) !== -1)) {
          matchedOpt = mo;
          break;
        }
      }
      if (matchedOpt && matchedOpt.amount !== undefined && !isNaN(Number(matchedOpt.amount))) {
        configuredFee = Math.max(0, Number(matchedOpt.amount));
      } else {
        var mpRaw = mPlan.amount !== undefined ? mPlan.amount : mPlan.fee;
        if (mpRaw !== undefined && mpRaw !== '' && !isNaN(Number(mpRaw))) {
          configuredFee = Math.max(0, Number(mpRaw));
        }
      }
      break;
    }
  }

  var payloadTotalFee = Number(payload.totalPlanFee !== undefined ? payload.totalPlanFee : (payload.originalAmount !== undefined ? payload.originalAmount : amountPaid));
  var rawTotalFee = (!isNaN(payloadTotalFee) && payloadTotalFee >= 0) ? payloadTotalFee : amountPaid;
  // Always enforce the server-configured plan fee when available so clients cannot tamper with plan price
  if (configuredFee !== null && !isNaN(configuredFee)) {
    rawTotalFee = configuredFee;
  }

  var couponCode = sanitizeInput(String(payload.couponCode || '').trim().toUpperCase());
  var discountAmount = 0;
  if (couponCode) {
    var cpEval = evaluateFeeCouponServer(feeCfg, couponCode, feeType, rawTotalFee, targetBatch);
    if (!cpEval.valid) {
      return { success: false, message: cpEval.message };
    }
    discountAmount = cpEval.discountAmount;
  }
  var netPlanFee = Math.max(0, rawTotalFee - discountAmount);
  var isZeroFeeApprovedFlow = Boolean(netPlanFee <= 0 || (configuredFee === 0) || (hasZeroFeeFlag && amountPaid <= 1 && netPlanFee <= 0));

  var utr = sanitizeInput(String(payload.utr || payload.transactionId || '').trim());
  var normUtr = utr.toUpperCase().replace(/\s+/g, '');

  if (isZeroFeeApprovedFlow) {
    amountPaid = 0;
    if (!normUtr || normUtr.length < 4 || normUtr === '-') {
      utr = 'FREE-0-' + Date.now().toString().slice(-6) + '-' + Math.floor(1000 + Math.random() * 9000);
      normUtr = utr.toUpperCase();
    }
  } else {
    if (!normUtr || normUtr.length < 4) {
      return { success: false, message: 'Please enter a valid UPI UTR / Transaction Reference ID.' };
    }
    if (amountPaid <= 0) {
      return { success: false, message: 'Payment amount must be greater than Rs. 0.' };
    }
  }

  // DUPLICATE UTR PREVENTION: Reject if same UTR already exists in Pending or Approved rows
  var existingLedger = getSheetData('FEE_LEDGER');
  for (var eIdx = 0; eIdx < existingLedger.length; eIdx++) {
    var exRow = existingLedger[eIdx];
    var exUtr = String(exRow.UTR || '').trim().toUpperCase().replace(/\s+/g, '');
    var exStatus = normalizeFeeStatusLabel(exRow.Status);
    if (exUtr && exUtr === normUtr && exStatus !== 'Rejected') {
      return {
        success: false,
        duplicateUtr: true,
        existingReceiptNo: String(exRow.ReceiptNo || ''),
        message: 'Duplicate UTR rejected: Transaction ID "' + utr + '" was already submitted under Receipt ' + (exRow.ReceiptNo || '-') + ' (' + exStatus + '). Each UTR can only be used once.'
      };
    }
  }

  // Sum previously approved payments for this student + batch (for Installment 2 / Balance tracking)
  var priorApprovedPaid = 0;
  if (feeType === 'Batch' && !isZeroFeeApprovedFlow) {
    for (var pIdx = 0; pIdx < existingLedger.length; pIdx++) {
      var pr = existingLedger[pIdx];
      if (String(pr.UserID || '') === userId &&
          String(pr.Batch || '').trim().toLowerCase() === targetBatch.toLowerCase() &&
          normalizeFeeStatusLabel(pr.Status) === 'Approved') {
        var prRem = Number(pr.RemainingBalance || pr.DueAmount || 0) || 0;
        var prTotal = Number(pr.TotalPlanFee || 0) || 0;
        if (prRem > 0 || prTotal > 0) {
          priorApprovedPaid += (Number(pr.AmountPaid || 0) || 0);
        }
      }
    }
  }
  var installmentLabel = sanitizeInput(String(payload.installmentLabel || (isZeroFeeApprovedFlow ? 'Free Enrollment (₹0 Paid)' : 'Full Payment')).trim()).slice(0, 60);
  var remainingBalance = isZeroFeeApprovedFlow ? 0 : Math.max(0, netPlanFee - priorApprovedPaid - amountPaid);
  if (installmentLabel.toLowerCase() === 'full payment' && amountPaid >= netPlanFee) {
    remainingBalance = 0;
  }

  var users = getSheetData('USERS');
  var studentName = sanitizeInput(String(payload.studentName || payload.requesterName || userId));
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === userId) {
      studentName = String(users[i].Name || studentName);
      break;
    }
  }
  var sheet = getOrCreateSheet('FEE_LEDGER');
  ensureSheetHeadersCached(sheet, 'FEE_LEDGER');
  var receiptNo = 'RPS-' + (feeType === 'Member' ? 'MEM-' : 'BAT-') + Date.now().toString().slice(-6);
  var nowIso = new Date().toISOString();
  var paymentMode = sanitizeInput(String(payload.paymentMode || (isZeroFeeApprovedFlow ? 'Free / 100% Coupon (₹0)' : 'UPI / QR')).trim());
  var defaultZeroRemark = couponCode ? ('100% Coupon (' + couponCode + ') — ₹0 Paid [₹0_FREE]') : 'Free Batch (₹0 Fee) Approval Request [₹0_FREE]';
  var remarks = sanitizeInput(rawRemarksInput || (isZeroFeeApprovedFlow ? defaultZeroRemark : '')).slice(0, 300) || '-';

  var ledgerHeaders = sheet.getLastColumn() > 0
    ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    : SHEET_SCHEMAS['FEE_LEDGER'];
  var isSelfEnrollmentSubmission = Boolean(payload.isSelfEnrollmentRequest === true || payload.autoApprove === false);
  var staffAutoApprove = Boolean(
    isStaffCaller &&
    isZeroFeeApprovedFlow &&
    payload.autoApprove === true &&
    payload.isAdminDirectAllocation === true &&
    !isSelfEnrollmentSubmission
  );
  var invoiceStatus = staffAutoApprove ? 'Approved' : 'Pending';
  var validityLabel = staffAutoApprove
    ? sanitizeInput(String(payload.validityDate || payload.validityUntil || 'Active (Assigned)').trim())
    : 'Pending Approval';

  var rowMap = {
    'ReceiptNo': receiptNo,
    'UserID': userId,
    'StudentName': studentName,
    'Batch': targetBatch,
    'Branch': staffAutoApprove ? 'Admin Allocation' : 'Online Portal',
    'AmountPaid': amountPaid,
    'PaymentMode': paymentMode,
    'ValidityUntil': validityLabel,
    'IssuedBy': staffAutoApprove ? 'Superadmin / Admin Direct Assignment' : (isZeroFeeApprovedFlow ? 'Student Self-Submit (₹0 Free)' : 'Student Self-Submit'),
    'Timestamp': nowIso,
    'FeeType': feeType,
    'PlanName': planName,
    'ValidityDays': validityDays,
    'UTR': utr,
    'Status': invoiceStatus,
    'Remarks': remarks,
    'ReviewedBy': staffAutoApprove ? sanitizeInput(String(payload.actorName || payload.requesterName || 'Superadmin').trim()) : '-',
    'ReviewedAt': staffAutoApprove ? nowIso : '-',
    'CouponCode': couponCode || '-',
    'DiscountAmount': discountAmount,
    'TotalPlanFee': netPlanFee,
    'InstallmentLabel': installmentLabel,
    'RemainingBalance': remainingBalance
  };
  var rowArr = [];
  for (var h = 0; h < ledgerHeaders.length; h++) {
    var col = String(ledgerHeaders[h] || '').trim();
    rowArr.push(rowMap[col] !== undefined ? rowMap[col] : '-');
  }
  sheet.appendRow(rowArr);
  invalidateSheetCache('FEE_LEDGER');
  if (staffAutoApprove && couponCode && Array.isArray(feeCfg.coupons)) {
    var autoCpUpdated = false;
    for (var aci = 0; aci < feeCfg.coupons.length; aci++) {
      if (String(feeCfg.coupons[aci].code || '').trim().toUpperCase() === couponCode) {
        feeCfg.coupons[aci].usedCount = (parseInt(String(feeCfg.coupons[aci].usedCount || 0), 10) || 0) + 1;
        autoCpUpdated = true;
        break;
      }
    }
    if (autoCpUpdated) writeFeeConfigTabular_(feeCfg);
  }
  handleLogActivity({
    userId: userId,
    userName: studentName,
    activityType: staffAutoApprove ? 'FEE_PAYMENT_VERIFIED' : 'FEE_PAYMENT_SUBMITTED',
    details: (staffAutoApprove ? 'Issued Approved ₹0 ' : 'Submitted ') + feeType + ' Fee (' + planName + ' · ' + installmentLabel + ' | Rs.' + amountPaid + (remainingBalance > 0 ? ' | Bal Rs.' + remainingBalance : '') + (couponCode ? ' | Coupon ' + couponCode : '') + ') for ' + targetBatch + ' | Ref: ' + utr + ' | Receipt: ' + receiptNo
  });
  return {
    success: true,
    receiptNo: receiptNo,
    amountPaid: amountPaid,
    isZeroFee: isZeroFeeApprovedFlow,
    status: invoiceStatus,
    remainingBalance: remainingBalance,
    discountAmount: discountAmount,
    message: staffAutoApprove
      ? ('Approved ₹0 Official Invoice generated (Receipt ' + receiptNo + ').')
      : (isZeroFeeApprovedFlow
          ? ('₹0 Enrollment Request submitted (Receipt ' + receiptNo + '). Admin will review and approve access shortly!')
          : ('Payment submitted (Receipt ' + receiptNo + '). Admin will review your UTR and approve access shortly!'))
  };
}

var RP_ALL_SPECIAL_COURSE_MODULES = ['audio', 'pitman', 'words', 'typingtest', 'cbttest', 'videocourse', 'pdf'];
var RP_BASE_HELPER_TABS = ['dashboard', 'profile', 'buy-plans', 'livetests', 'test', 'batch-leaderboard', 'batchhub', 'attendance-matrix', 'planner-goals', 'feedback'];

function computeUserAllowedTabsFromBatchesServer_(batchStr, feeCfg, existingTabsRaw, roleStr, membershipPlanName) {
  var cfg = feeCfg || {};
  var rawBatches = String(batchStr || '').split(/[,;|]+/).map(function(b) { return b.trim(); }).filter(Boolean);
  var paidBatches = [];
  for (var bi = 0; bi < rawBatches.length; bi++) {
    var low = rawBatches[bi].toLowerCase();
    if (low && low !== 'rp-trail' && low !== 'free tier' && low !== 'general batch' && low !== '-' && low !== 'all' && low !== 'all_batches') {
      paidBatches.push(rawBatches[bi]);
    }
  }
  var roleLow = String(roleStr || 'user').toLowerCase().trim();
  var isMember = (roleLow === 'member');
  if (paidBatches.length === 0 && !isMember) {
    return String(existingTabsRaw || 'ALL').trim() || 'ALL';
  }
  var hasUnrestrictedPlan = false;
  var hasConfiguredPlan = false;
  var unionedCourses = [];
  var collectPlanMods = function(modsArr) {
    hasConfiguredPlan = true;
    var arr = Array.isArray(modsArr) ? modsArr : [];
    if (arr.length === 0) {
      hasUnrestrictedPlan = true;
      return;
    }
    var hasNone = false;
    var validCount = 0;
    for (var mi = 0; mi < arr.length; mi++) {
      var mTok = String(arr[mi] || '').trim().toLowerCase();
      if (mTok === 'all' || mTok === '*') {
        hasUnrestrictedPlan = true;
        return;
      }
      if (mTok === 'none') {
        hasNone = true;
        continue;
      }
      if (RP_ALL_SPECIAL_COURSE_MODULES.indexOf(mTok) !== -1) {
        validCount++;
        if (unionedCourses.indexOf(mTok) === -1) unionedCourses.push(mTok);
      }
    }
    if (!hasNone && validCount >= RP_ALL_SPECIAL_COURSE_MODULES.length) {
      hasUnrestrictedPlan = true;
    }
  };

  if (cfg.batchPlans && typeof cfg.batchPlans === 'object') {
    for (var pbi = 0; pbi < paidBatches.length; pbi++) {
      var targetB = paidBatches[pbi].toLowerCase();
      var matchedPlans = null;
      for (var bKey in cfg.batchPlans) {
        if (cfg.batchPlans.hasOwnProperty(bKey) && String(bKey || '').trim().toLowerCase() === targetB) {
          matchedPlans = cfg.batchPlans[bKey];
          break;
        }
      }
      if (Array.isArray(matchedPlans) && matchedPlans.length > 0) {
        collectPlanMods(matchedPlans[0].allowedModules);
      } else if (cfg.batchFees && typeof cfg.batchFees === 'object') {
        for (var bfKey in cfg.batchFees) {
          if (cfg.batchFees.hasOwnProperty(bfKey) && String(bfKey || '').trim().toLowerCase() === targetB) {
            var bfEntry = cfg.batchFees[bfKey];
            if (bfEntry && typeof bfEntry === 'object') {
              collectPlanMods(bfEntry.allowedModules);
            }
            break;
          }
        }
      }
    }
  }

  if (isMember && Array.isArray(cfg.memberPlans) && cfg.memberPlans.length > 0) {
    var memPlanLow = String(membershipPlanName || '').toLowerCase().trim();
    var matchedMem = null;
    for (var mpi = 0; mpi < cfg.memberPlans.length; mpi++) {
      var mpNm = String(cfg.memberPlans[mpi].name || '').toLowerCase().trim();
      if (mpNm && (mpNm === memPlanLow || memPlanLow.indexOf(mpNm) === 0)) {
        matchedMem = cfg.memberPlans[mpi];
        break;
      }
    }
    if (!matchedMem) matchedMem = cfg.memberPlans[0];
    if (matchedMem) {
      collectPlanMods(matchedMem.allowedModules);
    }
  }

  if (!hasConfiguredPlan) {
    return String(existingTabsRaw || 'ALL').trim() || 'ALL';
  }
  if (hasUnrestrictedPlan || unionedCourses.length >= RP_ALL_SPECIAL_COURSE_MODULES.length) {
    return 'ALL';
  }
  if (unionedCourses.length === 0) {
    return RP_BASE_HELPER_TABS.join(',');
  }
  var out = RP_BASE_HELPER_TABS.concat(unionedCourses);
  if (unionedCourses.indexOf('words') !== -1) out.push('weak-vault');
  if (unionedCourses.indexOf('cbttest') !== -1) out.push('cbt-revision');
  if (unionedCourses.indexOf('typingtest') !== -1) out.push('learningtyping');
  return out.filter(function(v, idx, arr) { return arr.indexOf(v) === idx; }).join(',');
}

function mergeUserSpecialCoursesServer_(existingTabsRaw, incomingModules, hadExistingPaidAccess) {
  var rawIn = Array.isArray(incomingModules) ? incomingModules : [];
  var hasExplicitNone = rawIn.some(function(x) { return String(x || '').trim().toLowerCase() === 'none'; });
  var normIn = rawIn.map(function(x) { return String(x || '').trim().toLowerCase(); }).filter(function(x) { return RP_ALL_SPECIAL_COURSE_MODULES.indexOf(x) !== -1; });
  if (hasExplicitNone && !normIn.length) {
    var exNoneStr = String(existingTabsRaw || '').trim();
    var exNoneUpper = exNoneStr.toUpperCase();
    if (!exNoneStr || exNoneStr === '-' || exNoneUpper === 'ALL' || exNoneStr === '*') {
      return hadExistingPaidAccess ? 'ALL' : RP_BASE_HELPER_TABS.join(',');
    }
    return exNoneStr;
  }
  if (!normIn.length || normIn.length >= RP_ALL_SPECIAL_COURSE_MODULES.length) {
    return 'ALL';
  }
  var exStr = String(existingTabsRaw || '').trim();
  var exUpper = exStr.toUpperCase();
  if (hadExistingPaidAccess && (!exStr || exStr === '-' || exUpper === 'ALL' || exStr === '*')) {
    return 'ALL';
  }
  var preservedExtras = [];
  var existingCourses = [];
  if (exStr && exStr !== '-' && exUpper !== 'ALL' && exStr !== '*') {
    var parts = exStr.split(/[,;|]+/);
    for (var i = 0; i < parts.length; i++) {
      var tok = String(parts[i] || '').trim().toLowerCase();
      if (!tok) continue;
      if (RP_ALL_SPECIAL_COURSE_MODULES.indexOf(tok) !== -1) {
        if (existingCourses.indexOf(tok) === -1) existingCourses.push(tok);
      } else if (RP_BASE_HELPER_TABS.indexOf(tok) === -1 && preservedExtras.indexOf(tok) === -1) {
        preservedExtras.push(tok);
      }
    }
  }
  var mergedCourses = existingCourses.slice();
  for (var j = 0; j < normIn.length; j++) {
    if (mergedCourses.indexOf(normIn[j]) === -1) mergedCourses.push(normIn[j]);
  }
  if (mergedCourses.length >= RP_ALL_SPECIAL_COURSE_MODULES.length) {
    return 'ALL';
  }
  var out = RP_BASE_HELPER_TABS.concat(mergedCourses).concat(preservedExtras);
  if (mergedCourses.indexOf('words') !== -1) out.push('weak-vault');
  if (mergedCourses.indexOf('cbttest') !== -1) out.push('cbt-revision');
  if (mergedCourses.indexOf('typingtest') !== -1) out.push('learningtyping');
  return out.filter(function(v, idx, arr) { return arr.indexOf(v) === idx; }).join(',');
}

function handleVerifyFeePayment(payload) {
  payload = payload || {};
  var receiptNo = String(payload.receiptNo || '').trim();
  var decision = String(payload.decision || 'approve').toLowerCase().trim();
  var reviewerName = sanitizeInput(String(payload.actorName || payload.requesterName || 'Admin').trim());
  var remarks = sanitizeInput(String(payload.remarks || '').trim());
  if (!receiptNo) return { success: false, message: 'Receipt number is required.' };

  var sheet = getOrCreateSheet('FEE_LEDGER');
  ensureSheetHeadersCached(sheet, 'FEE_LEDGER');
  var rows = getSheetData('FEE_LEDGER');
  var targetRowIdx = -1;
  var rec = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].ReceiptNo) === receiptNo) {
      targetRowIdx = i + 2;
      rec = rows[i];
      break;
    }
  }
  if (targetRowIdx === -1 || !rec) {
    return { success: false, message: 'Fee receipt not found.' };
  }

  var nowIso = new Date().toISOString();
  var settings = getSheetData('SETTINGS');
  var feeCfg = parseFeeConfigSettings(settings);
  var feeType = String(rec.FeeType || (String(rec.Batch || '').indexOf('Member') !== -1 ? 'Member' : 'Batch')).trim();
  var isApprove = (decision === 'approve' || decision === 'approved' || decision === 'verified');
  var validityUntil = '-';

  if (isApprove) {
    var days = parseInt(payload.validityDays || rec.ValidityDays || 0, 10) || 0;
    var matchedMemberPlan = null;
    var matchedBatchPlanPre = null;
    if (feeType === 'Member' && Array.isArray(feeCfg.memberPlans)) {
      var recPlan = String(rec.PlanName || rec.InstallmentLabel || rec.InstallmentNo || '').toLowerCase().trim();
      for (var mpIdx = 0; mpIdx < feeCfg.memberPlans.length; mpIdx++) {
        var mpNameLow = String(feeCfg.memberPlans[mpIdx].name || '').toLowerCase().trim();
        if (mpNameLow && (mpNameLow === recPlan || recPlan.indexOf(mpNameLow + ' —') === 0 || recPlan.indexOf(mpNameLow + ' -') === 0 || recPlan.indexOf(mpNameLow + ' (') === 0)) {
          matchedMemberPlan = feeCfg.memberPlans[mpIdx];
          break;
        }
      }
    } else if (feeType === 'Batch') {
      var bPreArr = (feeCfg.batchPlans && Array.isArray(feeCfg.batchPlans[String(rec.Batch || '').trim()])) ? feeCfg.batchPlans[String(rec.Batch || '').trim()] : [];
      var recBpPreName = String(rec.PlanName || rec.InstallmentLabel || '').toLowerCase().trim();
      for (var bPreIdx = 0; bPreIdx < bPreArr.length; bPreIdx++) {
        var bpPreLow = String(bPreArr[bPreIdx].name || '').toLowerCase().trim();
        if (bpPreLow && (bpPreLow === recBpPreName || recBpPreName.indexOf(bpPreLow) !== -1)) {
          matchedBatchPlanPre = bPreArr[bPreIdx];
          break;
        }
      }
      if (!matchedBatchPlanPre && bPreArr.length > 0) matchedBatchPlanPre = bPreArr[0];
    }
    var isTillBatchValidityPlan = Boolean(
      feeType === 'Batch' && (
        (matchedBatchPlanPre && String(matchedBatchPlanPre.cycle || '').toLowerCase().trim() === 'till batch validity') ||
        String(rec.PlanName || rec.InstallmentLabel || '').toLowerCase().indexOf('till batch') !== -1 ||
        String(rec.PlanName || rec.InstallmentLabel || '').toLowerCase().indexOf('batch validity') !== -1
      )
    );
    var resolvedBatchValidYmd = isTillBatchValidityPlan ? resolveBatchValidityDateServer_(rec.Batch, settings) : '';
    if (days <= 0) {
      if (feeType === 'Member') {
        days = (matchedMemberPlan && matchedMemberPlan.validityDays) || feeCfg.memberValidityDays || 365;
      } else if (resolvedBatchValidYmd) {
        days = computeDaysUntilYmdServer_(resolvedBatchValidYmd) || 30;
      } else {
        var bEntry = feeCfg.batchFees && feeCfg.batchFees[String(rec.Batch || '').trim()];
        days = (bEntry && bEntry.validityDays) ? bEntry.validityDays : 30;
      }
    }
    var expDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    validityUntil = (payload.membershipValidUntil && String(payload.membershipValidUntil).trim())
      ? String(payload.membershipValidUntil).trim()
      : (resolvedBatchValidYmd || Utilities.formatDate(expDate, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd'));

    // Recompute accurate installment remaining balance on approval
    var recTotal = Number(rec.TotalPlanFee || 0) || Number(rec.AmountPaid || 0) || 0;
    var recRem = Math.max(0, Number(rec.RemainingBalance !== undefined && rec.RemainingBalance !== '' ? rec.RemainingBalance : (rec.DueAmount || 0)) || 0);
    if (feeType === 'Batch' && recTotal > 0) {
      var sumPaid = Number(rec.AmountPaid || 0) || 0;
      for (var sIdx = 0; sIdx < rows.length; sIdx++) {
        if (sIdx === (targetRowIdx - 2)) continue;
        var sr = rows[sIdx];
        if (String(sr.UserID || '') === String(rec.UserID || '') &&
            String(sr.Batch || '').trim().toLowerCase() === String(rec.Batch || '').trim().toLowerCase() &&
            normalizeFeeStatusLabel(sr.Status) === 'Approved') {
          var srTotal = Number(sr.TotalPlanFee || 0) || 0;
          var srRem = Number(sr.RemainingBalance || sr.DueAmount || 0) || 0;
          if (srRem > 0 || srTotal === recTotal) {
            sumPaid += (Number(sr.AmountPaid || 0) || 0);
          }
        }
      }
      recRem = Math.max(0, recTotal - sumPaid);
    }

    // Increment Coupon usedCount if a valid coupon was applied and this row wasn't already Approved
    var usedCoupon = String(rec.CouponCode || '').trim().toUpperCase();
    if (usedCoupon && usedCoupon !== '-' && normalizeFeeStatusLabel(rec.Status) !== 'Approved' && Array.isArray(feeCfg.coupons)) {
      var cpUpdated = false;
      for (var ci = 0; ci < feeCfg.coupons.length; ci++) {
        if (String(feeCfg.coupons[ci].code || '').trim().toUpperCase() === usedCoupon) {
          feeCfg.coupons[ci].usedCount = (parseInt(feeCfg.coupons[ci].usedCount || 0, 10) || 0) + 1;
          cpUpdated = true;
          break;
        }
      }
      if (cpUpdated) writeFeeConfigTabular_(feeCfg);
    }

    setRowNamedColumns(sheet, 'FEE_LEDGER', targetRowIdx, {
      'Status': 'Approved',
      'ValidityUntil': validityUntil,
      'RemainingBalance': recRem,
      'Remarks': remarks || (recRem > 0 ? ('Approved (Partial · Rs.' + recRem + ' balance remaining)') : 'Approved & Activated'),
      'ReviewedBy': reviewerName,
      'ReviewedAt': nowIso
    });

    var targetUid = String(rec.UserID || '').trim();
    var userSheet = getOrCreateSheet('USERS');
    var users = getSheetData('USERS');
    for (var u = 0; u < users.length; u++) {
      if (String(users[u].UserID) === targetUid) {
        var uRowIdx = u + 2;
        var prefs = readUserSettingsFromRow(users[u], false);
        var targetRecBatchLow = String(rec.Batch || '').trim().toLowerCase();
        var prevBatchesCheck = normalizeUserBatchesWithFreeTier(users[u].Batch || '').split(',');
        var otherPaidBatches = [];
        for (var pb = 0; pb < prevBatchesCheck.length; pb++) {
          var pbl = prevBatchesCheck[pb].trim().toLowerCase();
          if (pbl && pbl !== 'rp-trail' && pbl !== 'free tier' && pbl !== '-' && pbl !== targetRecBatchLow) {
            otherPaidBatches.push(prevBatchesCheck[pb].trim());
          }
        }
        var hadOtherPaidAccess = otherPaidBatches.length > 0 || (feeType !== 'Member' && String(users[u].Role || '').toLowerCase().trim() === 'member');
        var priorResolvedTabs = hadOtherPaidAccess
          ? computeUserAllowedTabsFromBatchesServer_(
              otherPaidBatches.join(', '),
              feeCfg,
              prefs.allowedPortalTabs,
              feeType !== 'Member' ? users[u].Role : 'user',
              prefs.membershipPlan
            )
          : prefs.allowedPortalTabs;
        var hadPriorUnrestrictedAll = hadOtherPaidAccess && String(priorResolvedTabs || '').toUpperCase() === 'ALL';

        if (feeType === 'Member') {
          var curRole = String(users[u].Role || 'user').toLowerCase().trim();
          var normalizedMemberBatches = normalizeUserBatchesWithFreeTier(users[u].Batch || 'RP-Trail');
          var memberRowPatch = {};
          if (curRole !== 'admin' && curRole !== 'superadmin') {
            memberRowPatch['Role'] = 'member';
            users[u].Role = 'member';
          }
          if (normalizedMemberBatches !== String(users[u].Batch || '').trim()) {
            memberRowPatch['Batch'] = normalizedMemberBatches;
            users[u].Batch = normalizedMemberBatches;
          }
          if (Object.keys(memberRowPatch).length > 0) {
            setRowNamedColumns(userSheet, 'USERS', uRowIdx, memberRowPatch);
          }
          var resolvedPlanName = String(payload.membershipPlan || rec.PlanName || rec.InstallmentLabel || rec.InstallmentNo || (matchedMemberPlan && matchedMemberPlan.name) || 'Member All-Access Pass').trim();
          var resolvedScope = String(payload.memberAccessScope || (matchedMemberPlan && matchedMemberPlan.accessScope) || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase().trim();
          var resolvedIncluded = payload.memberIncludedBatches !== undefined
            ? payload.memberIncludedBatches
            : (matchedMemberPlan && Array.isArray(matchedMemberPlan.includedBatches) ? matchedMemberPlan.includedBatches : '');
          var resolvedUpcoming = payload.memberIncludeUpcoming !== undefined
            ? Boolean(payload.memberIncludeUpcoming)
            : Boolean((matchedMemberPlan && matchedMemberPlan.includeUpcoming) || resolvedScope === 'ALL_PAST_CURRENT_UPCOMING' || resolvedScope === 'CURRENT_AND_UPCOMING');

          prefs.membershipPlan = resolvedPlanName;
          prefs.membershipValidUntil = validityUntil;
          prefs.manuallyExpiredByAdmin = false;
          prefs.memberAccessScope = resolvedScope;
          prefs.memberIncludedBatches = Array.isArray(resolvedIncluded) ? resolvedIncluded.join(', ') : String(resolvedIncluded || '');
          prefs.memberIncludeUpcoming = resolvedUpcoming;
          prefs.memberJoinDate = Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
          prefs.feeStatus = 'Member Approved (' + resolvedPlanName + ' till ' + validityUntil + ')';
          if (payload.studentTabPermissions !== undefined && String(payload.studentTabPermissions).trim()) {
            prefs.allowedPortalTabs = sanitizeInput(String(payload.studentTabPermissions).trim());
          } else if (matchedMemberPlan) {
            prefs.allowedPortalTabs = mergeUserSpecialCoursesServer_(priorResolvedTabs, matchedMemberPlan.allowedModules || [], hadPriorUnrestrictedAll);
          }
          users[u].StudentTabPermissions = prefs.allowedPortalTabs;
        } else {
          var batchName = String(rec.Batch || '').trim();
          var updatedBatch = normalizeUserBatchesWithFreeTier(batchName + ', ' + String(users[u].Batch || ''));
          setRowNamedColumns(userSheet, 'USERS', uRowIdx, { 'Batch': updatedBatch });
          users[u].Batch = updatedBatch;
          var prevValidYmd = normalizeSheetDateYmd_(prefs.enrollmentValidUntil || (users[u].BatchValidUntil && users[u].BatchValidUntil !== '-' ? users[u].BatchValidUntil : '') || '');
          var effectiveValidYmd = validityUntil;
          if (!prefs.manuallyExpiredByAdmin && prevValidYmd && prevValidYmd !== '-' && /^\d{4}-\d{2}-\d{2}$/.test(prevValidYmd) && /^\d{4}-\d{2}-\d{2}$/.test(validityUntil) && prevValidYmd > validityUntil) {
            effectiveValidYmd = prevValidYmd;
          }
          prefs.enrollmentValidUntil = effectiveValidYmd;
          prefs.manuallyExpiredByAdmin = false;
          prefs.autoSwitchedToFreeTier = false;
          prefs.feeStatus = recRem > 0
            ? ('Batch Approved (' + batchName + ' · Rs.' + recRem + ' balance due)')
            : ('Batch Approved (' + batchName + ' till ' + validityUntil + ')');
          if (payload.studentTabPermissions !== undefined && String(payload.studentTabPermissions).trim()) {
            prefs.allowedPortalTabs = sanitizeInput(String(payload.studentTabPermissions).trim());
          } else {
            var bPlansArr = (feeCfg.batchPlans && Array.isArray(feeCfg.batchPlans[batchName])) ? feeCfg.batchPlans[batchName] : [];
            var matchedBatchPlan = null;
            var recBpName = String(rec.PlanName || rec.InstallmentLabel || '').toLowerCase().trim();
            for (var bpi = 0; bpi < bPlansArr.length; bpi++) {
              var bpNameLow = String(bPlansArr[bpi].name || '').toLowerCase().trim();
              if (bpNameLow && (bpNameLow === recBpName || recBpName.indexOf(bpNameLow) !== -1)) {
                matchedBatchPlan = bPlansArr[bpi];
                break;
              }
            }
            if (!matchedBatchPlan && bPlansArr.length > 0) matchedBatchPlan = bPlansArr[0];
            var incomingBatchMods = (matchedBatchPlan && Array.isArray(matchedBatchPlan.allowedModules))
              ? matchedBatchPlan.allowedModules
              : ((feeCfg.batchFees && feeCfg.batchFees[batchName] && Array.isArray(feeCfg.batchFees[batchName].allowedModules)) ? feeCfg.batchFees[batchName].allowedModules : []);
            prefs.allowedPortalTabs = mergeUserSpecialCoursesServer_(priorResolvedTabs, incomingBatchMods, hadPriorUnrestrictedAll);
          }
          users[u].StudentTabPermissions = prefs.allowedPortalTabs;
        }
        syncUserReadableColumns(userSheet, uRowIdx, users[u], prefs);
        invalidateSheetCache('USERS');
        try {
          var feeUserEmail = String(users[u].Email || '').trim();
          if (feeUserEmail && feeUserEmail.indexOf('@') > 0) {
            if (feeType === 'Member') {
              sendAccountLifecycleEmail_(feeUserEmail, users[u].Name || targetUid, 'STATUS_UPGRADED', {
                previousRole: 'USER',
                newRole: 'MEMBER',
                planName: prefs.membershipPlan || 'Member All-Access Pass',
                validityDate: validityUntil,
                updatedBy: reviewerName
              });
            } else {
              sendAccountLifecycleEmail_(feeUserEmail, users[u].Name || targetUid, 'BATCH_APPROVED_OR_ALLOTTED', {
                batch: String(rec.Batch || users[u].Batch || '').trim(),
                validityDate: validityUntil,
                updatedBy: reviewerName
              });
            }
          }
        } catch (_feeMailErr) {}
        break;
      }
    }
  } else {
    setRowNamedColumns(sheet, 'FEE_LEDGER', targetRowIdx, {
      'Status': 'Rejected',
      'ValidityUntil': '-',
      'Remarks': remarks || 'Payment could not be verified',
      'ReviewedBy': reviewerName,
      'ReviewedAt': nowIso
    });
  }

  invalidateSheetCache('FEE_LEDGER');
  return {
    success: true,
    receiptNo: receiptNo,
    status: isApprove ? 'Approved' : 'Rejected',
    validityUntil: validityUntil,
    message: isApprove
      ? ('Receipt ' + receiptNo + ' Approved! Access activated until ' + validityUntil + '.')
      : ('Receipt ' + receiptNo + ' marked as Rejected.')
  };
}

function handleGetFeeLedger(payload) {
  payload = payload || {};
  var role = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var uid = String(payload._verifiedUserId || payload.userId || '').trim();
  var all = getSheetData('FEE_LEDGER').slice().reverse().map(function(r) {
    var c = {};
    for (var k in r) { if (r.hasOwnProperty(k)) c[k] = r[k]; }
    c.Status = normalizeFeeStatusLabel(r.Status);
    return c;
  });
  if (role === 'admin' || role === 'superadmin') {
    return { success: true, ledger: all };
  }
  var own = all.filter(function(r) { return String(r.UserID || '') === uid; });
  return { success: true, ledger: own };
}

function handleUpdateMemberAccessScope(payload) {
  payload = payload || {};
  var targetUserId = String(payload.targetUserId || payload.userId || '').trim();
  if (!targetUserId) return { success: false, message: 'Target User ID is required.' };
  var userSheet = getOrCreateSheet('USERS');
  var users = getSheetData('USERS');
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].UserID) === targetUserId) {
      var rowIndex = i + 2;
      var prefs = readUserSettingsFromRow(users[i], false);
      var rawSetRole = String(payload.newRole || 'member').toLowerCase().trim();
      var setRole = (rawSetRole === 'user') ? 'user' : 'member';
      var currentRole = isPrimarySuperadminEmail(users[i].Email) ? 'superadmin' : String(users[i].Role || 'user').toLowerCase().trim();
      var callerRole = String(payload._verifiedRole || '').toLowerCase().trim();
      if ((currentRole === 'admin' || currentRole === 'superadmin') && callerRole !== 'superadmin') {
        return { success: false, unauthorized: true, message: 'Only a Superadmin can modify Admin or Superadmin membership scope.' };
      }
      if (currentRole !== 'admin' && currentRole !== 'superadmin') {
        setRowNamedColumns(userSheet, 'USERS', rowIndex, { 'Role': setRole });
        users[i].Role = setRole;
      }
      var scope = String(payload.memberAccessScope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase().trim();
      var incBatches = Array.isArray(payload.memberIncludedBatches)
        ? payload.memberIncludedBatches.map(function(x) { return sanitizeInput(String(x || '').trim()); }).filter(Boolean).join(', ')
        : sanitizeInput(String(payload.memberIncludedBatches || '').trim());
      var incUpcoming = payload.memberIncludeUpcoming !== undefined
        ? Boolean(payload.memberIncludeUpcoming)
        : (scope === 'ALL_PAST_CURRENT_UPCOMING' || scope === 'CURRENT_AND_UPCOMING');
      var planName = sanitizeInput(String(payload.membershipPlan || prefs.membershipPlan || 'Member Pass').trim());
      var validUntil = String(payload.membershipValidUntil !== undefined ? payload.membershipValidUntil : (prefs.membershipValidUntil || '')).trim();
      var joinDate = String(payload.memberJoinDate || prefs.memberJoinDate || Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'yyyy-MM-dd')).trim();

      prefs.memberAccessScope = scope;
      prefs.memberIncludedBatches = incBatches;
      prefs.memberIncludeUpcoming = incUpcoming;
      prefs.membershipPlan = planName;
      prefs.membershipValidUntil = validUntil;
      prefs.memberJoinDate = joinDate;
      prefs.feeStatus = 'Member (' + planName + (validUntil && validUntil !== '-' ? (' till ' + validUntil) : '') + ')';

      var updatedStudentTabs = '';
      if (payload.studentTabPermissions !== undefined) {
        updatedStudentTabs = sanitizeInput(String(payload.studentTabPermissions || 'ALL').trim()) || 'ALL';
        prefs.allowedPortalTabs = updatedStudentTabs;
      } else if (Array.isArray(payload.memberAllowedModules)) {
        if (payload.memberAllowedModules.length === 0 || payload.memberAllowedModules.indexOf('ALL') !== -1) {
          updatedStudentTabs = 'ALL';
        } else {
          var helperTabs = ['dashboard', 'profile', 'buy-plans', 'livetests', 'test', 'batch-leaderboard', 'batchhub', 'attendance-matrix', 'planner-goals', 'feedback'];
          var modsClean = payload.memberAllowedModules.map(function(m) { return sanitizeInput(String(m || '').trim().toLowerCase()); }).filter(Boolean);
          var combinedTabs = helperTabs.concat(modsClean);
          if (modsClean.indexOf('words') !== -1) combinedTabs.push('weak-vault');
          if (modsClean.indexOf('cbttest') !== -1) combinedTabs.push('cbt-revision');
          if (modsClean.indexOf('typingtest') !== -1) combinedTabs.push('learningtyping');
          updatedStudentTabs = combinedTabs.filter(function(v, idx, arr) { return arr.indexOf(v) === idx; }).join(',');
        }
        prefs.allowedPortalTabs = updatedStudentTabs;
      }

      syncUserReadableColumns(userSheet, rowIndex, users[i], prefs);
      invalidateSheetCache('USERS');
      var generatedMemberInvoice = null;
      if (payload.skipAutoZeroInvoice !== true && setRole === 'member') {
        generatedMemberInvoice = appendApprovedManualZeroFeeInvoiceServer({
          userId: targetUserId,
          studentName: users[i].Name || targetUserId,
          batch: planName,
          planName: planName,
          feeType: 'Member',
          validityDate: validUntil || 'Active (Assigned)',
          actorName: String(payload.actorName || 'Superadmin').trim()
        });
      }
      handleLogActivity({
        userId: String(payload._verifiedUserId || 'ADMIN'),
        userName: String(payload.actorName || 'Admin'),
        activityType: 'MEMBER_ACCESS_SCOPE_UPDATED',
        details: 'Set Member Access for ' + (users[i].Name || targetUserId) + ' -> Scope: ' + scope + (incBatches ? (' | Batches: ' + incBatches) : '') + ' | Upcoming: ' + (incUpcoming ? 'Yes' : 'No') + (validUntil ? (' | Valid Till: ' + validUntil) : '') + (updatedStudentTabs ? (' | Courses: ' + updatedStudentTabs) : '')
      });
      return {
        success: true,
        targetUserId: targetUserId,
        memberAccessScope: scope,
        memberIncludedBatches: incBatches,
        memberIncludeUpcoming: incUpcoming,
        membershipPlan: planName,
        membershipValidUntil: validUntil,
        memberJoinDate: joinDate,
        studentTabPermissions: updatedStudentTabs || String(prefs.allowedPortalTabs || 'ALL'),
        generatedInvoice: generatedMemberInvoice,
        message: 'Member batch & course access updated cleanly for ' + (users[i].Name || targetUserId) + '!'
      };
    }
  }
  return { success: false, message: 'User not found.' };
}

function handleGetStreamRecord(payload) {
  payload = payload || {};
  var collection = String(payload.collection || 'materials').toLowerCase().trim();
  var targetId = String(payload.id || payload.materialId || '').trim();
  var offset = Math.max(0, parseInt(payload.offset || 0, 10) || 0);
  var role = String(payload._verifiedRole || 'guest').toLowerCase().trim();
  var uid = String(payload._verifiedUserId || payload.userId || '').trim();
  var isAdmin = (role === 'admin' || role === 'superadmin');

  if (collection.indexOf('admin_') === 0 && !isAdmin) {
    return { success: false, unauthorized: true, message: 'Administrator authorization required.' };
  }

  var list = [];
  var meta = {};

  if (collection === 'materials') {
    var streamCallerCtx = resolveCallerContextForMaterials_(payload);
    var type = String(payload.type || '').toLowerCase().trim();
    var includeScheduled = Boolean((payload.includeScheduled || targetId) && isAdmin);
    var allMats = hydrateCbtMaterialsWithQuestions_(getSheetData('MATERIALS'));
    if (!includeScheduled) {
      allMats = allMats.filter(isMaterialWithinScheduleWindow);
    }
    if (targetId) {
      var foundMat = null;
      for (var fi = 0; fi < allMats.length; fi++) {
        if (String(allMats[fi].ID || allMats[fi].id || '').trim() === targetId) {
          foundMat = redactLockedMaterialForCaller_(allMats[fi], streamCallerCtx);
          break;
        }
      }
      return {
        success: Boolean(foundMat),
        collection: collection,
        record: foundMat,
        item: foundMat,
        items: foundMat ? [foundMat] : [],
        totalCount: foundMat ? 1 : 0,
        hasMore: false,
        message: foundMat ? 'Record loaded.' : 'Material record not found.'
      };
    }
    list = (!type || type === 'all') ? allMats : allMats.filter(function(m) { return isTypeMatch(m.Type, type); });
    list = list.map(function(m) { return redactLockedMaterialForCaller_(m, streamCallerCtx); });
    if (offset === 0) {
      var allSubtabs = getSheetData('SUBTABS');
      meta.subtabs = (!type || type === 'all') ? allSubtabs : allSubtabs.filter(function(s) { return isTypeMatch(s.Type, type); });
    }
  } else if (collection === 'history') {
    var allH = getSheetData('TEST_HISTORY').slice().reverse();
    if (!isAdmin || payload.onlyOwn === true) {
      allH = allH.filter(function(h) { return String(h.UserID || '') === uid; });
    }
    list = allH.map(projectLightweightHistoryRow);
  } else if (collection === 'fee_ledger') {
    var allF = getSheetData('FEE_LEDGER').slice().reverse();
    if (!isAdmin || payload.onlyOwn === true) {
      allF = allF.filter(function(f) { return String(f.UserID || '') === uid; });
    }
    list = allF.map(function(r) {
      var c = {};
      for (var k in r) { if (r.hasOwnProperty(k)) c[k] = r[k]; }
      c.Status = normalizeFeeStatusLabel(r.Status);
      return c;
    });
  } else if (collection === 'admin_users') {
    list = getSheetData('USERS').map(function(u) {
      var safeU = {};
      for (var k in u) {
        if (u.hasOwnProperty(k) && k !== 'Password' && k !== 'VisiblePassword' && k !== 'SessionToken' && k !== 'UserPreferencesJson') safeU[k] = u[k];
      }
      var prefs = readUserSettingsFromRow(u, false);
      safeU.Password = '';
      safeU.PasswordStatus = 'Your Preferred Password';
      safeU.Batch = normalizeUserBatchesWithFreeTier(safeU.Batch || 'RP-Trail');
      safeU.Role = isPrimarySuperadminEmail(safeU.Email) ? 'superadmin' : String(safeU.Role || 'user').toLowerCase().trim();
      safeU.EmailVerified = Boolean(prefs.emailVerified === true || safeU.Role === 'superadmin');
      safeU.MobileVerified = Boolean(prefs.mobileVerified === true || safeU.Role === 'superadmin');
      safeU.ParentName = String(prefs.parentName || '').trim() || String(safeU.Name || '');
      safeU.ParentMobile = String(prefs.parentMobile || '').trim() || String(safeU.Mobile || '');
      safeU.ParentEmail = String(prefs.parentEmail || '').trim() || String(safeU.Email || '');
      safeU.MemberAccessScope = String(prefs.memberAccessScope || (safeU.Role === 'member' ? 'ALL_PAST_CURRENT_UPCOMING' : ''));
      safeU.MemberIncludedBatches = String(prefs.memberIncludedBatches || '');
      safeU.MemberIncludeUpcoming = Boolean(prefs.memberIncludeUpcoming === true);
      safeU.MemberJoinDate = String(prefs.memberJoinDate || '');
      safeU.MembershipPlan = String(prefs.membershipPlan || (safeU.Role === 'member' ? 'Member All-Access Pass' : 'Standard'));
      safeU.MembershipValidUntil = String(prefs.membershipValidUntil || '');
      safeU.FeeStatus = String(prefs.feeStatus || 'Free (RP-Trail)');
      return safeU;
    });
  } else if (collection === 'admin_logs') {
    list = getSheetData('ACTIVITY_LOGS').slice().reverse();
  } else if (collection === 'admin_feedback') {
    list = getSheetData('FEEDBACK').slice().reverse();
  } else if (collection === 'admin_materials') {
    var mats = hydrateCbtMaterialsWithQuestions_(getSheetData('MATERIALS'));
    var hws = getSheetData('HOMEWORK').map(function(h) {
      return { ID: h.ID, Type: 'homework', Title: h.Title, Subtab: h.TargetDate || '-', ContentOrUrl: h.Details || '-', AccessLevel: 'public' };
    });
    var anns = getSheetData('ANNOUNCEMENTS').map(function(a) {
      return { ID: a.ID, Type: 'announcement', Title: a.Title, Subtab: '-', ContentOrUrl: a.Content || '-', AccessLevel: 'public' };
    });
    list = mats.concat(hws).concat(anns);
    if (targetId) {
      var matchedAdm = null;
      for (var ai = 0; ai < list.length; ai++) {
        if (String(list[ai].ID || list[ai].id || '').trim() === targetId) {
          matchedAdm = list[ai];
          break;
        }
      }
      return {
        success: Boolean(matchedAdm),
        collection: collection,
        record: matchedAdm,
        item: matchedAdm,
        items: matchedAdm ? [matchedAdm] : [],
        totalCount: matchedAdm ? 1 : 0,
        hasMore: false,
        message: matchedAdm ? 'Record loaded.' : 'Record not found.'
      };
    }
  } else {
    return { success: false, message: 'Unknown stream collection: ' + collection };
  }

  var totalCount = list.length;
  var batchSize = Math.min(50, Math.max(1, parseInt(payload.batchSize || 15, 10) || 15));
  var items = offset < totalCount ? list.slice(offset, offset + batchSize) : [];
  var nextOffset = offset + items.length;
  var hasMore = nextOffset < totalCount;
  return {
    success: true,
    collection: collection,
    offset: offset,
    batchSize: batchSize,
    nextOffset: nextOffset,
    totalCount: totalCount,
    total: totalCount,
    items: items,
    item: items.length > 0 ? items[0] : null,
    record: items.length > 0 ? items[0] : null,
    hasMore: hasMore,
    meta: meta
  };
}

function handleGetTestHistoryDetail(payload) {
  payload = payload || {};
  var historyId = String(payload.historyId || '').trim();
  var uid = String(payload._verifiedUserId || payload.userId || '').trim();
  var role = String(payload._verifiedUserRole || payload._verifiedRole || 'user').toLowerCase().trim();
  var isStaff = (role === 'admin' || role === 'superadmin');
  var fallbackExam = String(payload.examName || '').trim().toLowerCase();
  var fallbackDate = String(payload.date || '').trim();
  if (!historyId && !fallbackExam) return { success: false, message: 'History ID required.' };

  var normalizeMatchDateIso = function(val) {
    if (!val) return '';
    if (val instanceof Date && !isNaN(val.getTime())) {
      return Utilities.formatDate(val, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
    }
    var s = String(val).trim();
    var isoM = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoM) return isoM[1];
    var dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmy) {
      return dmy[3] + '-' + ('0' + dmy[2]).slice(-2) + '-' + ('0' + dmy[1]).slice(-2);
    }
    var parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      return Utilities.formatDate(parsed, DbConnectionManager.getTimeZone(), 'yyyy-MM-dd');
    }
    return s;
  };
  var fallbackDateIso = normalizeMatchDateIso(fallbackDate);

  var searchSheetRows = function(sheetName) {
    var rows = getSheetData(sheetName);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (historyId && (String(r.HistoryID || '').trim() === historyId || String(r.TestID || '').trim() === historyId)) {
        return r;
      }
    }
    if (fallbackExam) {
      for (var j = rows.length - 1; j >= 0; j--) {
        var r2 = rows[j];
        var sameUser = !uid || String(r2.UserID || '').trim() === uid;
        var sameExam = String(r2.ExamName || '').trim().toLowerCase() === fallbackExam;
        var rowDateIso = normalizeMatchDateIso(r2.Date || r2.Timestamp || '');
        var sameDate = !fallbackDateIso || !rowDateIso || rowDateIso === fallbackDateIso;
        if (sameUser && sameExam && sameDate) return r2;
      }
    }
    return null;
  };

  var matched = searchSheetRows('TEST_HISTORY') || searchSheetRows('TEST_HISTORY_ARCHIVE');
  if (!matched) {
    return { success: false, message: 'Test record not found.' };
  }
  if (!isStaff && uid && String(matched.UserID || '').trim() !== uid) {
    return { success: false, message: 'Unauthorized.' };
  }
  var recordClone = {};
  for (var rk in matched) recordClone[rk] = matched[rk];
  if (recordClone.ExtraMetaJson && recordClone.ExtraMetaJson !== '-') {
    try {
      var detMeta = JSON.parse(String(recordClone.ExtraMetaJson));
      if (detMeta && typeof detMeta === 'object') {
        for (var mk in detMeta) {
          if (detMeta.hasOwnProperty(mk) && recordClone[mk] === undefined) {
            recordClone[mk] = detMeta[mk];
          }
        }
      }
    } catch (_dmErr) {}
  }
  var examLow = String(recordClone.ExamName || '').toLowerCase();
  var tabLow = String(recordClone.TabType || recordClone.tabType || '').toLowerCase();
  var isCbtRec = String(recordClone.IsCbtExam || '').toLowerCase() === 'yes' || examLow.indexOf('cbt') !== -1;
  var isStenoRec = !isCbtRec && (
    examLow.indexOf('audio') !== -1 ||
    examLow.indexOf('steno') !== -1 ||
    examLow.indexOf('pitman') !== -1 ||
    tabLow === 'audio' ||
    tabLow === 'pitman'
  );
  if (isCbtRec && recordClone.HistoryID) {
    var reviewRows = readCbtReviewLogForHistoryId_(recordClone.HistoryID);
    if (reviewRows && reviewRows.length > 0) {
      recordClone.cbtQuestionsReview = reviewRows;
      recordClone.isCbtExam = true;
    }
  }
  // Hydrate matching Shorthand Pad photo ONLY for Steno/Audio/Pitman tests when passage title or historyId actually matches
  if (isStenoRec && (!recordClone.ShorthandPadUrl || recordClone.ShorthandPadUrl === '-')) {
    try {
      var padsRows = getSheetData('SHORTHAND_PADS') || [];
      var targetUid = String(recordClone.UserID || uid || '').trim().toLowerCase();
      var targetTitle = String(recordClone.PassageTitle || recordClone.ExamName || '').toLowerCase().trim();
      var targetHid = String(recordClone.HistoryID || '').trim();
      var bestPadUrl = '';
      for (var pi = padsRows.length - 1; pi >= 0; pi--) {
        var pr = padsRows[pi];
        var pUid = String(pr.UserID || '').trim().toLowerCase();
        var pUrl = String(pr.ImageUrl || pr.PhotoUrl || pr.FileUrl || '').trim();
        if (!pUrl || pUrl === '-') continue;
        if (targetUid && pUid && pUid !== targetUid) continue;
        if (targetHid && String(pr.HistoryID || pr.TestResultID || '').trim() === targetHid) {
          bestPadUrl = pUrl;
          break;
        }
        var pTitle = String(pr.PassageTitle || pr.MaterialTitle || pr.ExamName || pr.Title || '').toLowerCase().trim();
        if (targetTitle && pTitle && (pTitle.indexOf(targetTitle) !== -1 || targetTitle.indexOf(pTitle) !== -1)) {
          bestPadUrl = pUrl;
          break;
        }
      }
      if (bestPadUrl) {
        recordClone.ShorthandPadUrl = bestPadUrl;
        recordClone.shorthandPadUrl = bestPadUrl;
      }
    } catch (_padHydErr) {}
  }
  return { success: true, record: recordClone };
}

// =========================================================================
// SAFE IDEMPOTENT MIGRATION: EXISTING GOOGLE SHEET DATA -> 1-VALUE-PER-CELL
// Migrates all existing JSON/packed cells into clean tabular sheets WITHOUT
// losing any existing data. NEVER touches EVALUATION_RULES (exempt per policy).
// =========================================================================
function migrateLegacyJsonToTabularSheetsOnce_(forceRun) {
  var props = null;
  try {
    props = PropertiesService.getScriptProperties();
    if (!forceRun && props.getProperty('RP_TABULAR_V2_MIGRATED') === 'DONE') {
      return { skipped: true, message: 'Tabular migration already completed.' };
    }
  } catch (e) {}

  var migrated = [];
  var settingsRows = [];
  try { settingsRows = getSheetData('SETTINGS') || []; } catch (sErr) {}
  var settingsLookup = {};
  for (var si = 0; si < settingsRows.length; si++) {
    var sk = String(settingsRows[si].Key || '').toUpperCase().trim();
    if (sk && settingsRows[si].Value && settingsRows[si].Value !== '-') {
      settingsLookup[sk] = settingsRows[si].Value;
    }
  }

  // 1. Telegram Config -> scalar SETTINGS keys
  if (settingsLookup['TELEGRAM_WEBHOOK_CONFIG_JSON']) {
    try {
      var tgCfg = parseTelegramConfigSettings(settingsRows);
      upsertSettingsScalarMap({
        'TELEGRAM_HAS_BOT_TOKEN': tgCfg.hasBotToken ? 'Yes' : 'No',
        'TELEGRAM_CHAT_ID': tgCfg.chatId || '-',
        'TELEGRAM_CHANNEL_LINK': tgCfg.channelLink || '-',
        'TELEGRAM_AUTO_SEND': tgCfg.autoSendEnabled ? 'Yes' : 'No',
        'TELEGRAM_ENABLED': tgCfg.enabled ? 'Yes' : 'No',
        'TELEGRAM_AUTO_PING_HOMEWORK': tgCfg.autoPingHomework ? 'Yes' : 'No',
        'TELEGRAM_AUTO_PING_LIVETESTS': tgCfg.autoPingLiveTests ? 'Yes' : 'No',
        'TELEGRAM_UPDATED_AT': tgCfg.updatedAt || new Date().toISOString()
      });
      removeSettingsKey('TELEGRAM_WEBHOOK_CONFIG_JSON');
      migrated.push('TELEGRAM_CONFIG');
    } catch (e1) {}
  }

  // 2. Content Auto-Delete Policy -> scalar SETTINGS keys
  if (settingsLookup['CONTENT_AUTO_DELETE_POLICY']) {
    try {
      var adPol = parseContentAutoDeletePolicy(settingsRows);
      upsertSettingsScalarMap({
        'AUTODELETE_ENABLED': adPol.enabled ? 'Yes' : 'No',
        'AUTODELETE_DEFAULT_DAYS': adPol.defaultDays || 0,
        'AUTODELETE_EXPIRED': adPol.deleteExpiredAutomatically ? 'Yes' : 'No',
        'AUTODELETE_TARGET_TYPES': (adPol.targetTypes || ['all']).join(', '),
        'AUTODELETE_UPDATED_AT': adPol.updatedAt || new Date().toISOString()
      });
      removeSettingsKey('CONTENT_AUTO_DELETE_POLICY');
      migrated.push('CONTENT_AUTO_DELETE_POLICY');
    } catch (e2) {}
  }

  // 3. Activity Archival Meta -> scalar SETTINGS keys
  if (settingsLookup['ACTIVITY_ARCHIVAL_META_JSON']) {
    try {
      var archMeta = parseReadableSheetData(settingsLookup['ACTIVITY_ARCHIVAL_META_JSON'], {});
      if (archMeta && typeof archMeta === 'object') {
        upsertSettingsScalarMap({
          'ACTIVITY_ARCHIVAL_LAST_RUN': archMeta.lastRunAt || '-',
          'ACTIVITY_ARCHIVAL_LAST_COUNT': Number(archMeta.lastArchivedCount || 0) || 0,
          'ACTIVITY_ARCHIVAL_RETENTION_DAYS': Number(archMeta.retentionDays || 90) || 90,
          'ACTIVITY_ARCHIVAL_ACTIVE_COUNT': Number(archMeta.activeLogCount || 0) || 0
        });
      }
      removeSettingsKey('ACTIVITY_ARCHIVAL_META_JSON');
      migrated.push('ACTIVITY_ARCHIVAL_META');
    } catch (e3) {}
  }

  // 4. Institute Batches + Validity + Meta -> INSTITUTE_BATCHES sheet
  if (settingsLookup['INSTITUTE_BATCHES_JSON'] || settingsLookup['BATCH_VALIDITY_MAP_JSON'] || settingsLookup['INSTITUTE_BATCHES_META']) {
    try {
      var existingBatchesSheet = getSheetData('INSTITUTE_BATCHES') || [];
      if (existingBatchesSheet.length === 0) {
        var bList = parseReadableSheetData(settingsLookup['INSTITUTE_BATCHES_JSON'], []);
        var vMap = parseReadableSheetData(settingsLookup['BATCH_VALIDITY_MAP_JSON'], {});
        var mMap = parseReadableSheetData(settingsLookup['INSTITUTE_BATCHES_META'], {});
        if (!Array.isArray(bList)) bList = [];
        for (var bk in vMap) { if (vMap.hasOwnProperty(bk) && bList.indexOf(bk) === -1) bList.push(bk); }
        for (var mk in mMap) { if (mMap.hasOwnProperty(mk) && bList.indexOf(mk) === -1) bList.push(mk); }
        if (bList.length > 0) writeInstituteBatchesTabular_(bList, vMap, mMap);
      } else {
        removeSettingsKey('INSTITUTE_BATCHES_JSON');
        removeSettingsKey('BATCH_VALIDITY_MAP_JSON');
        removeSettingsKey('INSTITUTE_BATCHES_META');
      }
      migrated.push('INSTITUTE_BATCHES');
    } catch (e4) {}
  }

  // 5. Batch Monitors -> BATCH_MONITORS sheet
  if (settingsLookup['BATCH_MONITORS_JSON']) {
    try {
      var bmExisting = getSheetData('BATCH_MONITORS') || [];
      if (bmExisting.length === 0) {
        var rawBm = parseReadableSheetData(settingsLookup['BATCH_MONITORS_JSON'], {});
        if (rawBm && typeof rawBm === 'object' && Object.keys(rawBm).length > 0) {
          writeBatchMonitorsTabular_(rawBm);
        }
      } else {
        removeSettingsKey('BATCH_MONITORS_JSON');
      }
      migrated.push('BATCH_MONITORS');
    } catch (e5) {}
  }

  // 6. Date-Specific Banners -> DATE_BANNERS sheet
  if (settingsLookup['DATE_SPECIFIC_BANNERS_JSON']) {
    try {
      var dbExisting = getSheetData('DATE_BANNERS') || [];
      if (dbExisting.length === 0) {
        var rawDb = parseReadableSheetData(settingsLookup['DATE_SPECIFIC_BANNERS_JSON'], []);
        if (Array.isArray(rawDb) && rawDb.length > 0) {
          handleUpdateDateSpecificBanners({ banners: rawDb });
        }
      } else {
        removeSettingsKey('DATE_SPECIFIC_BANNERS_JSON');
      }
      migrated.push('DATE_BANNERS');
    } catch (e6) {}
  }

  // 7. Dashboard Custom Banner -> DASHBOARD_BANNERS sheet
  if (settingsLookup['DASHBOARD_CUSTOM_BANNER_JSON']) {
    try {
      var dcbExisting = getSheetData('DASHBOARD_BANNERS') || [];
      if (dcbExisting.length === 0) {
        var rawDcb = parseReadableSheetData(settingsLookup['DASHBOARD_CUSTOM_BANNER_JSON'], null);
        if (rawDcb && typeof rawDcb === 'object') {
          handleUpdateDashboardCustomBanner(rawDcb);
        }
      } else {
        removeSettingsKey('DASHBOARD_CUSTOM_BANNER_JSON');
      }
      migrated.push('DASHBOARD_BANNERS');
    } catch (e7) {}
  }

  // 8. Scheduled Live Tests -> SCHEDULED_LIVE_TESTS sheet
  if (settingsLookup['SCHEDULED_LIVE_TESTS_JSON']) {
    try {
      var ltExisting = getSheetData('SCHEDULED_LIVE_TESTS') || [];
      if (ltExisting.length === 0) {
        var rawLt = parseReadableSheetData(settingsLookup['SCHEDULED_LIVE_TESTS_JSON'], []);
        if (Array.isArray(rawLt) && rawLt.length > 0) {
          handleSaveScheduledLiveTests({ liveTests: rawLt, skipTelegramPing: true });
        }
      } else {
        removeSettingsKey('SCHEDULED_LIVE_TESTS_JSON');
      }
      migrated.push('SCHEDULED_LIVE_TESTS');
    } catch (e8) {}
  }

  // 9. Fee Config -> FEE_PLANS + FEE_COUPONS + scalar FEE_* keys
  if (settingsLookup['FEE_CONFIG_SETTINGS']) {
    try {
      var feeExisting = getSheetData('FEE_PLANS') || [];
      if (feeExisting.length === 0) {
        var parsedFee = parseFeeConfigSettings(settingsRows);
        writeFeeConfigTabular_(parsedFee);
      } else {
        removeSettingsKey('FEE_CONFIG_SETTINGS');
      }
      migrated.push('FEE_CONFIG');
    } catch (e9) {}
  }

  // 10. Franchise Branches -> FRANCHISE_BRANCHES sheet
  if (settingsLookup['FRANCHISE_BRANCHES_JSON']) {
    try {
      var fbExisting = getSheetData('FRANCHISE_BRANCHES') || [];
      if (fbExisting.length === 0) {
        var rawFb = parseReadableSheetData(settingsLookup['FRANCHISE_BRANCHES_JSON'], []);
        if (Array.isArray(rawFb) && rawFb.length > 0) {
          handleSaveFranchiseBranches({ branches: rawFb });
        }
      } else {
        removeSettingsKey('FRANCHISE_BRANCHES_JSON');
      }
      migrated.push('FRANCHISE_BRANCHES');
    } catch (e10) {}
  }

  // 11. Shorthand Pad Annotations -> SHORTHAND_ANNOTATIONS sheet
  if (settingsLookup['SHORTHAND_PAD_ANNOTATIONS_JSON']) {
    try {
      var saExisting = getSheetData('SHORTHAND_ANNOTATIONS') || [];
      if (saExisting.length === 0) {
        var rawSa = parseReadableSheetData(settingsLookup['SHORTHAND_PAD_ANNOTATIONS_JSON'], {});
        var saRows = [];
        if (rawSa && typeof rawSa === 'object') {
          for (var sak in rawSa) {
            if (!rawSa.hasOwnProperty(sak) || !rawSa[sak]) continue;
            var sai = rawSa[sak];
            saRows.push({
              'PadKey': sak,
              'PadID': sai.padId || '-',
              'TestID': sai.testId || '-',
              'StudentID': sai.studentId || '-',
              'ReviewerID': sai.reviewerId || '-',
              'ReviewerName': sai.reviewerName || sai.AnnotatedBy || '-',
              'ReviewerRole': sai.reviewerRole || 'monitor',
              'OverlayUrl': sai.overlayUrl || '-',
              'Remarks': sai.remarks || sai.FeedbackNote || '-',
              'StrokesCount': Number(sai.strokesCount || 0) || 0,
              'AnnotationSummary': sai.annotationSummary || '-',
              'UpdatedAt': sai.updatedAt || new Date().toISOString()
            });
          }
          if (saRows.length > 0) replaceSheetTabularRows('SHORTHAND_ANNOTATIONS', saRows);
        }
      }
      removeSettingsKey('SHORTHAND_PAD_ANNOTATIONS_JSON');
      migrated.push('SHORTHAND_ANNOTATIONS');
    } catch (e11) {}
  }

  // 12. Batch Group Messages + Replies + Polls -> BATCH_MESSAGES, BATCH_MESSAGE_REPLIES, BATCH_POLL_OPTIONS, BATCH_POLL_VOTES
  if (settingsLookup['BATCH_GROUP_MESSAGES_JSON']) {
    try {
      var rawMsgs = parseReadableSheetData(settingsLookup['BATCH_GROUP_MESSAGES_JSON'], []);
      if (Array.isArray(rawMsgs) && rawMsgs.length > 0) {
        var bmSheet = getOrCreateSheet('BATCH_MESSAGES');
        var bmExistingRows = getSheetData('BATCH_MESSAGES') || [];
        var existingMsgIds = {};
        for (var em = 0; em < bmExistingRows.length; em++) {
          existingMsgIds[String(bmExistingRows[em].MessageID || '').trim()] = true;
        }
        var replySheet = getOrCreateSheet('BATCH_MESSAGE_REPLIES');
        var optSheet = getOrCreateSheet('BATCH_POLL_OPTIONS');
        var voteSheet = getOrCreateSheet('BATCH_POLL_VOTES');
        for (var mi = rawMsgs.length - 1; mi >= 0; mi--) {
          var mg = rawMsgs[mi] || {};
          var mid = String(mg.id || ('BMSG-' + mi));
          if (!existingMsgIds[mid]) {
            appendMappedSheetRow(bmSheet, 'BATCH_MESSAGES', {
              'MessageID': mid,
              'BatchName': String(mg.batchName || mg.batch || 'RP-Trail'),
              'AuthorID': String(mg.authorId || mg.senderId || '-'),
              'AuthorName': String(mg.authorName || mg.senderName || 'Member'),
              'AuthorRole': String(mg.authorRole || mg.senderRole || 'Student'),
              'Visibility': String(mg.visibility || 'directive'),
              'RecipientMonitorID': String(mg.recipientMonitorId || '-'),
              'StudentUserID': String(mg.studentUserId || '-'),
              'StudentUserName': String(mg.studentUserName || '-'),
              'Tag': String(mg.tag || mg.msgType || 'discussion'),
              'Pinned': (mg.pinned || mg.isPinned) ? 'Yes' : 'No',
              'Message': safeSheetCellValue(String(mg.message || mg.messageText || '-'), 45000),
              'TargetWPM': defaultDash(mg.targetWpm),
              'TargetAcc': defaultDash(mg.targetAcc),
              'TargetDeadline': defaultDash(mg.targetDeadline),
              'Status': String(mg.status || 'published'),
              'Timestamp': String(mg.timestamp || mg.createdAt || new Date().toISOString()),
              'PollStartTime': defaultDash(mg.pollStartTime),
              'PollEndTime': defaultDash(mg.pollEndTime),
              'AllowMultiple': mg.allowMultiple ? 'Yes' : 'No'
            });
            if (Array.isArray(mg.replies)) {
              for (var ri = 0; ri < mg.replies.length; ri++) {
                var rp = mg.replies[ri] || {};
                appendMappedSheetRow(replySheet, 'BATCH_MESSAGE_REPLIES', {
                  'ReplyID': String(rp.replyId || ('RPL-' + mid + '-' + ri)),
                  'MessageID': mid,
                  'BatchName': String(mg.batchName || mg.batch || 'RP-Trail'),
                  'AuthorID': String(rp.authorId || '-'),
                  'AuthorName': String(rp.authorName || 'Member'),
                  'AuthorRole': String(rp.authorRole || 'Student'),
                  'Text': safeSheetCellValue(String(rp.message || '-'), 45000),
                  'Timestamp': String(rp.timestamp || new Date().toISOString())
                });
              }
            }
            if (Array.isArray(mg.pollOptions)) {
              for (var oi = 0; oi < mg.pollOptions.length; oi++) {
                var po = mg.pollOptions[oi] || {};
                var oid = String(po.id || ('OPT-' + (oi + 1)));
                appendMappedSheetRow(optSheet, 'BATCH_POLL_OPTIONS', {
                  'OptionID': oid,
                  'MessageID': mid,
                  'OptionText': String(po.text || '-'),
                  'SortOrder': oi + 1
                });
                if (Array.isArray(po.votes)) {
                  for (var vi = 0; vi < po.votes.length; vi++) {
                    var vt = po.votes[vi];
                    var vUid = typeof vt === 'string' ? vt : String((vt && vt.userId) || '');
                    if (!vUid) continue;
                    appendMappedSheetRow(voteSheet, 'BATCH_POLL_VOTES', {
                      'VoteID': 'VT-' + mid + '-' + oid + '-' + vi,
                      'MessageID': mid,
                      'OptionID': oid,
                      'VoterID': vUid,
                      'VoterName': typeof vt === 'string' ? 'Student' : String((vt && vt.userName) || 'Student'),
                      'VotedAt': typeof vt === 'string' ? new Date().toISOString() : String((vt && vt.votedAt) || new Date().toISOString())
                    });
                  }
                }
              }
            }
          }
        }
        invalidateSheetCache('BATCH_MESSAGES');
        invalidateSheetCache('BATCH_MESSAGE_REPLIES');
        invalidateSheetCache('BATCH_POLL_OPTIONS');
        invalidateSheetCache('BATCH_POLL_VOTES');
      }
      removeSettingsKey('BATCH_GROUP_MESSAGES_JSON');
      migrated.push('BATCH_MESSAGES');
    } catch (e12) {}
  }

  // 13. Backfill USERS.DailyGoalTarget from existing data
  try {
    var userSheet = DbConnectionManager.getSheet('USERS');
    if (userSheet) {
      var uRows = getSheetData('USERS') || [];
      var latestGoalByUid = {};
      var dgSheet = DbConnectionManager.getSheet('DAILY_GOALS');
      if (dgSheet) {
        var dgData = dgSheet.getDataRange().getValues();
        for (var di = 1; di < dgData.length; di++) {
          var dUid = String(dgData[di][1] || '').trim();
          var dTgt = parseInt(dgData[di][4], 10);
          if (dUid && !isNaN(dTgt) && dTgt >= 50) latestGoalByUid[dUid] = dTgt;
        }
      }
      var userPatched = 0;
      for (var ui = 0; ui < uRows.length; ui++) {
        var u = uRows[ui];
        var uid = String(u.UserID || '').trim();
        if (!uid) continue;
        var patch = {};
        var curGoal = parseInt(u.DailyGoalTarget || 0, 10);
        if ((isNaN(curGoal) || curGoal < 50) && latestGoalByUid[uid]) {
          patch['DailyGoalTarget'] = latestGoalByUid[uid];
        }
        if (Object.keys(patch).length > 0) {
          setRowNamedColumns(userSheet, 'USERS', ui + 2, patch);
          userPatched++;
        }
      }
      if (userPatched > 0) invalidateSheetCache('USERS');
      migrated.push('USERS_BACKFILL(' + userPatched + ')');
    }
  } catch (e13) {}

  // 14. Migrate legacy USER_CLOUD_STATE packed cells -> clean 1-value-per-cell user sheets
  try {
    var csSheet = DbConnectionManager.getSheet('USER_CLOUD_STATE');
    if (csSheet) {
      var csData = csSheet.getDataRange().getValues();
      if (csData.length > 1) {
        var csHdrs = csData[0].map(function(h) { return String(h || '').trim(); });
        var hasLegacyCols = csHdrs.indexOf('StudyPlannerJson') !== -1 || csHdrs.indexOf('WeakWordsJson') !== -1 || csHdrs.indexOf('OtherPrefsJson') !== -1;
        if (hasLegacyCols) {
          var colI = function(nm) { return csHdrs.indexOf(nm); };
          var cUid = colI('UserID');
          var cTheme = colI('Theme');
          var cHeat = colI('HeatmapEnabled');
          var cPlan = colI('StudyPlannerJson');
          var cWeak = colI('WeakWordsJson');
          var cSaved = colI('CbtSavedJson');
          var cMist = colI('CbtMistakesJson');
          var cOther = colI('OtherPrefsJson');
          for (var r = 1; r < csData.length; r++) {
            var rUid = String(csData[r][cUid] || '').trim();
            if (!rUid || rUid === '-') continue;
            var mergedCloud = {};
            if (cTheme !== -1 && csData[r][cTheme] && csData[r][cTheme] !== '-') mergedCloud.theme = String(csData[r][cTheme]);
            if (cHeat !== -1 && csData[r][cHeat] !== '' && csData[r][cHeat] !== '-') mergedCloud.heatmapEnabled = String(csData[r][cHeat]).toLowerCase() === 'yes' || String(csData[r][cHeat]).toLowerCase() === 'true';
            if (cPlan !== -1 && csData[r][cPlan] && csData[r][cPlan] !== '-') mergedCloud.weeklyStudyPlanner = parseReadableSheetData(csData[r][cPlan], null);
            if (cWeak !== -1 && csData[r][cWeak] && csData[r][cWeak] !== '-') mergedCloud.weakWordsVault = parseReadableSheetData(csData[r][cWeak], []);
            if (cSaved !== -1 && csData[r][cSaved] && csData[r][cSaved] !== '-') mergedCloud.cbtSavedMcqs = parseReadableSheetData(csData[r][cSaved], []);
            if (cMist !== -1 && csData[r][cMist] && csData[r][cMist] !== '-') mergedCloud.cbtMistakeBank = parseReadableSheetData(csData[r][cMist], []);
            if (cOther !== -1 && csData[r][cOther] && csData[r][cOther] !== '-') {
              var oth = parseReadableSheetData(csData[r][cOther], {});
              if (oth && typeof oth === 'object') {
                for (var ok in oth) { if (oth.hasOwnProperty(ok) && mergedCloud[ok] === undefined) mergedCloud[ok] = oth[ok]; }
              }
            }
            if (Object.keys(mergedCloud).length > 0) {
              writeUserCloudStateRow(rUid, mergedCloud);
            }
          }
          migrated.push('USER_CLOUD_STATE');
        }
      }
    }
  } catch (e14) {}

  // 15. Migrate legacy MATERIALS.ExtraMetaJson -> clean scalar columns & MATERIAL_AUDIO_TRACKS
  try {
    var matSheet = DbConnectionManager.getSheet('MATERIALS');
    if (matSheet) {
      var mData = matSheet.getDataRange().getValues();
      if (mData.length > 1) {
        var mHdrs = ensureSheetHeadersCached(matSheet, 'MATERIALS');
        var idxMeta = mHdrs.indexOf('ExtraMetaJson');
        var matMigrated = 0;
        if (idxMeta !== -1) {
          for (var mr = 1; mr < mData.length; mr++) {
            var mId = String(mData[mr][0] || '').trim();
            var rawMeta = String(mData[mr][idxMeta] || '').trim();
            if (!mId || !rawMeta || rawMeta === '-') continue;
            var metaObj = parseReadableSheetData(rawMeta, {});
            if (metaObj && typeof metaObj === 'object' && !Array.isArray(metaObj)) {
              var mPatch = { 'ExtraMetaJson': '-' };
              if (metaObj.TargetBatch) mPatch['TargetBatch'] = String(metaObj.TargetBatch);
              if (metaObj.Description) mPatch['Description'] = String(metaObj.Description);
              if (metaObj.CbtEvalRuleKey) mPatch['CbtEvalRule'] = String(metaObj.CbtEvalRuleKey);
              if (metaObj.QuestionsCount !== undefined) mPatch['QuestionsCount'] = metaObj.QuestionsCount;
              if (metaObj.MediaStartTime) mPatch['AudioStartTime'] = formatAudioMmSsForSheetWrite(metaObj.MediaStartTime);
              if (metaObj.MediaEndTime) mPatch['AudioEndTime'] = formatAudioMmSsForSheetWrite(metaObj.MediaEndTime);
              if (metaObj.PublishAt) mPatch['PublishAt'] = String(metaObj.PublishAt);
              if (metaObj.ExpireAt) mPatch['ExpireAt'] = String(metaObj.ExpireAt);
              if (metaObj.AutoDeleteDays) mPatch['AutoDeleteDays'] = String(metaObj.AutoDeleteDays);
              if (metaObj.AutoDeleteAt) mPatch['AutoDeleteAt'] = String(metaObj.AutoDeleteAt);
              setRowNamedColumns(matSheet, 'MATERIALS', mr + 1, mPatch);
              if (Array.isArray(metaObj.MergedAudioTracks) && metaObj.MergedAudioTracks.length > 0) {
                saveMaterialAudioTracksTabular_(mId, metaObj.MergedAudioTracks);
              }
              matMigrated++;
            }
          }
          if (matMigrated > 0) invalidateSheetCache('MATERIALS');
          migrated.push('MATERIALS(' + matMigrated + ')');
        }
      }
    }
  } catch (e15) {}

  try {
    if (props) props.setProperty('RP_TABULAR_V2_MIGRATED', 'DONE');
    SpreadsheetApp.flush();
  } catch (eEnd) {}

  return {
    success: true,
    migrated: migrated,
    message: 'Migrated existing data to clean 1-value-per-cell tabular layout (' + (migrated.length ? migrated.join(', ') : 'Already clean') + '). EVALUATION_RULES preserved untouched.'
  };
}


// ============================================================================
// LIVE TEST AUTO-REMINDER & WEEKLY ERROR-TREND BACKEND HANDLERS
// ============================================================================

function _readLiveTestReminderRegistry_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props ? props.getProperty('RP_LIVE_TEST_REMINDERS_V1') : '';
    var parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    var nowMs = Date.now();
    var maxAgeMs = 7 * 24 * 60 * 60 * 1000;
    var cleaned = {};
    var keys = Object.keys(parsed);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var item = parsed[k];
      if (!item || typeof item !== 'object') continue;
      var ts = Number(item.sentAtMs || 0);
      if (ts > 0 && (nowMs - ts) > maxAgeMs) continue;
      cleaned[k] = item;
    }
    return cleaned;
  } catch (e) {
    return {};
  }
}

function _writeLiveTestReminderRegistry_(registryObj) {
  try {
    var props = PropertiesService.getScriptProperties();
    if (!props) return;
    var keys = Object.keys(registryObj || {});
    if (keys.length > 180) {
      keys.sort(function(a, b) {
        return Number((registryObj[b] && registryObj[b].sentAtMs) || 0) - Number((registryObj[a] && registryObj[a].sentAtMs) || 0);
      });
      var trimmed = {};
      for (var i = 0; i < 180; i++) trimmed[keys[i]] = registryObj[keys[i]];
      registryObj = trimmed;
    }
    props.setProperty('RP_LIVE_TEST_REMINDERS_V1', JSON.stringify(registryObj));
  } catch (e) {}
}

function parseModernTimeMs(val, fallbackMs) {
  var minValidYearMs = 946684800000;
  if (typeof val === 'number' && !isNaN(val) && val >= minValidYearMs) return val;
  if (val !== undefined && val !== null && val !== '' && val !== '-') {
    var asNum = Number(val);
    if (!isNaN(asNum) && asNum >= minValidYearMs) return asNum;
    var parsed = new Date(String(val)).getTime();
    if (!isNaN(parsed) && parsed >= minValidYearMs) return parsed;
  }
  return (typeof fallbackMs === 'number' && !isNaN(fallbackMs) && fallbackMs >= minValidYearMs) ? fallbackMs : 0;
}

function handleDispatchLiveTestAutoReminder(payload) {
  payload = payload || {};
  var ltId = String(payload.liveTestId || '').replace(/[^a-zA-Z0-9_.:-]/g, '').trim().slice(0, 80);
  var forceResend = payload.force === true;
  var isAutoTrigger = payload.autoTrigger === true;
  var reqChan = String(payload.deliveryChannel || (isAutoTrigger ? 'telegram' : 'both')).toLowerCase().trim();
  if (reqChan !== 'email' && reqChan !== 'telegram' && reqChan !== 'both') {
    reqChan = isAutoTrigger ? 'telegram' : 'both';
  }

  // When called without a specific liveTestId (e.g. from Admin Maintenance or 15-min Auto Trigger),
  // scan all scheduled upcoming Live Tests and dispatch reminders automatically!
  if (!ltId) {
    var settingsRows = getSheetData('SETTINGS') || [];
    var scheduledList = parseScheduledLiveTestsSettings(settingsRows) || [];
    var nowMs = Date.now();
    var lookAheadMs = isAutoTrigger ? (20 * 60 * 1000) : (24 * 60 * 60 * 1000);
    var dispatchedCount = 0;
    var checkedCount = 0;
    for (var idx = 0; idx < scheduledList.length; idx++) {
      var item = scheduledList[idx];
      if (!item || !item.id) continue;
      var sMs = parseModernTimeMs(item.startTime);
      var eMs = parseModernTimeMs(item.endTime);
      if (!sMs || (eMs && nowMs > eMs)) continue;
      var itemRemMins = Math.max(5, Math.min(180, Number(item.autoReminderMinutes) || 15));
      var effectiveLookAheadMs = isAutoTrigger ? (Math.max(20, itemRemMins + 5) * 60 * 1000) : lookAheadMs;
      var diffMs = sMs - nowMs;
      if (diffMs >= -(10 * 60 * 1000) && diffMs <= effectiveLookAheadMs) {
        checkedCount++;
        var minsLeft = Math.max(1, Math.min(180, Math.round(Math.max(60000, diffMs) / 60000)));
        var singleRes = handleDispatchLiveTestAutoReminder({
          liveTestId: item.id,
          title: item.title || 'Scheduled Live Test',
          targetBatch: item.targetBatch || 'ALL',
          category: item.category || 'LIVE TEST',
          minutesBefore: isAutoTrigger ? itemRemMins : minsLeft,
          startTime: item.startTime || '',
          deliveryChannel: reqChan,
          force: forceResend
        });
        if (singleRes && singleRes.success && !singleRes.alreadySent) {
          dispatchedCount++;
        }
      }
    }
    return {
      success: true,
      deliveryChannel: reqChan,
      checkedCount: checkedCount,
      dispatchedCount: dispatchedCount,
      message: dispatchedCount > 0
        ? ('Dispatched ' + reqChan.toUpperCase() + ' Reminders For ' + dispatchedCount + ' Upcoming Live Test(s)!')
        : (checkedCount > 0 ? 'Upcoming Live Test reminders were already dispatched.' : 'No upcoming Live Tests starting in the reminder window.')
    };
  }

  var title = String(payload.title || 'Scheduled Live Test').replace(/[<>]/g, '').trim().slice(0, 140);
  var targetBatch = String(payload.targetBatch || 'ALL').replace(/[<>]/g, '').trim().slice(0, 80);
  var category = String(payload.category || 'LIVE TEST').replace(/[<>]/g, '').trim().toUpperCase().slice(0, 30);
  var minutesBefore = Math.max(1, Math.min(120, parseInt(payload.minutesBefore, 10) || 15));
  var startTime = String(payload.startTime || '').trim().slice(0, 64);
  var windowKey = ltId + '::' + minutesBefore + 'm::' + reqChan;
  var legacyWindowKey = ltId + '::' + minutesBefore + 'm';

  var registry = _readLiveTestReminderRegistry_();
  if ((registry[windowKey] || (reqChan === 'telegram' && registry[legacyWindowKey])) && !forceResend) {
    var existingRec = registry[windowKey] || registry[legacyWindowKey];
    return {
      success: true,
      alreadySent: true,
      deliveryChannel: reqChan,
      dispatchedTelegram: Boolean(existingRec.dispatchedTelegram),
      dispatchedEmail: Boolean(existingRec.dispatchedEmail),
      reminder: existingRec,
      message: 'Live Test auto-reminder already dispatched for this window.'
    };
  }

  var tgDispatched = false;
  var emailDispatched = false;
  var emailedCount = 0;
  try {
    var msgText = '⏰ <b>LIVE TEST REMINDER (' + minutesBefore + ' MIN BEFORE START)</b>\n'
      + '📌 <b>' + title + '</b> (' + category + ')\n'
      + '🎯 Target: <b>' + (targetBatch === 'ALL' ? 'All-India Open' : targetBatch) + '</b>\n'
      + (startTime ? ('🕒 Starts At: ' + startTime + '\n') : '')
      + '🚀 Open the RP Skill Portal now and enter the Live Countdown Lobby!';
    var dispatchRes = handleSendTelegramBatchWebhookAlert({
      targetBatch: targetBatch === 'ALL' ? '' : targetBatch,
      deliveryChannel: reqChan,
      subject: '⏰ Live Test Reminder: ' + title + ' (' + minutesBefore + ' Min Before Start)',
      text: msgText
    });
    tgDispatched = Boolean(dispatchRes && Array.isArray(dispatchRes.sentChannels) && dispatchRes.sentChannels.length > 0);
    emailedCount = Number((dispatchRes && dispatchRes.emailedCount) || 0);
    emailDispatched = Boolean((reqChan === 'email' || reqChan === 'both') && emailedCount > 0);
  } catch (tgErr) {
    tgDispatched = false;
    emailDispatched = false;
  }

  var record = {
    key: windowKey,
    liveTestId: ltId,
    title: title,
    category: category,
    targetBatch: targetBatch,
    minutesBefore: minutesBefore,
    startTime: startTime,
    deliveryChannel: reqChan,
    dispatchedTelegram: tgDispatched,
    dispatchedEmail: emailDispatched,
    emailedCount: emailedCount,
    sentAtMs: Date.now(),
    sentAt: new Date().toISOString()
  };
  if (tgDispatched || emailDispatched) {
    registry[windowKey] = record;
    if (tgDispatched) registry[legacyWindowKey] = record;
    _writeLiveTestReminderRegistry_(registry);
  }

  var statusParts = [];
  if (reqChan === 'telegram' || reqChan === 'both') statusParts.push('Telegram: ' + (tgDispatched ? 'Sent' : 'Not Sent'));
  if (reqChan === 'email' || reqChan === 'both') statusParts.push('Email: ' + emailedCount + ' Recipient(s)');

  return {
    success: true,
    alreadySent: false,
    deliveryChannel: reqChan,
    dispatchedTelegram: tgDispatched,
    dispatchedEmail: emailDispatched,
    emailedCount: emailedCount,
    reminder: record,
    message: 'Live Test Reminder Processed (' + statusParts.join(' • ') + ').'
  };
}

function handleGetLiveTestReminders(payload) {
  var registry = _readLiveTestReminderRegistry_();
  var list = [];
  var keys = Object.keys(registry);
  for (var i = 0; i < keys.length; i++) {
    list.push(registry[keys[i]]);
  }
  list.sort(function(a, b) {
    return Number(b.sentAtMs || 0) - Number(a.sentAtMs || 0);
  });
  return {
    success: true,
    reminders: list.slice(0, 60)
  };
}

function _normalizeWeeklyErrorTrendEntries_(rawEntries) {
  if (!Array.isArray(rawEntries)) return [];
  var nowMs = Date.now();
  var cutoffMs = nowMs - (7 * 24 * 60 * 60 * 1000);
  var map = {};
  for (var i = 0; i < rawEntries.length && i < 200; i++) {
    var item = rawEntries[i];
    if (!item || typeof item !== 'object') continue;
    var word = String(item.word || '').replace(/[<>"]/g, '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 48);
    if (!word || word.length < 2) continue;
    var key = word.toLowerCase();
    var wrongCount = Math.max(1, Math.min(9999, parseInt(item.weeklyCount || item.wrongCount || item.count, 10) || 1));
    var lastMs = Number(item.lastMissedAtMs || item.updatedAtMs || 0);
    if (!lastMs && item.lastMissedAt) {
      var parsedDate = new Date(item.lastMissedAt).getTime();
      if (!isNaN(parsedDate)) lastMs = parsedDate;
    }
    if (!lastMs) lastMs = nowMs;
    var rawSrcs = Array.isArray(item.sources) ? item.sources : (Array.isArray(item.sourceTypes) ? item.sourceTypes : [item.sourceType || 'audio']);
    var cleanSrcs = [];
    for (var s = 0; s < rawSrcs.length; s++) {
      var st = String(rawSrcs[s] || '').toLowerCase().trim();
      if ((st === 'audio' || st === 'pitman' || st === 'typing') && cleanSrcs.indexOf(st) === -1) {
        cleanSrcs.push(st);
      }
    }
    if (!cleanSrcs.length) cleanSrcs.push('audio');
    if (map[key]) {
      map[key].weeklyCount = Math.min(9999, map[key].weeklyCount + wrongCount);
      map[key].lastMissedAtMs = Math.max(map[key].lastMissedAtMs, lastMs);
      for (var c = 0; c < cleanSrcs.length; c++) {
        if (map[key].sources.indexOf(cleanSrcs[c]) === -1) map[key].sources.push(cleanSrcs[c]);
      }
      map[key].mastered = Boolean(item.mastered);
    } else {
      map[key] = {
        word: word,
        typed: String(item.typed || '').replace(/[<>]/g, '').trim().slice(0, 48),
        category: String(item.category || '').replace(/[<>]/g, '').trim().slice(0, 48),
        sources: cleanSrcs,
        weeklyCount: wrongCount,
        lastMissedAtMs: lastMs,
        withinLast7Days: lastMs >= cutoffMs,
        mastered: Boolean(item.mastered)
      };
    }
  }
  var out = [];
  var keys = Object.keys(map);
  for (var k = 0; k < keys.length; k++) out.push(map[keys[k]]);
  out.sort(function(a, b) {
    if (a.withinLast7Days !== b.withinLast7Days) return a.withinLast7Days ? -1 : 1;
    if (b.weeklyCount !== a.weeklyCount) return b.weeklyCount - a.weeklyCount;
    return Number(b.lastMissedAtMs || 0) - Number(a.lastMissedAtMs || 0);
  });
  return out.slice(0, 80);
}

function _buildStaffAndMonitorUidSet_() {
  var map = {};
  try {
    var usersList = getSheetData('USERS');
    for (var ui = 0; ui < usersList.length; ui++) {
      var uRow = usersList[ui];
      if (!uRow) continue;
      var rRole = String(uRow.Role || 'user').toLowerCase().trim();
      var rEmail = String(uRow.Email || '').toLowerCase().trim();
      var rIsMonFlag = String(uRow.IsMonitor || uRow.isMonitor || '').toLowerCase().trim();
      var rMonBatches = String(uRow.MonitorBatches || uRow.monitorBatches || '').trim();
      var hasMonCol = (rIsMonFlag === 'yes' || rIsMonFlag === 'true' || rIsMonFlag === '1' || (rMonBatches && rMonBatches !== '-' && rMonBatches !== '[]'));
      var uPrefsMon = false;
      if (!hasMonCol && rRole === 'user') {
        try {
          var rp = readUserSettingsFromRow(uRow, false);
          if (rp && (rp.isMonitor === true || (Array.isArray(rp.monitorBatches) && rp.monitorBatches.length > 0))) {
            uPrefsMon = true;
          }
        } catch (_rpErr) {}
      }
      if (isPrimarySuperadminEmail(rEmail) || rRole === 'admin' || rRole === 'superadmin' || rRole === 'monitor' || rRole === 'batch_monitor' || hasMonCol || uPrefsMon) {
        var rUid = String(uRow.UserID || '').toLowerCase().trim();
        if (rUid) map[rUid] = true;
        if (rEmail && rEmail !== '-') map[rEmail] = true;
      }
    }
  } catch (_uErr) {}
  try {
    var settingsRows = getSheetData('SETTINGS');
    var monMap = parseBatchMonitorsSettings(settingsRows) || {};
    var bKeys = Object.keys(monMap);
    for (var bi = 0; bi < bKeys.length; bi++) {
      var list = monMap[bKeys[bi]] || [];
      for (var mi = 0; mi < list.length; mi++) {
        var m = list[mi];
        if (!m) continue;
        var mUid = String(m.userId || m.UserID || '').toLowerCase().trim();
        var mEmail = String(m.email || m.Email || '').toLowerCase().trim();
        if (mUid) map[mUid] = true;
        if (mEmail && mEmail !== '-') map[mEmail] = true;
      }
    }
  } catch (_mErr) {}
  return map;
}

function handleSaveWeeklyErrorTrend(payload) {
  payload = payload || {};
  var verifiedUid = String(payload._verifiedUserId || '').trim();
  if (!verifiedUid || verifiedUid === 'GUEST' || verifiedUid === 'ADMIN' || verifiedUid === 'SUPERADMIN') {
    return { success: false, message: 'Verified authenticated session required to save weekly error trend.' };
  }
  var actorRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  var uid = verifiedUid;
  var staffOrMonitorSet = _buildStaffAndMonitorUidSet_();
  var uidLow = uid.toLowerCase();
  var isStaffOrMonitorAcc = Boolean(
    isStaff ||
    actorRole === 'monitor' ||
    actorRole === 'batch_monitor' ||
    payload.isStaffOrMonitor === true ||
    staffOrMonitorSet[uidLow]
  );
  var entries = _normalizeWeeklyErrorTrendEntries_(payload.entries || payload.words || []);
  var summary = {
    schemaVersion: 2,
    userId: uid,
    isStaffOrMonitor: isStaffOrMonitorAcc,
    updatedAt: new Date().toISOString(),
    updatedAtMs: Date.now(),
    entries: entries
  };
  try {
    var props = PropertiesService.getScriptProperties();
    if (props) {
      props.setProperty('RP_WEEKLY_ERR_V1::' + uidLow, JSON.stringify(summary));
    }
  } catch (e) {}
  return {
    success: true,
    weeklyErrorTrend: summary,
    message: 'Weekly error trend synced.'
  };
}

function handleGetWeeklyErrorTrend(payload) {
  payload = payload || {};
  var verifiedUid = String(payload._verifiedUserId || '').trim();
  if (!verifiedUid || verifiedUid === 'GUEST' || verifiedUid === 'ADMIN' || verifiedUid === 'SUPERADMIN') {
    return { success: false, message: 'Verified authenticated session required to load weekly error trend.' };
  }
  var actorRole = String(payload._verifiedRole || '').toLowerCase().trim();
  var isStaff = (actorRole === 'admin' || actorRole === 'superadmin');
  // Strictly scope "My Repeated Mistakes" to the authenticated caller's own UserID
  var uid = verifiedUid;
  var uidLow = uid.toLowerCase();
  var staffOrMonitorSet = _buildStaffAndMonitorUidSet_();
  var isStaffOrMonitorAcc = Boolean(
    isStaff ||
    actorRole === 'monitor' ||
    actorRole === 'batch_monitor' ||
    staffOrMonitorSet[uidLow]
  );

  // Verify ground-truth personal activity in USER_WEAK_VAULT and TEST_HISTORY (non-CBT) for this exact UserID
  var ownVaultRowsFromSheet = [];
  var hasOwnVaultRows = false;
  try {
    var sheetWeakRows = getSheetData('USER_WEAK_VAULT');
    for (var wi = 0; wi < sheetWeakRows.length; wi++) {
      var wr = sheetWeakRows[wi];
      if (!wr) continue;
      if (String(wr.UserID || '').toLowerCase().trim() === uidLow && wr.Word && String(wr.Word).trim() !== '-') {
        hasOwnVaultRows = true;
        var wWrong = parseInt(wr.MistakeCount || 1, 10) || 1;
        var wCorrect = parseInt(wr.CorrectCount || 0, 10) || 0;
        var wLast = (wr.LastSeenAt && wr.LastSeenAt !== '-') ? String(wr.LastSeenAt) : '';
        ownVaultRowsFromSheet.push({
          word: String(wr.Word),
          typed: (wr.TypedWord && wr.TypedWord !== '-') ? String(wr.TypedWord) : 'Omitted',
          count: wWrong,
          wrongCount: wWrong,
          correctCount: wCorrect,
          category: (wr.Category && wr.Category !== '-') ? String(wr.Category) : 'General',
          lastSeen: wLast,
          lastSeenAt: wLast,
          mastered: String(wr.Mastered || '').toLowerCase().trim() === 'yes',
          ownerUserId: uidLow
        });
      }
    }
  } catch (_wvErr) {}

  var hasOwnNonCbtHistory = false;
  try {
    var allHistRows = getSheetData('TEST_HISTORY');
    for (var hi = 0; hi < allHistRows.length; hi++) {
      var hr = allHistRows[hi];
      if (!hr) continue;
      if (String(hr.UserID || '').toLowerCase().trim() !== uidLow) continue;
      var hrCbtFlag = String(hr.IsCbtExam || '').toLowerCase().trim();
      var hrExamLow = String(hr.ExamName || '').toLowerCase();
      if (hrCbtFlag === 'yes' || hrCbtFlag === 'true' || hrExamLow.indexOf('cbt') !== -1) continue;
      hasOwnNonCbtHistory = true;
      break;
    }
  } catch (_thErr) {}

  var saved = null;
  var props = null;
  try {
    props = PropertiesService.getScriptProperties();
    var raw = props ? props.getProperty('RP_WEEKLY_ERR_V1::' + uidLow) : '';
    if (raw) {
      var parsedSaved = JSON.parse(raw);
      var savedOwnerLow = String((parsedSaved && parsedSaved.userId) || '').toLowerCase().trim();
      if (parsedSaved && savedOwnerLow && savedOwnerLow === uidLow) {
        saved = parsedSaved;
      }
    }
  } catch (e) {}

  // Never serve phantom/stale entries if account has zero personal weak-vault rows AND zero non-CBT tests
  var savedSchemaVer = Number((saved && saved.schemaVersion) || 0);
  var hasNoPersonalDataAnywhere = (!hasOwnVaultRows && !hasOwnNonCbtHistory);
  if (hasNoPersonalDataAnywhere) {
    if (saved && Array.isArray(saved.entries) && saved.entries.length > 0) {
      try {
        if (props) {
          props.setProperty('RP_WEEKLY_ERR_V1::' + uidLow, JSON.stringify({
            schemaVersion: 2,
            userId: uid,
            isStaffOrMonitor: isStaffOrMonitorAcc,
            updatedAt: new Date().toISOString(),
            updatedAtMs: Date.now(),
            entries: []
          }));
        }
      } catch (_wipeErr) {}
    }
    saved = {
      schemaVersion: 2,
      userId: uid,
      isStaffOrMonitor: isStaffOrMonitorAcc,
      updatedAt: new Date().toISOString(),
      updatedAtMs: Date.now(),
      entries: []
    };
  } else {
    var hasExplicitEmptyV2 = Boolean(saved && savedSchemaVer >= 2 && Array.isArray(saved.entries) && saved.entries.length === 0 && !hasOwnVaultRows);
    if (!hasExplicitEmptyV2 && (!saved || !Array.isArray(saved.entries) || saved.entries.length === 0)) {
      if (ownVaultRowsFromSheet.length > 0) {
        saved = {
          schemaVersion: 2,
          userId: uid,
          isStaffOrMonitor: isStaffOrMonitorAcc,
          updatedAt: new Date().toISOString(),
          updatedAtMs: Date.now(),
          entries: _normalizeWeeklyErrorTrendEntries_(ownVaultRowsFromSheet)
        };
      } else {
        try {
          var cloud = readUserCloudStateRow(uid);
          if (cloud && Array.isArray(cloud.weakOutlinesVault) && cloud.weakOutlinesVault.length > 0) {
            var ownVaultRows = cloud.weakOutlinesVault.filter(function(item) {
              if (!item || typeof item !== 'object') return false;
              var itemOwner = String(item.ownerUserId || '').toLowerCase().trim();
              return itemOwner && itemOwner === uidLow;
            });
            if (ownVaultRows.length > 0) {
              saved = {
                schemaVersion: 2,
                userId: uid,
                isStaffOrMonitor: isStaffOrMonitorAcc,
                updatedAt: new Date().toISOString(),
                updatedAtMs: Date.now(),
                entries: _normalizeWeeklyErrorTrendEntries_(ownVaultRows)
              };
            }
          }
        } catch (e2) {}
      }
    }
  }

  var finalEntries = (saved && Array.isArray(saved.entries)) ? _normalizeWeeklyErrorTrendEntries_(saved.entries) : [];

  // Aggregate anonymized overall repeated mistakes across student learners ONLY (cached in RAM for 10 min so dashboard loads fast)
  var overallTopWords = [];
  if (payload.includeOverall !== false) {
    var overallCache = null;
    var overallCacheHit = false;
    try {
      overallCache = DbConnectionManager.getCache();
      if (overallCache) {
        var cachedOvRaw = overallCache.get('RP_OVERALL_TOP_WORDS_V1');
        if (cachedOvRaw) {
          var parsedOv = JSON.parse(cachedOvRaw);
          if (Array.isArray(parsedOv)) {
            overallTopWords = parsedOv;
            overallCacheHit = true;
          }
        }
      }
    } catch (_ovCacheGetErr) {}
    if (!overallCacheHit) try {
      var sevenDaysAgoMs = Date.now() - (7 * 86400000);
      var minValidYearMs = Date.UTC(2020, 0, 1);
      var perStudentWordMap = {};

      var isExcludedStaffKey = function(rawId) {
        var low = String(rawId || '').toLowerCase().trim();
        if (!low || low === '-' || low === 'guest' || low === 'admin' || low === 'superadmin') return true;
        return Boolean(staffOrMonitorSet[low]);
      };

      var parseModernTimeMs = function(val, fallbackMs) {
        if (typeof val === 'number' && !isNaN(val) && val >= minValidYearMs) return val;
        if (val !== undefined && val !== null && val !== '' && val !== '-') {
          var asNum = Number(val);
          if (!isNaN(asNum) && asNum >= minValidYearMs) return asNum;
          var parsed = new Date(String(val)).getTime();
          if (!isNaN(parsed) && parsed >= minValidYearMs) return parsed;
        }
        return (typeof fallbackMs === 'number' && !isNaN(fallbackMs) && fallbackMs >= minValidYearMs) ? fallbackMs : 0;
      };

      var absorbStudentWord = function(studentUidLow, wordRaw, cntRaw, srcsList, within7Hint, seenMsRaw) {
        var cleanWord = String(wordRaw || '').replace(/[<>]/g, '').trim();
        var wLow = cleanWord.toLowerCase();
        if (!wLow || wLow === '-' || wLow.length < 2) return;
        var cnt = Math.max(1, parseInt(cntRaw || 1, 10) || 1);
        if (!perStudentWordMap[studentUidLow]) perStudentWordMap[studentUidLow] = {};
        var existing = perStudentWordMap[studentUidLow][wLow];
        if (!existing) {
          existing = {
            word: cleanWord,
            count: cnt,
            sourcesMap: {},
            withinLast7Days: Boolean(within7Hint),
            lastSeenAtMs: seenMsRaw > 0 ? seenMsRaw : 0
          };
          perStudentWordMap[studentUidLow][wLow] = existing;
        } else {
          if (cnt > existing.count) existing.count = cnt;
          if (within7Hint) existing.withinLast7Days = true;
          if (seenMsRaw > existing.lastSeenAtMs) existing.lastSeenAtMs = seenMsRaw;
        }
        if (seenMsRaw >= sevenDaysAgoMs) existing.withinLast7Days = true;
        var list = Array.isArray(srcsList) ? srcsList : ['audio'];
        for (var li = 0; li < list.length; li++) {
          var sc = String(list[li] || '').toLowerCase().trim();
          if (sc === 'audio' || sc === 'pitman' || sc === 'typing') existing.sourcesMap[sc] = true;
        }
      };

      // Source A: ScriptProperties per-student weekly error cache
      var allProps = (props || PropertiesService.getScriptProperties()).getProperties() || {};
      var propKeys = Object.keys(allProps);
      var scannedProps = 0;
      for (var pk = 0; pk < propKeys.length && scannedProps < 500; pk++) {
        var key = propKeys[pk];
        if (key.indexOf('RP_WEEKLY_ERR_V1::') !== 0) continue;
        var keyOwnerLow = key.slice('RP_WEEKLY_ERR_V1::'.length).toLowerCase().trim();
        if (isExcludedStaffKey(keyOwnerLow)) continue;
        scannedProps++;
        var userRec = null;
        try { userRec = JSON.parse(allProps[key]); } catch (_pe) { continue; }
        if (!userRec || !Array.isArray(userRec.entries) || userRec.entries.length === 0) continue;
        var recUidLow = String(userRec.userId || '').toLowerCase().trim() || keyOwnerLow;
        if (recUidLow !== keyOwnerLow) continue;
        if (userRec.isStaffOrMonitor === true || isExcludedStaffKey(recUidLow)) continue;
        var recUpdatedMs = parseModernTimeMs(userRec.updatedAtMs, parseModernTimeMs(userRec.updatedAt, 0));
        for (var ei = 0; ei < userRec.entries.length; ei++) {
          var ent = userRec.entries[ei];
          if (!ent || !ent.word || ent.mastered === true) continue;
          var eCnt = ent.weeklyCount || ent.wrongCount || ent.count || ent.mistakes || 1;
          var eSrcs = Array.isArray(ent.sources) ? ent.sources : (ent.source ? [ent.source] : ['typing']);
          var eSeenMs = parseModernTimeMs(ent.lastMissedAtMs, parseModernTimeMs(ent.lastSeenAt, recUpdatedMs));
          var eWithin7 = Boolean(ent.withinLast7Days || (eSeenMs >= sevenDaysAgoMs));
          absorbStudentWord(keyOwnerLow, ent.word, eCnt, eSrcs, eWithin7, eSeenMs);
        }
      }

      // Source B: USER_WEAK_VAULT Google Sheet rows (catches all student submissions even before cache warm)
      try {
        var allWeakRows = getSheetData('USER_WEAK_VAULT');
        for (var wvi = 0; wvi < allWeakRows.length; wvi++) {
          var wvr = allWeakRows[wvi];
          if (!wvr) continue;
          var wvrUidLow = String(wvr.UserID || '').toLowerCase().trim();
          if (isExcludedStaffKey(wvrUidLow)) continue;
          if (String(wvr.Mastered || '').toLowerCase().trim() === 'yes') continue;
          var wvrWord = String(wvr.Word || '').trim();
          if (!wvrWord || wvrWord === '-') continue;
          var wvrCatLow = String(wvr.Category || '').toLowerCase();
          var wvrSrc = 'audio';
          if (wvrCatLow.indexOf('pitman') !== -1 || wvrCatLow.indexOf('shorthand') !== -1) wvrSrc = 'pitman';
          else if (wvrCatLow.indexOf('typing') !== -1 || wvrCatLow.indexOf('skill') !== -1 || wvrCatLow.indexOf('touch') !== -1) wvrSrc = 'typing';
          var wvrCnt = parseInt(wvr.MistakeCount || 1, 10) || 1;
          var wvrSeenMs = parseModernTimeMs(wvr.UpdatedAt, parseModernTimeMs(wvr.LastSeenAt, 0));
          var wvrWithin7 = wvrSeenMs > 0 ? (wvrSeenMs >= sevenDaysAgoMs) : false;
          absorbStudentWord(wvrUidLow, wvrWord, wvrCnt, [wvrSrc], wvrWithin7, wvrSeenMs);
        }
      } catch (_wvAggErr) {}

      // Source C: USER_CLOUD_STATE.WeakOutlines & USERS.UserPreferencesJson weakOutlinesVault arrays
      try {
        var cloudRowsAll = getSheetData('USER_CLOUD_STATE') || [];
        for (var cri = 0; cri < cloudRowsAll.length; cri++) {
          var cr = cloudRowsAll[cri];
          if (!cr) continue;
          var crUidLow = String(cr.UserID || '').toLowerCase().trim();
          if (isExcludedStaffKey(crUidLow)) continue;
          var crWeakRaw = cr.WeakOutlines;
          if (!crWeakRaw || crWeakRaw === '-') continue;
          var crWeakList = parseReadableSheetData(crWeakRaw, []);
          if (!Array.isArray(crWeakList)) continue;
          for (var cwi = 0; cwi < crWeakList.length; cwi++) {
            var cw = crWeakList[cwi];
            if (!cw || typeof cw !== 'object' || cw.mastered === true) continue;
            var cwWord = String(cw.word || cw.Word || '').trim();
            if (!cwWord || cwWord === '-') continue;
            var cwCnt = parseInt(cw.wrongCount || cw.count || cw.weeklyCount || 1, 10) || 1;
            var cwSrcs = Array.isArray(cw.sourceTypes) ? cw.sourceTypes : (cw.sourceType ? [cw.sourceType] : ['audio']);
            var cwSeenMs = parseModernTimeMs(cw.lastMissedAtMs, parseModernTimeMs(cw.lastMissedAt, 0));
            absorbStudentWord(crUidLow, cwWord, cwCnt, cwSrcs, cwSeenMs >= sevenDaysAgoMs, cwSeenMs);
          }
        }
      } catch (_csAggErr) {}

      // Source D: TEST_HISTORY student transcripts (if student weak vault rows haven't been synced yet)
      try {
        var allHistForTrend = getSheetData('TEST_HISTORY') || [];
        var scannedHistCount = 0;
        for (var thi = allHistForTrend.length - 1; thi >= 0 && scannedHistCount < 250; thi--) {
          var thr = allHistForTrend[thi];
          if (!thr) continue;
          var thrUidLow = String(thr.UserID || '').toLowerCase().trim();
          if (isExcludedStaffKey(thrUidLow)) continue;
          var thrIsCbt = String(thr.IsCbtExam || '').toLowerCase();
          var thrExamNameLow = String(thr.ExamName || '').toLowerCase();
          if (thrIsCbt === 'yes' || thrIsCbt === 'true' || thrExamNameLow.indexOf('cbt') !== -1) continue;
          var thrRef = String(thr.ReferenceText || '').trim();
          var thrUser = String(thr.UserTranscription || '').trim();
          if (!thrRef || thrRef === '-' || thrRef.length < 5) continue;
          scannedHistCount++;
          var thrSrc = 'typing';
          if (thrExamNameLow.indexOf('pitman') !== -1) thrSrc = 'pitman';
          else if (thrExamNameLow.indexOf('audio') !== -1 || thrExamNameLow.indexOf('dictation') !== -1) thrSrc = 'audio';
          var thrMs = parseModernTimeMs(thr.Timestamp, parseModernTimeMs(thr.Date, 0));
          var refTokens = thrRef.split(/\s+/);
          var userTokens = thrUser && thrUser !== '-' ? thrUser.split(/\s+/) : [];
          var userWordFreq = {};
          for (var uti = 0; uti < userTokens.length; uti++) {
            var uw = userTokens[uti].replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '').toLowerCase();
            if (uw.length >= 2) userWordFreq[uw] = (userWordFreq[uw] || 0) + 1;
          }
          var maxScanTokens = Math.min(refTokens.length, Math.max(userTokens.length + 15, 40));
          for (var rti = 0; rti < maxScanTokens; rti++) {
            var rwClean = refTokens[rti].replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
            var rwLow = rwClean.toLowerCase();
            if (rwLow.length < 3) continue;
            if (userWordFreq[rwLow] && userWordFreq[rwLow] > 0) {
              userWordFreq[rwLow]--;
            } else {
              absorbStudentWord(thrUidLow, rwClean, 1, [thrSrc], thrMs >= sevenDaysAgoMs, thrMs);
            }
          }
        }
      } catch (_thAggErr) {}

      // Roll up per-student deduplicated mistakes into global student-wide leaderboard
      var wordAgg = {};
      var studentKeys = Object.keys(perStudentWordMap);
      for (var sk = 0; sk < studentKeys.length; sk++) {
        var uWords = perStudentWordMap[studentKeys[sk]];
        var wKeys = Object.keys(uWords);
        for (var wkIdx = 0; wkIdx < wKeys.length; wkIdx++) {
          var wk = wKeys[wkIdx];
          var sw = uWords[wk];
          if (!wordAgg[wk]) {
            wordAgg[wk] = {
              word: sw.word,
              count: 0,
              usersCount: 0,
              sourcesMap: {},
              withinLast7Days: false,
              lastSeenAtMs: 0
            };
          }
          var agg = wordAgg[wk];
          agg.count += sw.count;
          agg.usersCount += 1;
          if (sw.withinLast7Days) agg.withinLast7Days = true;
          if (sw.lastSeenAtMs > agg.lastSeenAtMs) agg.lastSeenAtMs = sw.lastSeenAtMs;
          var swSrcKeys = Object.keys(sw.sourcesMap);
          for (var ssk = 0; ssk < swSrcKeys.length; ssk++) {
            agg.sourcesMap[swSrcKeys[ssk]] = true;
          }
        }
      }

      overallTopWords = Object.keys(wordAgg).map(function(wk) {
        var item = wordAgg[wk];
        var srcArr = Object.keys(item.sourcesMap);
        return {
          word: item.word,
          count: item.count,
          usersCount: item.usersCount,
          sources: srcArr.length ? srcArr : ['typing'],
          withinLast7Days: item.withinLast7Days,
          lastSeenAt: item.lastSeenAtMs > 0 ? new Date(item.lastSeenAtMs).toISOString() : new Date().toISOString()
        };
      });
      overallTopWords.sort(function(a, b) {
        if (b.count !== a.count) return b.count - a.count;
        if (b.usersCount !== a.usersCount) return b.usersCount - a.usersCount;
        return new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime();
      });
      overallTopWords = overallTopWords.slice(0, 25);
      if (overallCache) {
        try { overallCache.put('RP_OVERALL_TOP_WORDS_V1', JSON.stringify(overallTopWords), 600); } catch (_ovCachePutErr) {}
      }
    } catch (_ovErr) {}
  }

  return {
    success: true,
    weeklyErrorTrend: {
      schemaVersion: 2,
      userId: uid,
      isStaffOrMonitor: isStaffOrMonitorAcc,
      updatedAt: (saved && saved.updatedAt) || new Date().toISOString(),
      entries: finalEntries
    },
    overallTopWords: overallTopWords
  };
}

// ============================================================================
// PDF SCORECARD GENERATION + TELEGRAM sendDocument + EMAIL PDF ATTACHMENT
// ============================================================================
function sendTelegramDocumentPdf_(botToken, chatId, pdfBlob, captionText) {
  try {
    var cleanToken = String(botToken || '').replace(/\s+/g, '').trim();
    var cleanChat = String(chatId || '').trim();
    if (!cleanToken || !cleanChat || !pdfBlob) {
      return { success: false, message: 'Missing Bot Token, Chat ID, or PDF document.' };
    }
    var url = 'https://api.telegram.org/bot' + cleanToken + '/sendDocument';
    var resp = UrlFetchApp.fetch(url, {
      method: 'post',
      payload: {
        chat_id: cleanChat,
        caption: String(captionText || 'Official Scorecard PDF').slice(0, 1020),
        parse_mode: 'HTML',
        document: pdfBlob
      },
      muteHttpExceptions: true
    });
    var code = resp.getResponseCode();
    var rawText = resp.getContentText() || '';
    var parsed = {};
    try { parsed = JSON.parse(rawText); } catch (_pErr) {}
    if (code >= 200 && code < 300 && parsed.ok) {
      return { success: true, message: 'PDF sent to Telegram (' + cleanChat + ').' };
    }
    return { success: false, message: (parsed && parsed.description) ? parsed.description : ('HTTP ' + code + ' sending Telegram PDF') };
  } catch (err) {
    return { success: false, message: 'Telegram sendDocument error: ' + err.toString() };
  }
}

function buildScorecardPdfBlob_(data, pdfBase64, htmlOverride, fileName) {
  var safeName = String(fileName || 'RP_Skill_Official_Scorecard.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!/\.pdf$/i.test(safeName)) safeName += '.pdf';

  // Fast Path: Decode client-generated vector PDF base64 directly (<5ms, zero HTML-conversion crashes!)
  var cleanB64 = String(pdfBase64 || '').replace(/^data:application\/pdf;base64,/i, '').trim();
  if (cleanB64.length > 100) {
    try {
      var decoded = Utilities.base64Decode(cleanB64);
      if (decoded && decoded.length > 100) {
        return Utilities.newBlob(decoded, 'application/pdf', safeName);
      }
    } catch (_b64Err) {}
  }

  var htmlDoc = String(htmlOverride || '').trim();
  if (htmlDoc.length > 50 && htmlDoc.indexOf('</html>') !== -1) {
    try {
      return Utilities.newBlob(htmlDoc, 'text/html', safeName.replace(/\.pdf$/i, '.html'))
        .getAs('application/pdf')
        .setName(safeName);
    } catch (_htmlConvErr) {}
  }
  htmlDoc = '';

  if (!htmlDoc) {
    var d = data || {};
    var isPass = String(d.status || '').toUpperCase() === 'PASSED' || String(d.status || '').toUpperCase() === 'COMPLETED';
    var badgeCol = isPass ? '#059669' : '#dc2626';
    var refSnip = escapeTelegramHtml(String(d.referenceText || '').slice(0, 4000));
    var userSnip = escapeTelegramHtml(String(d.userTranscription || '').slice(0, 4000));
    htmlDoc = '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 portrait;margin:12mm;}body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:0;padding:8px;line-height:1.5;}h1{margin:0;font-size:17px;}table{width:100%;border-collapse:collapse;margin:12px 0;font-size:11.5px;}th,td{border:1px solid #cbd5e1;padding:7px 9px;text-align:left;}th{background:#eff6ff;color:#1e3a8a;}</style></head><body>'
      + '<div style="background:#1e3a8a;color:#fff;padding:16px 18px;border-radius:10px;margin-bottom:14px;">'
      + '<h1>RP SKILL | RANJAN PATHSHALA — OFFICIAL SCORECARD</h1>'
      + '<div style="font-size:12px;margin-top:6px;">Candidate: <strong>' + escapeTelegramHtml(d.userName || 'Student') + ' (' + escapeTelegramHtml(d.userId || '-') + ')</strong> &nbsp;|&nbsp; Batch: <strong>' + escapeTelegramHtml(d.batch || 'General') + '</strong><br>'
      + 'Exercise: <strong>' + escapeTelegramHtml(d.passageTitle || d.examName || '-') + '</strong> &nbsp;|&nbsp; Rule: <strong>' + escapeTelegramHtml(d.examName || '-') + '</strong> &nbsp;|&nbsp; Date: <strong>' + escapeTelegramHtml(d.dateVal || '-') + '</strong></div>'
      + '</div>'
      + '<table><thead><tr><th>Status</th><th>Accuracy</th><th>Net Speed</th><th>Gross Speed</th><th>Allotted / Used</th></tr></thead><tbody><tr>'
      + '<td style="font-weight:900;color:' + badgeCol + ';">' + escapeTelegramHtml(d.status || '-') + '</td>'
      + '<td style="font-weight:800;color:#2563eb;">' + escapeTelegramHtml(String(d.accuracy || 0)) + '%</td>'
      + '<td style="font-weight:800;color:#059669;">' + escapeTelegramHtml(String(d.netSpeed || 0)) + ' WPM</td>'
      + '<td>' + escapeTelegramHtml(String(d.grossSpeed || 0)) + ' WPM</td>'
      + '<td>' + escapeTelegramHtml(String(d.timeDuration || '-') + ' / ' + String(d.timeTaken || '-')) + '</td>'
      + '</tr></tbody></table>'
      + (userSnip ? ('<h3 style="color:#0f766e;font-size:13px;margin:14px 0 6px;">Candidate Typed Transcription (User Passage)</h3><div style="border:1px solid #cbd5e1;border-top:3px solid #0d9488;border-radius:8px;padding:10px;font-size:11px;background:#ffffff;white-space:pre-wrap;">' + userSnip + '</div>') : '')
      + (refSnip ? ('<h3 style="color:#1e3a8a;font-size:13px;margin:14px 0 6px;">Master Reference Passage</h3><div style="border:1px solid #cbd5e1;border-top:3px solid #2563eb;border-radius:8px;padding:10px;font-size:11px;background:#f8fafc;white-space:pre-wrap;">' + refSnip + '</div>') : '')
      + '<p style="margin-top:14px;font-size:10px;color:#64748b;">Verified Official Document — RP Skill | Ranjan Pathshala</p></body></html>';
  }

  try {
    return Utilities.newBlob(htmlDoc, 'text/html', safeName.replace(/\.pdf$/i, '.html'))
      .getAs('application/pdf')
      .setName(safeName);
  } catch (_convErr) {
    return null;
  }
}

function handleSendScorecardPdf(payload) {
  payload = payload || {};
  var scData = (payload.scorecardData && typeof payload.scorecardData === 'object') ? payload.scorecardData : {};
  var userName = String(payload.userName || scData.userName || 'Student').trim();
  var userId = String(payload._verifiedUserId || payload.userId || '').trim();
  var userBatch = String(payload.batch || scData.batch || '').trim();
  var targetEmail = '';

  // Strictly resolve the requesting user's registered profile email first
  if (userId) {
    var allUsers = getSheetData('USERS');
    for (var i = 0; i < allUsers.length; i++) {
      if (String(allUsers[i].UserID || '') === userId) {
        targetEmail = String(allUsers[i].Email || '').trim();
        if (!userBatch) userBatch = String(allUsers[i].Batch || '').trim();
        if (!userName || userName === 'Student') userName = String(allUsers[i].Name || 'Student').trim();
        break;
      }
    }
  }
  if (!targetEmail) {
    targetEmail = String(payload.email || '').trim();
  }

  var mergedData = {
    userName: userName,
    userId: userId,
    batch: userBatch || 'General',
    examName: scData.examName || 'Exam',
    passageTitle: scData.passageTitle || scData.examName || 'Exam',
    dateVal: scData.submittedTimeStr || scData.dateVal || Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'dd MMM yyyy, hh:mm a'),
    status: scData.status || '-',
    accuracy: scData.accuracy || 0,
    netSpeed: scData.netSpeed || 0,
    grossSpeed: scData.grossSpeed || 0
  };
  var pdfBlob = buildScorecardPdfBlob_(mergedData, payload.pdfBase64, payload.scorecardHtml, payload.pdfFileName);
  if (!pdfBlob) {
    return { success: false, message: 'Failed to generate Scorecard PDF document.' };
  }

  // Strictly Email-Only to the requesting user (NEVER broadcast individual scorecards to Telegram or other users)
  if (!targetEmail || targetEmail.indexOf('@') < 1) {
    return { success: false, message: 'No valid email address found on your profile.' };
  }
  try {
    var scGreet = buildRoleTaggedGreetingParts_(targetEmail, userName, '');
    MailApp.sendEmail({
      to: targetEmail,
      subject: 'RP Skill Official Scorecard PDF — ' + mergedData.passageTitle + ' (' + mergedData.accuracy + '% Accuracy)',
      body: scGreet.plainLine + '\n\nAttached is your official color-coded Detailed Scorecard PDF from RP Skill | Ranjan Pathshala.\n\nExercise: ' + mergedData.passageTitle + '\nRule: ' + mergedData.examName + '\nAccuracy: ' + mergedData.accuracy + '%\nNet Speed: ' + mergedData.netSpeed + ' WPM\nStatus: ' + mergedData.status + '\n\nBest Regards,\nRP Skill | Ranjan Pathshala',
      htmlBody: '<div style="font-family:Arial,sans-serif;color:#0f172a;max-width:600px;">' + scGreet.htmlBanner + '<div style="background:linear-gradient(135deg,#1e1b4b,#2563eb,#0d9488);color:#fff;padding:16px 20px;border-radius:10px;"><h2 style="margin:0;font-size:18px;">RP Skill | Ranjan Pathshala</h2><p style="margin:4px 0 0;font-size:13px;opacity:0.9;">Official Color-Coded Scorecard PDF</p></div><p style="margin-top:14px;">Your official color-coded Detailed Scorecard PDF for <strong>' + escapeTelegramHtml(mergedData.passageTitle) + '</strong> is attached to this email.</p><p><strong>Status:</strong> ' + escapeTelegramHtml(mergedData.status) + ' | <strong>Accuracy:</strong> ' + mergedData.accuracy + '% | <strong>Net Speed:</strong> ' + mergedData.netSpeed + ' WPM</p></div>',
      attachments: [pdfBlob]
    });
    return {
      success: true,
      message: 'Official Color-Coded Scorecard PDF emailed to ' + targetEmail + '.'
    };
  } catch (eErr) {
    return {
      success: false,
      message: 'Email delivery failed: ' + eErr.toString()
    };
  }
}

// ============================================================================
// AUTOMATED ACCOUNT LIFECYCLE EMAILS (Batch, Profile, Block, Upgrade, Monitor)
// ============================================================================
function sendAccountLifecycleEmail_(email, name, eventType, details) {
  var cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || cleanEmail.indexOf('@') < 1) return false;
  var safeName = String(name || 'Student').trim();
  var d = details || {};
  var evt = String(eventType || '').toUpperCase().trim();
  var subject = 'Account Update — RP Skill | Ranjan Pathshala';
  var accentColor = '#2563eb';
  var badgeText = 'ACCOUNT NOTIFICATION';
  var headline = 'Account Update Notification';
  var summaryHtml = '';
  var summaryPlain = '';

  if (evt === 'BATCH_APPROVED_OR_ALLOTTED') {
    subject = 'Batch Approved / Allotted: ' + (d.batch || 'New Batch') + ' — RP Skill | Ranjan Pathshala';
    accentColor = '#059669';
    badgeText = 'BATCH ALLOTTED';
    headline = 'Your Batch Access Has Been Approved & Allotted!';
    summaryHtml = '<p><strong>Allotted Batch(es):</strong> ' + escapeTelegramHtml(d.batch || '-') + '</p>'
      + '<p><strong>Validity:</strong> ' + escapeTelegramHtml(d.validityDate || 'Active') + '</p>'
      + '<p><strong>Approved By:</strong> ' + escapeTelegramHtml(d.updatedBy || 'Administrator') + '</p>';
    summaryPlain = 'Allotted Batch(es): ' + (d.batch || '-') + '\nValidity: ' + (d.validityDate || 'Active') + '\nApproved By: ' + (d.updatedBy || 'Administrator');
  } else if (evt === 'PROFILE_UPDATED') {
    subject = 'Profile Details Updated — RP Skill | Ranjan Pathshala';
    accentColor = '#4f46e5';
    badgeText = 'PROFILE UPDATED';
    headline = 'Your Profile Details Were Updated';
    summaryHtml = '<p><strong>Updated By:</strong> ' + escapeTelegramHtml(d.updatedBy || 'Administrator') + '</p>'
      + (d.email ? '<p><strong>Email:</strong> ' + escapeTelegramHtml(d.email) + '</p>' : '')
      + (d.mobile ? '<p><strong>Mobile:</strong> ' + escapeTelegramHtml(d.mobile) + '</p>' : '')
      + (d.passwordReset ? '<p><strong>Security Note:</strong> Your password was reset by Admin. Please sign in with your updated credentials.</p>' : '');
    summaryPlain = 'Updated By: ' + (d.updatedBy || 'Administrator') + '\nEmail: ' + (d.email || cleanEmail) + '\nMobile: ' + (d.mobile || '-');
  } else if (evt === 'USER_BLOCKED') {
    subject = 'Important: Account Access Suspended — RP Skill | Ranjan Pathshala';
    accentColor = '#dc2626';
    badgeText = 'ACCOUNT BLOCKED';
    headline = 'Your Portal Account Has Been Blocked / Suspended';
    summaryHtml = '<p>Your account status has been changed to <strong>' + escapeTelegramHtml(String(d.status || 'BLOCKED').toUpperCase()) + '</strong> by ' + escapeTelegramHtml(d.updatedBy || 'Administrator') + '.</p><p>If you believe this is a mistake, please contact Ranjan Pathshala Official Support.</p>';
    summaryPlain = 'Your account status has been changed to ' + String(d.status || 'BLOCKED').toUpperCase() + ' by ' + (d.updatedBy || 'Administrator') + '. Contact Official Support for assistance.';
  } else if (evt === 'USER_UNBLOCKED') {
    subject = 'Account Restored & Active — RP Skill | Ranjan Pathshala';
    accentColor = '#059669';
    badgeText = 'ACCOUNT RESTORED';
    headline = 'Your Account Access Has Been Restored!';
    summaryHtml = '<p>Your RP Skill | Ranjan Pathshala account has been reactivated by ' + escapeTelegramHtml(d.updatedBy || 'Administrator') + '. You can now log in and continue your practice.</p>';
    summaryPlain = 'Your account has been reactivated by ' + (d.updatedBy || 'Administrator') + '.';
  } else if (evt === 'STATUS_UPGRADED') {
    subject = 'Account Upgraded to ' + (d.newRole || 'PRO') + ' — RP Skill | Ranjan Pathshala';
    accentColor = '#7c3aed';
    badgeText = 'STATUS UPGRADED';
    headline = 'Congratulations! Your Account Status Has Been Upgraded';
    summaryHtml = '<p><strong>Previous Role:</strong> ' + escapeTelegramHtml(d.previousRole || 'USER') + '</p>'
      + '<p><strong>New Role:</strong> ' + escapeTelegramHtml(d.newRole || 'MEMBER') + '</p>'
      + (d.planName ? '<p><strong>Plan:</strong> ' + escapeTelegramHtml(d.planName) + '</p>' : '')
      + (d.validityDate ? '<p><strong>Valid Until:</strong> ' + escapeTelegramHtml(d.validityDate) + '</p>' : '')
      + '<p><strong>Updated By:</strong> ' + escapeTelegramHtml(d.updatedBy || 'Administrator') + '</p>';
    summaryPlain = 'Your role was upgraded from ' + (d.previousRole || 'USER') + ' to ' + (d.newRole || 'MEMBER') + ' by ' + (d.updatedBy || 'Administrator') + '.';
  } else if (evt === 'STATUS_DOWNGRADED') {
    subject = 'Account Role Updated to ' + (d.newRole || 'USER') + ' — RP Skill | Ranjan Pathshala';
    accentColor = '#d97706';
    badgeText = 'STATUS UPDATED';
    headline = 'Your Account Role / Status Has Been Updated';
    summaryHtml = '<p><strong>Previous Role:</strong> ' + escapeTelegramHtml(d.previousRole || '-') + '</p>'
      + '<p><strong>Current Role:</strong> ' + escapeTelegramHtml(d.newRole || 'USER') + '</p>'
      + '<p><strong>Updated By:</strong> ' + escapeTelegramHtml(d.updatedBy || 'Administrator') + '</p>';
    summaryPlain = 'Your role was updated from ' + (d.previousRole || '-') + ' to ' + (d.newRole || 'USER') + ' by ' + (d.updatedBy || 'Administrator') + '.';
  } else if (evt === 'BATCH_MONITOR_APPOINTED') {
    subject = 'Appointed as Batch Monitor (' + (d.batch || 'Batch') + ') — RP Skill | Ranjan Pathshala';
    accentColor = '#0ea5e9';
    badgeText = 'BATCH MONITOR APPOINTED';
    headline = 'Congratulations! You Have Been Appointed as Batch Monitor';
    summaryHtml = '<p><strong>Batch:</strong> ' + escapeTelegramHtml(d.batch || '-') + '</p>'
      + '<p><strong>Designation:</strong> ' + escapeTelegramHtml(d.designation || 'Batch Monitor') + '</p>'
      + '<p><strong>Appointed By:</strong> ' + escapeTelegramHtml(d.updatedBy || 'Administrator') + '</p>';
    summaryPlain = 'Congratulations! You have been appointed as ' + (d.designation || 'Batch Monitor') + ' for batch ' + (d.batch || '-') + ' by ' + (d.updatedBy || 'Administrator') + '.';
  } else if (evt === 'BATCH_MONITOR_REMOVED') {
    subject = 'Batch Monitor Role Updated (' + (d.batch || 'Batch') + ') — RP Skill | Ranjan Pathshala';
    accentColor = '#64748b';
    badgeText = 'MONITOR ROLE UPDATED';
    headline = 'Your Batch Monitor Assignment Was Updated';
    summaryHtml = '<p>Your Batch Monitor assignment for <strong>' + escapeTelegramHtml(d.batch || '-') + '</strong> was updated by ' + escapeTelegramHtml(d.updatedBy || 'Administrator') + '.</p>';
    summaryPlain = 'Your Batch Monitor assignment for ' + (d.batch || '-') + ' was updated by ' + (d.updatedBy || 'Administrator') + '.';
  }

  var htmlBody = '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:580px;margin:0 auto;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;background:#ffffff;color:#0f172a;">'
    + '<div style="background:linear-gradient(135deg,#1e1b4b,' + accentColor + ');color:#ffffff;padding:20px 24px;">'
    + '<div style="font-size:11px;font-weight:800;letter-spacing:0.08em;opacity:0.9;margin-bottom:6px;">' + badgeText + '</div>'
    + '<h2 style="margin:0;font-size:19px;">' + headline + '</h2>'
    + '</div>'
    + '<div style="padding:20px 24px;font-size:14px;line-height:1.6;">'
    + '<p style="margin-top:0;">Dear <strong>' + escapeTelegramHtml(safeName) + '</strong>,</p>'
    + '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid ' + accentColor + ';border-radius:8px;padding:12px 16px;margin:14px 0;">' + summaryHtml + '</div>'
    + '<p style="font-size:12px;color:#64748b;margin-bottom:0;">Timestamp: ' + Utilities.formatDate(new Date(), DbConnectionManager.getTimeZone(), 'dd MMM yyyy, hh:mm a') + '<br><strong>RP Skill | Ranjan Pathshala</strong></p>'
    + '</div></div>';

  var plainBody = 'Dear ' + safeName + ',\n\n' + headline + '\n\n' + summaryPlain + '\n\nBest Regards,\nRP Skill | Ranjan Pathshala';
  return sendPortalEmailNotification(cleanEmail, subject, plainBody, htmlBody);
}

// =========================================================================
// RP BOOK STORE — PHYSICAL & VIRTUAL (E-BOOK/PDF) CATALOG & ORDER HANDLERS
// =========================================================================
function handleGetBooks(payload) {
  var rows = [];
  try { rows = getSheetData('BOOKS') || []; } catch (_bErr) { rows = []; }
  var includeInactive = Boolean(payload && payload.includeInactive === true && (payload._verifiedRole === 'admin' || payload._verifiedRole === 'superadmin'));
  var books = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i] || {};
    var bid = String(r.BookID || '').trim();
    if (!bid || bid === '-') continue;
    var isActive = String(r.Active || 'Yes').toLowerCase().trim() !== 'no';
    if (!includeInactive && !isActive) continue;
    var fmt = String(r.FormatType || 'both').toLowerCase().trim();
    if (fmt !== 'physical' && fmt !== 'virtual' && fmt !== 'both') fmt = 'both';
    var resolvedVirtUrl = formatDriveUrl(String(r.VirtualPdfUrl || r.VirtualFileUrl || '').trim());
    if (resolvedVirtUrl === '-') resolvedVirtUrl = '';
    var resolvedCoverUrl = formatDriveUrl(String(r.CoverUrl || '').trim());
    if (resolvedCoverUrl === '-') resolvedCoverUrl = '';
    books.push({
      id: bid,
      bookId: bid,
      title: String(r.Title || 'Untitled Book').trim(),
      author: String(r.Author || 'Ranjan Pathshala').trim(),
      category: String(r.Category || 'Shorthand & Typing').trim(),
      description: String(r.Description || '').trim(),
      coverUrl: resolvedCoverUrl,
      formatType: fmt,
      physicalPrice: Math.max(0, Number(r.PhysicalPrice || 0) || 0),
      virtualPrice: Math.max(0, Number(r.VirtualPrice || 0) || 0),
      virtualPdfUrl: resolvedVirtUrl,
      virtualFileUrl: resolvedVirtUrl,
      stockQty: Math.max(0, parseInt(r.StockQty || 0, 10) || 0),
      active: isActive,
      isActive: isActive ? 'YES' : 'NO',
      createdAt: String(r.CreatedAt || ''),
      updatedAt: String(r.UpdatedAt || '')
    });
  }
  return { success: true, books: books };
}

function handleSaveBook(payload) {
  payload = payload || {};
  var title = sanitizeInput(String(payload.title || '').trim());
  if (!title) return { success: false, message: 'Book title is required.' };
  var fmt = String(payload.formatType || 'both').toLowerCase().trim();
  if (fmt !== 'physical' && fmt !== 'virtual' && fmt !== 'both') fmt = 'both';
  var physPrice = Math.max(0, Number(payload.physicalPrice || 0) || 0);
  var virtPrice = Math.max(0, Number(payload.virtualPrice || 0) || 0);
  var nowIso = new Date().toISOString();
  var bid = String(payload.id || payload.bookId || ('BOOK-' + Date.now())).trim();
  var rawVirtUrl = String(payload.virtualPdfUrl || payload.virtualFileUrl || '').trim();
  var isActiveRaw = payload.active !== undefined ? payload.active : payload.isActive;
  var isInactive = (isActiveRaw === false || String(isActiveRaw || '').toLowerCase().trim() === 'no' || String(isActiveRaw || '').toLowerCase().trim() === 'false');

  var existing = getSheetData('BOOKS');
  if (!Array.isArray(existing)) {
    return { success: false, message: 'Unable to read BOOKS sheet safely. Please retry.' };
  }
  var outRows = [];
  var updated = false;
  var newRowObj = {
    'BookID': bid,
    'Title': title,
    'Author': sanitizeInput(String(payload.author || 'Ranjan Pathshala').trim()),
    'Category': sanitizeInput(String(payload.category || 'Shorthand & Typing').trim()),
    'Description': safeSheetCellValue(sanitizeInput(String(payload.description || '').trim()), 4000),
    'CoverUrl': formatDriveUrl(String(payload.coverUrl || '').trim()) || '-',
    'FormatType': fmt,
    'PhysicalPrice': physPrice,
    'VirtualPrice': virtPrice,
    'VirtualPdfUrl': formatDriveUrl(rawVirtUrl) || '-',
    'StockQty': Math.max(0, parseInt(payload.stockQty !== undefined ? payload.stockQty : 50, 10) || 0),
    'Active': isInactive ? 'No' : 'Yes',
    'CreatedAt': String(payload.createdAt || nowIso),
    'UpdatedAt': nowIso
  };
  for (var i = 0; i < existing.length; i++) {
    var r = existing[i];
    if (String(r.BookID || '').trim() === bid) {
      newRowObj.CreatedAt = String(r.CreatedAt || nowIso);
      outRows.push(newRowObj);
      updated = true;
    } else if (String(r.BookID || '').trim() && String(r.BookID || '').trim() !== '-') {
      outRows.push(r);
    }
  }
  if (!updated) outRows.unshift(newRowObj);
  replaceSheetTabularRows('BOOKS', outRows);
  invalidateSheetCache('BOOKS');
  return { success: true, bookId: bid, message: updated ? 'Book updated successfully.' : 'Book published to Book Store.' };
}

function handleDeleteBook(payload) {
  var bid = String((payload && (payload.bookId || payload.id)) || '').trim();
  if (!bid) return { success: false, message: 'Book ID is required.' };
  var existing = getSheetData('BOOKS');
  if (!Array.isArray(existing)) {
    return { success: false, message: 'Unable to read BOOKS sheet safely. Please retry.' };
  }
  var kept = [];
  for (var i = 0; i < existing.length; i++) {
    if (String(existing[i].BookID || '').trim() !== bid) kept.push(existing[i]);
  }
  replaceSheetTabularRows('BOOKS', kept);
  invalidateSheetCache('BOOKS');
  return { success: true, message: 'Book removed from Book Store.' };
}

function handleSubmitBookOrder(payload) {
  payload = payload || {};
  var uid = String(payload._verifiedUserId || payload.userId || '').trim();
  if (!uid) return { success: false, message: 'Authentication required to order a book.' };
  var bid = String(payload.bookId || payload.id || '').trim();
  var fmt = String(payload.formatChosen || payload.formatType || '').toLowerCase().trim();
  if (!bid || (fmt !== 'physical' && fmt !== 'virtual')) {
    return { success: false, message: 'Valid Book ID and format (physical/virtual) are required.' };
  }

  var booksRes = handleGetBooks({ includeInactive: false });
  var targetBook = null;
  for (var i = 0; i < (booksRes.books || []).length; i++) {
    if (String(booksRes.books[i].id) === bid) { targetBook = booksRes.books[i]; break; }
  }
  if (!targetBook) return { success: false, message: 'Selected book was not found or is unavailable.' };
  if (targetBook.formatType !== 'both' && targetBook.formatType !== fmt) {
    return { success: false, message: 'Selected format (' + fmt + ') is not available for this book.' };
  }
  var expectedPrice = fmt === 'physical' ? targetBook.physicalPrice : targetBook.virtualPrice;
  var shippingAddr = sanitizeInput(String(payload.shippingAddress || '').trim());
  var city = sanitizeInput(String(payload.city || payload.shippingCity || '').trim());
  if (!city && shippingAddr.indexOf(',') !== -1) {
    var addrParts = shippingAddr.split(',');
    city = String(addrParts[addrParts.length - 1] || '').trim();
  }
  var pincode = String(payload.pincode || payload.shippingPincode || '').replace(/\D/g, '').slice(0, 10);
  if (fmt === 'physical' && (!shippingAddr || pincode.length < 5)) {
    return { success: false, message: 'Complete shipping address and valid pincode are required for physical book delivery.' };
  }

  var users = getSheetData('USERS') || [];
  var userRec = null;
  for (var u = 0; u < users.length; u++) {
    if (String(users[u].UserID || '').trim() === uid) { userRec = users[u]; break; }
  }
  var orderId = 'BKORD-' + Date.now();
  var nowIso = new Date().toISOString();
  var initialStatus = expectedPrice === 0 ? 'APPROVED' : 'PENDING';
  var rowObj = {
    'OrderID': orderId,
    'UserID': uid,
    'UserName': sanitizeInput(String(payload.shippingName || (userRec && userRec.Name) || payload.userName || uid)),
    'UserEmail': String((userRec && userRec.Email) || payload.userEmail || ''),
    'UserMobile': String(payload.shippingPhone || (userRec && userRec.Mobile) || payload.userMobile || ''),
    'BookID': bid,
    'BookTitle': targetBook.title,
    'FormatChosen': fmt,
    'AmountPaid': expectedPrice,
    'PaymentRef': sanitizeInput(String(payload.paymentRef || (expectedPrice === 0 ? 'FREE_UNLOCK' : '')).trim()),
    'ShippingAddress': fmt === 'physical' ? shippingAddr : '-',
    'City': fmt === 'physical' ? (city || '-') : '-',
    'Pincode': fmt === 'physical' ? pincode : '-',
    'Status': initialStatus,
    'AdminNote': '-',
    'CreatedAt': nowIso,
    'UpdatedAt': nowIso
  };
  var orderSheet = getOrCreateSheet('BOOK_ORDERS');
  appendMappedSheetRow(orderSheet, 'BOOK_ORDERS', rowObj);
  invalidateSheetCache('BOOK_ORDERS');
  return {
    success: true,
    orderId: orderId,
    status: initialStatus,
    message: expectedPrice === 0
      ? 'Book unlocked immediately!'
      : 'Book order placed! Status will update once payment is verified.'
  };
}

function handleGetBookOrders(payload) {
  payload = payload || {};
  var role = String(payload._verifiedRole || 'user').toLowerCase().trim();
  var callerUid = String(payload._verifiedUserId || payload.userId || '').trim();
  var isAdmin = (role === 'admin' || role === 'superadmin');
  var rows = [];
  try { rows = getSheetData('BOOK_ORDERS') || []; } catch (_goErr) { rows = []; }
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i] || {};
    var oid = String(r.OrderID || '').trim();
    if (!oid || oid === '-') continue;
    var rowUid = String(r.UserID || '').trim();
    if (!isAdmin && rowUid !== callerUid) continue;
    var fmtVal = String(r.FormatChosen || r.FormatType || 'virtual').toLowerCase();
    var amtVal = Number(r.AmountPaid || r.Amount || 0) || 0;
    var pinVal = String(r.Pincode || '');
    out.push({
      orderId: oid,
      userId: rowUid,
      userName: String(r.UserName || ''),
      shippingName: String(r.UserName || ''),
      userEmail: String(r.UserEmail || ''),
      userMobile: String(r.UserMobile || ''),
      shippingPhone: String(r.UserMobile || ''),
      bookId: String(r.BookID || ''),
      bookTitle: String(r.BookTitle || ''),
      formatChosen: fmtVal,
      formatType: fmtVal,
      amountPaid: amtVal,
      amount: amtVal,
      paymentRef: String(r.PaymentRef || ''),
      shippingAddress: String(r.ShippingAddress || ''),
      city: String(r.City || ''),
      pincode: pinVal,
      shippingPincode: pinVal,
      status: String(r.Status || 'PENDING').toUpperCase(),
      adminNote: String(r.AdminNote || ''),
      createdAt: String(r.CreatedAt || ''),
      updatedAt: String(r.UpdatedAt || '')
    });
  }
  return { success: true, orders: out };
}

function handleUpdateBookOrderStatus(payload) {
  payload = payload || {};
  var oid = String(payload.orderId || '').trim();
  var nextStatus = String(payload.status || '').toUpperCase().trim();
  var validStatuses = ['PENDING', 'APPROVED', 'SHIPPED', 'DELIVERED', 'REJECTED'];
  if (!oid || validStatuses.indexOf(nextStatus) === -1) {
    return { success: false, message: 'Valid Order ID and status (PENDING/APPROVED/SHIPPED/DELIVERED/REJECTED) required.' };
  }
  var sheet = getOrCreateSheet('BOOK_ORDERS');
  var data = sheet.getDataRange().getValues();
  var hdrs = data.length > 0 ? data[0].map(function(h) { return String(h || '').trim().toLowerCase(); }) : [];
  var oidCol = hdrs.indexOf('orderid') !== -1 ? hdrs.indexOf('orderid') : 0;
  var foundRowIdx = -1;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][oidCol] || '').trim() === oid) {
      foundRowIdx = i + 1;
      break;
    }
  }
  if (foundRowIdx < 2) return { success: false, message: 'Book order not found.' };
  var nowIso = new Date().toISOString();
  var patch = {
    'Status': nextStatus,
    'UpdatedAt': nowIso
  };
  if (payload.adminNote !== undefined) {
    patch['AdminNote'] = sanitizeInput(String(payload.adminNote || '-').trim());
  }
  setRowNamedColumns(sheet, 'BOOK_ORDERS', foundRowIdx, patch);
  invalidateSheetCache('BOOK_ORDERS');
  return { success: true, message: 'Book order status updated to ' + nextStatus + '.' };
}





