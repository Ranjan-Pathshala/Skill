import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_PUBLIC_SITE_URL,
  isLocalOrInternalHost,
  normalizeOriginUrl,
  resolvePublicOriginFromHeaders,
  rewriteHtmlSocialShareUrls,
} from './socialMeta.ts';
import {
  extractPaymentProofUrlFromRecord,
  sanitizePaymentProofUrl,
  validatePaymentProofFileMeta,
} from './paymentProof.ts';
import {
  evaluateExamQualification,
  inferSpeedAndErrorBenchmark,
} from './scorecardQualification.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Add #1 & #2: Global footer legal links and absolute social share URL rewriting', () => {
  const shellHtml = read('src/templates/shell.html');
  const indexHtml = read('index.html');
  const serverTs = read('server.ts');

  // Footer legal links present cleanly everywhere
  assert.ok(shellHtml.includes('class="rp-footer-legal-nav"'));
  assert.ok(shellHtml.includes('data-rp-click="open-online-policy" data-rp-arg="terms"'));
  assert.ok(shellHtml.includes('data-rp-click="open-online-policy" data-rp-arg="privacy"'));
  assert.ok(shellHtml.includes('data-rp-click="open-online-policy" data-rp-arg="refund"'));

  // Static index.html defaults to absolute https:// URLs
  assert.ok(indexHtml.includes('property="og:image" content="https://'));
  assert.ok(indexHtml.includes('name="twitter:image" content="https://'));
  assert.ok(indexHtml.includes('property="og:url" content="https://'));
  assert.ok(indexHtml.includes('rel="canonical" href="https://'));
  assert.ok(serverTs.includes('rewriteHtmlSocialShareUrls'));

  // Origin resolution & HTML rewrite helpers
  assert.equal(normalizeOriginUrl('https://rpskill.in/foo/bar?x=1'), 'https://rpskill.in');
  assert.equal(normalizeOriginUrl('javascript:alert(1)'), '');
  assert.equal(isLocalOrInternalHost('127.0.0.1:3000'), true);
  assert.equal(isLocalOrInternalHost('rpskill.in'), false);

  assert.equal(
    resolvePublicOriginFromHeaders({ host: '127.0.0.1:3000' }),
    DEFAULT_PUBLIC_SITE_URL,
  );
  assert.equal(
    resolvePublicOriginFromHeaders({ forwardedHost: 'rpskill.in', forwardedProto: 'https' }),
    'https://rpskill.in',
  );
  assert.equal(
    resolvePublicOriginFromHeaders({ envSiteUrl: 'https://portal.rpskill.in/', host: 'example.com' }),
    'https://portal.rpskill.in',
  );

  const rewritten = rewriteHtmlSocialShareUrls(indexHtml, 'https://rpskill.in', '/live');
  assert.ok(rewritten.includes('<meta property="og:image" content="https://rpskill.in/og-banner.jpg" />'));
  assert.ok(rewritten.includes('<meta name="twitter:image" content="https://rpskill.in/og-banner.jpg" />'));
  assert.ok(rewritten.includes('<meta property="og:url" content="https://rpskill.in/live" />'));
  assert.ok(rewritten.includes('<link rel="canonical" href="https://rpskill.in/live" />'));
});

test('Add #4: Optional UPI payment screenshot validation, sanitization, checkout fields & admin viewer', () => {
  assert.equal(
    validatePaymentProofFileMeta({ name: 'upi.png', type: 'image/png', size: 245000 }).valid,
    true,
  );
  assert.equal(
    validatePaymentProofFileMeta({ name: 'malware.exe', type: 'application/octet-stream', size: 1200 }).valid,
    false,
  );
  assert.equal(
    validatePaymentProofFileMeta({ name: 'huge.jpg', type: 'image/jpeg', size: 15 * 1024 * 1024 }).valid,
    false,
  );

  assert.equal(sanitizePaymentProofUrl('javascript:alert(1)'), '');
  assert.equal(
    sanitizePaymentProofUrl('https://drive.google.com/uc?id=abc123'),
    'https://drive.google.com/uc?id=abc123',
  );
  assert.equal(
    extractPaymentProofUrlFromRecord({ paymentProofUrl: 'https://example.com/proof.jpg' }),
    'https://example.com/proof.jpg',
  );

  const feesJs = read('src/features/feesAndBilling.js');
  const modalsHtml = read('src/templates/modals/enterprise-modals.html');
  const bookJs = read('src/features/bookStore.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(feesJs.includes('id="student-fee-proof-file"'));
  assert.ok(feesJs.includes('openPaymentProofPreviewModal'));
  assert.ok(modalsHtml.includes('id="book-checkout-proof-file"'));
  assert.ok(bookJs.includes('handleBookCheckoutProofChange'));
  assert.ok(bookJs.includes('paymentProofUrl'));
  assert.ok(codeGs.includes('resolveStoredPaymentProofUrl_'));
  assert.ok(codeGs.includes("'PaymentProofUrl'"));
});

test('Add #5: Exam Pass/Fail Qualification benchmark evaluation across Speed, Stenography, and CBT', () => {
  // SSC Grade D (80 WPM, max 10% error) -> pass and fail cases
  const gradeDPass = evaluateExamQualification({
    examName: 'SSC Stenographer Grade D (80 WPM)',
    examCategory: 'audio',
    status: 'PASSED',
    netWpm: 84,
    errorPct: 4.5,
  });
  assert.equal(gradeDPass.qualified, true);
  assert.equal(gradeDPass.label, 'Qualified');

  const gradeDFailSpeed = evaluateExamQualification({
    examName: 'SSC Stenographer Grade D (80 WPM)',
    examCategory: 'audio',
    status: 'PASSED',
    netWpm: 72,
    errorPct: 3.0,
  });
  assert.equal(gradeDFailSpeed.qualified, false);
  assert.equal(gradeDFailSpeed.label, 'Needs Practice');
  assert.ok(gradeDFailSpeed.detailText.includes('72 WPM'));

  // Hindi Typing (30 WPM standard)
  const hindiBench = inferSpeedAndErrorBenchmark({ examName: 'Hindi Typing KrutiDev Test' });
  assert.equal(hindiBench.minWpm, 30);

  // English Typing (35 WPM standard)
  const typingFailError = evaluateExamQualification({
    examName: 'Daily English Typing Passage',
    examCategory: 'typing',
    status: 'FAILED',
    netWpm: 42,
    errorPct: 7.4,
  });
  assert.equal(typingFailError.qualified, false);
  assert.equal(typingFailError.requiredMinWpm, 35);

  // CBT Mock Exam (>= 40% cutoff default)
  const cbtPass = evaluateExamQualification({
    examName: 'SSC GK CBT Mock',
    isCbt: true,
    marksObtained: 68,
    totalMarks: 100,
    status: 'PASSED',
  });
  assert.equal(cbtPass.qualified, true);
  assert.ok(cbtPass.detailText.includes('68.0%'));

  const evalJs = read('src/features/typingAndEvaluation.js');
  const cbtJs = read('src/features/cbtArena.js');
  assert.ok(evalJs.includes('evaluateExamQualification'));
  assert.ok(evalJs.includes('rp-qual-banner'));
  assert.ok(cbtJs.includes('evaluateExamQualification'));
});

test('Simplify #1, #2 & #3: Decluttered auth grid, Revision & Planner grouped hub, and unified Admin Banner bar', () => {
  const authHtml = read('src/templates/views/auth.html');
  const shellHtml = read('src/templates/shell.html');
  const plannerHtml = read('src/templates/views/planner-goals.html');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const authJs = read('src/features/authAndNavigation.js');
  const adminHtml = read('src/templates/views/admin.html');
  const adminJs = read('src/features/adminPanel.js');

  // Simplify #1
  assert.equal((authHtml.match(/class="rp-auth-highlight-card"/g) || []).length, 6);
  assert.ok(!authHtml.includes('rp-showcase-tracks-source'));

  // Simplify #2
  assert.ok(shellHtml.includes('data-tab-group="weak-vault,cbt-revision,planner-goals"'));
  assert.ok(shellHtml.includes('<span>Revision &amp; Planner</span>'));
  assert.ok(!shellHtml.includes('Revision Vault'));
  assert.ok(plannerHtml.includes('class="rp-rev-hub-bar"'));
  assert.ok(dashJs.includes('class="rp-rev-hub-bar"'));
  assert.ok(authJs.includes("getAttribute('data-tab-group')"));

  // Simplify #3
  const adminBannerSlice = adminHtml.slice(
    adminHtml.indexOf('id="admin-sub-banner"'),
    adminHtml.indexOf('id="admin-banner-top-card"'),
  );
  assert.ok(adminBannerSlice.includes('class="rp-banner-segmented-bar"'));
  assert.ok(!adminBannerSlice.includes('admin-banner-empty-selection-prompt'));
  assert.ok(!adminBannerSlice.includes('resetBannerPromoCardSelection'));
  assert.ok(adminJs.includes("cardBtn.classList.toggle('is-active', isSelected)"));
});
