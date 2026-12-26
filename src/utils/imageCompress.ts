/**
 * Browser-side image compression helpers for receipt, proof, and photo uploads.
 * Keeps uploads fast and reliable on slower connections at ₹0 server cost.
 */

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface CompressImageOptions {
  maxDimension?: number;
  quality?: number;
  minBytesToCompress?: number;
}

export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  compressedBytes: number;
  originalBytes: number;
}

const COMPRESSIBLE_IMAGE_MIME_RE = /^image\/(jpeg|jpg|png|webp)$/i;

/**
 * Pure helper: decides whether a file should be compressed before uploading.
 */
export function shouldCompressImageFile(
  sizeBytes: number,
  mimeType: string,
  minBytesToCompress = 280 * 1024
): boolean {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return false;
  if (!COMPRESSIBLE_IMAGE_MIME_RE.test(String(mimeType || '').trim())) return false;
  return sizeBytes > minBytesToCompress;
}

/**
 * Pure helper: scales image dimensions proportionally so neither side exceeds maxDimension.
 */
export function computeTargetImageDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDimension = 1600
): ImageDimensions {
  const safeMax = Math.max(64, Math.round(Number(maxDimension) || 1600));
  const w = Math.max(1, Math.round(Number(srcWidth) || safeMax));
  const h = Math.max(1, Math.round(Number(srcHeight) || Math.round(safeMax * 0.75)));
  if (w <= safeMax && h <= safeMax) {
    return { width: w, height: h };
  }
  const ratio = Math.min(safeMax / w, safeMax / h);
  return {
    width: Math.max(1, Math.round(w * ratio)),
    height: Math.max(1, Math.round(h * ratio)),
  };
}

/**
 * Estimates decoded byte length from a base64 data URL without allocating a Buffer.
 */
export function estimateDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return 0;
  const b64 = dataUrl.slice(idx + 1).replace(/\s+/g, '');
  const padding = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

/**
 * Compresses an image File/Blob in the browser using Canvas and returns a smaller data URL.
 * Returns null if compression is unnecessary, unsupported, or fails to shrink the file.
 */
export async function compressImageFileToDataUrl(
  fileObj: File | Blob | null | undefined,
  options: CompressImageOptions = {}
): Promise<CompressedImageResult | null> {
  if (!fileObj || typeof document === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  const mimeType = String((fileObj as File).type || '').trim();
  const originalBytes = Number(fileObj.size || 0);
  const maxDimension = options.maxDimension ?? 1600;
  const quality = Math.min(0.95, Math.max(0.45, options.quality ?? 0.82));
  const minBytes = options.minBytesToCompress ?? 280 * 1024;

  if (!shouldCompressImageFile(originalBytes, mimeType, minBytes)) {
    return null;
  }

  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(fileObj);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });

    const target = computeTargetImageDimensions(
      img.naturalWidth || img.width || 1280,
      img.naturalHeight || img.height || 720,
      maxDimension
    );
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const isPng = /png/i.test(mimeType);
    if (!isPng) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, target.width, target.height);
    }
    ctx.drawImage(img, 0, 0, target.width, target.height);

    const outMime = isPng ? 'image/webp' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outMime, quality);
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;

    const compressedBytes = estimateDataUrlBytes(dataUrl);
    if (compressedBytes <= 0 || compressedBytes >= originalBytes * 1.15) {
      return null;
    }

    return {
      dataUrl,
      mimeType: outMime,
      width: target.width,
      height: target.height,
      compressedBytes,
      originalBytes,
    };
  } catch {
    return null;
  } finally {
    if (objectUrl) {
      try { URL.revokeObjectURL(objectUrl); } catch { /* ignore */ }
    }
  }
}
