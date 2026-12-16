/**
 * Resilient FileReader + ArrayBuffer fallback utilities for browser uploads.
 * Handles mobile Chrome / Android content-provider URIs, permission/transient
 * FileReader failures, and chunked base64 encoding without stack overflow.
 */

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < len; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, len));
    binary += String.fromCharCode.apply(null, slice as unknown as number[]);
  }
  return btoa(binary);
}

export interface FileReadLike {
  name?: string;
  size?: number;
  type?: string;
  arrayBuffer?: () => Promise<ArrayBuffer>;
  text?: () => Promise<string>;
}

function formatReadableFileError(file: FileReadLike | null | undefined, err: unknown): Error {
  const name = String(file?.name || 'selected file').trim();
  const rawErr = err instanceof Error ? err.message : String(err || '');
  const low = rawErr.toLowerCase();
  if (low.includes('notreadable') || low.includes('permission') || low.includes('could not be read')) {
    return new Error(
      `Could not read "${name}" because browser file access changed. Please save/download a local copy and re-select the file.`
    );
  }
  if (low.includes('empty') || low.includes('0 bytes')) {
    return new Error(`"${name}" is empty (0 bytes). Please choose a valid non-empty file.`);
  }
  return new Error(`Could not read "${name}"${rawErr ? ` (${rawErr})` : ''}. Please re-select the file and try again.`);
}

async function readBlobArrayBufferFallback(file: FileReadLike): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  if (typeof FileReader !== 'undefined' && file instanceof Blob) {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) resolve(reader.result);
        else reject(new Error('Empty ArrayBuffer result'));
      };
      reader.onerror = () => reject(reader.error || new Error('FileReader ArrayBuffer error'));
      reader.onabort = () => reject(new Error('File read aborted'));
      reader.readAsArrayBuffer(file);
    });
  }
  if (typeof Response !== 'undefined' && file instanceof Blob) {
    return new Response(file).arrayBuffer();
  }
  throw new Error('Browser file API unavailable');
}

export async function readFileAsDataUrlSafe(
  file: FileReadLike | null | undefined,
  defaultMimeType = 'application/octet-stream'
): Promise<string> {
  if (!file) {
    throw new Error('No file selected.');
  }
  if (typeof file.size === 'number' && file.size <= 0) {
    throw formatReadableFileError(file, new Error('0 bytes'));
  }

  let primaryError: unknown = null;

  if (typeof FileReader !== 'undefined' && file instanceof Blob) {
    try {
      const result = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const val = String(reader.result || '');
          if (!val) reject(new Error('Empty file data URL'));
          else resolve(val);
        };
        reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
        reader.onabort = () => reject(new Error('File read aborted'));
        reader.readAsDataURL(file);
      });
      if (result) return result;
    } catch (err) {
      primaryError = err;
    }
  }

  try {
    const buffer = await readBlobArrayBufferFallback(file);
    if (!buffer || buffer.byteLength === 0) {
      throw new Error('0 bytes');
    }
    const mime = String(file.type || defaultMimeType || 'application/octet-stream').trim() || 'application/octet-stream';
    const base64 = arrayBufferToBase64(buffer);
    return `data:${mime};base64,${base64}`;
  } catch (fallbackErr) {
    throw formatReadableFileError(file, fallbackErr || primaryError);
  }
}

export async function readFileAsTextSafe(
  file: FileReadLike | null | undefined
): Promise<string> {
  if (!file) {
    throw new Error('No file selected.');
  }
  if (typeof file.size === 'number' && file.size <= 0) {
    throw formatReadableFileError(file, new Error('0 bytes'));
  }

  let primaryError: unknown = null;

  if (typeof file.text === 'function') {
    try {
      return await file.text();
    } catch (err) {
      primaryError = err;
    }
  }

  if (typeof FileReader !== 'undefined' && file instanceof Blob) {
    try {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error || new Error('FileReader text error'));
        reader.onabort = () => reject(new Error('File read aborted'));
        reader.readAsText(file);
      });
    } catch (err) {
      primaryError = primaryError || err;
    }
  }

  try {
    const buffer = await readBlobArrayBufferFallback(file);
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(buffer);
    }
    const bytes = new Uint8Array(buffer);
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 0x8000, bytes.length)) as unknown as number[]);
    }
    return out;
  } catch (fallbackErr) {
    throw formatReadableFileError(file, fallbackErr || primaryError);
  }
}
