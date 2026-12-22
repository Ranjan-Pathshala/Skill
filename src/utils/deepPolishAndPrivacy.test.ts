import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { diagnoseGasNonJsonResponse } from './performanceHelpers.ts';

const ROOT = path.resolve(process.cwd());
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Strict Hosting Confidentiality: zero frontend/backend hosting disclosures in user-facing UI & diagnostics', () => {
  const adminHtml = read('src/templates/views/admin.html');
  const adminJs = read('src/features/adminPanel.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const adminSuite = read('src/utils/adminSuite2026.js');
  const codeGs = read('backend/Code.gs');

  assert.doesNotMatch(adminHtml, /fa-google-drive|Google Drive|Upload to Drive|Upload PDF to Drive|Drive Photo|Drive or Direct Link|Drive \/ HTTPS/i);
  assert.doesNotMatch(adminJs, /fa-google-drive|Google Drive|YouTube \/ Drive \/ MP4|YouTube \/ Drive URL|optional Drive file link|public Google Drive, GitHub/i);
  assert.doesNotMatch(adminSuite, /check Drive,|like Drive or YouTube/i);

  assert.ok(!mediaJs.includes('Saved to Google Drive & Sheet'), 'Shorthand pad badge must not expose backend storage');
  assert.ok(!mediaJs.includes('to Google Drive Vault'), 'Upload status must not expose backend storage');
  assert.ok(!mediaJs.includes('hosted on GitHub'), 'PDF reader error must not expose hosting provider');

  assert.ok(!codeGs.includes('updated in Google Sheet'), 'Activity log must not mention Google Sheet');
  assert.ok(!codeGs.includes('created in Google Sheets'), 'Activity log must not mention Google Sheets');
  assert.ok(!codeGs.includes('before Apps Script time limit'), 'Timeout message must not mention Apps Script');
  assert.ok(!codeGs.includes('Google Drive Vault'), 'Backend logs/messages must not mention Google Drive Vault');
  assert.ok(!codeGs.includes('daily Google email quota'), 'Email quota notice must stay generic');
  assert.ok(!codeGs.includes('Missing valid public Drive File ID'), 'File reader error must not expose Drive');
  assert.ok(!codeGs.includes('Created full Google Spreadsheet snapshot backup'), 'Backup log must not expose Spreadsheet');
  assert.ok(!codeGs.includes('Unable to read BOOKS sheet safely'), 'Catalog error must not expose internal sheet name');
  assert.ok(!codeGs.includes('Brand-new spreadsheet detected'), 'Migration status must not expose spreadsheet');
  assert.ok(!codeGs.includes('Unable to access TEST_HISTORY or TEST_HISTORY_ARCHIVE sheet'), 'Archival error must not expose sheet name');
  assert.ok(!codeGs.includes('Unable to access ACTIVITY_LOGS or ACTIVITY_LOGS_ARCHIVE sheet'), 'Log archival error must not expose sheet name');

  // Verify proxy diagnostic messages disclose zero hosting internals
  const samples = [
    diagnoseGasNonJsonResponse('Script function not found: doPost', 200),
    diagnoseGasNonJsonResponse('https://accounts.google.com/ServiceLogin', 200),
    diagnoseGasNonJsonResponse('Sorry, unable to open the file at this time.', 404),
    diagnoseGasNonJsonResponse('Cannot read properties of null', 500),
    diagnoseGasNonJsonResponse('<html>error</html>', 502),
  ];
  for (const s of samples) {
    assert.doesNotMatch(s, /apps script|google sheet|code\.gs|github|google drive|APPS_SCRIPT_URL/i);
  }
});

test('Security Hardening: email HTML escaping, outline-request IDOR guard, and link protocol sanitization', () => {
  const codeGs = read('backend/Code.gs');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const commJs = read('src/features/communityAndAnalytics.js');

  assert.ok(codeGs.includes('Hello <strong>\' + escapeTelegramHtml(name)'), 'Profile OTP email HTML must escape name');
  assert.ok(codeGs.includes('Dear <strong>\' + escapeTelegramHtml(pending.name)'), 'Welcome email HTML must escape pending.name');
  assert.ok(codeGs.includes('escapeTelegramHtml(pending.userId)') && codeGs.includes('escapeTelegramHtml(pending.email)'), 'Welcome email HTML must escape userId and email');
  assert.ok(codeGs.includes('if (!isStaff && !isMonitor && (!requesterId || rUid !== requesterId)) continue;'), 'handleGetOutlineRequests must reject missing requesterId for non-staff');

  assert.ok(codeGs.includes('var userId = isStaff ? (payload.userId || payload._verifiedUserId) : String(payload._verifiedUserId || \'\').trim();'), 'handleGetFeedbackHistory must not trust client userId for non-staff');
  assert.ok(codeGs.includes('var callerUid = isAdmin ? String(payload._verifiedUserId || payload.userId || \'\').trim() : String(payload._verifiedUserId || \'\').trim();'), 'handleGetBookOrders must not trust client userId for non-admin');
  assert.ok(codeGs.includes(': (Boolean(uid) && String(r2.UserID || \'\').trim() === uid);'), 'handleGetTestHistoryDetail fallback match must enforce verified ownership');

  assert.ok(mediaJs.includes('const safeLinkUrl = rpSanitizeUrl(url);'), 'Notice link modal must sanitize URLs with rpSanitizeUrl');
  assert.ok(!mediaJs.includes('<a href="${escapeHtml(url)}"'), 'Notice link modal must not render unsanitized href');
  assert.ok(commJs.includes('const sanitizedCommon = rpSanitizeUrl(String(cfg.commonLink || \'\').trim());'), 'Common WhatsApp link must be protocol-sanitized');
  assert.ok(commJs.includes('const safeUrl = sanitizedGroupUrl ? escapeHtml(sanitizedGroupUrl) : \'\';'), 'Batch WhatsApp link must be protocol-sanitized and HTML-escaped');

  // Strict ES5 check on backend/Code.gs
  assert.doesNotThrow(() => new Function(codeGs));
});

test('Anti-Freeze, Performance & UI Deduplication: try/finally locks, unclipped marquee, footer hydration, and deduped widgets', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const shellHtml = read('src/templates/shell.html');
  const mountShellTs = read('src/templates/mountShell.ts');
  const componentsCss = read('src/styles/components.css');
  const tokensCss = read('src/styles/tokens.css');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const enhJs = read('src/utils/studentPortalEnhancements.js');
  const enh2026Js = read('src/utils/studentEnhancements2026.js');
  const commJs = read('src/features/communityAndAnalytics.js');

  // Anti-freeze overlay/button guards
  assert.ok(typingJs.includes('if (!_rpSubReachedFinalize && _subBtnNow) _subBtnNow.disabled = false;'), 'submitStenoTest must restore submit button if submission did not finalize');
  assert.ok(typingJs.includes('} catch (pdfExportErr) {\n    hideScorecardTransferOverlay(0);'), 'downloadOfficialEvaluatedAnswerSheetPdf must hide overlay on unexpected errors');

  // Marquee unclipped & footer initial dash + sync cache hydration
  assert.ok(!componentsCss.includes('padding-left: 100%;') && componentsCss.includes('.rp-banner-marquee-static'), 'Marquee CSS must support static centering and non-clipped start');
  assert.ok(/0%,\s*(?:8|1\d|2\d|3\d)%/.test(tokensCss), 'Marquee keyframes must pause briefly at start before scrolling');
  assert.ok(!shellHtml.includes('>1</strong>') && shellHtml.includes('id="footer-active-users" style="color: #059669;">—</strong>'), 'Shell HTML must render neutral dash instead of 1/0/0 flash');
  assert.ok(mountShellTs.includes('rp_public_footer_stats_cache_v1'), 'mountPortalShell must synchronously hydrate cached footer counters');

  // Deduplication & observer filtering
  assert.ok(!enhJs.includes('badge.id = \'rp-dash-streak-inline\''), 'Daily Goal card must not inject a duplicate Dashboard streak badge');
  assert.ok(dashJs.includes('if (videos.length === 0) {\n        if (cardEl) cardEl.style.display = \'none\';'), 'Empty Reference Video card must stay hidden');
  assert.ok(commJs.includes('const freeTierBanner = document.getElementById(\'dashboard-free-tier-notice\');'), 'Duplicate expiry/free-tier banners must not stack on Dashboard');
  assert.ok(enhJs.includes('hasRelevantAddedEl') && enh2026Js.includes('hasRelevantAddedEl'), 'Document MutationObservers must filter out non-element and table/typing churn');
});
