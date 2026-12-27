/**
 * Pure UX & reliability helpers for RP Skill Portal:
 * - Password strength scoring (for Sign Up & Password Reset)
 * - Book order fulfillment step timeline mapping
 * - Dynamic 1-tap exam preset builder derived strictly from existing Evaluation Rules
 * - Daily Apps Script email quota threshold helper
 * - Scorecard mistake word extractor for Weak Vault 60-second drill
 */

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  color: string;
  percent: number;
  hint: string;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const pw = String(password || '');
  if (!pw) {
    return { score: 0, label: '', color: '#94a3b8', percent: 0, hint: '' };
  }
  let raw = 0;
  if (pw.length >= 8) raw += 1;
  if (pw.length >= 12) raw += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) raw += 1;
  if (/\d/.test(pw)) raw += 1;
  if (/[^A-Za-z0-9]/.test(pw)) raw += 1;

  if (pw.length < 8) {
    return {
      score: 1,
      label: 'Too short',
      color: '#dc2626',
      percent: 25,
      hint: `Add ${8 - pw.length} more character${8 - pw.length === 1 ? '' : 's'} (min 8)`,
    };
  }
  if (raw <= 2) {
    return {
      score: 2,
      label: 'Fair',
      color: '#d97706',
      percent: 50,
      hint: 'Add uppercase letters, numbers, or a symbol to strengthen',
    };
  }
  if (raw === 3) {
    return {
      score: 3,
      label: 'Good',
      color: '#2563eb',
      percent: 75,
      hint: 'Nice — adding a symbol or extra length makes it even stronger',
    };
  }
  return {
    score: 4,
    label: 'Strong',
    color: '#059669',
    percent: 100,
    hint: 'Strong password ready to use',
  };
}

export interface BookOrderTimelineStep {
  key: 'placed' | 'packed' | 'shipped' | 'delivered';
  label: string;
  state: 'done' | 'active' | 'pending';
}

export interface BookOrderTimeline {
  isTerminalError: boolean;
  terminalLabel: string;
  currentStepIndex: number; // 0..3
  progressPct: number;
  steps: BookOrderTimelineStep[];
}

export function computeBookOrderTimeline(statusRaw: string, isDigitalOnly = false): BookOrderTimeline {
  const s = String(statusRaw || '').trim().toLowerCase();
  if (s === 'rejected' || s === 'cancelled' || s === 'canceled' || s === 'refunded') {
    const label = s === 'refunded' ? 'Refunded' : (s === 'rejected' ? 'Rejected' : 'Cancelled');
    return {
      isTerminalError: true,
      terminalLabel: label,
      currentStepIndex: 0,
      progressPct: 0,
      steps: [],
    };
  }

  let idx = 0; // placed / pending
  if (s === 'delivered' || s === 'completed') idx = 3;
  else if (s === 'shipped' || s === 'dispatched' || s === 'in transit' || s === 'in-transit' || s === 'out for delivery') idx = 2;
  else if (s === 'packed' || s === 'processing' || s === 'ready to ship' || s === 'approved') idx = isDigitalOnly ? 3 : 1;
  else idx = 0;

  const labels: Array<{ key: BookOrderTimelineStep['key']; label: string }> = isDigitalOnly
    ? [
        { key: 'placed', label: 'Placed' },
        { key: 'packed', label: 'Verified' },
        { key: 'shipped', label: 'Unlocked' },
        { key: 'delivered', label: 'Ready to Read' },
      ]
    : [
        { key: 'placed', label: 'Placed' },
        { key: 'packed', label: 'Packed' },
        { key: 'shipped', label: 'Shipped' },
        { key: 'delivered', label: 'Delivered' },
      ];

  const steps: BookOrderTimelineStep[] = labels.map((item, i) => ({
    key: item.key,
    label: item.label,
    state: i < idx ? 'done' : (i === idx ? (idx === 3 ? 'done' : 'active') : 'pending'),
  }));

  return {
    isTerminalError: false,
    terminalLabel: '',
    currentStepIndex: idx,
    progressPct: Math.round((idx / 3) * 100),
    steps,
  };
}

export interface DynamicEvalRulePreset {
  ruleKey: string;
  displayName: string;
  medium: 'English' | 'Hindi';
  timeLimit: number;
  ignoreErrorPct: number;
  wordCountFormula: string;
  summary: string;
}

/**
 * Builds 1-tap exam presets strictly from the user's already-configured evaluation rules.
 * Never mutates `allRules` and never injects hardcoded replacement rules.
 */
export function buildDynamicEvalRulePresets(
  allRules: Record<string, Record<string, unknown>> | null | undefined,
  maxItems = 8,
): DynamicEvalRulePreset[] {
  if (!allRules || typeof allRules !== 'object') return [];
  const seenNames = new Set<string>();
  const out: DynamicEvalRulePreset[] = [];

  for (const rawKey of Object.keys(allRules)) {
    if (!rawKey || rawKey === 'default' || rawKey === 'ephemeral_learning_once') continue;
    const rule = allRules[rawKey];
    if (!rule || typeof rule !== 'object') continue;
    const tabType = String(rule.tabType || '').toLowerCase().trim();
    const isTypingRule = tabType === 'typingtest' || rawKey.toLowerCase().startsWith('typingtest_');
    if (!isTypingRule) continue;

    const displayName = String(rule.examDisplayName || rawKey.replace(/^typingtest_/i, '').replace(/_/g, ' ')).trim();
    if (!displayName || displayName.toLowerCase() === 'typingtest') continue;
    const dedupeKey = displayName.toLowerCase();
    if (seenNames.has(dedupeKey)) continue;
    seenNames.add(dedupeKey);

    const hintStr = `${rawKey} ${displayName} ${String(rule.medium || rule.language || '')}`.toLowerCase();
    const medium: 'English' | 'Hindi' = /(hindi|krutidev|kruti|mangal|inscript|remington)/.test(hintStr) ? 'Hindi' : 'English';
    const timeLimit = Number(rule.timeLimit) > 0 ? Number(rule.timeLimit) : 10;
    const ignoreErrorPct = Number.isFinite(Number(rule.ignoreErrorPct)) ? Number(rule.ignoreErrorPct) : 5;
    const wordCountFormula = String(rule.wordCountRule || '').toLowerCase() === '5stroke' ? '5-stroke' : '1-word';

    out.push({
      ruleKey: rawKey,
      displayName,
      medium,
      timeLimit,
      ignoreErrorPct,
      wordCountFormula,
      summary: `${medium} · ${timeLimit}m · ${ignoreErrorPct}% grace`,
    });

    if (out.length >= maxItems) break;
  }

  return out;
}

export interface EmailQuotaAlertState {
  level: 'ok' | 'low' | 'critical';
  showBanner: boolean;
  message: string;
}

export function evaluateEmailQuotaAlert(
  remainingQuota: number | null | undefined,
  reserveQuota = 35,
  lowThreshold = 60,
): EmailQuotaAlertState {
  if (typeof remainingQuota !== 'number' || !Number.isFinite(remainingQuota) || remainingQuota < 0) {
    return { level: 'ok', showBanner: false, message: '' };
  }
  if (remainingQuota <= reserveQuota) {
    return {
      level: 'critical',
      showBanner: true,
      message: `Daily email quota is critical (${remainingQuota} left). Non-essential emails are paused to reserve quota for Login, Sign-Up, and Password Reset OTPs.`,
    };
  }
  if (remainingQuota <= lowThreshold) {
    return {
      level: 'low',
      showBanner: true,
      message: `Daily email quota is running low (${remainingQuota} left; OTP reserve kicks in at ${reserveQuota}). Avoid sending bulk broadcasts until the daily reset.`,
    };
  }
  return { level: 'ok', showBanner: false, message: '' };
}

export function normalizeScorecardDrillWords(rawInput: unknown, limit = 16): string[] {
  const tokens: string[] = [];
  if (Array.isArray(rawInput)) {
    for (const item of rawInput) {
      if (typeof item === 'string') {
        tokens.push(item);
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        if (typeof rec.word === 'string') tokens.push(rec.word);
        else if (typeof rec.expected === 'string') tokens.push(rec.expected);
        else if (typeof rec.refWord === 'string') tokens.push(rec.refWord);
      }
    }
  } else if (typeof rawInput === 'string') {
    tokens.push(...rawInput.split(/[,;\n|]+/));
  }

  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of tokens) {
    const stripped = String(raw || '')
      .replace(/\s*\(\d+\s*x?\)\s*$/i, '')
      .replace(/^[^A-Za-z0-9\u0900-\u097F]+|[^A-Za-z0-9\u0900-\u097F'-]+$/g, '')
      .trim();
    if (!stripped || stripped.length < 2) continue;
    const key = stripped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(stripped);
    if (clean.length >= limit) break;
  }
  return clean;
}
