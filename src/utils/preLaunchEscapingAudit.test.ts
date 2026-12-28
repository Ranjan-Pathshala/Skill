import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { escapeJsSingleQuoteArg } from './htmlSafe.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRel(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('escapeJsSingleQuoteArg neutralizes single quotes, double quotes, backslashes, newlines, and tags', () => {
  const nasty = `O'Brien "Pro" \\ Batch\n<script>alert(1)</script>`;
  const encoded = escapeJsSingleQuoteArg(nasty);
  assert.ok(!encoded.includes('"'), 'double quotes must be HTML-entity escaped for double-quoted attributes');
  assert.ok(!encoded.includes("'"), 'raw single quotes must not appear unescaped');
  assert.ok(!encoded.includes('<') && !encoded.includes('>'), 'angle brackets must be escaped');
  assert.ok(!encoded.includes('\n'), 'raw newlines must be escaped');
  assert.ok(encoded.includes('\\\\'), 'backslashes must be doubled');
  assert.ok(encoded.includes("\\&#39;"), 'single quotes must be JS-escaped then HTML-escaped');
});

test('inline onclick handlers avoid reversed escapeHtml(...).replace single-quote bugs', () => {
  const files = [
    'src/features/adminPanel.js',
    'src/features/cbtArena.js',
    'src/features/typingAndEvaluation.js',
    'src/features/videoAndTutor.js',
    'src/features/mediaAndDictation.js',
    'src/features/communityAndAnalytics.js',
    'src/features/feesAndBilling.js',
  ];
  const badRe = /escapeHtml\([^()]*\)\.replace\(\s*\/'\/g|escapeHtml\([a-zA-Z_.]+\([^()]*\)\)\.replace\(\s*\/'\/g/;
  for (const rel of files) {
    const src = readRel(rel);
    assert.ok(!badRe.test(src), `Found reversed escapeHtml(...).replace(/'/g...) in ${rel}`);
  }
});

test('batch focus and enroll inline onclick handlers use escapeJsSingleQuoteArg', () => {
  const adminSrc = readRel('src/features/adminPanel.js');
  assert.ok(adminSrc.includes("s.value='${escapeJsSingleQuoteArg(bName)}'"));

  const cbtSrc = readRel('src/features/cbtArena.js');
  assert.ok(cbtSrc.includes("openEnrollForBatch('${escapeJsSingleQuoteArg(cbtPerms.targetBatch || '')}'"));

  const typingSrc = readRel('src/features/typingAndEvaluation.js');
  assert.ok(typingSrc.includes("openEnrollForBatch('${escapeJsSingleQuoteArg(perms.targetBatch || '')}'"));
  assert.ok(typingSrc.includes('const argName = escapeJsSingleQuoteArg(p.displayName);'));
  assert.ok(typingSrc.includes('const argMed = escapeJsSingleQuoteArg(p.medium);'));

  const videoSrc = readRel('src/features/videoAndTutor.js');
  assert.ok(videoSrc.includes("openEnrollForBatch('${escapeJsSingleQuoteArg(perms.targetBatch || '')}'"));
});
