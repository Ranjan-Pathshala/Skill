/**
 * RP Skill | Ranjan Pathshala — Structured Local Error Ring-Buffer
 * Captures the last 50 non-PII client errors and rejections for inspection
 * inside Admin -> Power Suite instead of failing silently in empty catch blocks.
 */

import { RP_STORAGE_KEYS, readStorageJson, writeStorageJson, type StorageLike } from './storageRegistry.ts';

export type DiagnosticLevel = 'error' | 'warn' | 'info';

export interface DiagnosticErrorEntry {
  id: string;
  ts: number;
  iso: string;
  level: DiagnosticLevel;
  source: string;
  message: string;
}

const MAX_DIAGNOSTIC_ENTRIES = 50;
let memoryBuffer: DiagnosticErrorEntry[] | null = null;

function scrubPotentialPii(raw: string): string {
  return String(raw || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b(?:\+?91[-\s]?)?[6-9]\d{9}\b/g, '[phone]')
    .replace(/\b(token|password|otp|secret)=([^\s&]+)/gi, '$1=[redacted]')
    .slice(0, 240);
}

export function createDiagnosticEntry(
  source: string,
  error: unknown,
  level: DiagnosticLevel = 'error',
  nowMs = Date.now()
): DiagnosticErrorEntry {
  const rawMsg =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : String((error as { message?: unknown } | null)?.message || error || 'Unknown error');
  return {
    id: `${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    ts: nowMs,
    iso: new Date(nowMs).toISOString(),
    level,
    source: String(source || 'portal').slice(0, 48),
    message: scrubPotentialPii(rawMsg),
  };
}

export function getDiagnosticErrors(store?: StorageLike | null): DiagnosticErrorEntry[] {
  if (store !== undefined) {
    const saved = readStorageJson<unknown>(RP_STORAGE_KEYS.ERROR_DIAGNOSTICS_LOG, [], store);
    return Array.isArray(saved) ? (saved as DiagnosticErrorEntry[]) : [];
  }
  if (memoryBuffer === null) {
    const saved = readStorageJson<unknown>(RP_STORAGE_KEYS.ERROR_DIAGNOSTICS_LOG, []);
    memoryBuffer = Array.isArray(saved) ? (saved as DiagnosticErrorEntry[]).slice(0, MAX_DIAGNOSTIC_ENTRIES) : [];
  }
  return memoryBuffer.slice();
}

export function recordDiagnosticError(
  source: string,
  error: unknown,
  level: DiagnosticLevel = 'error',
  store?: StorageLike | null
): DiagnosticErrorEntry {
  const entry = createDiagnosticEntry(source, error, level);
  const current = getDiagnosticErrors(store);
  const next = [entry, ...current].slice(0, MAX_DIAGNOSTIC_ENTRIES);
  if (store === undefined) {
    memoryBuffer = next;
  }
  writeStorageJson(RP_STORAGE_KEYS.ERROR_DIAGNOSTICS_LOG, next, store);
  return entry;
}

export function clearDiagnosticErrors(store?: StorageLike | null): void {
  if (store === undefined) {
    memoryBuffer = [];
  }
  writeStorageJson(RP_STORAGE_KEYS.ERROR_DIAGNOSTICS_LOG, [], store);
}
