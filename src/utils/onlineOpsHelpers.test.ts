import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractPermExpiryFromAdminPerms,
  upsertPermExpiryInAdminPerms,
  evaluateStaffPermExpiry,
  maskContactPhone,
  maskContactEmail,
  maskStreetAddress,
  validateIndianUtr,
  validateIndianPincode,
  sanitizeHttpsProofUrl,
  normalizeIndianWhatsAppDigits,
  buildWhatsAppChatUrl,
  shouldShowMonthlyBackupReminder,
  checkSelfActionConflict,
} from './onlineOpsHelpers';

test('staff permission expiry parses, upserts, and evaluates states accurately', () => {
  const raw = 'content,fees;TYPES=audio;ALLOW_STUDENT_PII=0';
  const withExp = upsertPermExpiryInAdminPerms(raw, '2026-12-31');
  assert.equal(extractPermExpiryFromAdminPerms(withExp), '2026-12-31');

  const cleared = upsertPermExpiryInAdminPerms(withExp, '');
  assert.equal(extractPermExpiryFromAdminPerms(cleared), '');
  assert.ok(cleared.includes('ALLOW_STUDENT_PII=0'));

  assert.equal(evaluateStaffPermExpiry('', '2026-12-29').state, 'none');
  assert.equal(evaluateStaffPermExpiry('2026-12-28', '2026-12-29').state, 'expired');
  assert.equal(evaluateStaffPermExpiry('2027-01-03', '2026-12-29').state, 'expiring_soon');
  assert.equal(evaluateStaffPermExpiry('2027-02-15', '2026-12-29').state, 'active');
});

test('privacy masking obscures phone, email, and street address cleanly', () => {
  assert.equal(maskContactPhone('+91 9876543210'), '••••••••3210');
  assert.equal(maskContactPhone(''), '');
  assert.equal(maskContactEmail('ranjan.student@gmail.com'), 'ra•••@gmail.com');
  assert.equal(maskContactEmail('ab@yahoo.com'), 'a•••@yahoo.com');
  assert.equal(maskStreetAddress('Flat 4B, Boring Road, Patna, Bihar'), '•••, Patna, Bihar');
});

test('Indian UTR and PIN validators enforce realistic formats', () => {
  assert.equal(validateIndianUtr('432198765432').isStandard12Digit, true);
  assert.equal(validateIndianUtr('4321 9876 5432').valid, true);
  assert.equal(validateIndianUtr('REF987654').valid, true);
  assert.equal(validateIndianUtr('REF987654').isStandard12Digit, false);
  assert.equal(validateIndianUtr('123').valid, false);
  assert.equal(validateIndianUtr('bad space!@#').valid, false);

  assert.equal(validateIndianPincode('800001').valid, true);
  assert.equal(validateIndianPincode('012345').valid, false);
  assert.equal(validateIndianPincode('80001').valid, false);
});

test('HTTPS proof URL sanitizer blocks unsafe schemes and builds valid wa.me links', () => {
  assert.equal(sanitizeHttpsProofUrl('https://drive.google.com/file/d/abc/view'), 'https://drive.google.com/file/d/abc/view');
  assert.equal(sanitizeHttpsProofUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeHttpsProofUrl('data:text/html,hi'), '');
  assert.equal(sanitizeHttpsProofUrl('http://insecure.example.com/a'), '');

  assert.equal(normalizeIndianWhatsAppDigits('9876543210'), '919876543210');
  assert.equal(normalizeIndianWhatsAppDigits('09876543210'), '919876543210');
  assert.equal(normalizeIndianWhatsAppDigits('12345'), '');

  const wa = buildWhatsAppChatUrl('9876543210', 'book_shipped', {
    name: 'Asha',
    bookTitle: 'Pitman Volume 1',
    orderId: 'BKORD-101',
    courier: 'India Post',
    tracking: 'EP123456789IN',
    trackingUrl: 'https://www.indiapost.gov.in/',
  });
  assert.ok(wa.startsWith('https://wa.me/919876543210?text='));
  assert.ok(decodeURIComponent(wa).includes('EP123456789IN'));
  assert.equal(buildWhatsAppChatUrl('invalid', 'fee_approved', {}), '');
});

test('monthly backup reminder and self-action conflict guard work deterministically', () => {
  assert.equal(shouldShowMonthlyBackupReminder('', '2026-12'), true);
  assert.equal(shouldShowMonthlyBackupReminder('2026-11', '2026-12'), true);
  assert.equal(shouldShowMonthlyBackupReminder('2026-12', '2026-12'), false);

  assert.equal(checkSelfActionConflict('STF-1', 'stf-1', 'record a fee installment', false).blocked, true);
  assert.equal(checkSelfActionConflict('STF-1', 'STU-2', 'record a fee installment', false).blocked, false);
  assert.equal(checkSelfActionConflict('OWN-1', 'OWN-1', 'record a fee installment', true).blocked, false);
});
