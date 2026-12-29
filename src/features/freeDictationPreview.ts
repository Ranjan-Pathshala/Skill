/**
 * Lazy-loaded 30-second Audio Dictation Preview Modal.
 * Zero binary MP3 downloads and zero initial-bundle weight: imported dynamically on first click.
 */
import {
  DICTATION_PREVIEW_PASSAGES,
  DICTATION_PREVIEW_SECONDS,
  getDictationWordIntervalMs,
  getSpeechRateForDictationWpm,
  pickDictationVoice,
  splitDictationPreviewWords,
  type DictationPreviewLanguage,
  type DictationPreviewSpeed,
} from '../utils/freeSampleDictation.ts';
import { escapeHtmlAttr as escapePlain } from '../utils/htmlSafe.ts';

let activeLang: DictationPreviewLanguage = 'english';
let activeSpeed: DictationPreviewSpeed = 80;
let isPlaying = false;
let remainingSeconds = DICTATION_PREVIEW_SECONDS;
let currentWordIdx = -1;
let revealText = false;
let countdownTimer: number | null = null;
let wordPulseTimer: number | null = null;
let lastTriggerEl: HTMLElement | null = null;
let keydownBound = false;

function getEl<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function stopPlaybackTimers(): void {
  if (countdownTimer !== null) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (wordPulseTimer !== null) {
    window.clearInterval(wordPulseTimer);
    wordPulseTimer = null;
  }
}

function cancelSpeech(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore speech cancellation quirks on older browsers
  }
}

function stopPreview(resetClock = false): void {
  isPlaying = false;
  stopPlaybackTimers();
  cancelSpeech();
  if (resetClock) {
    remainingSeconds = DICTATION_PREVIEW_SECONDS;
    currentWordIdx = -1;
  }
  updatePreviewUI();
}

function updatePreviewUI(): void {
  const spec = DICTATION_PREVIEW_PASSAGES[activeLang];
  const words = splitDictationPreviewWords(spec.text);

  const stdEl = getEl('rp-dict-preview-standard');
  const timeEl = getEl('rp-dict-preview-timer');
  const progressEl = getEl('rp-dict-preview-progress-bar');
  const statusEl = getEl('rp-dict-preview-status');
  const playBtn = getEl<HTMLButtonElement>('rp-dict-preview-play-btn');
  const textBtn = getEl<HTMLButtonElement>('rp-dict-preview-text-btn');
  const transcriptBox = getEl('rp-dict-preview-transcript');
  const wordCounterEl = getEl('rp-dict-preview-word-count');

  if (stdEl) stdEl.textContent = spec.examStandard;
  if (timeEl) timeEl.textContent = `${remainingSeconds}s`;
  if (progressEl) {
    const pct = Math.max(0, Math.min(100, ((DICTATION_PREVIEW_SECONDS - remainingSeconds) / DICTATION_PREVIEW_SECONDS) * 100));
    progressEl.style.width = `${pct}%`;
  }
  if (wordCounterEl) {
    const shownCount = Math.min(words.length, Math.max(0, currentWordIdx + 1));
    wordCounterEl.textContent = `${shownCount} / ${words.length} words`;
  }
  if (statusEl) {
    if (isPlaying) {
      statusEl.textContent = `Dictating at ${activeSpeed} WPM — write shorthand outlines as you listen.`;
    } else if (remainingSeconds <= 0) {
      statusEl.textContent = 'Preview finished. Reveal the passage below to compare your outlines.';
    } else {
      statusEl.textContent = 'Choose language & speed, then press Play to hear a 30-second live dictation.';
    }
  }
  if (playBtn) {
    playBtn.innerHTML = isPlaying
      ? '<i class="fa-solid fa-stop" aria-hidden="true"></i> Stop Preview'
      : (remainingSeconds <= 0
          ? '<i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Replay 30s Preview'
          : '<i class="fa-solid fa-play" aria-hidden="true"></i> Play 30s Preview');
  }
  if (textBtn) {
    textBtn.innerHTML = revealText
      ? '<i class="fa-solid fa-eye-slash" aria-hidden="true"></i> Hide Passage'
      : '<i class="fa-solid fa-eye" aria-hidden="true"></i> Reveal Passage';
  }
  if (transcriptBox) {
    transcriptBox.style.display = revealText ? 'block' : 'none';
    if (revealText) {
      transcriptBox.innerHTML = words
        .map((w, idx) => (idx === currentWordIdx && isPlaying ? `<span class="rp-sample-word-active">${escapePlain(w)}</span>` : `<span>${escapePlain(w)}</span>`))
        .join(' ');
    }
  }

  document.querySelectorAll<HTMLButtonElement>('.rp-dict-lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.dictLang === activeLang);
  });
  document.querySelectorAll<HTMLButtonElement>('.rp-dict-speed-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.dictSpeed) === activeSpeed);
  });
}

function startPreviewPlayback(): void {
  const spec = DICTATION_PREVIEW_PASSAGES[activeLang];
  const words = splitDictationPreviewWords(spec.text);
  stopPlaybackTimers();
  cancelSpeech();

  remainingSeconds = DICTATION_PREVIEW_SECONDS;
  currentWordIdx = 0;
  isPlaying = true;
  const startedAt = Date.now();
  const intervalMs = getDictationWordIntervalMs(activeSpeed);

  // Use native browser SpeechSynthesis when available (zero extra audio download)
  let spokeWithTts = false;
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined') {
      const utt = new SpeechSynthesisUtterance(spec.text);
      utt.lang = activeLang === 'hindi' ? 'hi-IN' : 'en-IN';
      utt.rate = getSpeechRateForDictationWpm(activeSpeed);
      const voice = pickDictationVoice(window.speechSynthesis.getVoices() || [], activeLang);
      if (voice) utt.voice = voice;
      utt.onend = () => {
        if (isPlaying) {
          remainingSeconds = 0;
          currentWordIdx = Math.max(0, words.length - 1);
          stopPreview(false);
        }
      };
      utt.onerror = () => {
        // Keep timed visual pace running gracefully even if OS speech voice is unavailable
      };
      window.speechSynthesis.speak(utt);
      spokeWithTts = true;
    }
  } catch {
    spokeWithTts = false;
  }

  const noticeEl = getEl('rp-dict-preview-voice-note');
  if (noticeEl) {
    noticeEl.textContent = spokeWithTts
      ? 'Uses your device voice engine so it starts instantly with zero audio download.'
      : 'Device voice unavailable in this browser — following live timed dictation pace visually.';
  }

  wordPulseTimer = window.setInterval(() => {
    if (!isPlaying) return;
    if (currentWordIdx < words.length - 1) {
      currentWordIdx += 1;
      updatePreviewUI();
    }
  }, intervalMs);

  countdownTimer = window.setInterval(() => {
    if (!isPlaying) return;
    const elapsedSec = Math.floor((Date.now() - startedAt) / 1000);
    remainingSeconds = Math.max(0, DICTATION_PREVIEW_SECONDS - elapsedSec);
    if (remainingSeconds <= 0) {
      stopPreview(false);
      return;
    }
    updatePreviewUI();
  }, 250);

  updatePreviewUI();
}

function ensureDictationModalMounted(): HTMLElement | null {
  let backdrop = getEl('rp-free-dictation-modal');
  if (backdrop) return backdrop;

  backdrop = document.createElement('div');
  backdrop.id = 'rp-free-dictation-modal';
  backdrop.className = 'rp-sample-modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'rp-dict-preview-title');
  backdrop.setAttribute('data-rp-click', 'close-free-dictation-preview');
  backdrop.setAttribute('data-rp-arg', 'backdrop');
  backdrop.style.display = 'none';
  backdrop.innerHTML = `
    <div class="rp-sample-modal-card">
      <div class="rp-sample-modal-head">
        <div>
          <div class="rp-sample-modal-kicker">No Login Required · 30-Second Audio Preview</div>
          <h3 id="rp-dict-preview-title" class="rp-sample-modal-title">Shorthand Dictation Preview</h3>
          <div id="rp-dict-preview-standard" class="rp-sample-standard-label"></div>
        </div>
        <button type="button" class="rp-sample-close-btn" data-rp-click="close-free-dictation-preview" aria-label="Close dictation preview">&times;</button>
      </div>

      <div class="rp-sample-controls-row">
        <div class="rp-sample-lang-switch" role="tablist" aria-label="Dictation language">
          <button type="button" class="rp-sample-lang-btn rp-dict-lang-btn active" data-dict-lang="english" data-rp-click="switch-dictation-preview-lang" data-rp-arg="english">English</button>
          <button type="button" class="rp-sample-lang-btn rp-dict-lang-btn" data-dict-lang="hindi" data-rp-click="switch-dictation-preview-lang" data-rp-arg="hindi">Hindi</button>
        </div>
        <div class="rp-sample-lang-switch" role="group" aria-label="Dictation speed">
          <button type="button" class="rp-sample-lang-btn rp-dict-speed-btn" data-dict-speed="60" data-rp-click="switch-dictation-preview-speed" data-rp-arg="60">60 WPM</button>
          <button type="button" class="rp-sample-lang-btn rp-dict-speed-btn active" data-dict-speed="80" data-rp-click="switch-dictation-preview-speed" data-rp-arg="80">80 WPM</button>
          <button type="button" class="rp-sample-lang-btn rp-dict-speed-btn" data-dict-speed="100" data-rp-click="switch-dictation-preview-speed" data-rp-arg="100">100 WPM</button>
        </div>
      </div>

      <div class="rp-dict-player-box">
        <div class="rp-dict-player-top">
          <div id="rp-dict-preview-status" class="rp-dict-status-text"></div>
          <div class="rp-dict-timer-meta">
            <span id="rp-dict-preview-word-count" class="mono-num">0 words</span>
            <strong id="rp-dict-preview-timer" class="mono-num">30s</strong>
          </div>
        </div>
        <div class="rp-dict-progress-track" aria-hidden="true">
          <div id="rp-dict-preview-progress-bar" class="rp-dict-progress-fill"></div>
        </div>
        <div id="rp-dict-preview-voice-note" class="rp-sample-helper-hint">Uses your device voice engine so it starts instantly with zero audio download.</div>
      </div>

      <div class="rp-sample-footer-actions">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" id="rp-dict-preview-play-btn" class="btn btn-primary btn-sm" data-rp-click="toggle-dictation-preview-play"></button>
          <button type="button" id="rp-dict-preview-text-btn" class="btn btn-secondary btn-sm" data-rp-click="toggle-dictation-preview-text"></button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-rp-click="reset-dictation-preview">
          <i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Reset
        </button>
      </div>

      <div id="rp-dict-preview-transcript" class="rp-sample-passage-box" style="display:none; margin-top:12px;"></div>

      <div class="rp-sample-result-actions" style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">
        <button type="button" class="btn btn-secondary btn-sm" data-rp-click="open-free-sample-test">
          <i class="fa-solid fa-keyboard" aria-hidden="true"></i> Try 60s Typing Test
        </button>
        <button type="button" class="btn btn-primary btn-sm" data-rp-click="sample-go-signup">
          <i class="fa-solid fa-user-plus" aria-hidden="true"></i> Create Free Account
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  if (!keydownBound) {
    keydownBound = true;
    document.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        const el = getEl('rp-free-dictation-modal');
        if (el && el.style.display !== 'none') {
          ev.preventDefault();
          closeDictationPreviewModal();
        }
      }
    });
  }

  return backdrop;
}

export function openDictationPreviewModal(triggerEl?: HTMLElement | null): void {
  const backdrop = ensureDictationModalMounted();
  if (!backdrop) return;
  lastTriggerEl = triggerEl || (document.activeElement as HTMLElement | null);
  stopPreview(true);
  backdrop.style.display = 'flex';
  document.body.classList.add('rp-modal-scroll-locked');
  updatePreviewUI();
  window.setTimeout(() => {
    getEl<HTMLButtonElement>('rp-dict-preview-play-btn')?.focus();
  }, 40);
}

export function closeDictationPreviewModal(): void {
  const hadPlayed = currentWordIdx > 0 || remainingSeconds < DICTATION_PREVIEW_SECONDS;
  stopPreview(true);
  if (hadPlayed) {
    try {
      window.localStorage.setItem('rp_pending_trial_sample_v1', JSON.stringify({
        mode: 'dictation',
        language: activeLang,
        netWpm: activeSpeed,
        accuracyPct: 0,
        examStandard: `Dictation Preview (${activeSpeed} WPM)`,
        capturedAt: new Date().toISOString(),
      }));
    } catch {
      // ignore storage errors
    }
  }
  const backdrop = getEl('rp-free-dictation-modal');
  if (backdrop) backdrop.style.display = 'none';
  document.body.classList.remove('rp-modal-scroll-locked');
  if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
    lastTriggerEl.focus();
  }
}

export function switchDictationPreviewLang(lang: string): void {
  activeLang = lang === 'hindi' ? 'hindi' : 'english';
  stopPreview(true);
}

export function switchDictationPreviewSpeed(speed: string | number): void {
  const n = Number(speed);
  activeSpeed = n === 60 || n === 100 ? n : 80;
  stopPreview(true);
}

export function toggleDictationPreviewPlay(): void {
  if (isPlaying) {
    stopPreview(false);
    return;
  }
  startPreviewPlayback();
}

export function resetDictationPreview(): void {
  stopPreview(true);
}

export function toggleDictationPreviewText(): void {
  revealText = !revealText;
  updatePreviewUI();
}
