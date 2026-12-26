import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractExpectedRangeChunkBytes,
  isCompleteUpstreamPayload,
  sliceUnexpected200RangeResponse,
} from './mediaProxy.ts';

const readSrc = (relPath: string) => fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

test('isCompleteUpstreamPayload detects truncated uncompressed transfers vs complete or compressed payloads', () => {
  assert.equal(isCompleteUpstreamPayload(0, 1024, null), false);
  assert.equal(isCompleteUpstreamPayload(512, 1024, null), false);
  assert.equal(isCompleteUpstreamPayload(512, 1024, 'identity'), false);
  assert.equal(isCompleteUpstreamPayload(1024, 1024, null), true);
  assert.equal(isCompleteUpstreamPayload(2048, 1024, null), true);
  // Gzip/br/deflate decoded bytes legitimately exceed or differ from compressed Content-Length
  assert.equal(isCompleteUpstreamPayload(512, 1024, 'gzip'), true);
  assert.equal(isCompleteUpstreamPayload(512, 1024, 'br'), true);
  // Unknown Content-Length (0) relies on positive bytes received
  assert.equal(isCompleteUpstreamPayload(128, 0, null), true);
});

test('extractExpectedRangeChunkBytes reads Content-Range span or Content-Length fallback', () => {
  assert.equal(extractExpectedRangeChunkBytes('bytes 0-65535/400000000', 65536), 65536);
  assert.equal(extractExpectedRangeChunkBytes('bytes 100-199/*', 50), 100);
  assert.equal(extractExpectedRangeChunkBytes('', 1048576), 1048576);
});

test('sliceUnexpected200RangeResponse never feeds offset-0 bytes into a non-zero offset when truncated', () => {
  const full = new Uint8Array([10, 11, 12, 13, 14, 15, 16, 17]);
  const okSlice = sliceUnexpected200RangeResponse(full, 2, 5);
  assert.equal(okSlice.ok, true);
  assert.deepEqual(Array.from(okSlice.chunk || []), [12, 13, 14, 15]);

  const truncated = new Uint8Array([10, 11, 12]);
  const badSlice = sliceUnexpected200RangeResponse(truncated, 4, 7);
  assert.equal(badSlice.ok, false);
  assert.equal(badSlice.reason, 'truncated_200');
});

test('server.ts validates complete payloads and attaches inactivity stall timers across cache & watermark paths', () => {
  const serverSrc = readSrc('server.ts');
  assert.match(serverSrc, /extractExpectedRangeChunkBytes\s*,\s*isCompleteUpstreamPayload/);
  assert.match(serverSrc, /reason:\s*['"]truncated_range['"]/);
  assert.match(serverSrc, /const isTeeComplete\s*=\s*isCompleteUpstreamPayload\(writtenBytes,\s*parsedLen,\s*upstreamContentEncoding\)/);
  assert.match(serverSrc, /armTeeStallTimer/);
  assert.match(serverSrc, /armBgStallTimer/);
  assert.match(serverSrc, /armWarmStallTimer/);
  assert.doesNotMatch(serverSrc, /\/api\/watermark-pdf/);
});

test('mediaAndDictation.js prevents 200-OK range OOM, handles prep 202 polling, and recovers cleanly on page failure', () => {
  const mediaSrc = readSrc('src/features/mediaAndDictation.js');
  assert.match(mediaSrc, /sliceUnexpected200RangeResponse/);
  assert.match(mediaSrc, /MAX_UNRANGED_READ_BYTES/);
  assert.match(mediaSrc, /prepResp\.status === 202/);
  assert.match(mediaSrc, /this\.abort\(\);\s*\n\s*if \(cb\)/);
  assert.doesNotMatch(mediaSrc, /this\.onDataProgressiveDone\(\)/);
  assert.match(mediaSrc, /Retry Page/);
});

test('CBT sectional crash recovery saves and restores sectionTimers, activeSectionName, submittedSections, and questionStatus', () => {
  const commSrc = readSrc('src/features/communityAndAnalytics.js');
  const cbtSrc = readSrc('src/features/cbtArena.js');
  assert.match(commSrc, /sectionTimers:\s*cbtSt\.sectionTimers/);
  assert.match(commSrc, /submittedSections:\s*Array\.isArray\(cbtSt\.submittedSections\)/);
  assert.match(commSrc, /applyCbtCrashRecoveryDraft\(draft\.answers \|\| \{\},\s*draft\.currentIdx,\s*draft\.timeLeftSec,\s*draft\)/);
  assert.match(cbtSrc, /window\.applyCbtCrashRecoveryDraft\s*=\s*function\s*\(savedResponses,\s*savedIdx,\s*savedTimeSec\s*=\s*0,\s*extraDraftMeta\s*=\s*null\)/);
  assert.match(cbtSrc, /cbtSectionTimersMap\[secKey\]\s*=\s*Math\.min/);
  assert.match(cbtSrc, /if \(!_cbtSubmittedCompleted\)/);
});
