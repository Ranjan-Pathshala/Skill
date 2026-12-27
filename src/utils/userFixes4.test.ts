import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import { classifyDailyReportCategory } from './dailyReportClassifier.ts';
import { computeTopWatermarkPlacement, normalizePdfRotation, sanitizeWatermarkAscii } from './pdfWatermark.ts';

test('Daily Report classifier: Typing Test with Steno typing rule classifies as typing (not audio)', () => {
  // Explicit typing metadata with "Steno" in rule display name
  assert.equal(
    classifyDailyReportCategory({
      ExamName: 'Passage 14 - Court Matter',
      ExamCategory: 'typing',
      ExamRule: 'SSC Steno Typing 35 WPM',
      ExamRuleKey: 'typingtest_ssc_steno_35',
    }),
    'typing',
  );

  // Older row without ExamCategory, only Typing Rule display name containing "Steno"
  assert.equal(
    classifyDailyReportCategory({
      ExamName: 'General Passage 08',
      ExamCategory: 'Skill / Typing Test',
      ExamRule: 'High Court Steno Typing Test Rule',
    }),
    'typing',
  );

  // ExtraMetaJson carries tabType: 'typingtest' even if ExamName mentions Steno
  assert.equal(
    classifyDailyReportCategory({
      ExamName: 'SSC Steno Grade C Practice',
      ExtraMetaJson: JSON.stringify({ tabType: 'typingtest', examCategory: 'typing' }),
    }),
    'typing',
  );

  // Genuine Audio Dictation still classifies as audio
  assert.equal(
    classifyDailyReportCategory({
      ExamName: '80 WPM Audio Dictation - Editorial 5',
      ExamCategory: 'audio',
      ExamRule: 'SSC Steno 80 WPM Audio',
    }),
    'audio',
  );

  // Pitman, Learning, CBT, and Scheduled Live Tests stay in their exact buckets
  assert.equal(classifyDailyReportCategory({ ExamName: 'Pitman Plate 12', ExamCategory: 'pitman' }), 'pitman');
  assert.equal(classifyDailyReportCategory({ ExamName: 'Home Row Drill', ExamCategory: 'learning' }), 'learning');
  assert.equal(classifyDailyReportCategory({ ExamName: 'SSC CBT Mock 3', IsCbtExam: true }), 'cbt');
  assert.equal(classifyDailyReportCategory({ ExamName: 'Sunday Typing Test', IsLiveTest: true }), 'live');
});

test('Backend Code.gs _classifyDailyReportCategory_ matches frontend classifier on edge cases', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const startIdx = codeGs.indexOf('function _classifyDailyReportCategory_(att, scheduledLiveTests)');
  assert.ok(startIdx > 0, '_classifyDailyReportCategory_ must exist in backend/Code.gs');
  const endIdx = codeGs.indexOf('function _buildDailyCategoryReportArtifacts_', startIdx);
  assert.ok(endIdx > startIdx, '_buildDailyCategoryReportArtifacts_ must follow _classifyDailyReportCategory_');
  const fnSource = codeGs.slice(startIdx, endIdx);

  const sandbox: Record<string, unknown> = {};
  vm.createContext(sandbox);
  vm.runInContext(`${fnSource}\nthis._classifyDailyReportCategory_ = _classifyDailyReportCategory_;`, sandbox);
  const classifyGs = sandbox._classifyDailyReportCategory_ as (att: Record<string, unknown>, live?: unknown[]) => string;

  const cases: Array<[Record<string, unknown>, string]> = [
    [{ ExamName: 'Passage 14', ExamCategory: 'typing', ExamRule: 'SSC Steno Typing 35 WPM' }, 'typing'],
    [{ ExamName: 'General Passage', ExamCategory: 'Skill / Typing Test', ExamRule: 'Court Steno Typing Rule' }, 'typing'],
    [{ ExamName: 'SSC Steno Practice', ExtraMetaJson: '{"tabType":"typingtest"}' }, 'typing'],
    [{ ExamName: 'Editorial Dictation 80 WPM', ExamCategory: 'audio', ExamRule: 'SSC Steno 80 WPM' }, 'audio'],
    [{ ExamName: 'Pitman Exercise 4', ExamCategory: 'pitman' }, 'pitman'],
    [{ ExamName: 'Learning Typing Drill 2', ExamCategory: 'learning' }, 'learning'],
    [{ ExamName: 'GK MCQ CBT 1', IsCbtExam: 'true' }, 'cbt'],
    [{ ExamName: '[Live Test] Weekly Typing', LiveTestID: 'LT-101' }, 'live'],
  ];

  for (const [att, expected] of cases) {
    assert.equal(classifyGs(att, []), expected, `Code.gs mismatch for ${JSON.stringify(att)}`);
    assert.equal(classifyDailyReportCategory(att, []), expected, `Frontend mismatch for ${JSON.stringify(att)}`);
  }
});

test('Top-of-page watermark placement handles CropBox offsets and all 4 PDF rotations cleanly', () => {
  assert.equal(normalizePdfRotation(0), 0);
  assert.equal(normalizePdfRotation(90), 90);
  assert.equal(normalizePdfRotation(-90), 270);
  assert.equal(normalizePdfRotation(450), 90);
  assert.equal(sanitizeWatermarkAscii('  RP Skill — Test™  '), 'RP Skill Test');

  // 0° upright page with non-zero CropBox origin (50, 100)
  const p0 = computeTopWatermarkPlacement({ x: 50, y: 100, width: 595, height: 842 }, 0, 220, 10);
  assert.equal(p0.rotationDeg, 0);
  assert.equal(p0.textRotateDeg, 0);
  assert.ok(p0.barY > 100 + 800, '0° top bar must sit near CropBox top edge (y + height)');
  assert.ok(p0.textX > 50 && p0.textX < 50 + 595, '0° text must stay horizontally inside CropBox');
  assert.ok(p0.textY > p0.barY && p0.textY < p0.barY + p0.barHeight, '0° text baseline must sit inside top bar');

  // 90° CW rotated page: visual top edge is PDF left edge (x = box.x)
  const p90 = computeTopWatermarkPlacement({ x: 10, y: 20, width: 595, height: 842 }, 90, 220, 10);
  assert.equal(p90.textRotateDeg, 90);
  assert.ok(p90.barX >= 10 && p90.barX < 30, '90° top bar must sit near PDF left edge');
  assert.ok(p90.textY > 20 && p90.textY < 20 + 842, '90° text must stay centered along PDF Y axis');

  // 180° rotated page: visual top edge is PDF bottom edge (y = box.y)
  const p180 = computeTopWatermarkPlacement({ x: 0, y: 0, width: 595, height: 842 }, 180, 220, 10);
  assert.equal(p180.textRotateDeg, 180);
  assert.ok(p180.barY >= 0 && p180.barY < 20, '180° top bar must sit near PDF bottom edge');

  // 270° CW rotated page: visual top edge is PDF right edge (x = box.x + box.width)
  const p270 = computeTopWatermarkPlacement({ x: 0, y: 0, width: 595, height: 842 }, 270, 220, 10);
  assert.equal(p270.textRotateDeg, 270);
  assert.ok(p270.barX > 560, '270° top bar must sit near PDF right edge');

  // Very long watermark text auto-scales font size down to fit narrow page width
  const narrow = computeTopWatermarkPlacement({ x: 0, y: 0, width: 220, height: 300 }, 0, 480, 10);
  assert.ok(narrow.fontSize < 10 && narrow.fontSize >= 6, 'Long watermark text must shrink font size cleanly');
});

test('Audio word range lock & replay invariants + Download watermarking wiring invariants', () => {
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');
  const wmTs = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/pdfWatermark.ts'), 'utf8');

  // 1. Word range must NEVER auto-advance on pausedAtLimit or Play/Replay
  assert.ok(!mediaJs.includes('(advanceToNextChunk || st.pausedAtLimit)'), 'playDictationWordRange must not auto-advance when pausedAtLimit is true');
  assert.ok(mediaJs.includes('const shouldAdvance = false;'), 'Play/Replay must keep shouldAdvance = false so selected word range stays locked');
  assert.ok(!mediaJs.includes('if (win.startAbsSec > 0.05 && Math.abs((audioEl.currentTime || 0) - win.startAbsSec) > 0.25)'), 'applySeek must also reset currentTime when targetStartSec is 0');
  assert.ok(!mediaJs.includes('Math.max(win.startAbsSec, pendingSec)'), 'enforceWordRangeSeekOnElement must not use Math.max with stale pendingWordRangeSeekSec');

  // 2. Material & Virtual eBook downloads wire top-of-page watermarking without ignoreEncryption: true
  assert.ok(typingJs.includes('stampTopWatermarkOnPdfBytes('), 'downloadItem must stamp PDFs via stampTopWatermarkOnPdfBytes');
  assert.ok(typingJs.includes('stampTopWatermarkOnImageBytes('), 'downloadItem must stamp images via stampTopWatermarkOnImageBytes');
  assert.ok(bookJs.includes('stampTopWatermarkOnPdfBytes('), 'downloadWatermarkedVirtualBook must stamp eBooks via stampTopWatermarkOnPdfBytes');
  assert.ok(!wmTs.includes('ignoreEncryption: true'), 'pdfWatermark.ts must never pass ignoreEncryption: true to pdf-lib');
  assert.ok(wmTs.includes('wrapContentStreams'), 'pdfWatermark.ts must isolate leftover page graphics state (q...Q)');
  assert.ok(wmTs.includes('renderWatermarkedPdfViaPdfJs'), 'pdfWatermark.ts must fall back to PDF.js canvas rendering for permission-locked PDFs');
});

test('Universal 400 MB PDF watermarking, inverted CropBoxes, local pdf-lib, and GAS Range chunked relay', async () => {
  const { hasPdfMagic } = await import('./pdfWatermark.ts');

  // Inverted CropBox (negative width/height common in scanner & .gov.in PDFs) normalizes cleanly
  const inv = computeTopWatermarkPlacement({ x: 595, y: 842, width: -595, height: -842 }, 0, 220, 10);
  assert.equal(inv.visualWidth, 595);
  assert.equal(inv.visualHeight, 842);
  assert.ok(inv.barX >= 0 && inv.barX < 40, 'Normalized inverted box must place bar inside positive X bounds');
  assert.ok(inv.barY > 800 && inv.barY < 842, 'Normalized inverted box must place bar at top edge');

  // PDF magic detection scans up to 4096 bytes for scanner/gov preamble headers
  const padded = new Uint8Array(2100);
  padded.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37], 2048);
  assert.equal(hasPdfMagic(padded), true, 'hasPdfMagic must detect %PDF- header past 1024-byte preamble');

  const lazyTs = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/lazyScripts.ts'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');
  const wmTs = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/pdfWatermark.ts'), 'utf8');
  const authJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/authAndNavigation.js'), 'utf8');
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');

  // Local lazy pdf-lib import + tolerant loader + 200-page PDF.js fallback
  assert.ok(lazyTs.includes("import('pdf-lib')"), 'ensurePdfLib must dynamically import locally bundled pdf-lib');
  assert.ok(wmTs.includes('throwOnInvalidObject: false'), 'pdfWatermark must tolerate minor invalid xref objects');
  assert.ok(wmTs.includes('maxPdfJsFallbackPages ?? 200'), 'pdfWatermark fallback must support up to 200 pages');

  // 420 MB PDF in-memory limit & 3-way parallel GAS Range chunked relay across Drive/GitHub/.gov.in
  assert.ok(typingJs.includes('MAX_PDF_IN_MEMORY_BYTES = 420 * 1024 * 1024'), 'downloadItem must allow up to 420 MB PDFs in memory for watermarking');
  assert.ok(typingJs.includes('_downloadLargePdfViaGasRangeChunks'), 'downloadItem must assemble >18 MB Drive/gov.in PDFs via GAS Range chunks');
  assert.ok(bookJs.includes('420 * 1024 * 1024'), 'bookStore must allow up to 420 MB Virtual eBooks for watermarking');
  assert.ok(codeGs.includes('supportsRangeChunks') && codeGs.includes('isRangeChunkRequest'), 'Code.gs must support Range chunked relay for large PDFs');
  assert.ok(codeGs.includes('FILE_AUTH_OK_'), 'Code.gs must cache file auth verification across parallel Range chunks');

  // Batch preloading speedups in hot GAS handlers + syntax check
  assert.ok(codeGs.includes("preloadCachedSheetsBatch_(['USERS', 'SETTINGS'])"), 'handleSignup must batch-preload USERS + SETTINGS');
  assert.ok(codeGs.includes("preloadCachedSheetsBatch_(['USERS', 'SETTINGS', 'USER_PREFERENCES'])"), 'handleLogin must batch-preload USERS + SETTINGS + USER_PREFERENCES');
  assert.ok(codeGs.includes("preloadCachedSheetsBatch_(['USERS', sheetName, 'SETTINGS'])"), 'handleUploadMaterial must batch-preload USERS + target sheet + SETTINGS');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must remain syntactically valid JavaScript');

  // Deduplication & dead file removal
  assert.ok(authJs.includes("ALL_STUDENT_PORTAL_TABS = ['auth', ...CORE_STUDENT_PORTAL_TABS]"), 'ALL_STUDENT_PORTAL_TABS must derive from src/core/config.ts');
  assert.match(fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8'), /^bun\.lock$/m, 'bun.lock must be gitignored so it is never committed');
});

