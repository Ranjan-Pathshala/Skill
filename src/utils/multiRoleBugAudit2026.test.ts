import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rootDir = path.resolve(import.meta.dirname, '..', '..');
const readText = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('Code.gs parses cleanly and strips spoofable _verifiedUserRole', () => {
  const codeGs = readText('backend/Code.gs');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse without syntax errors');
  assert.ok(
    codeGs.includes('delete payload._verifiedUserRole;'),
    'dispatcher must delete client-supplied _verifiedUserRole'
  );
  assert.ok(
    !codeGs.includes('payload._verifiedUserRole || payload._verifiedRole'),
    'handlers must rely solely on server-verified _verifiedRole'
  );
});

test('Code.gs protects restricted admin boundaries and forwards verified identity in sendTelegramAlert', () => {
  const codeGs = readText('backend/Code.gs');
  assert.ok(
    codeGs.includes("case 'sendTelegramAlert':\n        response = handleSendTelegramBatchWebhookAlert({\n          _verifiedUserId: payload._verifiedUserId,\n          _verifiedRole: payload._verifiedRole,"),
    'sendTelegramAlert must forward _verifiedUserId and _verifiedRole'
  );
  assert.ok(
    codeGs.includes('if (studentTabPermissions !== undefined && requesterRole !== \'superadmin\')'),
    'non-superadmins must never modify studentTabPermissions'
  );
  assert.ok(
    codeGs.includes('function attachAuthorizedBookPdfUrls_'),
    'handleGetBooks must redact paid PDF URLs from shared catalog cache and gate per caller'
  );
  assert.ok(
    codeGs.includes("booksCacheKey = 'RP_BOOKS_CATALOG_V2_'"),
    'book catalog cache key must bump after paid PDF redaction fix'
  );
  assert.ok(
    codeGs.includes('publicSafeVirtUrl = virtPriceNum > 0 ? \'\' : resolvedVirtUrl'),
    'paid books must never cache raw PDF URL in public catalog'
  );
});

test('Code.gs removes Mobile OTP handlers, hardens Drive proxy batch checks, and guards live-test start window', () => {
  const codeGs = readText('backend/Code.gs');
  assert.ok(
    !codeGs.includes('handleSendMobileVerificationOtp') && !codeGs.includes('handleVerifyMobileOtp'),
    'Removed Mobile OTP handlers must stay deleted'
  );
  assert.ok(
    !codeGs.includes("'verifyMobileOtp': true"),
    'verifyMobileOtp must stay deleted from backend action maps'
  );
  assert.ok(
    !codeGs.includes("handleSendWhatsAppOtp") && !codeGs.includes("handleVerifyWhatsAppOtp"),
    'legacy WhatsApp OTP alias handlers must be removed'
  );
  assert.ok(
    codeGs.includes('isTargetBatchAllowedForFile_'),
    'Drive proxy must scope homework and announcement files to eligible batches'
  );
  assert.ok(
    codeGs.includes('if (!isStaffFileCaller && (!callerUid || fbOwner !== callerUid)) continue;'),
    'Drive proxy must scope feedback admin reply files to feedback owner or staff'
  );
  assert.ok(
    codeGs.includes('isMatWindowActive = isStaff'),
    'handleGetMaterials must not leak live-test materials 10 minutes early to students'
  );
  assert.ok(
    codeGs.includes('var isWindowActive = isAdmin'),
    'handleGetStreamRecord must not leak live-test materials 10 minutes early to students'
  );
  assert.ok(
    codeGs.includes('bulkPrefs.manuallyExpiredByAdmin = false;'),
    'bulk batch assignment must clear stale manuallyExpiredByAdmin flags when setting validity'
  );
});

test('Frontend fixes for CBT review, sendBeacon queue, monitors, pad retry, and billing UX', () => {
  const cbt = readText('src/features/cbtArena.js');
  assert.ok(cbt.includes('qr.correctIndex !== undefined ? qr.correctIndex : qr.correctAnswer'), 'compactCbtReview must preserve correctAnswer fallback');
  assert.ok(cbt.includes('qr.qText || qr.q || qr.qEn'), 'compactCbtReview must preserve q/qEn text fallbacks');

  const apiCore = readText('src/features/apiAndCore.js');
  assert.ok(apiCore.includes("action: 'saveTestHistory',"), 'enqueueFailedTestSubmission must attach action for sendBeacon flush');
  assert.ok(apiCore.includes('m._isLiveTestHydrated || m.liveTestId'), 'catalog merge must only preserve live-test-hydrated items');
  assert.ok(apiCore.includes('getUserMonitorBatchesList(cu.userId)'), 'live-test notifications must include monitored batches');

  const media = readText('src/features/mediaAndDictation.js');
  assert.ok(media.includes("getElementById('steno-pad-camera-input')"), 'pad upload reset must clear real input id');
  assert.ok(!media.includes('const latestForUser = pools.find('), 'shorthand pad lookup must not attach unrelated test pads');
  assert.ok(media.includes('shouldAttachOverlay ? { overlayDataUrl: origSrc } : {}'), 'digital blank sheet annotation must persist overlayDataUrl');
  assert.ok(media.includes('if (!isStaffPre && lt.startTime)'), 'prewarm must skip future live tests for students');

  const fees = readText('src/features/feesAndBilling.js');
  assert.ok(fees.includes("bk.formatType === 'both' ? 'Physical + Virtual'"), 'compare table must show Physical + Virtual for both format');
  assert.ok(!fees.includes("Boolean(cu.isMemberAllAccess) || Boolean(cu.membershipValidUntil)"), 'demoted users must not show stale member expiry warnings');
  assert.ok(fees.includes("isSuperadminViewer && (_adminUpiConfigEditing"), 'non-superadmin must not open UPI edit form');

  const comm = readText('src/features/communityAndAnalytics.js');
  assert.ok(!comm.includes("localStorage.setItem(SUBSCRIPTION_EXPIRY_KEY, JSON.stringify({ daysLeft: 30"), 'renew button must not fake +30d extension locally');
  assert.ok(comm.includes('__attIsMonitor'), 'monitors must be able to view batch attendance matrix');

  const video = readText('src/features/videoAndTutor.js');
  assert.ok(video.includes('window.__keystrokeLatencyStatsMap = window.keystrokeLatencyStatsMap'), 'latency maps must be unified');

  const admin = readText('src/features/adminPanel.js');
  assert.ok(admin.includes('portalState.adminData.history'), 'adminPanel must read adminData.history before falling back to results');
  assert.ok(admin.includes('hubAdminScope.isRestricted'), 'batch hub must scope accessible batches for restricted admins');
  assert.ok(admin.includes("safeAttachUrl.startsWith('data:image/')"), 'feedback data URL images must render inline preview');
  assert.ok(!admin.includes("document.getElementById('adm-upload-url').value = window.__lastMergedAdminWavUrl"), 'merged WAV blob URL must not be pushed into saved URL field');

  const suite = readText('src/utils/adminSuite2026.js');
  assert.ok(!suite.includes('asToggleDemoSandbox'), 'dead demo sandbox handler must be removed');
  assert.ok(!suite.includes('asFilterProctor'), 'dead proctor gallery filter must be removed');

  const enh = readText('src/utils/studentEnhancements2026.js');
  assert.ok(enh.includes('activeOrLatest ? String(activeOrLatest.id'), 'Speed Graph button must pass active or latest live test ID');

  const tokens = readText('src/styles/tokens.css');
  assert.ok(tokens.includes('0%, 8% {') && tokens.includes('transform: translateX(-50%)'), 'marquee should hold briefly then loop seamlessly');
});
