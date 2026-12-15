/**
 * Shared Daily Report & Attempt Category Classifier.
 * Mirrors backend/Code.gs `_classifyDailyReportCategory_` so website leaderboards,
 * admin on-demand Daily Report PDFs, and scheduled Email/Telegram Daily Report PDFs
 * always classify attempts into the exact same category bucket.
 */

export type DailyReportCategory = 'live' | 'cbt' | 'pitman' | 'learning' | 'typing' | 'audio';

export interface ScheduledLiveTestLike {
  id?: string;
  title?: string;
  materialId?: string;
  startTime?: string | number;
  endTime?: string | number;
}

export interface AttemptRecordLike {
  ExamName?: string;
  examName?: string;
  Title?: string;
  title?: string;
  PassageTitle?: string;
  passageTitle?: string;
  ExamCategory?: string;
  examCategory?: string;
  TestType?: string;
  testType?: string;
  TabType?: string;
  tabType?: string;
  Category?: string;
  Type?: string;
  sourceType?: string;
  ExamRuleKey?: string;
  RuleKey?: string;
  ruleKey?: string;
  ExamRule?: string;
  examRule?: string;
  AdditionalNotes?: string;
  ExtraMetaJson?: string | Record<string, unknown>;
  LiveTestID?: string;
  liveTestId?: string;
  LiveTestId?: string;
  IsLiveTest?: boolean | string;
  isLiveTest?: boolean | string;
  IsCbtExam?: boolean | string;
  isCbtExam?: boolean | string;
  materialId?: string;
  MaterialID?: string;
  Timestamp?: string;
  Date?: string;
}

function parseExtraMeta(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return {};
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function isGenericPlaceholderCategory(value: string): boolean {
  const clean = value.trim().toLowerCase();
  return !clean || clean === '-' || clean === 'general' || clean === 'skill / typing test' || clean === 'test';
}

export function classifyDailyReportCategory(
  att: AttemptRecordLike | null | undefined,
  scheduledLiveTests?: ScheduledLiveTestLike[],
): DailyReportCategory {
  if (!att) return 'typing';

  const meta = parseExtraMeta(att.ExtraMetaJson);
  const name = String(att.ExamName || att.examName || att.Title || att.title || '').toLowerCase();
  const passageTitle = String(att.PassageTitle || att.passageTitle || '').toLowerCase();
  const rawExplicitCat = [
    att.ExamCategory,
    att.examCategory,
    att.TabType,
    att.tabType,
    att.TestType,
    att.testType,
    att.sourceType,
    att.Category,
    att.Type,
    meta.examCategory,
    meta.tabType,
    meta.sourceType,
    meta.ruleTabType,
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter((v) => !isGenericPlaceholderCategory(v))
    .join(' ');

  const techRuleKey = String(att.ExamRuleKey || att.RuleKey || att.ruleKey || meta.ruleKey || '').toLowerCase();
  const displayRule = String(att.ExamRule || att.examRule || '').toLowerCase();
  const notes = String(att.AdditionalNotes || '').toLowerCase();
  const rawLiveId = String(att.LiveTestID || att.liveTestId || att.LiveTestId || meta.liveTestId || '').trim();
  const hasValidLiveId = Boolean(
    rawLiveId &&
      rawLiveId !== '-' &&
      !['none', 'null', 'false', 'undefined'].includes(rawLiveId.toLowerCase()),
  );

  // 1. Scheduled Live Test
  if (
    att.IsLiveTest === true ||
    att.isLiveTest === true ||
    String(att.IsLiveTest || att.isLiveTest || '').toLowerCase() === 'true' ||
    hasValidLiveId ||
    notes.includes('livetestid:') ||
    name.includes('[live test]') ||
    name.includes('live test') ||
    passageTitle.includes('[live test]') ||
    passageTitle.includes('live test') ||
    rawExplicitCat.includes('live')
  ) {
    return 'live';
  }

  if (Array.isArray(scheduledLiveTests) && scheduledLiveTests.length > 0) {
    const attMatId = String(att.materialId || att.MaterialID || '').trim();
    const tsNorm = String(att.Timestamp || att.Date || '')
      .trim()
      .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2');
    const attMs = new Date(tsNorm).getTime();
    for (let i = 0; i < scheduledLiveTests.length; i += 1) {
      const lt = scheduledLiveTests[i];
      if (!lt) continue;
      const ltId = String(lt.id || '').trim().toLowerCase();
      const ltTitle = String(lt.title || '').trim().toLowerCase();
      const ltMatId = String(lt.materialId || '').trim();
      const sMs = lt.startTime ? new Date(lt.startTime).getTime() : 0;
      const eMs = lt.endTime ? new Date(lt.endTime).getTime() + 1800000 : 0;
      const withinWindow =
        !sMs || Number.isNaN(sMs) || Number.isNaN(attMs)
          ? true
          : attMs >= sMs - 600000 && (!eMs || attMs <= eMs);
      if (ltId && (name.includes(ltId) || passageTitle.includes(ltId))) return 'live';
      if (
        withinWindow &&
        ltTitle &&
        ltTitle.length >= 3 &&
        (name.includes(ltTitle) || passageTitle === ltTitle || passageTitle.includes(ltTitle))
      ) {
        return 'live';
      }
      if (withinWindow && ltMatId && attMatId && ltMatId === attMatId && !Number.isNaN(attMs) && sMs > 0) {
        return 'live';
      }
    }
  }

  // 2. CBT MCQ Exam
  if (
    att.isCbtExam === true ||
    String(att.IsCbtExam || att.isCbtExam || '').toLowerCase() === 'true' ||
    String(att.IsCbtExam || '').toLowerCase() === 'yes' ||
    rawExplicitCat.includes('cbt') ||
    rawExplicitCat.includes('mcq') ||
    techRuleKey.includes('cbt') ||
    /\bcbt\b|\bmcq\b|computer\s*based/.test(name)
  ) {
    return 'cbt';
  }

  // 3. Explicit stored category / tab / source metadata (takes priority over free-text rule names!)
  if (rawExplicitCat.includes('pitman') || rawExplicitCat.includes('shorthand')) {
    return 'pitman';
  }
  if (
    rawExplicitCat.includes('learningtyping') ||
    rawExplicitCat.includes('learning') ||
    rawExplicitCat.includes('studio')
  ) {
    return 'learning';
  }
  if (
    (rawExplicitCat.includes('typingtest') || rawExplicitCat.includes('typing')) &&
    !rawExplicitCat.includes('audio') &&
    !rawExplicitCat.includes('dictation')
  ) {
    return 'typing';
  }
  if (rawExplicitCat.includes('audio') || rawExplicitCat.includes('dictation')) {
    return 'audio';
  }

  // 4. Technical Rule Key prefix (e.g. typingtest_*, typing_*, audio_*, pitman_*)
  if (techRuleKey.includes('pitman')) return 'pitman';
  if (techRuleKey.includes('learning')) return 'learning';
  if (/(^|[_\-\s])(typingtest|typing)([_\-\s]|$)/.test(techRuleKey)) return 'typing';
  if (/(^|[_\-\s])(audio|dictation)([_\-\s]|$)/.test(techRuleKey)) return 'audio';

  // 5. Fallback to ExamName / PassageTitle / Display Rule keywords
  if (/\bpitman\b|shorthand\s*(plate|book|test|drill)|outline\s*test/.test(name)) {
    return 'pitman';
  }
  if (
    name.includes('learning exercise') ||
    name.includes('learning typing') ||
    name.includes('touch-typing')
  ) {
    return 'learning';
  }

  const hasExplicitAudioKeyword = /\baudio\b|dictation|transcri/.test(name) || /\baudio\b|dictation/.test(displayRule);
  const hasExplicitTypingKeyword =
    /\btyping\b|\bskill\s*typing\b/.test(name) || /\btyping\b/.test(displayRule);

  // If the exam or rule explicitly says "Typing" (e.g. "SSC Steno Typing 35 WPM") and does NOT say Audio/Dictation,
  // classify as Skill Typing Test — never let the word "Steno" in a typing rule hijack it into Audio Dictation!
  if (hasExplicitTypingKeyword && !hasExplicitAudioKeyword) {
    return 'typing';
  }

  if (
    hasExplicitAudioKeyword ||
    rawExplicitCat.includes('steno') ||
    /\bsteno\b|shorthand/.test(name)
  ) {
    return 'audio';
  }

  return 'typing';
}
