/**
 * Portal environment & runtime configuration.
 * Backend API requests route via:
 * 1. Apps Script native bridge (when hosted inside Google Apps Script HtmlService)
 * 2. Same-origin /api/gas-proxy (server-side proxy using APPS_SCRIPT_URL)
 * 3. VITE_APPS_SCRIPT_URL environment variable (optional standalone override)
 */

export function resolveStandaloneBackendUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_APPS_SCRIPT_URL;

  if (envUrl && /^https?:\/\//i.test(String(envUrl).trim())) {
    return String(envUrl).trim();
  }
  return '';
}

export const ALL_STUDENT_PORTAL_TABS = [
  'dashboard',
  'livetests',
  'videocourse',
  'words',
  'pdf',
  'audio',
  'pitman',
  'learningtyping',
  'typingtest',
  'cbttest',
  'weak-vault',
  'batchhub',
  'cbt-revision',
  'batch-leaderboard',
  'attendance-matrix',
  'planner-goals',
  'buy-plans',
  'test',
  'feedback',
  'profile',
] as const;

export type PortalTabId = (typeof ALL_STUDENT_PORTAL_TABS)[number] | 'admin' | 'auth';
