import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Fix 1: ±15 WPM bidirectional ramp (swing_15) is implemented and mounted directly beside the speed selector', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  const adminHtml = read('src/templates/views/admin.html');

  assert.ok(mediaJs.includes("prof === 'swing_15'"), 'swing_15 bidirectional ±15 WPM profile must be implemented in applyCurrentWpmSurgeRate');
  assert.ok(mediaJs.includes('+15, +12') && mediaJs.includes('-15, -12'), 'swing_15 must sweep symmetrically between +15 and -15 WPM');
  assert.ok(mediaJs.includes('id="rp-dictation-ramp-inline-box"'), 'Ramp control box must sit inline beside #rp-dictation-wpm-stepper-box');

  const speedControlsStart = mediaJs.indexOf('id="rp-dictation-speed-voice-controls"');
  const speedControlsEnd = mediaJs.indexOf('<!-- Live Moving Progress Bar -->', speedControlsStart);
  assert.ok(speedControlsStart !== -1 && speedControlsEnd > speedControlsStart);
  const speedBlock = mediaJs.slice(speedControlsStart, speedControlsEnd);
  assert.ok(speedBlock.includes('id="audio-tab-target-wpm-select"'));
  assert.ok(speedBlock.includes('id="var-speed-fluctuation-profile"'));
  assert.ok(speedBlock.includes('value="swing_15"'));

  // Ensure #var-speed-fluctuation-profile and #dict-var-speed-chk appear only once in template markup (no duplicates)
  assert.equal((mediaJs.match(/id="var-speed-fluctuation-profile"/g) || []).length, 1);
  assert.equal((mediaJs.match(/id="dict-var-speed-chk"/g) || []).length, 1);
  assert.ok(adminHtml.includes('<option value="swing_15">'), 'Admin Live Test fluctuation selector must include swing_15');
});

test('Fix 2: Help Desk / Feedback page copy, icons, attachment support, contact masking, and 9+ notification cap', () => {
  const feedbackHtml = read('src/templates/views/feedback.html');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const authJs = read('src/features/authAndNavigation.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(
    feedbackHtml.includes("Submit your queries, track replies, and view your Batch Monitor's contact details."),
    'Subtitle must use natural sentence case'
  );
  assert.ok(
    feedbackHtml.includes('Prefer Email or In-App Ticket; call only for urgent issues.') &&
    !feedbackHtml.includes('Avoid Calls.'),
    'Contact note must advise Prefer Email or In-App Ticket; call only for urgent issues.'
  );
  assert.ok(feedbackHtml.includes('id="fb-attachment-input"'), 'Feedback form must include optional file/screenshot attachment input');

  // Verify category and priority dropdown options retain emojis while status/role chips stay Font Awesome vector icons
  ['🛠️', '✍️', '💬', '⚖️', '📚', '🟢', '🟡', '🔴'].forEach((em) => {
    assert.ok(feedbackHtml.includes(em), `feedback.html select options must retain emoji ${em}`);
  });
  ['✅', '⏳', '🎖️', '👑', '🛡️', '📋'].forEach((em) => {
    assert.ok(!feedbackHtml.includes(em), `feedback.html headings/status chips must not contain emoji ${em}`);
  });

  // Notification badge capped at 9+
  assert.ok(authJs.includes("unreadCount > 9 ? '9+' : String(unreadCount)"), 'Top-right notification badge count must be capped at 9+');
  assert.ok(!authJs.includes("unreadCount > 99 ? '99+'"), '99+ notification cap must be replaced by 9+');

  // Contact masking + click-to-reveal + uniform button naming + empty state + backend attachment columns
  assert.ok(dashJs.includes('Click to reveal') && dashJs.includes('toggleHelpContactReveal'));
  assert.ok(dashJs.includes('In-App Ticket') && dashJs.includes('rp-contact-action-btn'));
  assert.ok(dashJs.includes('No support tickets yet. Submit a query above to get started.'));
  assert.ok(codeGs.includes("'AttachmentUrl', 'AttachmentName'"), 'FEEDBACK sheet schema must include AttachmentUrl and AttachmentName');
});
