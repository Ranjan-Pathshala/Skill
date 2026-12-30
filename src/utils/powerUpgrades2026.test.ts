import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RP_STORAGE_KEYS,
  readStorageJson,
  writeStorageJson,
  clearEphemeralRegistryKeys,
  type StorageLike,
} from '../core/storageRegistry.ts';
import {
  createDiagnosticEntry,
  recordDiagnosticError,
  getDiagnosticErrors,
  clearDiagnosticErrors,
} from '../core/errorDiagnostics.ts';
import { ManagedTimerRegistry } from '../core/timerRegistry.ts';
import { computeNextFocusTrapIndex } from '../core/modalFocusTrap.ts';
import { safeHtml, rawHtml } from './safeHtml.ts';
import {
  COMMAND_PALETTE_ITEMS,
  SHORTCUT_REFERENCE_ITEMS,
  filterCommandPaletteItems,
  analyzePortalDataHealth,
  computeAdaptivePracticeSuggestion,
  buildWeakVaultWarmupDrill,
  buildBatchProgressDigestText,
  buildCsvDiffPreview,
  scoreWeakDrillTyping,
  extractCsvEmails,
} from './commandPaletteAndHealth.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('storageRegistry handles safe JSON round-trip, corrupt fallback, and ephemeral cleanup', () => {
  const store = createMemoryStorage();
  assert.equal(writeStorageJson(RP_STORAGE_KEYS.HIGH_CONTRAST, true, store), true);
  assert.equal(readStorageJson(RP_STORAGE_KEYS.HIGH_CONTRAST, false, store), true);
  assert.equal(writeStorageJson(RP_STORAGE_KEYS.FOCUS_MODE, true, store), true);
  assert.equal(readStorageJson(RP_STORAGE_KEYS.FOCUS_MODE, false, store), true);

  store.setItem(RP_STORAGE_KEYS.FOOTER_STATS_CACHE, '{broken');
  assert.deepEqual(readStorageJson(RP_STORAGE_KEYS.FOOTER_STATS_CACHE, { ok: false }, store), { ok: false });

  store.setItem(RP_STORAGE_KEYS.ERROR_DIAGNOSTICS_LOG, '[]');
  const cleared = clearEphemeralRegistryKeys(store);
  assert.equal(cleared, 2);
  assert.equal(store.getItem(RP_STORAGE_KEYS.ERROR_DIAGNOSTICS_LOG), null);
  assert.equal(store.getItem(RP_STORAGE_KEYS.HIGH_CONTRAST), 'true');
});

test('errorDiagnostics scrubs PII and caps ring buffer at 50 entries', () => {
  const store = createMemoryStorage();
  const scrubbed = createDiagnosticEntry('auth', 'Failed for user@example.com phone 9876543210 token=abc123', 'error', 1000);
  assert.ok(!scrubbed.message.includes('user@example.com'));
  assert.ok(!scrubbed.message.includes('9876543210'));
  assert.ok(!scrubbed.message.includes('abc123'));

  for (let i = 0; i < 60; i++) {
    recordDiagnosticError('test', `Error #${i}`, 'warn', store);
  }
  const all = getDiagnosticErrors(store);
  assert.equal(all.length, 50);
  assert.equal(all[0].message, 'Error #59');
  clearDiagnosticErrors(store);
  assert.equal(getDiagnosticErrors(store).length, 0);
});

test('safeHtml auto-escapes untrusted values while preserving rawHtml fragments', () => {
  const xss = '<script>alert("x")</script>';
  const out = safeHtml`<div title="${xss}">${rawHtml('<b>Trusted</b>')} ${xss}</div>`;
  assert.ok(out.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'));
  assert.ok(out.includes('<b>Trusted</b>'));
  assert.ok(!out.includes('<script>'));
});

test('command palette filters student/admin items properly and prioritizes prefix matches', () => {
  const studentOnly = filterCommandPaletteItems(COMMAND_PALETTE_ITEMS, 'admin', false);
  assert.equal(studentOnly.some((x) => x.adminOnly), false);

  const feesMatches = filterCommandPaletteItems(COMMAND_PALETTE_ITEMS, 'fees', true);
  assert.ok(feesMatches.length > 0);
  assert.equal(feesMatches[0].target, 'fees');

  const focusMatches = filterCommandPaletteItems(COMMAND_PALETTE_ITEMS, 'focus', false);
  assert.equal(focusMatches[0].target, 'toggle-focus-mode');

  const themeMatches = filterCommandPaletteItems(COMMAND_PALETTE_ITEMS, 'dark', false);
  assert.equal(themeMatches[0].target, 'toggle-theme');
  assert.ok(SHORTCUT_REFERENCE_ITEMS.length >= 6);
});

test('analyzePortalDataHealth flags duplicates and missing media with actionable details', () => {
  const report = analyzePortalDataHealth(
    {
      users: [
        { email: 'a@example.com' },
        { email: 'A@EXAMPLE.COM' },
        { email: 'b@example.com' },
      ],
      materials: [
        { id: 'm1', type: 'audio', title: 'Good', audioUrl: 'https://example.com/1.mp3' },
        { id: 'm2', type: 'pdf', title: 'Broken Notes' },
        { id: 'm3', type: 'typing', title: 'Text only OK' },
      ],
    },
    {}
  );
  assert.equal(report.duplicateEmails, 1);
  assert.equal(report.missingMediaCount, 1);
  assert.equal(report.status, 'attention');
  assert.deepEqual(report.duplicateEmailDetails, [{ email: 'a@example.com', count: 2 }]);
  assert.deepEqual(report.missingMediaDetails, [{ id: 'm2', title: 'Broken Notes', type: 'pdf' }]);
});

test('computeAdaptivePracticeSuggestion tailors guidance to learner history and weak vault', () => {
  assert.equal(computeAdaptivePracticeSuggestion([], []).targetTab, 'learningtyping');
  assert.equal(computeAdaptivePracticeSuggestion([{ accuracy: 95, wpm: 40 }], new Array(12).fill('w')).targetTab, 'words');
  assert.equal(computeAdaptivePracticeSuggestion([{ accuracy: 86, wpm: 30 }], []).targetTab, 'typingtest');
  assert.equal(computeAdaptivePracticeSuggestion([{ accuracy: 96, wpm: 42 }], []).targetTab, 'livetests');
});

test('timerRegistry pauses intervals when hidden and disposes cleanly', () => {
  let seq = 1;
  const active = new Map<number, () => void>();
  let hidden = false;
  const reg = new ManagedTimerRegistry({
    setIntervalFn: (fn) => {
      const id = seq++;
      active.set(id, fn);
      return id as unknown as ReturnType<typeof setInterval>;
    },
    clearIntervalFn: (id) => {
      active.delete(id as unknown as number);
    },
    isHiddenFn: () => hidden,
  });

  reg.register('poll', () => {}, 5000, true);
  reg.register('keep', () => {}, 1000, false);
  assert.equal(reg.getActiveCount(), 2);

  hidden = true;
  reg.syncVisibility(true);
  assert.equal(reg.getActiveCount(), 1);

  hidden = false;
  reg.syncVisibility(false);
  assert.equal(reg.getActiveCount(), 2);

  assert.equal(reg.clearAll(), 2);
  assert.equal(reg.getActiveCount(), 0);
});

test('modalFocusTrap wraps Tab and Shift+Tab across boundaries', () => {
  assert.equal(computeNextFocusTrapIndex(2, 3, false), 0);
  assert.equal(computeNextFocusTrapIndex(0, 3, true), 2);
  assert.equal(computeNextFocusTrapIndex(1, 3, false), 2);
  assert.equal(computeNextFocusTrapIndex(1, 3, true), 0);
  assert.equal(computeNextFocusTrapIndex(0, 0, false), -1);
});

test('weak drill generator, batch digest formatter, and CSV diff preview work accurately', () => {
  const drill = buildWeakVaultWarmupDrill(['parliament', { word: 'Parliament' }, { text: 'committee' }, '  '], 10);
  assert.deepEqual(drill.words, ['parliament', 'committee']);
  assert.equal(drill.passage, 'parliament parliament  committee committee');
  assert.ok(drill.estimatedMinutes >= 2);

  const emptyDrill = buildWeakVaultWarmupDrill([], 10);
  assert.equal(emptyDrill.words.length, 0);
  assert.equal(emptyDrill.estimatedMinutes, 0);

  const digest = buildBatchProgressDigestText({
    batchName: 'SSC Morning',
    totalStudents: 48,
    avgWpm: 39.4,
    avgAccuracy: 94.26,
    duplicateEmails: 1,
    missingMediaCount: 2,
    loggedErrors: 0,
  });
  assert.ok(digest.includes('RP Skill Online Academy'));
  assert.ok(digest.includes('SSC Morning'));
  assert.ok(digest.includes('39 WPM'));
  assert.ok(digest.includes('94.3%'));

  const diff = buildCsvDiffPreview(['old@example.com'], ['OLD@example.com', 'new@example.com', 'new@example.com', 'bad-email']);
  assert.deepEqual(diff.added, ['new@example.com']);
  assert.deepEqual(diff.duplicates, ['old@example.com', 'new@example.com']);
  assert.deepEqual(diff.invalid, ['bad-email']);
});

test('scoreWeakDrillTyping computes live WPM, accuracy, progress, and completion cleanly', () => {
  const idle = scoreWeakDrillTyping('parliament committee', '', 0);
  assert.equal(idle.wpm, 0);
  assert.equal(idle.accuracy, 100);
  assert.equal(idle.progressPct, 0);
  assert.equal(idle.completed, false);

  const mid = scoreWeakDrillTyping('parliament committee', 'parliament', 6);
  assert.equal(mid.accuracy, 100);
  assert.equal(mid.progressPct, 50);
  assert.equal(mid.wpm, 20);
  assert.equal(mid.completed, false);

  const typo = scoreWeakDrillTyping('abcde', 'abXde', 6);
  assert.equal(typo.accuracy, 80);
  assert.equal(typo.progressPct, 100);
  assert.equal(typo.completed, true);
});

test('extractCsvEmails skips header rows, extracts email columns, and keeps malformed rows for diff preview', () => {
  const csv = [
    'Name,Email,Batch',
    '"Asha","asha@example.com","Morning"',
    'Ravi; ravi@example.com; Evening',
    'not-an-email',
    '',
  ].join('\n');
  const extracted = extractCsvEmails(csv);
  assert.deepEqual(extracted, ['asha@example.com', 'ravi@example.com', 'not-an-email']);
  const diff = buildCsvDiffPreview(['asha@example.com'], extracted);
  assert.deepEqual(diff.added, ['ravi@example.com']);
  assert.deepEqual(diff.duplicates, ['asha@example.com']);
  assert.deepEqual(diff.invalid, ['not-an-email']);
});
