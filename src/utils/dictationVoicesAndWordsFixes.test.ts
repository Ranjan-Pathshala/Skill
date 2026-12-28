import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Globals bridge exposes portalState on window for inline sort/filter handlers', () => {
  const globalsTs = read('src/bridge/globals.ts');
  assert.ok(globalsTs.includes("import { portalState } from '../core/state.ts';"));
  assert.ok(globalsTs.includes('win.portalState = portalState;'));
});

test('Words & Outlines handles numeric titles, escapes HTML, guards bookmarks, and filters outline replies by status', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const catalogJs = read('src/utils/catalogUxHelpers.js');
  const commJs = read('src/features/communityAndAnalytics.js');

  assert.ok(
    typingJs.includes("const displayTitle = String(w.Title ?? w.Word ?? '-').trim() || '-';"),
    'renderWords must coerce numeric Title/Word values to string before .replace()'
  );
  assert.ok(
    typingJs.includes('${safeTitleHtml}</strong>'),
    'renderWords must escape visible card title HTML'
  );
  assert.ok(
    typingJs.includes("catSet.add(String(m.Category || 'General').trim() || 'General');"),
    'Words category cache must coerce numeric category values to string'
  );
  assert.ok(
    catalogJs.includes('Array.isArray(savedArr)'),
    'toggleCatalogItemSaved must guard against malformed non-array localStorage values'
  );
  assert.ok(
    catalogJs.includes("window.portalState.selectedCategoryFilter='ALL'"),
    'Removing the mobile Words category chip must clear selectedCategoryFilter'
  );
  assert.ok(
    catalogJs.includes('onclick="${escapeHtml(c.action)}"'),
    'Mobile filter chips must safely escape inline onclick attributes'
  );
  assert.ok(
    commJs.includes('data-outline-status="${isAnswered ? \'answered\' : \'pending\'}"'),
    'Outline request tracker cards must expose data-outline-status for status filter dropdown'
  );
});

test('Admin audio upload restores multi-voice / multi-part sequential track editor and saves edited tracks', () => {
  const adminHtml = read('src/templates/views/admin.html');
  const adminJs = read('src/features/adminPanel.js');

  assert.ok(adminHtml.includes('id="group-adm-audio-merged-tracks"'));
  assert.ok(adminHtml.includes('id="adm-merged-tracks-list"'));
  assert.ok(adminHtml.includes('addAdminMergedAudioTrackRow'));

  assert.ok(adminJs.includes('window.addAdminMergedAudioTrackRow = function'));
  assert.ok(adminJs.includes('window.removeAdminMergedAudioTrackRow = function'));
  assert.ok(adminJs.includes('window.moveAdminMergedAudioTrackRow = function'));
  assert.ok(adminJs.includes('window.uploadExtraVoiceTrackToDriveVault = async function'));
  assert.ok(adminJs.includes('window.getNormalizedAdminMergedAudioTracks = function'));
  assert.ok(adminJs.includes('const editedMergedTracks = (isAudioUploadSubmit && typeof window.getNormalizedAdminMergedAudioTracks === \'function\')'));
  assert.ok(adminJs.includes('window.admMergedAudioTracksDraft = isAudioType'));
});

test('Step 1 of 2 provides rearranged voice/speed controls, multi-voice queue bar, and clearer single-voice TTS', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');

  // Visible multi-voice sequence controls
  assert.ok(mediaJs.includes('id="rp-dictation-multitrack-bar"'));
  assert.ok(mediaJs.includes('id="stenoshala-active-track-label"'));
  assert.ok(mediaJs.includes('id="stenoshala-active-clip-badge"'));
  assert.ok(mediaJs.includes('id="stenoshala-track-queue-select"'));
  assert.ok(mediaJs.includes('window.refreshDictationMultiTrackQueueUI = function()'));

  // Voice clarity improvements
  assert.ok(mediaJs.includes('id="tts-voice-picker-select"'));
  assert.ok(mediaJs.includes('_LOW_QUALITY_TTS_VOICE_RE'));
  assert.ok(mediaJs.includes('_selectBestClearTtsVoice('));
  assert.ok(
    mediaJs.includes('const isMultiSpeaker = Boolean(window.isMultiSpeakerDictationEnabled);'),
    'Single-voice Human/Computer TTS must not randomly enable multi-speaker cycling by default'
  );
  assert.ok(
    mediaJs.includes("utter.lang = (utter.voice && utter.voice.lang) ? utter.voice.lang : (hasDevanagari ? 'hi-IN' : 'en-IN');"),
    'TTS utterance lang must match the chosen voice locale for clear pronunciation'
  );
  assert.ok(
    mediaJs.includes('Date.now() - speakDispatchedAt > 13500'),
    'Chrome keepalive pulse must only trigger on genuinely long utterances to avoid mid-word stuttering'
  );

  // Deduplicate primary Track 1 when MergedAudioTracks repeats primary URL + trim range
  const adminJs = read('src/features/adminPanel.js');
  assert.ok(
    adminJs.includes('let primaryTrackDeduped = false;') && adminJs.includes('tracks[0].title = customTitle;'),
    'resolveMaterialMediaClipConfig must reuse custom title on Part 1 and avoid duplicating primary track'
  );
  assert.ok(
    adminJs.includes('filteredExistingMergedTracks'),
    'editMaterial must omit duplicate index-0 primary track from extra voice editor rows'
  );
  assert.ok(
    mediaJs.includes('if (loading && !isActivelyPlaying && !isTtsModeActive)'),
    'setDictationAudioLoadingState must not disable Play button while Human/Computer TTS is selected'
  );
  assert.ok(
    mediaJs.includes('if (voiceSelEl && mode && voiceSelEl.value !== mode)'),
    'handlePassageSynthSourceModeChange must keep #tts-voice-mode-select synced with mode'
  );
});

test('MergedAudioTracks JSON strings, corrupted localStorage maps, and cloud multi-track errors are handled safely', () => {
  const adminJs = read('src/features/adminPanel.js');
  const catalogJs = read('src/utils/catalogUxHelpers.js');
  const typingJs = read('src/features/typingAndEvaluation.js');
  const apiJs = read('src/features/apiAndCore.js');
  const mediaJs = read('src/features/mediaAndDictation.js');

  // JSON-string MergedAudioTracks parsed safely across playback, edit, and submit preservation
  assert.ok(
    adminJs.includes('window._parseMergedAudioTracksArray = function(raw)'),
    'adminPanel.js must provide _parseMergedAudioTracksArray to handle array and JSON-string tracks'
  );
  assert.ok(
    adminJs.includes('const directClipTracks = window._parseMergedAudioTracksArray(item && item.MergedAudioTracks);'),
    'resolveMaterialMediaClipConfig must accept JSON-string MergedAudioTracks'
  );
  assert.ok(
    adminJs.includes('const directEditTracks = window._parseMergedAudioTracksArray(item.MergedAudioTracks);'),
    'editMaterialItem must accept JSON-string MergedAudioTracks'
  );
  assert.ok(
    adminJs.includes('const parsedDirectTracks = window._parseMergedAudioTracksArray(prevEditMat.MergedAudioTracks);'),
    'Submit preservation must accept JSON-string MergedAudioTracks'
  );
  assert.ok(
    adminJs.includes('const metaObj = (parsedMetaObj && typeof parsedMetaObj === \'object\' && !Array.isArray(parsedMetaObj))'),
    'applySpecToList must guard against non-object ExtraMetaJson values'
  );

  // Catalog filter localStorage guards & exact words:: bookmark key prefix
  assert.ok(
    catalogJs.includes('function _safeReadObject(key)'),
    'catalogUxHelpers.js must guard toggle filter maps with _safeReadObject'
  );
  assert.ok(
    catalogJs.includes("startsWith('words::')") && typingJs.includes("startsWith('words::')"),
    'Saved words counter must match exact words:: bookmark prefix'
  );

  // Cloud state resume/PDF map guards against malformed non-object localStorage values
  assert.ok(
    apiJs.includes("const locVr = (rawVr && typeof rawVr === 'object' && !Array.isArray(rawVr)) ? rawVr : {};") &&
      apiJs.includes("const locPp = (rawPp && typeof rawPp === 'object' && !Array.isArray(rawPp)) ? rawPp : {};"),
    'Cloud merge must guard videoResumeMap and pdfLastPageMap localStorage reads'
  );

  // Cloud audio error auto-skips to next track in multi-voice sequence & guards NaN WPM
  assert.ok(
    mediaJs.includes('Number.isFinite(rawWpm) && rawWpm > 0 ? rawWpm : 80'),
    'refreshDictationMultiTrackQueueUI must guard against NaN WPM'
  );
  assert.ok(
    mediaJs.includes('Part ${curIdx + 1} failed to load. Advancing to Part ${curIdx + 2}...'),
    'Cloud audio onerror must auto-advance during sequential multi-voice playback'
  );
});

test('Words & Outlines mobile search/filter bar never overflows and Replies subtab opens on first click', () => {
  const wordsHtml = read('src/templates/views/words.html');
  const polishCss = read('src/styles/theme-polish.css');
  const compCss = read('src/styles/components.css');
  const adminJs = read('src/features/adminPanel.js');
  const typingJs = read('src/features/typingAndEvaluation.js');

  assert.ok(
    wordsHtml.includes('id="words-subpanel-dict-controls" style="display: flex; flex-direction: column; gap: 10px; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box;"'),
    'words-subpanel-dict-controls must constrain width so flex children cannot clip off mobile viewports'
  );
  assert.ok(
    polishCss.includes('.rp-enroll-filter-bar {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  width: 100%;\n  max-width: 100%;\n  min-width: 0;'),
    '.rp-enroll-filter-bar must stay constrained to 100% width with min-width: 0'
  );
  assert.ok(
    polishCss.includes('.rp-catalog-search-row > .rp-search-wrap,'),
    'Mobile catalog search row rule must make .rp-search-wrap full width'
  );
  assert.ok(
    compCss.includes('.alphabet-bar { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 14px; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; }'),
    '.alphabet-bar must stay constrained to container width'
  );
  assert.ok(
    adminJs.includes('window.loadAndRenderOutlineRequestsTracker(false, true);'),
    'switchWordsSubtab("replies") must force-open the tracker instead of toggling it hidden on first click'
  );
  assert.ok(
    typingJs.includes('const safeTitle = escapeJsSingleQuoteArg(displayTitle);'),
    'renderWords must use escapeJsSingleQuoteArg for card title inline onclick arguments'
  );
});

