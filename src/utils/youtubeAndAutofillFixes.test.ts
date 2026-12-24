import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildYouTubeEmbedUrl,
  buildYouTubeLoadVideoPayload,
  isSearchInputAutofillTarget,
  isTrustedYouTubeOrigin,
  isYouTubeStateSettling,
  normalizeYouTubePlaybackRate,
  sanitizeYouTubeVideoId,
  shouldApplyYouTubePlaybackRate,
  shouldIgnoreStaleYouTubeEvent,
} from './youtubePlayback.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

test('YouTube helpers: embed URL builder, loadVideoById payload, origin check & rate normalization', () => {
  assert.equal(sanitizeYouTubeVideoId('dQw4w9WgXcQ?t=10'), 'dQw4w9WgXcQt10');
  assert.equal(isTrustedYouTubeOrigin('https://www.youtube-nocookie.com'), true);
  assert.equal(isTrustedYouTubeOrigin('https://www.youtube.com'), true);
  assert.equal(isTrustedYouTubeOrigin('https://evil-youtube.com'), false);
  assert.equal(isTrustedYouTubeOrigin('not-a-url'), false);

  const url = buildYouTubeEmbedUrl('abc_123-XYZ', {
    autoplay: true,
    vq: 'tiny',
    startSec: 15,
    endSec: 90,
    origin: 'https://example.com',
  });
  assert.ok(url.startsWith('https://www.youtube-nocookie.com/embed/abc_123-XYZ?'));
  assert.ok(url.includes('autoplay=1'));
  assert.ok(url.includes('enablejsapi=1'));
  assert.ok(url.includes('start=15'));
  assert.ok(url.includes('end=90'));
  assert.ok(url.includes('origin=https%3A%2F%2Fexample.com'));

  // Track 2 without endSec must omit endSeconds so it never inherits Track 1's end cut
  const p2 = buildYouTubeLoadVideoPayload('trackTwoId11', { startSec: 0, endSec: null });
  assert.deepEqual(p2, { videoId: 'trackTwoId11', startSeconds: 0, suggestedQuality: 'tiny' });
  assert.equal('endSeconds' in p2!, false);

  const pClip = buildYouTubeLoadVideoPayload('trackClipId1', { startSec: 10, endSec: 60 });
  assert.deepEqual(pClip, { videoId: 'trackClipId1', startSeconds: 10, endSeconds: 60, suggestedQuality: 'tiny' });

  // Invalid end <= start must omit endSeconds
  const pBad = buildYouTubeLoadVideoPayload('trackClipId2', { startSec: 50, endSec: 20 });
  assert.equal('endSeconds' in pBad!, false);

  assert.equal(normalizeYouTubePlaybackRate(0.1), 0.25);
  assert.equal(normalizeYouTubePlaybackRate(3.5), 2);
  assert.equal(normalizeYouTubePlaybackRate(1.25), 1.25);
  assert.equal(normalizeYouTubePlaybackRate(NaN), 1);

  assert.equal(shouldApplyYouTubePlaybackRate(1.25, 1.25, false), false);
  assert.equal(shouldApplyYouTubePlaybackRate(1.25, 1.254, false), false);
  assert.equal(shouldApplyYouTubePlaybackRate(1.25, 1.5, false), true);
  assert.equal(shouldApplyYouTubePlaybackRate(1.25, 1.25, true), true);
  assert.equal(shouldApplyYouTubePlaybackRate(null, 1, false), true);

  assert.equal(isYouTubeStateSettling(-1), true);
  assert.equal(isYouTubeStateSettling(3), true);
  assert.equal(isYouTubeStateSettling(5), true);
  assert.equal(isYouTubeStateSettling(1), false);
  assert.equal(isYouTubeStateSettling(2), false);
});

test('YouTube multi-track guard drops stale Track 1 events right after switching to Track 2', () => {
  const t0 = 100000;
  // Mismatched video_id from Track 1 must always be dropped
  assert.equal(shouldIgnoreStaleYouTubeEvent({
    expectedVideoId: 'track2Video',
    eventVideoId: 'track1Video',
    lastSwitchAtMs: t0,
    nowMs: t0 + 5000,
    playerState: 0,
    currentTime: 180,
    wantsPlaying: true,
  }), true);

  // Ended (0) right after switch (< 1800ms) must be dropped
  assert.equal(shouldIgnoreStaleYouTubeEvent({
    expectedVideoId: 'track2Video',
    eventVideoId: 'track2Video',
    lastSwitchAtMs: t0,
    nowMs: t0 + 600,
    playerState: 0,
    currentTime: 120,
    wantsPlaying: true,
  }), true);

  // Ended (0) at < 1.5s within 4s of switch must be dropped
  assert.equal(shouldIgnoreStaleYouTubeEvent({
    expectedVideoId: 'track2Video',
    eventVideoId: 'track2Video',
    lastSwitchAtMs: t0,
    nowMs: t0 + 2500,
    playerState: 0,
    currentTime: 0.4,
    wantsPlaying: true,
  }), true);

  // Paused (2) within 1s of switch while autoplay requested must be dropped
  assert.equal(shouldIgnoreStaleYouTubeEvent({
    expectedVideoId: 'track2Video',
    eventVideoId: 'track2Video',
    lastSwitchAtMs: t0,
    nowMs: t0 + 300,
    playerState: 2,
    wantsPlaying: true,
  }), true);

  // Legitimate Track 2 end after playing must NOT be ignored
  assert.equal(shouldIgnoreStaleYouTubeEvent({
    expectedVideoId: 'track2Video',
    eventVideoId: 'track2Video',
    lastSwitchAtMs: t0,
    nowMs: t0 + 60000,
    playerState: 0,
    currentTime: 58,
    wantsPlaying: true,
  }), false);
});

test('mediaAndDictation.js reuses unlocked YouTube iframe, isolates player commands, and supports multi-track Universal Audio', () => {
  const mediaJs = fs.readFileSync(path.join(ROOT, 'src/features/mediaAndDictation.js'), 'utf8');
  assert.ok(!mediaJs.includes('mount.appendChild(prewarmedYt)'), 'must never move prewarmed iframe via appendChild');
  assert.ok(mediaJs.includes("sendYouTubeAudioCommand('loadVideoById', [loadPayload], ytIframeSw)"));
  assert.ok(mediaJs.includes('evt.source !== hiddenYt.contentWindow'), 'universal YT listener must check evt.source');
  assert.ok(mediaJs.includes('window.switchUniversalAudioTrack = function('), 'universal audio player must support multi-track queues');
  assert.ok(!mediaJs.includes("postMessage(JSON.stringify({ event: 'listening' })"), 'all YT listening handshakes must include id & channel');
});

test('All template search inputs and non-login password inputs are shielded from browser email/mobile autofill', () => {
  assert.equal(isSearchInputAutofillTarget({ id: 'admin-search-users', type: 'text' }), true);
  assert.equal(isSearchInputAutofillTarget({ type: 'search' }), true);
  assert.equal(isSearchInputAutofillTarget({ id: 'login-email', type: 'email' }), false);
  assert.equal(isSearchInputAutofillTarget({ id: 'login-password', type: 'password' }), false);

  const dirs = ['src/templates/views', 'src/templates/modals', 'src/templates'];
  const seen = new Set<string>();
  const violations: string[] = [];

  for (const relDir of dirs) {
    const absDir = path.join(ROOT, relDir);
    for (const file of fs.readdirSync(absDir)) {
      if (!file.endsWith('.html')) continue;
      const fullPath = path.join(absDir, file);
      if (seen.has(fullPath)) continue;
      seen.add(fullPath);
      const html = fs.readFileSync(fullPath, 'utf8');
      const tags = html.match(/<input\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) || [];
      for (const tag of tags) {
        const id = (tag.match(/\bid="([^"]+)"/i) || [])[1] || '';
        const type = ((tag.match(/\btype="([^"]+)"/i) || [])[1] || 'text').toLowerCase();
        const placeholder = (tag.match(/\bplaceholder="([^"]+)"/i) || [])[1] || '';
        const name = (tag.match(/\bname="([^"]+)"/i) || [])[1] || '';
        if (type === 'password') {
          const isLoginField = /^(login|signup)-/i.test(id);
          if (!isLoginField && !/\bautocomplete=/i.test(tag)) {
            violations.push(`${relDir}/${file}: password input #${id} missing autocomplete`);
          }
          continue;
        }
        if (isSearchInputAutofillTarget({ id, name, type, placeholder })) {
          if (!/\bautocomplete="off"/i.test(tag)) {
            violations.push(`${relDir}/${file}: search input #${id || placeholder} missing autocomplete="off"`);
          }
        }
      }
    }
  }

  assert.deepEqual(violations, []);
});

test('Template search inputs keep valid event handlers, redundant Admin shortcut buttons & dead stubs are removed, and main.ts uses one unified MutationObserver', () => {
  const dirs = ['src/templates/views', 'src/templates/modals', 'src/templates'];
  const seen = new Set<string>();
  const brokenHandlers: string[] = [];

  for (const relDir of dirs) {
    const absDir = path.join(ROOT, relDir);
    for (const file of fs.readdirSync(absDir)) {
      if (!file.endsWith('.html')) continue;
      const fullPath = path.join(absDir, file);
      if (seen.has(fullPath)) continue;
      seen.add(fullPath);
      const html = fs.readFileSync(fullPath, 'utf8');
      const lines = html.split('\n');
      lines.forEach((line, idx) => {
        if (/\(\)\s*=\s*autocomplete=/.test(line) || /(?:oninput|onchange|onclick|onfocus)="[^"]*(?:data-lpignore|autocorrect=|name="rp_q_)/.test(line)) {
          brokenHandlers.push(`${relDir}/${file}:${idx + 1}`);
        }
      });
    }
  }
  assert.deepEqual(brokenHandlers, []);

  const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
  assert.ok(!adminHtml.includes('openAdminBatchDiscussionBoard()'), 'redundant Batch Discussion button should be removed from Users tab');
  assert.ok(!adminHtml.includes('Daily &amp; Weekly Report Schedules'), 'redundant Scheduled Alerts button should be removed from Validity card');

  const commJs = fs.readFileSync(path.join(ROOT, 'src/features/communityAndAnalytics.js'), 'utf8');
  assert.ok(!commJs.includes('window.enhanceAdminUsersTableWithDeviceLocks'), 'dead device-lock no-op stub should be removed');

  const regHooks = fs.readFileSync(path.join(ROOT, 'src/features/registerHooks.js'), 'utf8');
  assert.ok(!regHooks.includes('enhanceAdminUsersTableWithDeviceLocks'), 'dead device-lock call should be removed');

  const mainTs = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  const subtreeObserverCount = (mainTs.match(/\{\s*childList:\s*true,\s*subtree:\s*true\s*\}/g) || []).length;
  assert.equal(subtreeObserverCount, 1, 'src/main.ts must consolidate scroll reveal and date/autofill sync into a single subtree MutationObserver');

  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('youtube-nocookie.com'), 'index.html should include dns-prefetch for youtube-nocookie.com');
});

