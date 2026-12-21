import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Pass 1: formula sanitization neutralizes leading control characters before formula triggers', () => {
  const gs = read('backend/Code.gs');
  assert.ok(
    gs.includes("var formulaProbe = trimmed.replace(/^[\\s\\x00-\\x1F\\x7F]+/, '');"),
    'sanitizeInput must strip leading whitespace/control characters when probing for formula prefixes'
  );
  assert.ok(
    gs.includes("var trimmedCheck = cleaned.replace(/^[\\s\\x00-\\x1F\\x7F]+/, '');"),
    'defaultDash must strip leading whitespace/control characters when probing for formula prefixes'
  );
});

test('Pass 1: handleSaveTestHistory binds non-admin userId to verified session user', () => {
  const gs = read('backend/Code.gs');
  const start = gs.indexOf('var verifiedSaveUid =');
  assert.ok(start > -1, 'handleSaveTestHistory must read payload._verifiedUserId');
  const block = gs.slice(start, start + 350);
  assert.ok(block.includes("verifiedSaveRole !== 'admin' && verifiedSaveRole !== 'superadmin'"));
  assert.ok(block.includes('payload.userId = verifiedSaveUid;'));
});

test('Pass 1: dynamic innerHTML sites escape batch, duplicate message, and status labels', () => {
  const adminJs = read('src/features/adminPanel.js');
  assert.ok(
    adminJs.includes('Main Announcement Feed (${window.escapeHtml(activeBatch)})'),
    'Batch Monitor composer title must escape activeBatch'
  );
  assert.ok(
    adminJs.includes('No students assigned to "${window.escapeHtml(activeBatch)}" yet.'),
    'Batch Monitor empty table state must escape activeBatch'
  );
  const commJs = read('src/features/communityAndAnalytics.js');
  assert.ok(
    commJs.includes('window.escapeHtml ? window.escapeHtml(dupMsg) : dupMsg'),
    'Duplicate word status box must escape dupMsg'
  );
  const typingJs = read('src/features/typingAndEvaluation.js');
  assert.ok(
    typingJs.includes('window.escapeHtml ? window.escapeHtml(statusText) : statusText'),
    'Typing status indicator must escape statusText'
  );
});

test('Pass 2: redundant Add First Branch button removed and duplicate Telegram warning checks links too', () => {
  const adminJs = read('src/features/adminPanel.js');
  assert.ok(!adminJs.includes("'Add First Branch'"), 'Redundant Add First Branch CTA must be removed');

  const commJs = read('src/features/communityAndAnalytics.js');
  assert.ok(
    commJs.includes("const normLink = (v) => String(v || '').trim().toLowerCase()"),
    'checkAdminBatchTelegramDupWarning must compare normalized channel links'
  );
  assert.ok(commJs.includes('dupId || dupLink'), 'Warning must show on duplicate ID or duplicate link');

  const adminHtml = read('src/templates/views/admin.html');
  assert.ok(
    adminHtml.includes('id="suite-telegram-batch-link" class="form-control" style="font-size: 11.5px;" placeholder="🔗 Batch Channel Link (https://t.me/...)" oninput="checkAdminBatchTelegramDupWarning(this)"'),
    'Batch channel link input must trigger duplicate warning check'
  );
});

test('Pass 4: async notification queue is actively wired for non-OTP emails with sync fallback', () => {
  const gs = read('backend/Code.gs');
  const callers = gs.match(/enqueueAsyncQueueJob_\('email'/g) || [];
  assert.ok(callers.length >= 5, 'Expected at least 5 non-OTP email callers using enqueueAsyncQueueJob_');

  const revIdx = gs.indexOf('function handleReviewShorthandPad(payload)');
  const revBlock = gs.slice(revIdx, revIdx + 6200);
  assert.ok(revBlock.includes("enqueueAsyncQueueJob_('email'"), 'handleReviewShorthandPad must enqueue student review email');
  assert.ok(revBlock.includes('studentEmailQueued'), 'handleReviewShorthandPad must report studentEmailQueued');
  assert.ok(revBlock.includes('sendPortalEmailNotification('), 'handleReviewShorthandPad must retain sync fallback');
});

test('Anti-freeze: header/footer banners avoid reflow storms, PDF generation yields, and public stats use chunked caching', () => {
  const commJs = read('src/features/communityAndAnalytics.js');
  assert.ok(commJs.includes('NON_MODAL_CHROME_IDS'), 'MutationObserver must skip header/footer/banner chrome');
  assert.ok(commJs.includes('container.dataset.rpLastSig = nextSig'), 'Community invite banner must memoize HTML');
  assert.ok(commJs.includes('skip scanning the full user directory'), 'Footer stats must fast-path authoritative counts');

  const apiJs = read('src/features/apiAndCore.js');
  assert.ok(apiJs.includes('getEvaluationRules: true'), 'getEvaluationRules must load silently without blocking loader');
  assert.ok(apiJs.includes('getHelpContacts: true'), 'getHelpContacts must load silently without blocking loader');

  const typingJs = read('src/features/typingAndEvaluation.js');
  assert.ok(typingJs.includes('if (p > 0 && p % 4 === 0)'), 'PDF generation loop must yield periodically');

  const gs = read('backend/Code.gs');
  assert.ok(gs.includes('cachePutChunked(pubCache, pubCacheKey, serializedPub, 180)'), 'handleGetPublicStats must chunk-cache for 180s');
  assert.ok(gs.includes("cacheRemoveChunked(cache, 'RP_PUBLIC_STATS_V1_' + ssTag)"), 'invalidateSheetCache must remove chunked public stats');
  assert.ok(gs.includes("cacheGetChunked(dashCache, 'RP_PUBLIC_STATS_V1_' + ssTagDash)"), 'Dashboard cache reader must read chunked public stats');
});
