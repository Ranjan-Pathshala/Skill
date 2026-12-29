/**
 * Interactive Pre-Login "Try a Free 60s Typing Sample" Modal Controller.
 * Zero backend requests, zero authentication required — safe on static hosting.
 */
import {
  FREE_SAMPLE_DURATION_SECONDS,
  FREE_SAMPLE_PASSAGES,
  evaluateSampleTypingAttempt,
  type SampleTypingLanguage,
} from '../utils/freeSampleTyping.ts';
import { escapeHtmlAttr as escapePlain } from '../utils/htmlSafe.ts';

let activeLanguage: SampleTypingLanguage = 'english';
let remainingSeconds = FREE_SAMPLE_DURATION_SECONDS;
let startedAtMs = 0;
let timerId: number | null = null;
let isFinished = false;
let lastTriggerEl: HTMLElement | null = null;
let keydownBound = false;

function stopTimer(): void {
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
}

function getEl<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function renderPassagePreview(typedValue: string): void {
  const passageEl = getEl('rp-sample-passage-box');
  if (!passageEl) return;
  const spec = FREE_SAMPLE_PASSAGES[activeLanguage];
  const refWords = spec.text.split(/\s+/);
  const typedTrim = typedValue.trimStart();
  const typedWords = typedTrim.length > 0 ? typedTrim.split(/\s+/) : [];
  const endsWithSpace = /\s$/.test(typedValue);
  const activeIdx = typedValue.trim().length === 0 ? 0 : (endsWithSpace ? typedWords.length : Math.max(0, typedWords.length - 1));

  passageEl.innerHTML = refWords
    .map((word, idx) => {
      if (idx < activeIdx) {
        const matched = typedWords[idx] === word;
        return `<span class="${matched ? 'rp-sample-word-ok' : 'rp-sample-word-err'}">${escapePlain(word)}</span>`;
      }
      if (idx === activeIdx && !isFinished) {
        return `<span class="rp-sample-word-active">${escapePlain(word)}</span>`;
      }
      return `<span>${escapePlain(word)}</span>`;
    })
    .join(' ');
}

function renderLiveStats(typedValue: string): void {
  const elapsed = startedAtMs > 0
    ? Math.min(FREE_SAMPLE_DURATION_SECONDS, Math.max(1, Math.round((Date.now() - startedAtMs) / 1000)))
    : 0;
  const timerEl = getEl('rp-sample-stat-time');
  const wpmEl = getEl('rp-sample-stat-wpm');
  const accEl = getEl('rp-sample-stat-acc');
  const errEl = getEl('rp-sample-stat-err');

  if (timerEl) timerEl.textContent = `${remainingSeconds}s`;

  if (elapsed === 0 || typedValue.trim().length === 0) {
    if (wpmEl) wpmEl.textContent = '0';
    if (accEl) accEl.textContent = '—';
    if (errEl) errEl.textContent = '0';
    return;
  }

  const spec = FREE_SAMPLE_PASSAGES[activeLanguage];
  const metrics = evaluateSampleTypingAttempt({
    passageText: spec.text,
    typedText: typedValue,
    elapsedSeconds: elapsed,
    language: activeLanguage,
  });

  if (wpmEl) wpmEl.textContent = String(metrics.netWpm);
  if (accEl) accEl.textContent = `${metrics.accuracyPct}%`;
  if (errEl) errEl.textContent = String(metrics.errorWordsCount);
}

function finishSampleAttempt(): void {
  if (isFinished) return;
  stopTimer();
  isFinished = true;

  const inputEl = getEl<HTMLTextAreaElement>('rp-sample-typing-input');
  const resultEl = getEl('rp-sample-result-card');
  const finishBtn = getEl<HTMLButtonElement>('rp-sample-finish-btn');
  const spec = FREE_SAMPLE_PASSAGES[activeLanguage];
  const typedValue = inputEl ? inputEl.value : '';
  const elapsed = startedAtMs > 0
    ? Math.min(FREE_SAMPLE_DURATION_SECONDS, Math.max(1, Math.round((Date.now() - startedAtMs) / 1000)))
    : 1;

  if (inputEl) inputEl.disabled = true;
  if (finishBtn) finishBtn.style.display = 'none';
  renderPassagePreview(typedValue);
  renderLiveStats(typedValue);

  if (!resultEl) return;
  const metrics = evaluateSampleTypingAttempt({
    passageText: spec.text,
    typedText: typedValue,
    elapsedSeconds: elapsed,
    language: activeLanguage,
  });

  const q = metrics.qualification;
  const qualClass = q.qualified ? 'is-pass' : 'is-fail';
  try {
    window.localStorage.setItem('rp_pending_trial_sample_v1', JSON.stringify({
      mode: 'typing',
      language: activeLanguage,
      netWpm: metrics.netWpm,
      grossWpm: metrics.grossWpm,
      accuracyPct: metrics.accuracyPct,
      errorWordsCount: metrics.errorWordsCount,
      examStandard: spec.examStandard,
      capturedAt: new Date().toISOString(),
    }));
  } catch {
    // ignore storage errors
  }
  resultEl.style.display = 'block';
  resultEl.innerHTML = `
    <div class="rp-sample-result-head">
      <div>
        <div class="rp-sample-result-kicker">Instant Sample Result</div>
        <h4 class="rp-sample-result-title">${escapePlain(spec.examStandard)}</h4>
      </div>
      <span class="rp-qual-badge ${qualClass}">
        <i class="fa-solid ${q.qualified ? 'fa-circle-check' : 'fa-circle-info'}" aria-hidden="true"></i>
        ${escapePlain(q.label)}
      </span>
    </div>
    <div class="rp-sample-result-metrics">
      <div><span>Net Speed</span><strong class="mono-num">${metrics.netWpm} WPM</strong></div>
      <div><span>Gross Speed</span><strong class="mono-num">${metrics.grossWpm} WPM</strong></div>
      <div><span>Accuracy</span><strong class="mono-num">${metrics.accuracyPct}%</strong></div>
      <div><span>Word Errors</span><strong class="mono-num">${metrics.errorWordsCount}</strong></div>
    </div>
    <p class="rp-sample-result-note">${escapePlain(q.detailText)} Create a free <strong>RP-Trial</strong> account to save scorecards, track speed trends, and practice full dictations &amp; mock exams.</p>
    <div class="rp-sample-result-actions">
      <button type="button" class="btn btn-secondary btn-sm" data-rp-click="restart-free-sample">
        <i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Try Again
      </button>
      <button type="button" class="btn btn-primary btn-sm" data-rp-click="sample-go-signup">
        <i class="fa-solid fa-user-plus" aria-hidden="true"></i> Create Free Account
      </button>
    </div>
  `;
  if (typeof resultEl.scrollIntoView === 'function') {
    resultEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function resetSampleState(lang: SampleTypingLanguage = activeLanguage): void {
  stopTimer();
  activeLanguage = lang === 'hindi' ? 'hindi' : 'english';
  remainingSeconds = FREE_SAMPLE_DURATION_SECONDS;
  startedAtMs = 0;
  isFinished = false;

  const spec = FREE_SAMPLE_PASSAGES[activeLanguage];
  const stdEl = getEl('rp-sample-standard-label');
  const inputEl = getEl<HTMLTextAreaElement>('rp-sample-typing-input');
  const resultEl = getEl('rp-sample-result-card');
  const finishBtn = getEl<HTMLButtonElement>('rp-sample-finish-btn');
  const hintEl = getEl('rp-sample-helper-hint');

  if (stdEl) stdEl.textContent = spec.examStandard;
  if (hintEl) {
    hintEl.textContent = activeLanguage === 'hindi'
      ? 'Use Hindi Unicode keyboard (InScript or Remington Gail). Timer starts on your first keystroke.'
      : 'Start typing below — the 60-second timer begins automatically on your first keystroke.';
  }

  document.querySelectorAll<HTMLButtonElement>('.rp-sample-lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.sampleLang === activeLanguage);
  });

  if (inputEl) {
    inputEl.value = '';
    inputEl.disabled = false;
    inputEl.placeholder = activeLanguage === 'hindi' ? 'यहाँ हिंदी में टाइप करना शुरू करें...' : 'Start typing the passage above...';
  }
  if (resultEl) {
    resultEl.style.display = 'none';
    resultEl.innerHTML = '';
  }
  if (finishBtn) finishBtn.style.display = 'inline-flex';

  renderPassagePreview('');
  renderLiveStats('');
}

function startTimerIfNeeded(): void {
  if (isFinished || startedAtMs > 0) return;
  startedAtMs = Date.now();
  timerId = window.setInterval(() => {
    const elapsed = Math.floor((Date.now() - startedAtMs) / 1000);
    remainingSeconds = Math.max(0, FREE_SAMPLE_DURATION_SECONDS - elapsed);
    const inputEl = getEl<HTMLTextAreaElement>('rp-sample-typing-input');
    renderLiveStats(inputEl ? inputEl.value : '');
    if (remainingSeconds <= 0) {
      finishSampleAttempt();
    }
  }, 250);
}

function ensureModalMounted(): HTMLElement | null {
  let backdrop = getEl('rp-free-sample-modal');
  if (backdrop) return backdrop;
  backdrop = document.createElement('div');
  backdrop.id = 'rp-free-sample-modal';
  backdrop.className = 'rp-sample-modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'rp-sample-modal-title');
  backdrop.setAttribute('data-rp-click', 'close-free-sample-test');
  backdrop.setAttribute('data-rp-arg', 'backdrop');
  backdrop.style.display = 'none';
  backdrop.innerHTML = `
    <div class="rp-sample-modal-card">
      <div class="rp-sample-modal-head">
        <div>
          <div class="rp-sample-modal-kicker">No Login Required · 60-Second Preview</div>
          <h3 id="rp-sample-modal-title" class="rp-sample-modal-title">Free Typing Speed Check</h3>
          <div id="rp-sample-standard-label" class="rp-sample-standard-label">${escapePlain(FREE_SAMPLE_PASSAGES.english.examStandard)}</div>
        </div>
        <button type="button" class="rp-sample-close-btn" data-rp-click="close-free-sample-test" aria-label="Close sample typing test">&times;</button>
      </div>

      <div class="rp-sample-controls-row">
        <div class="rp-sample-lang-switch" role="tablist" aria-label="Sample typing language">
          <button type="button" class="rp-sample-lang-btn active" data-sample-lang="english" data-rp-click="switch-free-sample-lang" data-rp-arg="english">English (35 WPM)</button>
          <button type="button" class="rp-sample-lang-btn" data-sample-lang="hindi" data-rp-click="switch-free-sample-lang" data-rp-arg="hindi">Hindi Unicode (30 WPM)</button>
        </div>
        <div class="rp-sample-stats-grid" aria-live="polite">
          <div><span>Time</span><strong id="rp-sample-stat-time" class="mono-num">60s</strong></div>
          <div><span>Net WPM</span><strong id="rp-sample-stat-wpm" class="mono-num">0</strong></div>
          <div><span>Accuracy</span><strong id="rp-sample-stat-acc" class="mono-num">—</strong></div>
          <div><span>Errors</span><strong id="rp-sample-stat-err" class="mono-num">0</strong></div>
        </div>
      </div>

      <div id="rp-sample-passage-box" class="rp-sample-passage-box" aria-label="Reference typing passage"></div>

      <div id="rp-sample-helper-hint" class="rp-sample-helper-hint"></div>

      <textarea id="rp-sample-typing-input" class="form-control rp-sample-textarea" rows="4" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Type the sample passage here"></textarea>

      <div class="rp-sample-footer-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-rp-click="restart-free-sample">
          <i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Reset
        </button>
        <button type="button" id="rp-sample-finish-btn" class="btn btn-primary btn-sm" data-rp-click="finish-free-sample">
          <i class="fa-solid fa-flag-checkered" aria-hidden="true"></i> Check Result Now
        </button>
      </div>

      <div id="rp-sample-result-card" class="rp-sample-result-card" style="display: none;"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const inputEl = getEl<HTMLTextAreaElement>('rp-sample-typing-input');
  if (inputEl) {
    inputEl.addEventListener('input', () => {
      if (isFinished) return;
      if (inputEl.value.length > 0) startTimerIfNeeded();
      renderPassagePreview(inputEl.value);
      renderLiveStats(inputEl.value);
    });
    inputEl.addEventListener('beforeinput', (ev) => {
      if (ev.inputType === 'insertFromPaste' || ev.inputType === 'insertFromDrop') {
        ev.preventDefault();
      }
    });
    inputEl.addEventListener('paste', (ev) => {
      ev.preventDefault();
    });
  }
  return backdrop;
}

export function openFreeSampleModal(triggerEl?: HTMLElement | null): void {
  const backdrop = ensureModalMounted();
  if (!backdrop) return;
  lastTriggerEl = triggerEl || (document.activeElement as HTMLElement | null);
  resetSampleState(activeLanguage);
  backdrop.style.display = 'flex';
  document.body.classList.add('rp-modal-scroll-locked');
  window.setTimeout(() => {
    getEl<HTMLTextAreaElement>('rp-sample-typing-input')?.focus();
  }, 40);
}

export function closeFreeSampleModal(): void {
  stopTimer();
  const backdrop = getEl('rp-free-sample-modal');
  if (backdrop) backdrop.style.display = 'none';
  document.body.classList.remove('rp-modal-scroll-locked');
  if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
    lastTriggerEl.focus();
  }
}

export function initFreeSampleTypingFeature(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  w.openFreeSampleTypingModal = openFreeSampleModal;
  w.closeFreeSampleTypingModal = closeFreeSampleModal;
  w.switchFreeSampleLanguage = (lang: string) => resetSampleState(lang === 'hindi' ? 'hindi' : 'english');
  w.restartFreeSampleTyping = () => {
    resetSampleState(activeLanguage);
    getEl<HTMLTextAreaElement>('rp-sample-typing-input')?.focus();
  };
  w.finishFreeSampleTyping = finishSampleAttempt;

  if (!keydownBound) {
    keydownBound = true;
    document.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        const backdrop = getEl('rp-free-sample-modal');
        if (backdrop && backdrop.style.display !== 'none') {
          ev.preventDefault();
          closeFreeSampleModal();
        }
      }
    });
  }
}
