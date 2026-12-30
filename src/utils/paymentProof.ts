/**
 * Validation, sanitization, and compression helpers for optional UPI payment proof screenshots
 * attached during Batch/Plan Fee checkout and RP Book Store checkout.
 */

import { compressImageFileToDataUrl, estimateDataUrlBytes } from './imageCompress.ts';
import { validateProofImageBytes } from './masterOpsPack.ts';

export const MAX_PAYMENT_PROOF_RAW_BYTES = 10 * 1024 * 1024; // 10 MB upload guard
export const MAX_PAYMENT_PROOF_DATA_URL_CHARS = 180000; // ~135 KB ceiling before server upload

const ALLOWED_PROOF_MIME_RE = /^image\/(jpeg|jpg|png|webp)$/i;
const ALLOWED_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[a-z0-9+/=\s]+$/i;

export function validatePaymentProofFileMeta(file: {
  size?: number;
  type?: string;
  name?: string;
} | null | undefined): { valid: boolean; reason: string } {
  if (!file) {
    return { valid: false, reason: 'No screenshot file selected.' };
  }
  const mime = String(file.type || '').trim();
  const name = String(file.name || '').trim().toLowerCase();
  const extOk = /\.(jpe?g|png|webp)$/i.test(name);
  if (!ALLOWED_PROOF_MIME_RE.test(mime) && !extOk) {
    return {
      valid: false,
      reason: 'Please choose a JPG, PNG, or WEBP payment screenshot image.',
    };
  }
  const size = Number(file.size || 0);
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, reason: 'Selected screenshot file appears empty.' };
  }
  if (size > MAX_PAYMENT_PROOF_RAW_BYTES) {
    return {
      valid: false,
      reason: 'Payment screenshot must be under 10 MB.',
    };
  }
  return { valid: true, reason: '' };
}

export function sanitizePaymentProofUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s || s === '-' || s === 'null' || s === 'undefined') return '';
  if (ALLOWED_DATA_URL_RE.test(s) && s.length <= MAX_PAYMENT_PROOF_DATA_URL_CHARS) {
    return s;
  }
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) {
    return s;
  }
  return '';
}

export function extractPaymentProofUrlFromRecord(
  rec: Record<string, unknown> | null | undefined,
): string {
  if (!rec || typeof rec !== 'object') return '';
  const candidates = [
    rec.PaymentProofUrl,
    rec.paymentProofUrl,
    rec.PaymentScreenshot,
    rec.paymentScreenshot,
    rec.ProofUrl,
    rec.proofUrl,
  ];
  for (const c of candidates) {
    const clean = sanitizePaymentProofUrl(c);
    if (clean) return clean;
  }
  return '';
}

async function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read payment screenshot'));
    reader.readAsDataURL(blob);
  });
}

export async function compressPaymentProofFile(
  fileObj: File | Blob | null | undefined,
): Promise<{ ok: boolean; dataUrl?: string; reason?: string; compressedBytes?: number }> {
  if (!fileObj) return { ok: false, reason: 'No screenshot selected.' };
  const check = validatePaymentProofFileMeta(fileObj as File);
  if (!check.valid) return { ok: false, reason: check.reason };
  if (typeof fileObj.slice === 'function') {
    try {
      const head = fileObj.slice(0, 16);
      if (typeof head.arrayBuffer === 'function') {
        const bytes = new Uint8Array(await head.arrayBuffer());
        const magic = validateProofImageBytes(bytes);
        if (!magic.ok) return { ok: false, reason: magic.message };
      }
    } catch {
      // fallback to decoder below if slice/arrayBuffer unsupported
    }
  }

  // Try progressive compression passes so even 4MB phone screenshots become crisp <90KB proofs
  const passes = [
    { maxDimension: 1200, quality: 0.78, minBytesToCompress: 1 },
    { maxDimension: 860, quality: 0.62, minBytesToCompress: 1 },
    { maxDimension: 620, quality: 0.48, minBytesToCompress: 1 },
  ];

  for (const opts of passes) {
    const compressed = await compressImageFileToDataUrl(fileObj, opts);
    if (compressed && compressed.dataUrl && compressed.dataUrl.length <= MAX_PAYMENT_PROOF_DATA_URL_CHARS) {
      return {
        ok: true,
        dataUrl: compressed.dataUrl,
        compressedBytes: compressed.compressedBytes,
      };
    }
  }

  try {
    const rawDataUrl = await readBlobAsDataUrl(fileObj);
    if (rawDataUrl && ALLOWED_DATA_URL_RE.test(rawDataUrl) && rawDataUrl.length <= MAX_PAYMENT_PROOF_DATA_URL_CHARS) {
      return {
        ok: true,
        dataUrl: rawDataUrl,
        compressedBytes: estimateDataUrlBytes(rawDataUrl),
      };
    }
  } catch {
    // ignore read failure
  }

  return {
    ok: false,
    reason: 'Screenshot image is too large after compression. Please crop or choose a smaller screenshot.',
  };
}
