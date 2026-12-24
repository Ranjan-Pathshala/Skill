/**
 * RP Skill & Ranjan Pathshala — Student Portal Enhancements (2026)
 * Implements ONLY the requested 6 portal tab items:
 *   #5  Live Tests — Post-Exam Percentile & Speed Distribution Graph
 *   #6  Live Tests — Pre-Exam Hardware & Network Check
 *   #9  Typing Test — Ambient Exam Hall Sound Option
 *   #20 CBT Test — Question Timer Breakdown (post-exam review)
 *   #22 Batch Leaderboard — Most Improved Rank Badge
 *   #24 Books & Buy Plans — Bundle Comparison & EMI/Installment Preview
 * Plus User-Configurable Audio Pitch (-12..+12 semitones) & Voice Volume/Boost (0%..300%)
 * for both uploaded HTML5 audio and YouTube iframe audio.
 */

import { esc, toast } from './suiteShared.js';

const FX_STORAGE_KEY = 'rp_audio_voice_fx_v1';
const TYPING_HALL_STORAGE_KEY = 'rp_typing_hall_sound_v1';

// ===========================================================================
// AUDIO PITCH & VOLUME BOOST STUDIO (HTML5 Uploaded Audio + YouTube Audio)
// ===========================================================================

const DEFAULT_FX = {
  pitchSemitones: 0,     // -12 to +12
  volumePercent: 100,    // 0 to 300 (HTML5 GainNode boost); YouTube caps at 100
  muted: false,
  preservePitchLock: true // true = use Web Audio pitch shifter / preserve pitch; false = speed-coupled pitch
};

const mediaGraphCache = new WeakMap();

export function getAudioVoiceFxPrefs() {
  try {
    const raw = localStorage.getItem(FX_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FX };
    const p = JSON.parse(raw);
    return {
      pitchSemitones: Math.max(-12, Math.min(12, Number(p.pitchSemitones ?? 0))),
      volumePercent: Math.max(0, Math.min(300, Number(p.volumePercent ?? 100))),
      muted: Boolean(p.muted),
      preservePitchLock: p.preservePitchLock !== false
    };
  } catch {
    return { ...DEFAULT_FX };
  }
}

let _studentFxSyncTimer = null;
let _studentFxHydratedUid = '';
let _studentFxLastLocalEditMs = 0;
const _fxGuardBoundElements = new WeakSet();

function scheduleStudentFxCloudSync() {
  if (typeof window === 'undefined' || typeof window.apiCall !== 'function') return;
  const uid = String(window.portalState?.currentUser?.userId || window.portalState?.currentUser?.UserID || '').trim();
  if (!uid) return;
  clearTimeout(_studentFxSyncTimer);
  _studentFxSyncTimer = setTimeout(() => {
    try {
      const fxRaw = localStorage.getItem(FX_STORAGE_KEY);
      const hallRaw = localStorage.getItem(TYPING_HALL_STORAGE_KEY);
      const payload = {};
      if (fxRaw) payload.audioVoiceFx = JSON.parse(fxRaw);
      if (hallRaw) payload.typingHallSound = JSON.parse(hallRaw);
      if (Object.keys(payload).length > 0) {
        window.apiCall('saveStudentFxPrefs', payload, true).catch(() => {});
      }
    } catch {}
  }, 850);
}

export async function hydrateStudentEnhancementPrefsFromCloud() {
  if (typeof window === 'undefined' || typeof window.apiCall !== 'function') return;
  const uid = String(window.portalState?.currentUser?.userId || window.portalState?.currentUser?.UserID || '').trim();
  if (!uid || _studentFxHydratedUid === uid) return;
  _studentFxHydratedUid = uid;
  const startLocalEditMs = _studentFxLastLocalEditMs;
  try {
    const res = await window.apiCall('getStudentFxPrefs', {}, true);
    if (res && res.success && res.prefs && typeof res.prefs === 'object') {
      // Never overwrite a user's active local boost/pitch adjustment made before or during hydration
      if (res.prefs.audioVoiceFx && typeof res.prefs.audioVoiceFx === 'object' && _studentFxLastLocalEditMs === startLocalEditMs) {
        localStorage.setItem(FX_STORAGE_KEY, JSON.stringify(res.prefs.audioVoiceFx));
        if (typeof window.applyAudioVoiceFxToAllPlayers === 'function') window.applyAudioVoiceFxToAllPlayers();
      }
      if (res.prefs.typingHallSound && typeof res.prefs.typingHallSound === 'object') {
        localStorage.setItem(TYPING_HALL_STORAGE_KEY, JSON.stringify(res.prefs.typingHallSound));
      }
    }
  } catch {}
}

window.hydrateStudentEnhancementPrefsFromCloud = hydrateStudentEnhancementPrefsFromCloud;

function saveAudioVoiceFxPrefs(next) {
  _studentFxLastLocalEditMs = Date.now();
  try {
    localStorage.setItem(FX_STORAGE_KEY, JSON.stringify(next));
    scheduleStudentFxCloudSync();
  } catch {}
}

window.getAudioVoiceFxPrefs = getAudioVoiceFxPrefs;

function sendYtCmd(func, args = []) {
  const frames = [
    document.getElementById('hidden-youtube-audio'),
    document.getElementById('stenoshala-youtube-audio')
  ];
  frames.forEach((f) => {
    if (f && f.contentWindow) {
      try {
        f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
      } catch {}
    }
  });
}

/**
 * Dual-tap delay-line real-time pitch shifter node using Web Audio API.
 * Shifts pitch independently of playbackRate on CORS-accessible HTML5 audio.
 */
function createPitchShiftBus(ctx) {
  const input = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const output = ctx.createGain();

  const delayA = ctx.createDelay(0.2);
  const delayB = ctx.createDelay(0.2);
  const gainA = ctx.createGain();
  const gainB = ctx.createGain();

  // Build Hann window & sawtooth ramp buffers (grain = 80ms)
  const sampleRate = ctx.sampleRate || 44100;
  const grainSec = 0.08;
  const bufLen = Math.max(1024, Math.floor(sampleRate * 0.5));
  const rampBufA = ctx.createBuffer(1, bufLen, sampleRate);
  const rampBufB = ctx.createBuffer(1, bufLen, sampleRate);
  const winBufA = ctx.createBuffer(1, bufLen, sampleRate);
  const winBufB = ctx.createBuffer(1, bufLen, sampleRate);

  const rA = rampBufA.getChannelData(0);
  const rB = rampBufB.getChannelData(0);
  const wA = winBufA.getChannelData(0);
  const wB = winBufB.getChannelData(0);

  for (let i = 0; i < bufLen; i++) {
    const phA = i / bufLen;
    const phB = (phA + 0.5) % 1;
    rA[i] = phA * grainSec;
    rB[i] = phB * grainSec;
    wA[i] = 0.5 * (1 - Math.cos(2 * Math.PI * phA));
    wB[i] = 0.5 * (1 - Math.cos(2 * Math.PI * phB));
  }

  let lfoRateA = null;
  let lfoRateB = null;
  let lfoWinA = null;
  let lfoWinB = null;

  input.connect(dry);
  dry.connect(output);

  input.connect(delayA);
  input.connect(delayB);
  delayA.connect(gainA);
  delayB.connect(gainB);
  gainA.connect(wet);
  gainB.connect(wet);
  wet.connect(output);

  dry.gain.value = 1;
  wet.gain.value = 0;

  let activeDirection = 0;
  const stopLfos = () => {
    [lfoRateA, lfoRateB, lfoWinA, lfoWinB].forEach((n) => {
      if (n) {
        try { n.stop(); n.disconnect(); } catch {}
      }
    });
    lfoRateA = lfoRateB = lfoWinA = lfoWinB = null;
  };

  const setSemitones = (semitones) => {
    const st = Math.max(-12, Math.min(12, Number(semitones || 0)));
    if (Math.abs(st) < 0.05) {
      dry.gain.value = 1;
      wet.gain.value = 0;
      stopLfos();
      activeDirection = 0;
      return;
    }

    const ratio = Math.pow(2, st / 12);
    const freq = Math.abs(1 - ratio) / grainSec;
    const needDir = ratio > 1 ? 1 : -1;

    if (activeDirection !== needDir || !lfoRateA) {
      stopLfos();
      // Rebuild direction ramp
      for (let i = 0; i < bufLen; i++) {
        const phA = i / bufLen;
        const phB = (phA + 0.5) % 1;
        if (needDir > 0) {
          rA[i] = (1 - phA) * grainSec;
          rB[i] = (1 - phB) * grainSec;
        } else {
          rA[i] = phA * grainSec;
          rB[i] = phB * grainSec;
        }
      }

      const startSrc = (buf, dest) => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.playbackRate.value = Math.max(0.05, Math.min(80, freq * (bufLen / sampleRate)));
        src.connect(dest);
        src.start();
        return src;
      };
      lfoRateA = startSrc(rampBufA, delayA.delayTime);
      lfoRateB = startSrc(rampBufB, delayB.delayTime);
      lfoWinA = startSrc(winBufA, gainA.gain);
      lfoWinB = startSrc(winBufB, gainB.gain);
      activeDirection = needDir;
    } else {
      const rateVal = Math.max(0.05, Math.min(80, freq * (bufLen / sampleRate)));
      [lfoRateA, lfoRateB, lfoWinA, lfoWinB].forEach((n) => {
        if (n) n.playbackRate.value = rateVal;
      });
    }

    dry.gain.value = 0;
    wet.gain.value = 1;
  };

  return { input, output, setSemitones };
}

function ensureAudioGraph(audioEl) {
  if (!audioEl || !(audioEl instanceof HTMLMediaElement)) return null;
  if (mediaGraphCache.has(audioEl)) return mediaGraphCache.get(audioEl);
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  // Do not wrap opaque cross-origin media elements unless they allow CORS (avoids silent output)
  const srcAttr = String(audioEl.currentSrc || audioEl.src || audioEl.querySelector('source')?.src || '');
  const isCrossOrigin = /^https?:\/\//i.test(srcAttr) && !srcAttr.startsWith(window.location.origin) && !audioEl.crossOrigin;
  if (isCrossOrigin) {
    return { corsBlocked: true };
  }

  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(audioEl);
    const pitchBus = createPitchShiftBus(ctx);
    const gainNode = ctx.createGain();
    source.connect(pitchBus.input);
    pitchBus.output.connect(gainNode);
    gainNode.connect(ctx.destination);
    const node = { ctx, source, pitchBus, gainNode, corsBlocked: false };
    // Keep boost gain locked whenever the browser resumes/suspends the AudioContext
    if (typeof ctx.addEventListener === 'function') {
      ctx.addEventListener('statechange', () => {
        if (ctx.state === 'running') {
          const p = getAudioVoiceFxPrefs();
          const v = p.muted ? 0 : Math.max(0, Math.min(3, p.volumePercent / 100));
          try { gainNode.gain.setValueAtTime(v, ctx.currentTime); } catch { gainNode.gain.value = v; }
        }
      });
    }
    mediaGraphCache.set(audioEl, node);
    return node;
  } catch {
    return { corsBlocked: true };
  }
}

export function applyAudioVoiceFxToAllPlayers(customPrefs) {
  const prefs = customPrefs || getAudioVoiceFxPrefs();
  const volNorm = prefs.muted ? 0 : Math.max(0, Math.min(3, prefs.volumePercent / 100));
  const audioIds = ['universal-audio-player', 'active-audio-exam-player', 'stenoshala-dictation-audio'];
  let html5CorsNote = false;
  let foundHtml5 = false;

  audioIds.forEach((id) => {
    const el = document.getElementById(id);
    if (!el || el.dataset.useTtsFallback === 'true') return;
    foundHtml5 = true;
    const preserve = Boolean(prefs.preservePitchLock);
    try {
      if ('preservesPitch' in el) el.preservesPitch = preserve;
      if ('mozPreservesPitch' in el) el.mozPreservesPitch = preserve;
      if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = preserve;
    } catch {}

    if (!_fxGuardBoundElements.has(el)) {
      _fxGuardBoundElements.add(el);
      const enforceLockedFx = () => {
        try { applyAudioVoiceFxToAllPlayers(); } catch {}
      };
      ['play', 'playing', 'canplay', 'loadedmetadata', 'volumechange'].forEach((evName) => {
        el.addEventListener(evName, () => {
          if (el.dataset.rpEnforcingFx === 'true') return;
          if (evName === 'volumechange') {
            const p = getAudioVoiceFxPrefs();
            if (p.volumePercent > 100 && !p.muted && (el.volume < 0.99 || el.muted)) {
              enforceLockedFx();
            }
            return;
          }
          enforceLockedFx();
        });
      });
    }

    const graph = ensureAudioGraph(el);
    if (graph && !graph.corsBlocked) {
      if (graph.ctx.state === 'suspended') {
        graph.ctx.resume().catch(() => {});
      }
      el.dataset.rpEnforcingFx = 'true';
      try {
        el.muted = false;
        el.volume = 1;
        try {
          graph.gainNode.gain.setValueAtTime(volNorm, graph.ctx.currentTime);
        } catch {
          graph.gainNode.gain.value = volNorm;
        }
        graph.pitchBus.setSemitones(preserve ? prefs.pitchSemitones : 0);
      } finally {
        setTimeout(() => { try { delete el.dataset.rpEnforcingFx; } catch {} }, 60);
      }
    } else {
      html5CorsNote = true;
      el.dataset.rpEnforcingFx = 'true';
      try {
        el.muted = Boolean(prefs.muted);
        el.volume = Math.max(0, Math.min(1, prefs.volumePercent / 100));
      } finally {
        setTimeout(() => { try { delete el.dataset.rpEnforcingFx; } catch {} }, 60);
      }
    }
  });

  // YouTube iframe controls (native cap 0–100%, mute/unmute)
  const hasYt = Boolean(document.getElementById('stenoshala-youtube-audio') || document.getElementById('hidden-youtube-audio'));
  if (hasYt) {
    const ytVol = Math.max(0, Math.min(100, Math.round(prefs.volumePercent)));
    if (prefs.muted || ytVol === 0) sendYtCmd('mute', []);
    else {
      sendYtCmd('unMute', []);
      sendYtCmd('setVolume', [ytVol]);
    }
  }

  // Update all mounted FX UI readouts
  document.querySelectorAll('[data-rp-fx-pitch-label]').forEach((el) => {
    const v = prefs.pitchSemitones;
    el.textContent = `${v > 0 ? '+' : ''}${v} st`;
  });
  document.querySelectorAll('[data-rp-fx-vol-label]').forEach((el) => {
    el.textContent = prefs.muted ? 'Muted' : `${Math.round(prefs.volumePercent)}%`;
  });
  document.querySelectorAll('[data-rp-fx-pitch-slider]').forEach((el) => {
    if (Number(el.value) !== prefs.pitchSemitones) el.value = String(prefs.pitchSemitones);
  });
  document.querySelectorAll('[data-rp-fx-vol-slider]').forEach((el) => {
    if (Number(el.value) !== prefs.volumePercent) el.value = String(prefs.volumePercent);
  });
  document.querySelectorAll('[data-rp-fx-lock-chk]').forEach((el) => {
    el.checked = Boolean(prefs.preservePitchLock);
  });
  document.querySelectorAll('[data-rp-fx-note]').forEach((el) => {
    if (hasYt && !foundHtml5) {
      el.textContent = 'YouTube audio supports 0–100% volume & mute. Browser CORS blocks >100% boost or independent pitch shift on cross-origin YouTube iframes.';
    } else if (html5CorsNote) {
      el.textContent = 'External stream without CORS headers: volume capped at 100%. Uncheck "Keep Pitch Lock" for speed-coupled pitch.';
    } else {
      el.textContent = 'Full studio control active: pitch shifts independently of dictation WPM, volume boosts up to 300%.';
    }
  });
}

window.applyAudioVoiceFxToAllPlayers = applyAudioVoiceFxToAllPlayers;

window.setAudioFxPitch = function (val) {
  const next = { ...getAudioVoiceFxPrefs(), pitchSemitones: Math.max(-12, Math.min(12, Number(val || 0))) };
  saveAudioVoiceFxPrefs(next);
  applyAudioVoiceFxToAllPlayers(next);
};

window.setAudioFxVolume = function (val) {
  const v = Math.max(0, Math.min(300, Number(val ?? 100)));
  const next = { ...getAudioVoiceFxPrefs(), volumePercent: v, muted: v === 0 };
  saveAudioVoiceFxPrefs(next);
  applyAudioVoiceFxToAllPlayers(next);
};

window.toggleAudioFxMute = function () {
  const cur = getAudioVoiceFxPrefs();
  const next = { ...cur, muted: !cur.muted };
  saveAudioVoiceFxPrefs(next);
  applyAudioVoiceFxToAllPlayers(next);
};

window.toggleAudioFxPitchLock = function (checked) {
  const next = { ...getAudioVoiceFxPrefs(), preservePitchLock: Boolean(checked) };
  saveAudioVoiceFxPrefs(next);
  applyAudioVoiceFxToAllPlayers(next);
};

window.resetAudioVoiceFx = function () {
  saveAudioVoiceFxPrefs({ ...DEFAULT_FX });
  applyAudioVoiceFxToAllPlayers({ ...DEFAULT_FX });
  toast('Audio pitch & volume reset to defaults.');
};

export function buildAudioVoiceFxControlHtml(isYouTube = false) {
  const p = getAudioVoiceFxPrefs();
  return `
    <div class="rp-audio-fx-studio" style="margin-top:8px; padding:10px 12px; border-radius:10px; background:var(--background); border:1px solid var(--border); display:flex; flex-direction:column; gap:8px; font-size:11.5px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <span style="font-weight:800; color:var(--secondary);"><i class="fa-solid fa-sliders" style="color:var(--primary);"></i> Voice Pitch &amp; Volume Boost</span>
        <div style="display:flex; gap:5px; align-items:center;">
          <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 7px; font-size:10.5px;" onclick="window.toggleAudioFxMute()">${p.muted ? 'Unmute' : 'Mute'}</button>
          <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 7px; font-size:10.5px;" onclick="window.resetAudioVoiceFx()">Reset</button>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(185px, 1fr)); gap:10px; align-items:center;">
        <label style="display:flex; flex-direction:column; gap:3px; margin:0;">
          <span style="display:flex; justify-content:space-between; font-weight:700; color:var(--secondary);">
            <span>Pitch Shift</span>
            <strong data-rp-fx-pitch-label style="color:var(--primary);">${p.pitchSemitones > 0 ? '+' : ''}${p.pitchSemitones} st</strong>
          </span>
          <input type="range" data-rp-fx-pitch-slider min="-12" max="12" step="1" value="${p.pitchSemitones}" oninput="window.setAudioFxPitch(this.value)" style="width:100%; accent-color:var(--primary);">
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            ${[-4, -2, 0, 2, 4].map((v) => `<button type="button" class="btn btn-secondary btn-sm" style="padding:1px 6px; font-size:10px;" onclick="window.setAudioFxPitch(${v})">${v > 0 ? '+' : ''}${v}</button>`).join('')}
          </div>
        </label>
        <label style="display:flex; flex-direction:column; gap:3px; margin:0;">
          <span style="display:flex; justify-content:space-between; font-weight:700; color:var(--secondary);">
            <span>Voice Volume / Boost</span>
            <strong data-rp-fx-vol-label style="color:#059669;">${p.muted ? 'Muted' : `${p.volumePercent}%`}</strong>
          </span>
          <input type="range" data-rp-fx-vol-slider min="0" max="${isYouTube ? 100 : 300}" step="5" value="${isYouTube ? Math.min(100, p.volumePercent) : p.volumePercent}" oninput="window.setAudioFxVolume(this.value)" style="width:100%; accent-color:#059669;">
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            ${(isYouTube ? [25, 50, 75, 100] : [50, 100, 150, 200, 300]).map((v) => `<button type="button" class="btn btn-secondary btn-sm" style="padding:1px 6px; font-size:10px;" onclick="window.setAudioFxVolume(${v})">${v}%</button>`).join('')}
          </div>
        </label>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <label style="display:inline-flex; gap:5px; align-items:center; margin:0; font-size:11px; color:var(--secondary); cursor:pointer;">
          <input type="checkbox" data-rp-fx-lock-chk ${p.preservePitchLock ? 'checked' : ''} onchange="window.toggleAudioFxPitchLock(this.checked)">
          Keep Pitch Lock (decouple pitch from speed)
        </label>
        <span data-rp-fx-note style="font-size:10.5px; color:var(--text-muted);">
          ${isYouTube ? 'YouTube audio supports 0–100% volume & mute. Browser CORS blocks >100% boost or independent pitch shift on cross-origin YouTube iframes.' : 'Full studio control active: pitch shifts independently of dictation WPM, volume boosts up to 300%.'}
        </span>
      </div>
    </div>
  `;
}

function injectAudioFxBarsIfNeeded() {
  const dictCard = document.getElementById('rp-dictation-player-card');
  if (dictCard && !dictCard.querySelector('.rp-audio-fx-studio')) {
    const isYt = Boolean(document.getElementById('stenoshala-youtube-audio'));
    const wrap = document.createElement('div');
    wrap.innerHTML = buildAudioVoiceFxControlHtml(isYt);
    dictCard.appendChild(wrap.firstElementChild);
    applyAudioVoiceFxToAllPlayers();
  }
  const lectureCard = document.querySelector('.rp-audio-only-card');
  if (lectureCard && !lectureCard.querySelector('.rp-audio-fx-studio')) {
    const isYt = Boolean(document.getElementById('hidden-youtube-audio'));
    const wrap = document.createElement('div');
    wrap.innerHTML = buildAudioVoiceFxControlHtml(isYt);
    lectureCard.appendChild(wrap.firstElementChild);
    applyAudioVoiceFxToAllPlayers();
  }
}

// ===========================================================================
// #5 LIVE TESTS — POST-EXAM PERCENTILE & SPEED DISTRIBUTION GRAPH
// ===========================================================================
window.openLiveTestDistributionModal = function (liveTestId) {
  const ltId = String(liveTestId || '').trim();
  const ltList = typeof window.getScheduledLiveTestsList === 'function' ? window.getScheduledLiveTestsList() : [];
  const ltObj = ltId ? ltList.find((x) => x && String(x.id) === ltId) : null;
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const isCbt = Boolean(ltObj && (
    typeof window.normalizeLiveTestCategoryKey === 'function'
      ? window.normalizeLiveTestCategoryKey(ltObj.category || ltObj.type, ltObj) === 'cbttest'
      : String(ltObj.category || '').toLowerCase() === 'cbttest'
  ));

  let rows = [];
  let myVal = 0;
  let hasMyAttempt = false;
  if (ltId && ltObj && typeof window._collectLiveTestParticipantsAndUserStatus === 'function') {
    const status = window._collectLiveTestParticipantsAndUserStatus(ltObj);
    rows = Array.isArray(status?.participants) ? status.participants : [];
    if (status?.attempted && status.userRecord) {
      hasMyAttempt = true;
      myVal = isCbt
        ? Number(status.userRecord._m ?? status.userRecord.MarksObtained ?? status.userRecord.marksObtained ?? 0)
        : Number(status.userRecord._w ?? status.userRecord.NetSpeed ?? status.userRecord.netSpeed ?? 0);
    }
  } else {
    const history = Array.isArray(window.portalState?.allTestHistoryList) ? window.portalState.allTestHistoryList : [];
    const myUid = String(window.portalState?.currentUser?.userId || '').toLowerCase();
    rows = ltId
      ? history.filter((h) => String(h.liveTestId || h.LiveTestID || h.LiveTestId || '') === ltId)
      : (myUid ? history.filter((h) => String(h.userId || h.UserID || '').toLowerCase() === myUid) : []);
    const myRow = rows.find((r) => String(r.userId || r.UserID || '').toLowerCase() === myUid) || rows[0];
    if (myRow) {
      hasMyAttempt = true;
      myVal = Number(myRow?.netSpeed ?? myRow?.NetSpeed ?? myRow?._w ?? 0);
    }
  }

  // Strictly avoid leaking unrelated practice tests into a specific Live Test analytics graph
  const values = rows
    .map((r) => isCbt
      ? Number(r._m ?? r.MarksObtained ?? r.marksObtained ?? NaN)
      : Number(r._w ?? r.netSpeed ?? r.NetSpeed ?? r.wpm ?? NaN))
    .filter((n) => Number.isFinite(n) && (isCbt ? n >= 0 : n > 0));
  if (!Number.isFinite(myVal)) myVal = 0;

  let modal = document.getElementById('rp-lt-dist-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'rp-lt-dist-modal';
    modal.style.cssText = 'position:fixed; inset:0; z-index:9998; background:rgba(15,23,42,0.58); display:flex; align-items:center; justify-content:center; padding:16px;';
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
    document.body.appendChild(modal);
  }

  const unit = isCbt ? 'Marks' : 'WPM';
  const maxScoreRef = isCbt
    ? Math.max(10, Number(ltObj?.totalMarks || 0), ...values, myVal)
    : 0;
  const buckets = isCbt
    ? [0, 1, 2, 3, 4].map((i) => {
        const lo = Math.round((maxScoreRef * i) / 5);
        const hi = i === 4 ? Math.ceil(maxScoreRef) : Math.max(lo, Math.round((maxScoreRef * (i + 1)) / 5) - (i < 4 ? 1 : 0));
        return { label: `${lo}–${hi}`, min: lo, max: i === 4 ? Infinity : hi + 0.999, count: 0 };
      })
    : [
        { label: '0–40', min: 0, max: 40, count: 0 },
        { label: '41–60', min: 40.001, max: 60, count: 0 },
        { label: '61–80', min: 60.001, max: 80, count: 0 },
        { label: '81–100', min: 80.001, max: 100, count: 0 },
        { label: '101–120', min: 100.001, max: 120, count: 0 },
        { label: '121+', min: 120.001, max: Infinity, count: 0 }
      ];
  values.forEach((s) => {
    const b = buckets.find((x) => s >= x.min && s <= x.max);
    if (b) b.count++;
  });
  const maxC = Math.max(1, ...buckets.map((b) => b.count));
  const below = values.filter((s) => s <= myVal).length;
  const percentile = values.length && hasMyAttempt ? Math.round((below / values.length) * 100) : 0;
  const modalTitle = ltObj ? `Post-Exam Distribution — ${esc(ltObj.title || 'Live Test')}` : 'Overall Percentile & Speed Distribution';

  modal.innerHTML = `<div style="width:min(600px, calc(100% - 16px)); max-height:92vh; overflow-y:auto; background:var(--surface); border:1px solid var(--border); border-radius:14px; padding:18px; box-shadow:0 24px 48px rgba(0,0,0,0.28); box-sizing:border-box;">
    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:12px;">
      <div style="flex:1 1 auto; min-width:0;">
        <div style="font-size:11px; font-weight:800; color:var(--primary); text-transform:uppercase;">Live Test Analytics</div>
        <h4 style="margin:2px 0 0; color:var(--secondary); overflow-wrap:anywhere;">${modalTitle}</h4>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" style="flex-shrink:0; white-space:nowrap;" onclick="document.getElementById('rp-lt-dist-modal').style.display='none'">✕ Close</button>
    </div>
    ${values.length === 0 ? `
      <div style="padding:28px 16px; text-align:center; background:var(--background); border:1px dashed var(--border); border-radius:10px; color:var(--text-muted); font-size:13px;">
        No evaluated attempts recorded for this ${ltObj ? 'Live Test' : 'analytics view'} yet.
      </div>
    ` : `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 92px), 1fr)); gap:8px; margin-bottom:14px;">
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:10.5px; color:var(--text-muted);">Participants</div><div style="font-size:18px; font-weight:800;">${values.length}</div></div>
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:10.5px; color:var(--text-muted);">Your ${isCbt ? 'Marks' : 'Speed'}</div><div style="font-size:18px; font-weight:800; color:var(--primary);">${hasMyAttempt ? `${myVal.toFixed(1)} ${unit}` : '—'}</div></div>
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:10.5px; color:var(--text-muted);">Percentile</div><div style="font-size:18px; font-weight:800; color:#059669;">${hasMyAttempt ? `${percentile}%ile` : '—'}</div></div>
      </div>
      <div style="display:flex; align-items:flex-end; gap:10px; height:150px; padding:12px; background:var(--background); border-radius:10px; border:1px solid var(--border);">
        ${buckets.map((b) => {
          const hPct = b.count === 0 ? 3 : Math.max(8, Math.round((b.count / maxC) * 100));
          const isMine = hasMyAttempt && myVal >= b.min && myVal <= b.max;
          return `<div style="flex:1; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%; gap:4px;">
            <span style="font-size:10.5px; font-weight:800; color:var(--secondary);">${b.count}</span>
            <div style="width:100%; height:${hPct}%; border-radius:6px 6px 2px 2px; background:${isMine ? 'linear-gradient(180deg, #059669, #10b981)' : (b.count === 0 ? 'rgba(148,163,184,0.28)' : 'linear-gradient(180deg, var(--primary), #60a5fa)')};" title="${b.label} ${unit}: ${b.count} students"></div>
            <span style="font-size:10px; color:${isMine ? '#059669' : 'var(--text-muted)'}; font-weight:${isMine ? '800' : '600'}; white-space:nowrap;">${b.label}</span>
          </div>`;
        }).join('')}
      </div>
      <div style="margin-top:8px; font-size:11px; color:var(--text-muted); text-align:center;">Green bar marks your ${isCbt ? 'marks' : 'speed'} bracket (${unit}).</div>
    `}
  </div>`;
  modal.style.display = 'flex';
};

// ===========================================================================
// #6 LIVE TESTS — PRE-EXAM HARDWARE & NETWORK CHECK
// ===========================================================================
window.openLivePreExamHardwareCheck = function () {
  let modal = document.getElementById('rp-hw-check-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'rp-hw-check-modal';
    modal.style.cssText = 'position:fixed; inset:0; z-index:9998; background:rgba(15,23,42,0.58); display:flex; align-items:center; justify-content:center; padding:16px;';
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
    document.body.appendChild(modal);
  }

  const online = navigator.onLine;
  modal.innerHTML = `<div style="width:min(520px, 95vw); background:var(--surface); border:1px solid var(--border); border-radius:14px; padding:20px; box-shadow:0 24px 48px rgba(0,0,0,0.28);">
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
      <div>
        <div style="font-size:11px; font-weight:800; color:#0284c7; text-transform:uppercase;">Live Exam Readiness</div>
        <h4 style="margin:2px 0 0; color:var(--secondary);">Pre-Exam Hardware &amp; Network Check</h4>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('rp-hw-check-modal').style.display='none'">Close</button>
    </div>
    <div style="display:flex; flex-direction:column; gap:10px; font-size:12.5px;">
      <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);">
        <span><i class="fa-solid fa-wifi" style="color:${online ? '#059669' : '#dc2626'};"></i> Network Connection</span>
        <strong id="rp-hw-net-status" style="color:${online ? '#059669' : '#dc2626'};">${online ? 'Online · Checking latency...' : 'Offline'}</strong>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);">
        <span><i class="fa-solid fa-volume-high" style="color:var(--primary);"></i> Audio Output (Speaker / Headphones)</span>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.rpPlayHwTestBeep()">Play Test Tone</button>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);">
        <span><i class="fa-solid fa-keyboard" style="color:#4f46e5;"></i> Keyboard Latency Check</span>
        <input type="text" id="rp-hw-key-inp" class="form-control" placeholder="Type any key here..." style="width:170px; margin:0; min-height:30px; font-size:12px;">
      </div>
      <div id="rp-hw-key-res" style="font-size:11.5px; color:var(--text-muted); padding:0 4px;">Press a key inside the box above to verify keyboard response.</div>
    </div>
  </div>`;
  modal.style.display = 'flex';

  const netEl = document.getElementById('rp-hw-net-status');
  if (online && netEl) {
    const t0 = performance.now();
    const pingCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const pingTimer = pingCtrl ? setTimeout(() => { try { pingCtrl.abort(); } catch (_e) {} }, 5000) : null;
    fetch('./manifest.json', { cache: 'no-store', ...(pingCtrl ? { signal: pingCtrl.signal } : {}) })
      .then(() => {
        const ms = Math.round(performance.now() - t0);
        netEl.textContent = `Connected (${ms} ms)`;
        netEl.style.color = ms < 350 ? '#059669' : '#d97706';
      })
      .catch(() => {
        netEl.textContent = 'Online (Ping restricted)';
        netEl.style.color = '#d97706';
      })
      .finally(() => {
        if (pingTimer) clearTimeout(pingTimer);
      });
  }

  let lastTs = 0;
  document.getElementById('rp-hw-key-inp')?.addEventListener('keydown', (e) => {
    const now = performance.now();
    const gap = lastTs ? `${Math.round(now - lastTs)} ms between keys` : 'First key registered!';
    lastTs = now;
    const res = document.getElementById('rp-hw-key-res');
    if (res) res.textContent = `✓ Key "${e.key}" detected · ${gap}`;
  });
};

window.rpPlayHwTestBeep = function () {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.value = 523.25;
    g.gain.value = 0.12;
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, 300);
    toast('Test tone played. Confirm you heard a clear chime.');
  } catch {
    toast('Audio output unavailable on this browser.');
  }
};

// ===========================================================================
// #9 TYPING TEST — AMBIENT EXAM HALL SOUND OPTION
// ===========================================================================
let typingAmbCtx = null;
let typingAmbGain = null;
let typingAmbTimer = null;

function getTypingHallPrefs() {
  try {
    const raw = localStorage.getItem(TYPING_HALL_STORAGE_KEY);
    if (!raw) return { enabled: false, profile: 'full_mix', volume: 0.35 };
    const p = JSON.parse(raw);
    return {
      enabled: Boolean(p.enabled),
      profile: p.profile || 'full_mix',
      volume: Math.max(0.05, Math.min(1, Number(p.volume ?? 0.35)))
    };
  } catch {
    return { enabled: false, profile: 'full_mix', volume: 0.35 };
  }
}

function stopTypingHallAmbience() {
  if (typingAmbTimer) { clearInterval(typingAmbTimer); typingAmbTimer = null; }
  if (typingAmbCtx) { try { typingAmbCtx.close(); } catch {} typingAmbCtx = null; typingAmbGain = null; }
}

function startTypingHallAmbience(prefs) {
  stopTypingHallAmbience();
  if (!prefs.enabled) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  try {
    typingAmbCtx = new Ctx();
    typingAmbGain = typingAmbCtx.createGain();
    typingAmbGain.gain.value = prefs.volume;
    typingAmbGain.connect(typingAmbCtx.destination);

    // Subtle fan / room air noise
    if (prefs.profile === 'full_mix' || prefs.profile === 'fan_hum') {
      const bufferSize = typingAmbCtx.sampleRate * 2;
      const noiseBuf = typingAmbCtx.createBuffer(1, bufferSize, typingAmbCtx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.25;
      const noise = typingAmbCtx.createBufferSource();
      noise.buffer = noiseBuf;
      noise.loop = true;
      const filter = typingAmbCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      const g = typingAmbCtx.createGain();
      g.gain.value = 0.2;
      noise.connect(filter);
      filter.connect(g);
      g.connect(typingAmbGain);
      noise.start();
    }

    // Soft distant keyboard ticks
    if (prefs.profile === 'full_mix' || prefs.profile === 'keys_only') {
      typingAmbTimer = setInterval(() => {
        if (!typingAmbCtx || !typingAmbGain) return;
        const osc = typingAmbCtx.createOscillator();
        const g = typingAmbCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = 900 + Math.random() * 1400;
        g.gain.value = 0.03;
        osc.connect(g);
        g.connect(typingAmbGain);
        osc.start();
        g.gain.exponentialRampToValueAtTime(0.0001, typingAmbCtx.currentTime + 0.025);
        osc.stop(typingAmbCtx.currentTime + 0.03);
      }, 170);
    }
  } catch {}
}

window.toggleTypingHallAmbience = function (enabled) {
  const prefs = { ...getTypingHallPrefs(), enabled: Boolean(enabled) };
  try { localStorage.setItem(TYPING_HALL_STORAGE_KEY, JSON.stringify(prefs)); } catch {}
  scheduleStudentFxCloudSync();
  startTypingHallAmbience(prefs);
  toast(prefs.enabled ? 'Typing Exam Hall ambience ON.' : 'Typing Exam Hall ambience OFF.');
};

window.updateTypingHallAmbience = function (field, val) {
  const cur = getTypingHallPrefs();
  const prefs = { ...cur, [field]: field === 'volume' ? Number(val) : val };
  try { localStorage.setItem(TYPING_HALL_STORAGE_KEY, JSON.stringify(prefs)); } catch {}
  scheduleStudentFxCloudSync();
  if (prefs.enabled) startTypingHallAmbience(prefs);
};

function mountTypingHallAmbienceBar() {
  const host = document.getElementById('typing-wizard-card-container');
  if (!host || document.getElementById('rp-typing-hall-ambience-bar')) return;
  const p = getTypingHallPrefs();
  const bar = document.createElement('div');
  bar.id = 'rp-typing-hall-ambience-bar';
  bar.style.cssText = 'margin-top:14px; padding:10px 14px; border-radius:10px; background:var(--background); border:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; font-size:12px;';
  bar.innerHTML = `
    <label style="display:inline-flex; align-items:center; gap:7px; font-weight:800; color:var(--secondary); cursor:pointer; margin:0;">
      <input type="checkbox" ${p.enabled ? 'checked' : ''} onchange="window.toggleTypingHallAmbience(this.checked)" style="accent-color:var(--primary);">
      <i class="fa-solid fa-volume-high" style="color:var(--primary);"></i> Ambient Exam Hall Sound
    </label>
    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
      <select class="form-control" onchange="window.updateTypingHallAmbience('profile', this.value)" style="width:auto; min-height:30px; margin:0; font-size:11.5px;">
        <option value="full_mix" ${p.profile === 'full_mix' ? 'selected' : ''}>Full Hall Mix</option>
        <option value="keys_only" ${p.profile === 'keys_only' ? 'selected' : ''}>Mechanical Keyboards</option>
        <option value="fan_hum" ${p.profile === 'fan_hum' ? 'selected' : ''}>Soft Fan Hum</option>
      </select>
      <input type="range" min="0.05" max="1" step="0.05" value="${p.volume}" oninput="window.updateTypingHallAmbience('volume', this.value)" style="width:100px; accent-color:var(--primary);" title="Ambience Volume">
    </div>
  `;
  host.appendChild(bar);
}

// ===========================================================================
// #20 CBT TEST — QUESTION TIMER BREAKDOWN (POST-EXAM REVIEW)
// ===========================================================================
window.renderCbtQuestionTimerBreakdown = function (reviewArr, filter = 'all') {
  const host = document.getElementById('cbt-result-container') || document.getElementById('cbt-result-section');
  if (!host) return;
  const list = Array.isArray(reviewArr) ? reviewArr : (window._lastSubmittedCbtRecord?.cbtQuestionsReview || []);
  if (!list.length) return;

  let card = document.getElementById('rp-cbt-q-timer-breakdown-card');
  if (!card) {
    card = document.createElement('div');
    card.id = 'rp-cbt-q-timer-breakdown-card';
    card.style.cssText = 'margin-top:16px; padding:16px; border-radius:14px; background:var(--surface); border:1px solid var(--border); text-align:left;';
    host.appendChild(card);
  }

  const times = list.map((q) => Math.max(0, Number(q.timeSpentSec || 0)));
  const maxT = Math.max(10, ...times);
  const avgT = Math.round(times.reduce((a, b) => a + b, 0) / list.length);

  const enriched = list.map((q, i) => {
    const sec = Math.max(0, Number(q.timeSpentSec || 0));
    const tag = sec <= Math.max(15, avgT * 0.65) ? 'quick' : (sec >= Math.max(60, avgT * 1.5) ? 'sink' : 'normal');
    return { idx: i + 1, sec, tag, section: q.section || 'General', correct: q.userChoice === q.correctIndex };
  });

  const shown = filter === 'all' ? enriched : enriched.filter((x) => x.tag === filter);
  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
      <div>
        <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-stopwatch" style="color:var(--primary);"></i> Per-Question Timer Breakdown</h5>
        <div style="font-size:11.5px; color:var(--text-muted);">Average: <strong>${avgT}s / question</strong> · Flags Quick Wins vs Time-Sinks</div>
      </div>
      <div style="display:flex; gap:5px; flex-wrap:wrap;">
        ${[['all', 'All'], ['sink', 'Time-Sinks'], ['quick', 'Quick Wins']].map(([k, lbl]) => `
          <button type="button" class="btn btn-sm ${filter === k ? 'btn-primary' : 'btn-secondary'}" style="padding:3px 9px; font-size:11px;" onclick="window.renderCbtQuestionTimerBreakdown(null, '${k}')">${lbl}</button>
        `).join('')}
      </div>
    </div>
    <div style="display:flex; flex-direction:column; gap:6px; max-height:260px; overflow-y:auto;">
      ${shown.map((x) => {
        const pct = Math.max(3, Math.round((x.sec / maxT) * 100));
        const col = x.tag === 'sink' ? '#dc2626' : (x.tag === 'quick' ? '#059669' : 'var(--primary)');
        const badge = x.tag === 'sink' ? 'Time-Sink' : (x.tag === 'quick' ? 'Quick Win' : 'Normal');
        return `<div style="display:grid; grid-template-columns:56px 1fr 78px 68px; gap:8px; align-items:center; font-size:11.5px;">
          <strong>Q${x.idx}</strong>
          <div style="height:8px; background:var(--background); border-radius:999px; overflow:hidden; border:1px solid var(--border);"><div style="height:100%; width:${pct}%; background:${col};"></div></div>
          <span style="text-align:right; font-weight:700;">${x.sec}s ${x.correct ? '✓' : '·'}</span>
          <span style="font-size:10px; font-weight:800; color:${col}; text-align:right;">${badge}</span>
        </div>`;
      }).join('')}
    </div>
  `;
};

// ===========================================================================
// #22 BATCH LEADERBOARD — MOST IMPROVED RANK BADGE
// ===========================================================================
function renderMostImprovedLeaderboardBanner() {
  const host = document.getElementById('batch-lb-kpi-strip');
  if (!host || !host.parentElement) return;
  const hist = Array.isArray(window.portalState?.allTestHistoryList) ? window.portalState.allTestHistoryList : [];
  if (!hist.length) return;

  const byUser = new Map();
  hist.forEach((h) => {
    const uid = String(h.userId || h.UserID || '').trim();
    const name = String(h.userName || h.UserName || uid || 'Student').trim();
    const wpm = Number(h.netSpeed ?? h.NetSpeed ?? h.wpm ?? 0);
    const ts = new Date(h.Date || h.date || 0).getTime() || 0;
    if (!uid || wpm <= 0) return;
    if (!byUser.has(uid)) byUser.set(uid, { uid, name, items: [] });
    byUser.get(uid).items.push({ wpm, ts });
  });

  let best = null;
  byUser.forEach((u) => {
    if (u.items.length < 2) return;
    u.items.sort((a, b) => a.ts - b.ts);
    const half = Math.floor(u.items.length / 2);
    const oldAvg = u.items.slice(0, half).reduce((s, x) => s + x.wpm, 0) / half;
    const newAvg = u.items.slice(half).reduce((s, x) => s + x.wpm, 0) / (u.items.length - half);
    const delta = Number((newAvg - oldAvg).toFixed(1));
    if (!best || delta > best.delta) best = { name: u.name, delta, newAvg: newAvg.toFixed(1) };
  });

  let el = document.getElementById('rp-most-improved-badge-banner');
  if (!best || best.delta <= 0) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'rp-most-improved-badge-banner';
    el.style.cssText = 'margin-top:10px; padding:10px 14px; border-radius:10px; background:linear-gradient(135deg, rgba(16,185,129,0.12), rgba(37,99,235,0.08)); border:1px solid rgba(16,185,129,0.35); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; font-size:12.5px;';
    host.parentElement.appendChild(el);
  }
  el.innerHTML = `<span><i class="fa-solid fa-arrow-trend-up" style="color:#059669;"></i> <strong>Most Improved Badge:</strong> ${esc(best.name)}</span>
    <span style="font-weight:800; color:#059669;">+${best.delta} WPM jump (Now ${best.newAvg} WPM avg)</span>`;
}

// ===========================================================================
// #24 BOOKS & BUY PLANS — BUNDLE COMPARISON & EMI / INSTALLMENT PREVIEW
// ===========================================================================
const BUNDLE_EMI_STORAGE_KEY = 'rp_book_bundle_emi_config_v1';

const DEFAULT_BUNDLE_EMI_CONFIG = {
  showOnBooks: true,
  showOnPlans: true,
  enableCalculator: true,
  title: 'Bundle Comparison & EMI / Installment Preview',
  subtitle: 'Compare formats and preview zero-surprise installment splits before checkout.',
  defaultAmount: 2400,
  installmentOptions: [2, 3, 4, 6],
  defaultParts: 3,
  note: '',
  rows: [
    { bundle: 'Virtual eBook Only', printed: '—', virtual: '✓ Instant', batch: '—', installments: 'Single Pay' },
    { bundle: 'Physical + eBook Combo', printed: '✓ Delivered', virtual: '✓ Included', batch: '—', installments: 'Up to 2 Parts' },
    { bundle: 'Full Batch + Book Bundle', printed: '✓ Delivered', virtual: '✓ Included', batch: '✓ Included', installments: '2–6 Installments' }
  ]
};

export function getBookBundleEmiConfig() {
  let saved = null;
  if (typeof window !== 'undefined' && window.portalState?.globalData?.bookBundleEmiConfig) {
    saved = window.portalState.globalData.bookBundleEmiConfig;
  } else {
    try {
      const raw = localStorage.getItem(BUNDLE_EMI_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch {}
  }
  if (!saved || typeof saved !== 'object') return { ...DEFAULT_BUNDLE_EMI_CONFIG, rows: DEFAULT_BUNDLE_EMI_CONFIG.rows.map((r) => ({ ...r })) };
  const opts = Array.isArray(saved.installmentOptions)
    ? saved.installmentOptions.map((n) => Math.max(1, Math.min(24, Math.round(Number(n) || 0)))).filter((n) => n >= 1)
    : DEFAULT_BUNDLE_EMI_CONFIG.installmentOptions;
  const installmentOptions = opts.length ? Array.from(new Set(opts)).sort((a, b) => a - b) : [2, 3, 4, 6];
  const rawDefaultParts = Number(saved.defaultParts || installmentOptions[0] || 3);
  const defaultParts = installmentOptions.includes(rawDefaultParts) ? rawDefaultParts : installmentOptions[0];
  return {
    showOnBooks: saved.showOnBooks !== false,
    showOnPlans: saved.showOnPlans !== false,
    enableCalculator: saved.enableCalculator !== false,
    title: String(saved.title || DEFAULT_BUNDLE_EMI_CONFIG.title).trim() || DEFAULT_BUNDLE_EMI_CONFIG.title,
    subtitle: saved.subtitle !== undefined ? String(saved.subtitle || '').trim() : DEFAULT_BUNDLE_EMI_CONFIG.subtitle,
    defaultAmount: Math.max(100, Math.round(Number(saved.defaultAmount || DEFAULT_BUNDLE_EMI_CONFIG.defaultAmount))),
    installmentOptions,
    defaultParts,
    note: String(saved.note || '').trim(),
    rows: Array.isArray(saved.rows)
      ? saved.rows.map((r) => ({
          bundle: String(r?.bundle || '').trim(),
          printed: String(r?.printed || '—').trim(),
          virtual: String(r?.virtual || '—').trim(),
          batch: String(r?.batch || '—').trim(),
          installments: String(r?.installments || 'Single Pay').trim()
        })).filter((r) => r.bundle)
      : DEFAULT_BUNDLE_EMI_CONFIG.rows.map((r) => ({ ...r }))
  };
}
window.getBookBundleEmiConfig = getBookBundleEmiConfig;

function buildBundleEmiCardHtml(prefix, cfg) {
  const c = cfg || getBookBundleEmiConfig();
  const fmtCell = (val) => {
    const safe = esc(val || '—');
    return String(val || '').includes('✓')
      ? `<td style="padding:6px; color:#059669; font-weight:700;">${safe}</td>`
      : `<td style="padding:6px;">${safe}</td>`;
  };
  const rowsHtml = (c.rows || []).map((r, idx, arr) => `
    <tr${idx < arr.length - 1 ? ' style="border-bottom:1px solid var(--border);"' : ''}>
      <td style="padding:6px; font-weight:700;">${esc(r.bundle)}</td>
      ${fmtCell(r.printed)}
      ${fmtCell(r.virtual)}
      ${fmtCell(r.batch)}
      <td style="padding:6px;">${esc(r.installments)}</td>
    </tr>
  `).join('');
  const defaultPer = Math.ceil(c.defaultAmount / Math.max(1, c.defaultParts));
  const optionsHtml = c.installmentOptions.map((n) => `<option value="${n}"${n === c.defaultParts ? ' selected' : ''}>${n} ${n === 1 ? 'Payment' : 'Parts'}</option>`).join('');
  return `
    <div id="rp-bundle-emi-${prefix}" style="margin-top:16px; padding:16px; border-radius:12px; background:var(--surface); border:1px solid var(--border); font-size:12.5px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px; padding-bottom:8px; border-bottom:1px solid var(--border);">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-layer-group" style="color:var(--primary);"></i> ${esc(c.title)}</h5>
          ${c.subtitle ? `<div style="font-size:11.5px; color:var(--text-muted);">${esc(c.subtitle)}</div>` : ''}
        </div>
      </div>
      ${rowsHtml ? `
      <div style="overflow-x:auto; margin-bottom:${c.enableCalculator || c.note ? '12px' : '0'};">
        <table style="width:100%; border-collapse:collapse; font-size:12px;">
          <thead><tr style="border-bottom:1px solid var(--border); text-align:left;">
            <th style="padding:6px;">Bundle</th><th style="padding:6px;">Printed Book</th><th style="padding:6px;">Virtual eBook</th><th style="padding:6px;">Batch Access</th><th style="padding:6px;">Installments</th>
          </tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>` : ''}
      ${c.enableCalculator ? `
      <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);">
        <label style="margin:0; font-size:11px; font-weight:700;">Total Amount (₹)
          <input type="number" id="rp-emi-amt-${prefix}" class="form-control" value="${c.defaultAmount}" min="100" style="width:120px; margin:3px 0 0; min-height:32px; font-size:12px;" oninput="window.rpCalcEmiPreview('${prefix}')">
        </label>
        <label style="margin:0; font-size:11px; font-weight:700;">Installments
          <select id="rp-emi-parts-${prefix}" class="form-control" style="width:120px; margin:3px 0 0; min-height:32px; font-size:12px;" onchange="window.rpCalcEmiPreview('${prefix}')">${optionsHtml}</select>
        </label>
        <div id="rp-emi-out-${prefix}" style="font-size:12.5px; font-weight:800; color:var(--primary); padding-bottom:6px;">₹${defaultPer.toLocaleString('en-IN')} / installment (${c.defaultParts} equal payments · Total ₹${c.defaultAmount.toLocaleString('en-IN')})</div>
      </div>` : ''}
      ${c.note ? `<div style="margin-top:8px; font-size:11.5px; color:var(--text-muted);">${esc(c.note)}</div>` : ''}
    </div>
  `;
}

window.rpCalcEmiPreview = function (prefix) {
  const amt = Math.max(0, Number(document.getElementById(`rp-emi-amt-${prefix}`)?.value || 0));
  const parts = Math.max(1, Number(document.getElementById(`rp-emi-parts-${prefix}`)?.value || 3));
  const per = Math.ceil(amt / parts);
  const out = document.getElementById(`rp-emi-out-${prefix}`);
  if (out) out.textContent = `₹${per.toLocaleString('en-IN')} / installment (${parts} equal payments · Total ₹${amt.toLocaleString('en-IN')})`;
};

function mountBundleEmiCards(forceRefresh = false) {
  const cfg = getBookBundleEmiConfig();
  const hasVisibleContent = (cfg.rows && cfg.rows.length > 0) || cfg.enableCalculator;

  const syncTarget = (viewId, prefix, allowed, parentSelector) => {
    const view = document.getElementById(viewId);
    const existing = document.getElementById(`rp-bundle-emi-${prefix}`);
    if (!view || !allowed || !hasVisibleContent) {
      if (existing) existing.remove();
      return;
    }
    if (existing && !forceRefresh) return;
    const host = (parentSelector && view.querySelector(parentSelector)) || view;
    const wrap = document.createElement('div');
    wrap.innerHTML = buildBundleEmiCardHtml(prefix, cfg);
    const nextEl = wrap.firstElementChild;
    if (existing) {
      existing.replaceWith(nextEl);
    } else {
      host.appendChild(nextEl);
    }
  };

  syncTarget('view-books', 'books', cfg.showOnBooks, '.rp-books-shell-card');
  syncTarget('view-buy-plans', 'plans', cfg.showOnPlans, null);
}
window.refreshBundleEmiCards = function () {
  mountBundleEmiCards(true);
};

let _bundleEmiCloudHydratePromise = null;
let _bundleEmiCloudHydratedOnce = false;
export async function hydrateBookBundleEmiConfigFromCloud(force = false) {
  if (!force && _bundleEmiCloudHydratedOnce) return getBookBundleEmiConfig();
  if (_bundleEmiCloudHydratePromise) return _bundleEmiCloudHydratePromise;
  if (typeof window === 'undefined' || typeof window.apiCall !== 'function') return getBookBundleEmiConfig();
  _bundleEmiCloudHydratePromise = (async () => {
    try {
      const res = await window.apiCall('getBookBundleEmiConfig', {}, true);
      if (res && res.success && res.config && typeof res.config === 'object') {
        _bundleEmiCloudHydratedOnce = true;
        try {
          localStorage.setItem(BUNDLE_EMI_STORAGE_KEY, JSON.stringify(res.config));
        } catch (_e) {}
        if (!window.portalState) window.portalState = {};
        if (!window.portalState.globalData) window.portalState.globalData = {};
        window.portalState.globalData.bookBundleEmiConfig = res.config;
        mountBundleEmiCards(true);
        return getBookBundleEmiConfig();
      }
      _bundleEmiCloudHydratedOnce = true;
    } catch (_err) {}
    return getBookBundleEmiConfig();
  })().finally(() => {
    _bundleEmiCloudHydratePromise = null;
  });
  return _bundleEmiCloudHydratePromise;
}
window.hydrateBookBundleEmiConfigFromCloud = hydrateBookBundleEmiConfigFromCloud;

function mountLiveTestsCheckButton() {
  const header = document.querySelector('#view-livetests .card > div');
  if (!header || document.getElementById('rp-lt-hw-check-btn')) return;
  const actions = header.lastElementChild;
  if (!actions) return;
  const btn = document.createElement('button');
  btn.id = 'rp-lt-hw-check-btn';
  btn.type = 'button';
  btn.className = 'btn btn-secondary btn-sm';
  btn.style.cssText = 'flex-shrink:0; white-space:nowrap; min-height:34px;';
  btn.innerHTML = '<i class="fa-solid fa-stethoscope"></i> Hardware Check';
  btn.onclick = () => window.openLivePreExamHardwareCheck();
  actions.appendChild(btn);

  const distBtn = document.createElement('button');
  distBtn.id = 'rp-lt-dist-btn';
  distBtn.type = 'button';
  distBtn.className = 'btn btn-secondary btn-sm';
  distBtn.style.cssText = 'flex-shrink:0; white-space:nowrap; min-height:34px;';
  distBtn.innerHTML = '<i class="fa-solid fa-chart-simple"></i> Speed Graph';
  distBtn.onclick = () => {
    const list = typeof window.getScheduledLiveTestsList === 'function' ? window.getScheduledLiveTestsList() : [];
    const nowMs = Date.now();
    const activeOrLatest = list.find((lt) => lt && lt.startTime && lt.endTime && new Date(lt.startTime).getTime() <= nowMs && nowMs <= new Date(lt.endTime).getTime())
      || list.find((lt) => lt && lt.id)
      || null;
    window.openLiveTestDistributionModal(activeOrLatest ? String(activeOrLatest.id || '') : '');
  };
  actions.appendChild(distBtn);
}

// ===========================================================================
// Automatic Mount Observer
// ===========================================================================
export function initStudentEnhancements2026() {
  const syncAll = () => {
    mountLiveTestsCheckButton();
    mountTypingHallAmbienceBar();
    mountBundleEmiCards();
    hydrateBookBundleEmiConfigFromCloud(false).catch(() => {});
    injectAudioFxBarsIfNeeded();
    renderMostImprovedLeaderboardBanner();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncAll, { once: true });
  } else {
    syncAll();
  }
  // Lightweight throttled hook for dynamically rendered modals (audio player, CBT results, leaderboard)
  let tickTimer = null;
  const runScheduledChecks = () => {
    if (
      document.hidden ||
      document.body.classList.contains('immersive-fullscreen-lock') ||
      document.body.classList.contains('cbt-exam-fullscreen-lock') ||
      document.body.classList.contains('rp-learning-practice-active')
    ) {
      return;
    }
    injectAudioFxBarsIfNeeded();
    mountBundleEmiCards();
    renderMostImprovedLeaderboardBanner();
    const cbtRes = document.getElementById('cbt-result-container') || document.getElementById('cbt-result-section');
    if (cbtRes && cbtRes.style.display !== 'none' && !document.getElementById('rp-cbt-q-timer-breakdown-card')) {
      window.renderCbtQuestionTimerBreakdown();
    }
  };
  const mo = new MutationObserver((mutations) => {
    if (tickTimer) return;
    if (
      document.hidden ||
      document.body.classList.contains('immersive-fullscreen-lock') ||
      document.body.classList.contains('cbt-exam-fullscreen-lock') ||
      document.body.classList.contains('rp-learning-practice-active')
    ) {
      return;
    }
    let hasRelevantAddedEl = false;
    const skipLeaf = { SPAN: 1, I: 1, IMG: 1, STRONG: 1, B: 1, EM: 1, SMALL: 1, OPTION: 1, TD: 1, TH: 1, TR: 1, SVG: 1, PATH: 1, BR: 1 };
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (!m.addedNodes || m.addedNodes.length === 0) continue;
      const tgt = m.target;
      if (tgt && tgt.nodeType === 1 && typeof tgt.closest === 'function') {
        const hostView = tgt.closest('.app-view');
        if (hostView && !hostView.classList.contains('active') && !hostView.classList.contains('active-view')) continue;
        if (tgt.closest('#test-user-input, tbody')) continue;
      }
      for (let j = 0; j < m.addedNodes.length; j++) {
        const n = m.addedNodes[j];
        if (n && n.nodeType === 1 && !skipLeaf[n.tagName]) {
          hasRelevantAddedEl = true;
          break;
        }
      }
      if (hasRelevantAddedEl) break;
    }
    if (!hasRelevantAddedEl) return;
    tickTimer = setTimeout(() => {
      tickTimer = null;
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(runScheduledChecks, { timeout: 800 });
      } else {
        runScheduledChecks();
      }
    }, 500);
  });
  mo.observe(document.body, { childList: true, subtree: true });
}

if (typeof window !== 'undefined') {
  initStudentEnhancements2026();
}
