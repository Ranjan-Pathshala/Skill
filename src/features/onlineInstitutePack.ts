/**
 * RP Skill | Ranjan Pathshala — 2026 Zero-Cost Online Institute Feature Pack
 *
 * Implements:
 *  - #11 Free Sample -> Signup conversion banner & post-signup welcome carry-over
 *  - #12 Exam / CBT live local autosave & offline status pill (#rp-exam-autosave-pill, #rp-cbt-autosave-pill)
 *  - #17 Public "Request Demo / Admission Enquiry" Lead modal + Admin Leads CRM Lite panel
 *  - #18 Parent / Guardian Read-Only Progress PIN setup (Profile) & public checker modal
 *  - #19 1-Click "Top 10 Batch Rankers" PNG Poster download (Batch Leaderboard & Admin Leaderboard)
 *  - #20 Student Monthly Progress Summary PDF download (Dashboard)
 *  - #21 Role-aware Guided Onboarding Checklist on Dashboard
 *  - #23 Student Doubt Photo attachment on Words Outline Requests + Spoken Weak-Word Loop Drill
 *  - #24 Superadmin 180+ day Verified Proof cleanup dry-run & Drive trash execution
 *  - #25 Practice Streak Grace Day + Institute Holiday protection readout on Dashboard
 */

import { registerDelegatedActions } from '../core/delegatedEvents.ts';
import { portalHooks } from '../core/hooks.ts';
import { escapeHtmlAttr as esc, escapeHtmlText as escText } from '../utils/htmlSafe.ts';
import { compressPaymentProofFile } from '../utils/paymentProof.ts';
import { evaluateCustomPassageTyping } from '../utils/completeOpsPack.ts';
import { isSuperadminUser, isAdminOrAboveUser, type RbacUserLike } from '../utils/rbac.ts';
import {
  sanitizeLeadSubmission,
  validateParentProgressPin,
  computeStreakWithGraceAndHolidays,
  resolveGuidedOnboardingSteps,
  slicePaginatedRows,
  type AdmissionLeadStatus,
} from '../utils/institutePack2026.ts';
import {
  exportBatchRankersPosterPng,
  exportMonthlyProgressSummaryPdf,
  type BatchPosterRankerRow,
} from '../utils/posterExport.ts';

interface PendingTrialSample {
  mode?: string;
  language?: string;
  netWpm?: number;
  accuracyPct?: number;
  examStandard?: string;
  capturedAt?: string;
}

interface AdminLeadRow {
  leadId: string;
  name: string;
  mobile: string;
  email: string;
  targetGoal: string;
  preferredSlot: string;
  note: string;
  status: AdmissionLeadStatus | string;
  assignedStaff: string;
  followUpNote: string;
  createdAt: string;
  updatedAt: string;
}

const TRIAL_SAMPLE_STORAGE_KEY = 'rp_pending_trial_sample_v1';
const LEAD_LOCAL_BACKUP_KEY = 'rp_local_leads_fallback_v1';
const SHARED_HOLIDAYS_KEY = 'steno_shared_holidays_v1';

let _leadsCache: AdminLeadRow[] = [];
let _leadsPage = 1;
let _leadsStatusFilter = 'ALL';
let _leadsSearchQuery = '';
let _leadsLoading = false;

let _spokenLoopTimer: number | null = null;
let _spokenLoopRunning = false;
let _spokenLoopWords: string[] = [];
let _spokenLoopIndex = 0;
let _spokenStartMs = 0;

function getWin(): Record<string, unknown> {
  return window as unknown as Record<string, unknown>;
}

function getPortalState(): Record<string, unknown> {
  const w = getWin();
  return ((w.portalState as Record<string, unknown>) || {}) as Record<string, unknown>;
}

function getCurrentUser(): (RbacUserLike & Record<string, unknown>) | null {
  const st = getPortalState();
  if (st.currentUser && typeof st.currentUser === 'object') {
    return st.currentUser as RbacUserLike & Record<string, unknown>;
  }
  const w = getWin();
  if (w.currentUser && typeof w.currentUser === 'object') {
    return w.currentUser as RbacUserLike & Record<string, unknown>;
  }
  return null;
}

function toast(msg: string): void {
  const fn = getWin().showToast;
  if (typeof fn === 'function') {
    (fn as (m: string) => void)(msg);
  }
}

async function callBackend(action: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const fn = getWin().apiCall;
  if (typeof fn !== 'function') {
    throw new Error('Portal API client is not initialized yet.');
  }
  return (await (fn as (a: string, p: Record<string, unknown>) => Promise<Record<string, unknown>>)(action, payload)) || {};
}

function getUserKey(u: Record<string, unknown> | null): string {
  return String(u?.userId || u?.UserID || u?.email || u?.Email || 'guest')
    .trim()
    .toLowerCase();
}

function formatTimeHhMm(d = new Date()): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/* ==========================================================================
 * #11 Free Trial Sample -> Signup Banner & Post-Auth Welcome Sync
 * ========================================================================== */
function readPendingTrialSample(): PendingTrialSample | null {
  try {
    const raw = window.localStorage.getItem(TRIAL_SAMPLE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingTrialSample;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function syncSignupTrialSampleBanner(): void {
  const form = document.getElementById('form-signup');
  if (!form) return;
  const existing = document.getElementById('rp-signup-trial-sample-banner');
  const sample = readPendingTrialSample();
  if (!sample) {
    if (existing) existing.remove();
    return;
  }

  const wpm = Number(sample.netWpm || 0);
  const acc = Number(sample.accuracyPct || 0);
  const lang = String(sample.language || 'English').trim();
  const modeLabel = sample.mode === 'dictation' ? '30s Audio Preview' : '60s Free Typing Sample';
  const summaryText =
    wpm > 0
      ? `${lang} · ${Math.round(wpm)} WPM · ${Math.round(acc)}% Accuracy (${modeLabel})`
      : `${lang} ${modeLabel} Completed`;

  const banner = existing || document.createElement('div');
  banner.id = 'rp-signup-trial-sample-banner';
  banner.className = 'rp-signup-trial-banner';
  banner.innerHTML = `
    <div style="display:flex; align-items:flex-start; gap:9px;">
      <i class="fa-solid fa-bolt" style="color:#059669; margin-top:2px;" aria-hidden="true"></i>
      <div style="flex:1; min-width:0;">
        <div style="font-size:12px; font-weight:800; color:var(--secondary);">Your Free Sample Score is Ready to Save</div>
        <div style="font-size:11.5px; color:#047857; font-weight:700; margin-top:2px;">${escText(summaryText)}</div>
        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Create your free RP-Trial account below to unlock full progress charts &amp; PDF scorecards.</div>
      </div>
    </div>
  `;

  if (!existing) {
    const intro = form.querySelector('.rp-auth-form-intro');
    if (intro && intro.nextSibling) {
      form.insertBefore(banner, intro.nextSibling);
    } else {
      form.prepend(banner);
    }
  }
}

/* ==========================================================================
 * #12 Exam & CBT Live Local Autosave Pill
 * ========================================================================== */
function updateExamAutosavePills(customLabel?: string): void {
  const pillText =
    customLabel ||
    (!navigator.onLine ? 'Offline · Saved locally' : `Saved locally · ${formatTimeHhMm()}`);
  const isOffline = !navigator.onLine;
  for (const id of ['rp-exam-autosave-pill', 'rp-cbt-autosave-pill']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.style.display = 'inline-flex';
    el.classList.toggle('is-offline', isOffline);
    el.innerHTML = `<i class="fa-solid ${isOffline ? 'fa-wifi' : 'fa-cloud-arrow-up'}" aria-hidden="true"></i> <span>${escText(pillText)}</span>`;
  }
}

function bindExamAutosaveIndicators(): void {
  let throttleTimer: number | undefined;
  const triggerSavePill = () => {
    if (throttleTimer) return;
    throttleTimer = window.setTimeout(() => {
      throttleTimer = undefined;
      updateExamAutosavePills();
    }, 350);
  };

  document.addEventListener('input', (ev) => {
    const tgt = ev.target as HTMLElement | null;
    if (!tgt) return;
    if (tgt.id === 'test-user-input' || tgt.id === 'audio-transcription-box') {
      triggerSavePill();
    }
  });

  document.addEventListener('click', (ev) => {
    const tgt = ev.target as HTMLElement | null;
    if (!tgt) return;
    if (tgt.closest('#cbt-active-interface')) {
      triggerSavePill();
    }
  });

  window.addEventListener('online', () => updateExamAutosavePills(`Back online · ${formatTimeHhMm()}`));
  window.addEventListener('offline', () => updateExamAutosavePills('Offline · Draft safe locally'));

  portalHooks.on('afterTestTimerStart', () => updateExamAutosavePills('Autosave ready'));
  portalHooks.on('afterCbtTestStart', () => updateExamAutosavePills('Autosave ready'));
}

/* ==========================================================================
 * #17 Public Request Demo / Guidance Lead Modal
 * ========================================================================== */
function closeModalById(id: string): void {
  const el = document.getElementById(id);
  if (el) {
    el.style.display = 'none';
    el.remove();
  }
}

function openPublicLeadModal(): void {
  closeModalById('rp-public-lead-modal');
  const backdrop = document.createElement('div');
  backdrop.id = 'rp-public-lead-modal';
  backdrop.className = 'modal-backdrop rp-pack-modal';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'rp-lead-modal-title');
  backdrop.style.display = 'flex';
  backdrop.innerHTML = `
    <div class="modal-content modal-box rp-pack-modal-box" style="max-width:460px; width:94%;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:12px;">
        <div>
          <span class="rp-pack-kicker">Free Admission Guidance</span>
          <h3 id="rp-lead-modal-title" style="margin:2px 0 4px 0; font-size:17px; font-weight:800; color:var(--secondary);">Request Free Demo / Callback</h3>
          <p style="margin:0; font-size:12px; color:var(--text-muted);">Share your exam goal &amp; mobile number. Our faculty team will guide you into the right typing/steno batch.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-lead-close-btn" aria-label="Close modal">&times;</button>
      </div>
      <form id="rp-public-lead-form" novalidate style="display:flex; flex-direction:column; gap:10px;">
        <div>
          <label for="rp-lead-name" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:3px;">Full Name *</label>
          <input type="text" id="rp-lead-name" class="form-control" maxlength="80" placeholder="Enter your full name" required>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label for="rp-lead-mobile" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:3px;">10-Digit Mobile *</label>
            <input type="tel" id="rp-lead-mobile" class="form-control" maxlength="14" placeholder="10-digit WhatsApp/Mobile" required>
          </div>
          <div>
            <label for="rp-lead-slot" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:3px;">Preferred Call Time</label>
            <select id="rp-lead-slot" class="form-control">
              <option value="Morning (10 AM - 1 PM)">Morning (10 AM – 1 PM)</option>
              <option value="Afternoon (1 PM - 5 PM)">Afternoon (1 PM – 5 PM)</option>
              <option value="Evening (5 PM - 8 PM)" selected>Evening (5 PM – 8 PM)</option>
              <option value="Flexible">Flexible</option>
            </select>
          </div>
        </div>
        <div>
          <label for="rp-lead-goal" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:3px;">Target Exam / Batch Goal</label>
          <select id="rp-lead-goal" class="form-control">
            <option value="SSC Steno (80/100 WPM Hindi/English)">SSC Steno (80 / 100 WPM)</option>
            <option value="Court / High Court PA &amp; SPA">Court / High Court PA &amp; SPA</option>
            <option value="DSSSB / Railway / State Skill Typing">DSSSB / Railway / State Typing</option>
            <option value="Pitman Beginner Shorthand Foundation">Pitman Beginner Shorthand</option>
            <option value="Bilingual CBT Mock Test Batch">Bilingual CBT Mock Batch</option>
          </select>
        </div>
        <div>
          <label for="rp-lead-email" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:3px;">Email (Optional)</label>
          <input type="email" id="rp-lead-email" class="form-control" maxlength="120" placeholder="you@example.com">
        </div>
        <div>
          <label for="rp-lead-note" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:3px;">Question / Current Speed (Optional)</label>
          <textarea id="rp-lead-note" class="form-control" rows="2" maxlength="300" placeholder="e.g., Currently 60 WPM in Hindi Mangal, preparing for SSC Steno"></textarea>
        </div>
        <div id="rp-lead-feedback" style="display:none; font-size:12px; font-weight:700; padding:8px 10px; border-radius:8px;"></div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
          <button type="button" class="btn btn-secondary btn-sm" id="rp-lead-cancel-btn">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm" id="rp-lead-submit-btn"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Submit Enquiry</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(backdrop);

  const closeFn = () => closeModalById('rp-public-lead-modal');
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeFn(); });
  document.getElementById('rp-lead-close-btn')?.addEventListener('click', closeFn);
  document.getElementById('rp-lead-cancel-btn')?.addEventListener('click', closeFn);

  const form = document.getElementById('rp-public-lead-form') as HTMLFormElement | null;
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('rp-lead-feedback');
    const submitBtn = document.getElementById('rp-lead-submit-btn') as HTMLButtonElement | null;
    const raw = {
      name: (document.getElementById('rp-lead-name') as HTMLInputElement)?.value || '',
      mobile: (document.getElementById('rp-lead-mobile') as HTMLInputElement)?.value || '',
      email: (document.getElementById('rp-lead-email') as HTMLInputElement)?.value || '',
      targetGoal: (document.getElementById('rp-lead-goal') as HTMLSelectElement)?.value || '',
      preferredSlot: (document.getElementById('rp-lead-slot') as HTMLSelectElement)?.value || '',
      note: (document.getElementById('rp-lead-note') as HTMLTextAreaElement)?.value || '',
    };
    const check = sanitizeLeadSubmission(raw);
    if (!check.valid) {
      if (fb) {
        fb.style.display = 'block';
        fb.style.background = 'rgba(220,38,38,0.1)';
        fb.style.color = '#b91c1c';
        fb.textContent = check.error;
      }
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const res = await callBackend('submitPublicLead', {
        name: check.name,
        mobile: check.mobile,
        email: check.email,
        targetGoal: check.targetGoal,
        preferredSlot: check.preferredSlot,
        note: check.note,
      });
      if (res && res.success) {
        if (fb) {
          fb.style.display = 'block';
          fb.style.background = 'rgba(16,185,129,0.12)';
          fb.style.color = '#047857';
          fb.textContent = String(res.message || 'Thank you! Your demo enquiry has been received.');
        }
        toast('Demo / admission enquiry submitted!');
        window.setTimeout(closeFn, 1600);
        return;
      }
      throw new Error(String(res?.message || 'Unable to reach admission desk right now.'));
    } catch (err) {
      // Save locally in browser preview/offline scenarios cleanly without crashing
      try {
        const prev = JSON.parse(window.localStorage.getItem(LEAD_LOCAL_BACKUP_KEY) || '[]');
        if (Array.isArray(prev)) {
          prev.unshift({ ...check, savedAt: new Date().toISOString() });
          window.localStorage.setItem(LEAD_LOCAL_BACKUP_KEY, JSON.stringify(prev.slice(0, 20)));
        }
      } catch {
        // ignore storage failures
      }
      if (fb) {
        fb.style.display = 'block';
        fb.style.background = 'rgba(220,38,38,0.1)';
        fb.style.color = '#b91c1c';
        fb.textContent = (err as Error)?.message || 'Failed to submit enquiry. Please check internet connection and retry.';
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

/* ==========================================================================
 * #18 Parent / Guardian Read-Only Progress Check Modal & Profile PIN Controls
 * ========================================================================== */
function openParentProgressModal(): void {
  closeModalById('rp-parent-progress-modal');
  const backdrop = document.createElement('div');
  backdrop.id = 'rp-parent-progress-modal';
  backdrop.className = 'modal-backdrop rp-pack-modal';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'rp-parent-modal-title');
  backdrop.style.display = 'flex';
  backdrop.innerHTML = `
    <div class="modal-content modal-box rp-pack-modal-box" style="max-width:500px; width:94%;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:12px;">
        <div>
          <span class="rp-pack-kicker">Guardian Read-Only Portal</span>
          <h3 id="rp-parent-modal-title" style="margin:2px 0 4px 0; font-size:17px; font-weight:800; color:var(--secondary);">Parent / Guardian Progress Check</h3>
          <p style="margin:0; font-size:12px; color:var(--text-muted);">Check batch status, practice streak &amp; recent 5 test scores using Student ID/Email and their 4-digit Parent PIN.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-parent-close-btn" aria-label="Close modal">&times;</button>
      </div>
      <form id="rp-parent-progress-form" novalidate style="display:flex; flex-direction:column; gap:10px;">
        <div style="display:grid; grid-template-columns:1fr 120px; gap:10px;">
          <div>
            <label for="rp-parent-check-ident" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:3px;">Student Email or UserID *</label>
            <input type="text" id="rp-parent-check-ident" class="form-control" placeholder="student@email.com or RP1001" required>
          </div>
          <div>
            <label for="rp-parent-check-pin" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:3px;">4-Digit PIN *</label>
            <input type="password" id="rp-parent-check-pin" class="form-control mono-num" inputmode="numeric" maxlength="4" placeholder="••••" style="text-align:center; letter-spacing:4px; font-weight:800;" required>
          </div>
        </div>
        <div id="rp-parent-check-feedback" style="display:none; font-size:12px; font-weight:700; padding:8px 10px; border-radius:8px;"></div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn btn-secondary btn-sm" id="rp-parent-cancel-btn">Close</button>
          <button type="submit" class="btn btn-primary btn-sm" id="rp-parent-check-btn"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i> View Progress</button>
        </div>
      </form>
      <div id="rp-parent-snapshot-result" style="margin-top:12px; display:none;"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const closeFn = () => closeModalById('rp-parent-progress-modal');
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeFn(); });
  document.getElementById('rp-parent-close-btn')?.addEventListener('click', closeFn);
  document.getElementById('rp-parent-cancel-btn')?.addEventListener('click', closeFn);

  const pinInp = document.getElementById('rp-parent-check-pin') as HTMLInputElement | null;
  pinInp?.addEventListener('input', () => {
    pinInp.value = String(pinInp.value || '').replace(/\D/g, '').slice(0, 4);
  });

  const form = document.getElementById('rp-parent-progress-form') as HTMLFormElement | null;
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ident = (document.getElementById('rp-parent-check-ident') as HTMLInputElement)?.value.trim() || '';
    const pin = (document.getElementById('rp-parent-check-pin') as HTMLInputElement)?.value.trim() || '';
    const fb = document.getElementById('rp-parent-check-feedback');
    const resBox = document.getElementById('rp-parent-snapshot-result');
    const btn = document.getElementById('rp-parent-check-btn') as HTMLButtonElement | null;

    if (!ident || !/^\d{4}$/.test(pin)) {
      if (fb) {
        fb.style.display = 'block';
        fb.style.background = 'rgba(220,38,38,0.1)';
        fb.style.color = '#b91c1c';
        fb.textContent = 'Enter Student Email/UserID and a 4-digit numeric Parent PIN.';
      }
      return;
    }

    if (fb) fb.style.display = 'none';
    if (btn) btn.disabled = true;
    try {
      const res = await callBackend('getParentProgressSnapshot', { identifier: ident, pin });
      if (!res || !res.success || !res.snapshot) {
        throw new Error(String(res?.message || 'Unable to verify Parent PIN.'));
      }
      const snap = res.snapshot as Record<string, unknown>;
      const recent = Array.isArray(snap.recentTests) ? (snap.recentTests as Array<Record<string, unknown>>) : [];
      if (resBox) {
        resBox.style.display = 'block';
        resBox.innerHTML = `
          <div style="border:1px solid var(--border); border-radius:12px; padding:12px; background:var(--background);">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
              <div>
                <div style="font-size:14px; font-weight:800; color:var(--secondary);">${escText(String(snap.studentName || 'Student'))}</div>
                <div style="font-size:11px; color:var(--text-muted);">Batches: <strong>${escText(String(snap.batches || 'RP-Trial'))}</strong>${snap.validityUntil ? ` · Valid till <strong>${escText(String(snap.validityUntil))}</strong>` : ''}</div>
              </div>
              <span style="padding:3px 9px; border-radius:8px; font-size:11px; font-weight:800; background:rgba(16,185,129,0.14); color:#047857;">Read-Only Verified</span>
            </div>
            <div style="font-size:11.5px; font-weight:700; color:var(--secondary); margin-bottom:6px;">Last ${recent.length} Test Attempts</div>
            ${
              recent.length === 0
                ? '<div style="font-size:11.5px; color:var(--text-muted);">No test attempts recorded yet.</div>'
                : `<div style="display:flex; flex-direction:column; gap:6px;">
                    ${recent
                      .map(
                        (r) => `
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:11.5px; padding:6px 8px; border-radius:8px; background:var(--surface); border:1px solid var(--border);">
                          <div style="min-width:0;">
                            <div style="font-weight:700; color:var(--secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escText(String(r.examName || 'Skill Test'))}</div>
                            <div style="font-size:10.5px; color:var(--text-muted);">${escText(String(r.date || '-'))} · ${escText(String(r.mode || 'Skill'))}</div>
                          </div>
                          <div class="mono-num" style="text-align:right; flex-shrink:0;">
                            <strong style="color:var(--primary);">${escText(String(r.netWpm ?? '-'))} WPM</strong>
                            <div style="font-size:10.5px; color:${String(r.status || '').toUpperCase() === 'PASSED' ? '#059669' : '#d97706'}; font-weight:700;">${escText(String(r.accuracy ?? '-'))}% · ${escText(String(r.status || '-'))}</div>
                          </div>
                        </div>`,
                      )
                      .join('')}
                  </div>`
            }
          </div>
        `;
      }
    } catch (err) {
      if (resBox) resBox.style.display = 'none';
      if (fb) {
        fb.style.display = 'block';
        fb.style.background = 'rgba(220,38,38,0.1)';
        fb.style.color = '#b91c1c';
        fb.textContent = (err as Error)?.message || 'Verification failed. Confirm Student Email/ID and 4-digit PIN.';
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

function syncProfileParentPinBadge(): void {
  const u = getCurrentUser();
  const badge = document.getElementById('rp-parent-pin-status-badge');
  if (!badge || !u) return;
  const uid = getUserKey(u);
  let enabled = Boolean(u.parentPinEnabled || u.ParentProgressPinEnabled);
  try {
    const lsVal = window.localStorage.getItem(`rp_parent_pin_enabled_${uid}`);
    if (lsVal === '1') enabled = true;
    else if (lsVal === '0') enabled = false;
  } catch {
    // ignore storage errors
  }
  badge.textContent = enabled ? 'PIN Active' : 'PIN Not Set';
  badge.className = `verified-pill-badge ${enabled ? 'is-verified' : 'is-unverified'}`;
}

async function handleSaveParentProgressPin(enabled: boolean): Promise<void> {
  const u = getCurrentUser();
  if (!u) {
    toast('Please sign in first.');
    return;
  }
  const inp = document.getElementById('rp-parent-pin-input') as HTMLInputElement | null;
  const fb = document.getElementById('rp-parent-pin-feedback');
  const saveBtn = document.getElementById('rp-parent-pin-save-btn') as HTMLButtonElement | null;
  const clearBtn = document.getElementById('rp-parent-pin-clear-btn') as HTMLButtonElement | null;

  let cleanPin = '';
  if (enabled) {
    const check = validateParentProgressPin(inp?.value || '');
    if (!check.valid) {
      if (fb) {
        fb.style.color = '#b91c1c';
        fb.textContent = check.error;
      }
      return;
    }
    cleanPin = check.pin;
  }

  if (saveBtn) saveBtn.disabled = true;
  if (clearBtn) clearBtn.disabled = true;
  try {
    const res = await callBackend('saveParentProgressPin', {
      enabled,
      pin: cleanPin,
    });
    if (!res || !res.success) {
      throw new Error(String(res?.message || 'Unable to update Parent PIN.'));
    }
    const uid = getUserKey(u);
    try {
      window.localStorage.setItem(`rp_parent_pin_enabled_${uid}`, enabled ? '1' : '0');
    } catch {
      // ignore
    }
    if (inp) inp.value = '';
    syncProfileParentPinBadge();
    if (fb) {
      fb.style.color = '#059669';
      fb.textContent = String(res.message || (enabled ? 'Parent Progress PIN saved.' : 'Parent Progress PIN disabled.'));
    }
    toast(enabled ? '4-digit Parent Progress PIN enabled!' : 'Parent Progress PIN disabled.');
  } catch (err) {
    if (fb) {
      fb.style.color = '#b91c1c';
      fb.textContent = (err as Error)?.message || 'Failed to update Parent PIN.';
    }
  } finally {
    if (saveBtn) saveBtn.disabled = false;
    if (clearBtn) clearBtn.disabled = false;
  }
}

/* ==========================================================================
 * #19 Top 10 Batch Rankers PNG Poster + #20 Monthly Progress Summary PDF
 * ========================================================================== */
async function handleExportBatchRankersPoster(): Promise<void> {
  const w = getWin();
  const state = w.__rpLastBatchLeaderboardState as
    | {
        batchName?: string;
        windowLabel?: string;
        rows?: Array<{ rank?: number; name?: string; wpm?: number; accuracy?: number; isStaff?: boolean }>;
      }
    | undefined;
  const rows: BatchPosterRankerRow[] = (state?.rows || []).slice(0, 10).map((r, idx) => ({
    rank: Number(r.rank || idx + 1),
    name: String(r.name || 'Candidate'),
    batch: String(state?.batchName || 'All Batches'),
    wpmOrScore: `${Number(r.wpm || 0).toFixed(1)} WPM`,
    accuracyOrPct: `${Number(r.accuracy || 0).toFixed(1)}%`,
    isStaff: Boolean(r.isStaff),
  }));

  if (rows.length === 0) {
    toast('No ranked batch submissions loaded yet to generate a poster.');
    return;
  }

  const ok = await exportBatchRankersPosterPng({
    title: 'Top 10 Batch Rankers',
    batchName: String(state?.batchName || 'All Batches'),
    dateLabel: String(state?.windowLabel || new Date().toLocaleDateString('en-IN')),
    rows,
  });
  if (ok) toast('Top 10 Batch Rankers PNG poster downloaded!');
}

async function handleExportAdminRankersPoster(): Promise<void> {
  const w = getWin();
  const st = getPortalState();
  const adminData = (st.adminData as Record<string, unknown>) || {};
  const users = Array.isArray(adminData.users) ? (adminData.users as Array<Record<string, unknown>>) : [];
  const roleMap = new Map<string, string>();
  users.forEach((u) => {
    const k = String(u.UserID || u.userId || '').trim().toLowerCase();
    const role = String(u.Role || u.role || '').trim().toLowerCase();
    if (k && role) roleMap.set(k, role);
  });

  const filtered = Array.isArray(w.__adminLeaderboardFilteredList)
    ? (w.__adminLeaderboardFilteredList as Array<Record<string, unknown>>)
    : [];
  const rows: BatchPosterRankerRow[] = filtered.slice(0, 10).map((h, idx) => {
    const uidLow = String(h.UserID || h.userId || '').trim().toLowerCase();
    const r = String(h.Role || h.role || roleMap.get(uidLow) || '').toLowerCase();
    const isStaff = r === 'admin' || r === 'superadmin' || r === 'monitor';
    const spd = parseFloat(String(h.NetSpeed ?? h.netSpeed ?? h.WPM ?? 0)) || 0;
    const acc = parseFloat(String(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0)) || 0;
    return {
      rank: idx + 1,
      name: String(h.UserName || h.Name || h.name || 'Candidate'),
      batch: String(h.Batch || h.batch || 'All Batches'),
      wpmOrScore: `${spd.toFixed(1)} WPM`,
      accuracyOrPct: `${acc.toFixed(1)}%`,
      isStaff,
    };
  });

  if (rows.length === 0) {
    toast('Apply filters or load leaderboard entries first before generating the poster.');
    return;
  }

  const batchSel = document.getElementById('admin-filter-leaderboard-batch') as HTMLSelectElement | null;
  const batchName = batchSel && batchSel.value && batchSel.value !== 'ALL' ? batchSel.value : 'All Batches';
  const ok = await exportBatchRankersPosterPng({
    title: 'Top 10 Verified Rankers',
    batchName,
    dateLabel: new Date().toLocaleDateString('en-IN'),
    rows,
  });
  if (ok) toast('Top 10 Leaderboard Poster PNG downloaded!');
}

async function handleExportMonthlyProgressPdf(): Promise<void> {
  const u = getCurrentUser();
  if (!u) {
    toast('Please sign in first.');
    return;
  }
  const st = getPortalState();
  const globalData = (st.globalData as Record<string, unknown>) || {};
  const rawHistory = (
    Array.isArray(globalData.userHistory) && (globalData.userHistory as unknown[]).length > 0
      ? globalData.userHistory
      : st.allTestHistoryList || globalData.history || []
  ) as Array<Record<string, unknown>>;

  const uid = String(u.userId || u.UserID || '').trim().toLowerCase();
  const email = String(u.email || u.Email || '').trim().toLowerCase();
  const myRows = rawHistory.filter((h) => {
    const hUid = String(h.UserID || h.userId || '').trim().toLowerCase();
    const hEmail = String(h.Email || h.email || '').trim().toLowerCase();
    return (uid && hUid === uid) || (email && hEmail === email);
  });

  const cutoffMs = Date.now() - 30 * 86400000;
  const recentMonthRows = myRows.filter((h) => {
    const ms = Date.parse(String(h.Date || h.date || h.Timestamp || h.timestamp || ''));
    return !Number.isFinite(ms) || ms >= cutoffMs;
  });
  const sourceRows = recentMonthRows.length > 0 ? recentMonthRows : myRows;

  let wpmSum = 0;
  let wpmCount = 0;
  let accSum = 0;
  let accCount = 0;
  const mappedRows = sourceRows.slice(0, 22).map((h) => {
    const spd = parseFloat(String(h.NetSpeed ?? h.netSpeed ?? h.WPM ?? 0)) || 0;
    const acc = parseFloat(String(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0)) || 0;
    if (spd > 0) {
      wpmSum += spd;
      wpmCount += 1;
    }
    if (acc > 0) {
      accSum += acc;
      accCount += 1;
    }
    return {
      date: String(h.Date || h.date || '-').slice(0, 10),
      exam: String(h.ExamName || h.examName || h.TestType || 'Skill Test'),
      mode: String(h.TestType || h.Mode || 'Skill'),
      speed: spd > 0 ? `${spd.toFixed(1)} WPM` : String(h.Score ?? '-'),
      accuracy: acc > 0 ? `${acc.toFixed(1)}%` : '-',
      status: String(h.Status || h.status || 'LOGGED'),
    };
  });

  const streakEl = document.getElementById('dash-welcome-streak-count');
  const streakDays = Math.max(0, parseInt(streakEl?.textContent || '0', 10) || 0);
  const now = new Date();
  const monthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  await exportMonthlyProgressSummaryPdf({
    studentName: String(u.name || u.Name || 'Student'),
    userId: String(u.userId || u.UserID || 'RP-USER'),
    batches: String(u.assignedBatch || u.AssignedBatch || 'RP-Trial'),
    monthLabel,
    streakDays,
    testsCount: sourceRows.length,
    avgWpm: wpmCount > 0 ? Math.round((wpmSum / wpmCount) * 10) / 10 : 0,
    avgAccuracy: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : 0,
    recentRows: mappedRows,
  });
  toast('Monthly Progress Summary PDF downloaded!');
}

/* ==========================================================================
 * #21 Role-Aware Guided Onboarding Checklist & #25 Streak Grace Indicator
 * ========================================================================== */
function renderGuidedOnboardingChecklist(): void {
  const host = document.getElementById('dash-onboarding-checklist-card');
  const u = getCurrentUser();
  if (!host || !u) return;

  const uid = getUserKey(u);
  if (isSuperadminUser(u)) {
    host.style.display = 'none';
    return;
  }
  try {
    if (window.localStorage.getItem(`rp_onboarding_dismissed_${uid}`) === '1') {
      host.style.display = 'none';
      return;
    }
  } catch {
    // ignore
  }

  const st = getPortalState();
  const globalData = (st.globalData as Record<string, unknown>) || {};
  const myHistory = Array.isArray(globalData.userHistory) ? (globalData.userHistory as unknown[]) : [];
  const roleLow = String(u.role || u.Role || 'user').toLowerCase();
  const isMonitor = Boolean(u.isMonitor || u.isBatchMonitor);
  const isStaff = isAdminOrAboveUser(u) || roleLow === 'monitor' || isMonitor;

  let weakVaultCount = 0;
  try {
    const rawVault = window.localStorage.getItem('steno_weak_outlines_vault_v1');
    const parsedVault = rawVault ? JSON.parse(rawVault) : [];
    if (Array.isArray(parsedVault)) weakVaultCount = parsedVault.length;
  } catch {
    weakVaultCount = 0;
  }

  let hasParentPin = Boolean(u.parentPinEnabled || u.ParentProgressPinEnabled);
  try {
    if (window.localStorage.getItem(`rp_parent_pin_enabled_${uid}`) === '1') hasParentPin = true;
  } catch {
    // ignore
  }

  const hasDutyCheckedIn = Boolean(
    window.localStorage.getItem(`rp_staff_shift_checked_in_${uid}`) ||
      (getWin().__rpStaffShiftActive as boolean | undefined),
  );
  const hasTargetGoal = Boolean(
    String(u.targetExam || u.TargetExam || u.goal || '').trim() ||
      window.localStorage.getItem(`rp_target_exam_${uid}`),
  );

  const summary = resolveGuidedOnboardingSteps({
    isStaff,
    hasTargetGoal,
    testsAttemptedCount: myHistory.length,
    hasParentPin,
    hasWeakDrill: weakVaultCount > 0 || myHistory.length >= 2,
    hasDutyCheckedIn,
    hasHandledQueueOrMonitor: Boolean(window.sessionStorage.getItem(`rp_opened_admin_${uid}`)),
  });

  if (summary.completedCount >= summary.totalCount) {
    host.style.display = 'none';
    return;
  }

  const pct = Math.round((summary.completedCount / summary.totalCount) * 100);
  host.style.display = 'block';
  host.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
      <div>
        <span style="font-size:10.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; color:#059669;">
          ${escText(summary.roleLabel)} Quick-Start Guide (${summary.completedCount}/${summary.totalCount})
        </span>
        <h4 style="margin:2px 0 0 0; font-size:14.5px; font-weight:800; color:var(--secondary);">Complete Your ${escText(summary.roleLabel)} Setup</h4>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <span class="mono-num" style="font-size:11.5px; font-weight:800; color:#059669;">${pct}% Ready</span>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-onboarding-dismiss-btn" data-rp-click="dismiss-onboarding-checklist" style="padding:2px 8px; min-height:26px; font-size:11px;">Dismiss</button>
      </div>
    </div>
    <div class="rp-onboarding-steps-grid">
      ${summary.steps
        .map(
          (step) => `
          <button type="button" class="rp-onboarding-step-btn ${step.done ? 'is-done' : ''}" data-onboard-tab="${esc(step.actionTab || 'dashboard')}">
            <i class="fa-solid ${step.done ? 'fa-circle-check' : 'fa-circle-arrow-right'}" aria-hidden="true"></i>
            <span>${escText(step.label)}</span>
          </button>`,
        )
        .join('')}
    </div>
  `;

  host.querySelectorAll<HTMLButtonElement>('[data-onboard-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-onboard-tab') || 'dashboard';
      const nav = getWin().navigateTo;
      if (typeof nav === 'function') {
        (nav as (t: string, a: boolean, b: boolean) => void)(targetTab, true, true);
      }
    });
  });
}

function hydrateStreakGraceBadge(): void {
  const pill = document.getElementById('dash-welcome-streak-pill');
  const countEl = document.getElementById('dash-welcome-streak-count');
  const u = getCurrentUser();
  if (!pill || !countEl || !u) return;

  const st = getPortalState();
  const globalData = (st.globalData as Record<string, unknown>) || {};
  const rawHistory = (
    Array.isArray(globalData.userHistory) && (globalData.userHistory as unknown[]).length > 0
      ? globalData.userHistory
      : st.allTestHistoryList || globalData.history || []
  ) as Array<Record<string, unknown>>;

  const uid = String(u.userId || u.UserID || '').trim().toLowerCase();
  const email = String(u.email || u.Email || '').trim().toLowerCase();
  const practiceDates = rawHistory
    .filter((h) => {
      const hUid = String(h.UserID || h.userId || '').trim().toLowerCase();
      const hEmail = String(h.Email || h.email || '').trim().toLowerCase();
      return (!uid && !email) || (uid && hUid === uid) || (email && hEmail === email);
    })
    .map((h) => String(h.Date || h.date || h.typingDate || h.Timestamp || '').trim().slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

  let holidayDates: string[] = [];
  try {
    const rawHol = window.localStorage.getItem(SHARED_HOLIDAYS_KEY);
    const parsedHol = rawHol ? JSON.parse(rawHol) : [];
    if (Array.isArray(parsedHol)) {
      holidayDates = parsedHol
        .map((h: unknown) =>
          typeof h === 'string' ? h : String((h as Record<string, unknown>)?.date || (h as Record<string, unknown>)?.Date || ''),
        )
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    }
  } catch {
    holidayDates = [];
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const res = computeStreakWithGraceAndHolidays({ practiceDates, holidayDates, todayIso });

  const baseCount = Math.max(parseInt(countEl.textContent || '0', 10) || 0, res.streakDays);
  countEl.textContent = String(baseCount);

  let graceChip = pill.querySelector('.rp-streak-grace-note') as HTMLElement | null;
  if (!graceChip) {
    graceChip = document.createElement('span');
    graceChip.className = 'rp-streak-grace-note';
    pill.appendChild(graceChip);
  }

  if (res.graceBridgedDate) {
    graceChip.textContent = ' · Grace Saved';
    pill.title = `Streak protected by 1/month Grace Day (${res.graceBridgedDate}) & institute holidays.`;
  } else {
    graceChip.textContent = ' · 1 Grace/mo';
    pill.title = 'Includes 1 automatic Grace Day per month + official institute holidays.';
  }
}

/* ==========================================================================
 * #23 Words Doubt Photo Attachment & Spoken Weak-Word Loop Drill
 * ========================================================================== */
async function handleOutlineDoubtPhotoChange(el: HTMLElement): Promise<void> {
  const inp = el as HTMLInputElement;
  const statusEl = document.getElementById('words-outline-doubt-photo-status');
  const file = inp?.files?.[0];
  const w = getWin();
  if (!file) {
    w.__rpPendingOutlineDoubtImage = '';
    if (statusEl) statusEl.textContent = '';
    return;
  }
  if (statusEl) {
    statusEl.style.color = '#2563eb';
    statusEl.textContent = 'Compressing photo…';
  }
  const res = await compressPaymentProofFile(file);
  if (!res.ok || !res.dataUrl) {
    w.__rpPendingOutlineDoubtImage = '';
    inp.value = '';
    if (statusEl) {
      statusEl.style.color = '#b91c1c';
      statusEl.textContent = res.reason || 'Could not process image.';
    }
    return;
  }
  w.__rpPendingOutlineDoubtImage = res.dataUrl;
  const kb = Math.max(1, Math.round((res.compressedBytes || res.dataUrl.length) / 1024));
  if (statusEl) {
    statusEl.style.color = '#059669';
    statusEl.textContent = `Attached (${kb} KB)`;
  }
}

function stopSpokenLoopDrill(): void {
  _spokenLoopRunning = false;
  if (_spokenLoopTimer) {
    window.clearTimeout(_spokenLoopTimer);
    _spokenLoopTimer = null;
  }
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // ignore speech errors
  }
}

function openSpokenLoopDrillModal(): void {
  stopSpokenLoopDrill();
  closeModalById('rp-spoken-loop-modal');

  const w = getWin();
  const vaultFn = w.getWeakOutlinesVault as (() => Array<Record<string, unknown>>) | undefined;
  let weakWords: string[] = [];
  if (typeof vaultFn === 'function') {
    weakWords = (vaultFn() || [])
      .map((item) => String(item.word || item.Word || '').trim())
      .filter((word) => word.length >= 2);
  }
  if (weakWords.length === 0) {
    try {
      const raw = window.localStorage.getItem('steno_weak_outlines_vault_v1');
      const arr = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr)) {
        weakWords = arr
          .map((item: Record<string, unknown>) => String(item?.word || item?.Word || '').trim())
          .filter((word: string) => word.length >= 2);
      }
    } catch {
      weakWords = [];
    }
  }
  if (weakWords.length === 0) {
    weakWords = [
      'parliamentary',
      'administration',
      'acknowledgment',
      'constitution',
      'representative',
      'telecommunication',
      'infrastructure',
      'recommendation',
      'responsibility',
      'implementation',
    ];
  }
  _spokenLoopWords = Array.from(new Set(weakWords)).slice(0, 12);
  _spokenLoopIndex = 0;

  const backdrop = document.createElement('div');
  backdrop.id = 'rp-spoken-loop-modal';
  backdrop.className = 'modal-backdrop rp-pack-modal';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'rp-spoken-loop-title');
  backdrop.style.display = 'flex';
  backdrop.innerHTML = `
    <div class="modal-content modal-box rp-pack-modal-box" style="max-width:560px; width:95%;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:10px;">
        <div>
          <span class="rp-pack-kicker">Audio Shorthand Practice · ₹0 Browser Speech</span>
          <h3 id="rp-spoken-loop-title" style="margin:2px 0 4px 0; font-size:17px; font-weight:800; color:var(--secondary);">Spoken Weak-Word Loop Drill</h3>
          <p style="margin:0; font-size:12px; color:var(--text-muted);">Listen word-by-word in loop, write shorthand outlines on paper, then transcribe below to check WPM &amp; accuracy.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-spoken-close-btn" aria-label="Close modal">&times;</button>
      </div>

      <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between; padding:10px 12px; border-radius:10px; background:var(--background); border:1px solid var(--border); margin-bottom:10px;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <label for="rp-spoken-speed" style="font-size:11.5px; font-weight:700; margin:0;">Pace:</label>
          <select id="rp-spoken-speed" class="form-control" style="width:auto; min-height:32px; font-size:12px; margin:0;">
            <option value="60">60 WPM (Foundation)</option>
            <option value="80" selected>80 WPM (SSC Gr. D)</option>
            <option value="100">100 WPM (SSC Gr. C)</option>
          </select>
          <label style="display:inline-flex; align-items:center; gap:5px; font-size:11.5px; font-weight:700; margin:0; cursor:pointer;">
            <input type="checkbox" id="rp-spoken-loop-chk" checked> Loop Drill
          </label>
        </div>
        <div style="display:flex; gap:6px;">
          <button type="button" class="btn btn-primary btn-sm" id="rp-spoken-toggle-btn"><i class="fa-solid fa-play" aria-hidden="true"></i> Start Spoken Loop</button>
          <button type="button" class="btn btn-secondary btn-sm" id="rp-spoken-stop-btn">Stop</button>
        </div>
      </div>

      <div id="rp-spoken-word-chips" style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">
        ${_spokenLoopWords
          .map(
            (word, i) => `<span class="rp-spoken-chip" data-word-idx="${i}">${escText(word)}</span>`,
          )
          .join('')}
      </div>

      <div style="margin-bottom:8px;">
        <label for="rp-spoken-type-box" style="font-size:11.5px; font-weight:700; display:block; margin-bottom:4px;">Transcribe Spoken Words Below (Space-separated):</label>
        <textarea id="rp-spoken-type-box" class="form-control" rows="3" placeholder="Type the words as you hear them..."></textarea>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <div id="rp-spoken-eval-result" style="font-size:12px; font-weight:700; color:var(--text-muted);">Ready (${_spokenLoopWords.length} weak words queued)</div>
        <button type="button" class="btn btn-primary btn-sm" id="rp-spoken-check-btn"><i class="fa-solid fa-check-double" aria-hidden="true"></i> Check Accuracy</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const closeFn = () => {
    stopSpokenLoopDrill();
    closeModalById('rp-spoken-loop-modal');
  };
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeFn(); });
  document.getElementById('rp-spoken-close-btn')?.addEventListener('click', closeFn);

  const highlightChip = (idx: number) => {
    backdrop.querySelectorAll('.rp-spoken-chip').forEach((ch) => {
      ch.classList.toggle('is-active', Number(ch.getAttribute('data-word-idx')) === idx);
    });
  };

  const speakNext = () => {
    if (!_spokenLoopRunning) return;
    if (_spokenLoopIndex >= _spokenLoopWords.length) {
      const loopOn = (document.getElementById('rp-spoken-loop-chk') as HTMLInputElement | null)?.checked;
      if (!loopOn) {
        stopSpokenLoopDrill();
        const toggleBtn = document.getElementById('rp-spoken-toggle-btn');
        if (toggleBtn) toggleBtn.innerHTML = '<i class="fa-solid fa-play" aria-hidden="true"></i> Start Spoken Loop';
        return;
      }
      _spokenLoopIndex = 0;
    }

    const wpm = parseInt((document.getElementById('rp-spoken-speed') as HTMLSelectElement | null)?.value || '80', 10) || 80;
    const intervalMs = Math.max(550, Math.round((60 / wpm) * 1000));
    const currentWord = _spokenLoopWords[_spokenLoopIndex];
    highlightChip(_spokenLoopIndex);

    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(currentWord);
        utt.lang = /[\u0900-\u097F]/.test(currentWord) ? 'hi-IN' : 'en-IN';
        utt.rate = wpm >= 100 ? 1.1 : wpm <= 60 ? 0.85 : 0.96;
        window.speechSynthesis.speak(utt);
      }
    } catch {
      // ignore if speech synthesis is unavailable in headless browser
    }

    _spokenLoopIndex += 1;
    _spokenLoopTimer = window.setTimeout(speakNext, intervalMs);
  };

  document.getElementById('rp-spoken-toggle-btn')?.addEventListener('click', () => {
    if (_spokenLoopRunning) {
      stopSpokenLoopDrill();
      const btn = document.getElementById('rp-spoken-toggle-btn');
      if (btn) btn.innerHTML = '<i class="fa-solid fa-play" aria-hidden="true"></i> Resume Loop';
      return;
    }
    _spokenLoopRunning = true;
    _spokenStartMs = _spokenStartMs || Date.now();
    const btn = document.getElementById('rp-spoken-toggle-btn');
    if (btn) btn.innerHTML = '<i class="fa-solid fa-pause" aria-hidden="true"></i> Pause';
    speakNext();
  });

  document.getElementById('rp-spoken-stop-btn')?.addEventListener('click', () => {
    stopSpokenLoopDrill();
    _spokenLoopIndex = 0;
    highlightChip(-1);
    const btn = document.getElementById('rp-spoken-toggle-btn');
    if (btn) btn.innerHTML = '<i class="fa-solid fa-play" aria-hidden="true"></i> Start Spoken Loop';
  });

  document.getElementById('rp-spoken-check-btn')?.addEventListener('click', () => {
    const typed = (document.getElementById('rp-spoken-type-box') as HTMLTextAreaElement | null)?.value || '';
    const elapsedSec = Math.max(5, Math.round((Date.now() - (_spokenStartMs || Date.now() - 15000)) / 1000));
    const evalRes = evaluateCustomPassageTyping(_spokenLoopWords.join(' '), typed, elapsedSec);
    const resEl = document.getElementById('rp-spoken-eval-result');
    if (resEl) {
      resEl.style.color = evalRes.accuracy >= 80 ? '#059669' : '#d97706';
      resEl.textContent = `Checked: ${evalRes.correctWords}/${evalRes.typedWords} right · ${evalRes.accuracy}% Accuracy · ${evalRes.wpm} WPM`;
    }
  });
}

/* ==========================================================================
 * #24 Superadmin 180+ Day Verified Proof Cleanup Preview & Execution
 * ========================================================================== */
async function handlePreviewOldVerifiedProofs(): Promise<void> {
  const u = getCurrentUser();
  if (!isSuperadminUser(u)) {
    toast('Only Superadmin can run Drive proof cleanup.');
    return;
  }
  const out = document.getElementById('as-proof-cleanup-output');
  const btn = document.getElementById('as-proof-cleanup-preview-btn') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;
  if (out) {
    out.style.display = 'block';
    out.textContent = 'Scanning verified receipts older than 180 days…';
  }
  try {
    const res = await callBackend('cleanupOldVerifiedProofs', { olderThanDays: 180, dryRun: true });
    if (!res || !res.success) {
      throw new Error(String(res?.message || 'Unable to scan verified proofs.'));
    }
    const matched = Number(res.matchedCount || 0);
    if (!out) return;
    if (matched === 0) {
      out.innerHTML = `<span style="color:#059669;">No verified proof screenshots older than 180 days require cleanup.</span>`;
      return;
    }
    out.innerHTML = `
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px;">
        <span>Found <strong>${matched}</strong> verified payment screenshot file(s) older than 180 days. UTR numbers &amp; ledger history remain preserved.</span>
        <button type="button" class="btn btn-danger btn-sm" id="as-proof-cleanup-confirm-btn">
          Move ${matched} Proof File(s) to Drive Trash
        </button>
      </div>
    `;
    document.getElementById('as-proof-cleanup-confirm-btn')?.addEventListener('click', async () => {
      const confBtn = document.getElementById('as-proof-cleanup-confirm-btn') as HTMLButtonElement | null;
      if (confBtn) confBtn.disabled = true;
      try {
        const execRes = await callBackend('cleanupOldVerifiedProofs', { olderThanDays: 180, dryRun: false });
        if (!execRes || !execRes.success) {
          throw new Error(String(execRes?.message || 'Cleanup failed.'));
        }
        out.innerHTML = `<span style="color:#059669;">Archived &amp; trashed ${Number(execRes.trashedCount || matched)} old verified proof file(s) while keeping all UTR records intact.</span>`;
        toast('Old verified Drive proofs cleaned up!');
      } catch (e2) {
        out.innerHTML = `<span style="color:#b91c1c;">${escText((e2 as Error)?.message || 'Cleanup failed.')}</span>`;
        if (confBtn) confBtn.disabled = false;
      }
    });
  } catch (err) {
    if (out) {
      out.innerHTML = `<span style="color:#b91c1c;">${escText((err as Error)?.message || 'Scan failed.')}</span>`;
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ==========================================================================
 * #17 Admin Admission Enquiry Leads CRM Lite (Mounted inside #admin-sub-users)
 * ========================================================================== */
function renderAdminLeadsCrmTable(): void {
  const bodyEl = document.getElementById('rp-admin-leads-tbody');
  const pagerEl = document.getElementById('rp-admin-leads-pager');
  const countBadge = document.getElementById('rp-admin-leads-count-badge');
  if (!bodyEl) return;

  const q = _leadsSearchQuery.trim().toLowerCase();
  const filtered = _leadsCache.filter((row) => {
    if (_leadsStatusFilter !== 'ALL' && String(row.status || 'New') !== _leadsStatusFilter) return false;
    if (!q) return true;
    return `${row.name} ${row.mobile} ${row.email} ${row.targetGoal} ${row.note} ${row.followUpNote}`
      .toLowerCase()
      .includes(q);
  });

  if (countBadge) {
    const newCount = _leadsCache.filter((l) => l.status === 'New').length;
    countBadge.textContent = `${filtered.length} Leads (${newCount} New)`;
  }

  const sliced = slicePaginatedRows(filtered, _leadsPage, 25);
  _leadsPage = sliced.page;

  if (sliced.items.length === 0) {
    bodyEl.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:18px; color:var(--text-muted);">No admission leads match the current filter.</td></tr>`;
  } else {
    const statuses: AdmissionLeadStatus[] = ['New', 'Called', 'Trial Assigned', 'Enrolled', 'Closed'];
    bodyEl.innerHTML = sliced.items
      .map(
        (lead) => `
        <tr data-lead-id="${esc(lead.leadId)}">
          <td>
            <div style="font-weight:800; color:var(--secondary);">${escText(lead.name)}</div>
            <div class="mono-num" style="font-size:11px; color:var(--text-muted);">${escText(lead.createdAt.slice(0, 10) || '-')}</div>
          </td>
          <td>
            <div class="mono-num" style="font-weight:700;">${escText(lead.mobile)}</div>
            ${lead.email ? `<div style="font-size:11px; color:var(--text-muted);">${escText(lead.email)}</div>` : ''}
          </td>
          <td>
            <div style="font-weight:700; font-size:12px;">${escText(lead.targetGoal)}</div>
            <div style="font-size:11px; color:var(--text-muted);">${escText(lead.preferredSlot)}${lead.note ? ` · ${escText(lead.note)}` : ''}</div>
          </td>
          <td>
            <select class="form-control rp-lead-status-sel" style="min-height:32px; font-size:11.5px; margin:0;">
              ${statuses
                .map((st) => `<option value="${esc(st)}" ${lead.status === st ? 'selected' : ''}>${escText(st)}</option>`)
                .join('')}
            </select>
          </td>
          <td>
            <div style="display:flex; gap:6px; align-items:center;">
              <input type="text" class="form-control rp-lead-note-inp" value="${esc(lead.followUpNote || '')}" placeholder="Follow-up note…" style="min-height:32px; font-size:11.5px; margin:0; min-width:130px;">
              <button type="button" class="btn btn-primary btn-sm rp-lead-save-row-btn" style="min-height:32px; white-space:nowrap;">Save</button>
            </div>
          </td>
        </tr>`,
      )
      .join('');
  }

  if (pagerEl) {
    pagerEl.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="rp-leads-prev-btn" ${sliced.page <= 1 ? 'disabled' : ''}>Previous</button>
      <span style="font-size:12px; font-weight:700; color:var(--text-muted);">Page ${sliced.page} of ${sliced.totalPages} (${sliced.totalItems} leads)</span>
      <button type="button" class="btn btn-secondary btn-sm" id="rp-leads-next-btn" ${sliced.page >= sliced.totalPages ? 'disabled' : ''}>Next</button>
    `;
    document.getElementById('rp-leads-prev-btn')?.addEventListener('click', () => {
      _leadsPage = Math.max(1, _leadsPage - 1);
      renderAdminLeadsCrmTable();
    });
    document.getElementById('rp-leads-next-btn')?.addEventListener('click', () => {
      _leadsPage += 1;
      renderAdminLeadsCrmTable();
    });
  }
}

async function loadAdminAdmissionLeads(force = false): Promise<void> {
  if (_leadsLoading && !force) return;
  const u = getCurrentUser();
  if (!isAdminOrAboveUser(u)) return;
  _leadsLoading = true;
  try {
    const res = await callBackend('getAdmissionLeads', {});
    if (res && res.success && Array.isArray(res.leads)) {
      _leadsCache = res.leads as AdminLeadRow[];
      renderAdminLeadsCrmTable();
    }
  } catch {
    // non-fatal if sheet not yet provisioned
  } finally {
    _leadsLoading = false;
  }
}

function ensureAdminLeadsCrmCardMounted(): void {
  const host = document.getElementById('admin-sub-users');
  const u = getCurrentUser();
  if (!host || !isAdminOrAboveUser(u)) return;
  if (document.getElementById('rp-admin-leads-crm-card')) return;

  const card = document.createElement('div');
  card.id = 'rp-admin-leads-crm-card';
  card.className = 'card';
  card.style.cssText = 'margin-bottom: 16px; padding: 16px 18px;';
  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding-bottom:10px; margin-bottom:12px; border-bottom:1px solid var(--border);">
      <div>
        <h4 style="margin:0; font-size:15.5px; font-weight:800; color:var(--secondary);">
          <i class="fa-solid fa-phone-volume" style="color:#0284c7;" aria-hidden="true"></i> Admission Enquiry Leads (CRM Lite)
        </h4>
        <p style="margin:2px 0 0 0; font-size:12px; color:var(--text-muted);">Track free demo requests from the public landing page, call slots &amp; trial conversion.</p>
      </div>
      <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
        <span id="rp-admin-leads-count-badge" class="verified-pill-badge is-unverified">0 Leads</span>
        <button type="button" class="btn btn-secondary btn-sm" id="rp-admin-leads-refresh-btn">
          <i class="fa-solid fa-rotate" aria-hidden="true"></i> Refresh Leads
        </button>
      </div>
    </div>
    <div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
      <input type="search" id="rp-admin-leads-search" class="form-control" placeholder="Search lead name, mobile, goal…" style="flex:1 1 200px; margin:0; min-height:34px; font-size:12px;">
      <select id="rp-admin-leads-filter" class="form-control" style="width:auto; min-width:155px; margin:0; min-height:34px; font-size:12px;">
        <option value="ALL">All Lead Statuses</option>
        <option value="New">New</option>
        <option value="Called">Called</option>
        <option value="Trial Assigned">Trial Assigned</option>
        <option value="Enrolled">Enrolled</option>
        <option value="Closed">Closed</option>
      </select>
    </div>
    <div class="table-responsive" style="overflow-x:auto; border-radius:10px; border:1px solid var(--border);">
      <table class="rp-admin-clean-table" style="min-width:740px;">
        <thead>
          <tr>
            <th>Candidate</th>
            <th>Mobile &amp; Email</th>
            <th>Goal &amp; Slot</th>
            <th>Status</th>
            <th>Follow-Up Note</th>
          </tr>
        </thead>
        <tbody id="rp-admin-leads-tbody"></tbody>
      </table>
    </div>
    <div id="rp-admin-leads-pager" class="rp-admin-pagination-bar" style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:10px;"></div>
  `;

  const dirCard = document.getElementById('admin-users-directory-card');
  if (dirCard && dirCard.nextSibling) {
    host.insertBefore(card, dirCard.nextSibling);
  } else {
    host.appendChild(card);
  }

  document.getElementById('rp-admin-leads-refresh-btn')?.addEventListener('click', () => void loadAdminAdmissionLeads(true));
  document.getElementById('rp-admin-leads-filter')?.addEventListener('change', (e) => {
    _leadsStatusFilter = (e.target as HTMLSelectElement).value || 'ALL';
    _leadsPage = 1;
    renderAdminLeadsCrmTable();
  });
  document.getElementById('rp-admin-leads-search')?.addEventListener('input', (e) => {
    _leadsSearchQuery = (e.target as HTMLInputElement).value || '';
    _leadsPage = 1;
    renderAdminLeadsCrmTable();
  });

  document.getElementById('rp-admin-leads-tbody')?.addEventListener('click', async (ev) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest('.rp-lead-save-row-btn') as HTMLButtonElement | null;
    if (!btn) return;
    const tr = btn.closest('tr[data-lead-id]') as HTMLElement | null;
    const leadId = tr?.getAttribute('data-lead-id') || '';
    if (!tr || !leadId) return;
    const statusSel = tr.querySelector('.rp-lead-status-sel') as HTMLSelectElement | null;
    const noteInp = tr.querySelector('.rp-lead-note-inp') as HTMLInputElement | null;
    btn.disabled = true;
    try {
      const res = await callBackend('updateAdmissionLeadStatus', {
        leadId,
        status: statusSel?.value || 'Called',
        followUpNote: noteInp?.value || '',
        actorName: String(u?.name || u?.Name || 'Staff'),
      });
      if (!res || !res.success) throw new Error(String(res?.message || 'Unable to save lead update.'));
      const found = _leadsCache.find((l) => l.leadId === leadId);
      if (found) {
        found.status = statusSel?.value || 'Called';
        found.followUpNote = noteInp?.value || '';
      }
      toast('Lead follow-up updated!');
      renderAdminLeadsCrmTable();
    } catch (err) {
      toast((err as Error)?.message || 'Failed to save lead status.');
    } finally {
      btn.disabled = false;
    }
  });
}

/* ==========================================================================
 * Entry Initializer
 * ========================================================================== */
export function initOnlineInstitutePack(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = getWin();
  if (w.__rpOnlineInstitutePackInit) return;
  w.__rpOnlineInstitutePackInit = true;
  w.renderGuidedOnboardingChecklist = renderGuidedOnboardingChecklist;
  w.__rpSyncTrialSampleBanner = syncSignupTrialSampleBanner;

  registerDelegatedActions({
    'open-public-lead-modal': () => openPublicLeadModal(),
    'open-parent-progress-modal': () => openParentProgressModal(),
    'save-parent-progress-pin': () => void handleSaveParentProgressPin(true),
    'clear-parent-progress-pin': () => void handleSaveParentProgressPin(false),
    'export-batch-rankers-poster': () => void handleExportBatchRankersPoster(),
    'export-admin-rankers-poster': () => void handleExportAdminRankersPoster(),
    'export-monthly-progress-pdf': () => void handleExportMonthlyProgressPdf(),
    'open-spoken-loop-drill': () => openSpokenLoopDrillModal(),
    'outline-doubt-photo-change': (el) => void handleOutlineDoubtPhotoChange(el),
    'preview-old-verified-proofs': () => void handlePreviewOldVerifiedProofs(),
    'dismiss-onboarding-checklist': () => {
      const u = getCurrentUser();
      const uid = getUserKey(u);
      try {
        window.localStorage.setItem(`rp_onboarding_dismissed_${uid}`, '1');
      } catch {
        // ignore
      }
      const card = document.getElementById('dash-onboarding-checklist-card');
      if (card) card.style.display = 'none';
    },
  });

  bindExamAutosaveIndicators();
  syncSignupTrialSampleBanner();

  portalHooks.on('afterAuthenticatedSetup', () => {
    const sample = readPendingTrialSample();
    if (sample) {
      const capturedMs = Date.parse(String(sample.capturedAt || ''));
      if (!Number.isFinite(capturedMs) || Date.now() - capturedMs < 7200000) {
        const wpm = Number(sample.netWpm || 0);
        if (wpm > 0) {
          window.setTimeout(() => {
            toast(`Welcome! Your free ${Math.round(wpm)} WPM trial sample is saved.`);
          }, 600);
        }
      }
      try {
        window.localStorage.removeItem(TRIAL_SAMPLE_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    window.setTimeout(() => {
      renderGuidedOnboardingChecklist();
      hydrateStreakGraceBadge();
      syncProfileParentPinBadge();
    }, 180);
  });

  portalHooks.on('afterNavigate', (tabName) => {
    if (tabName === 'dashboard') {
      window.setTimeout(() => {
        renderGuidedOnboardingChecklist();
        hydrateStreakGraceBadge();
      }, 90);
    } else if (tabName === 'profile') {
      window.setTimeout(syncProfileParentPinBadge, 90);
    } else if (tabName === 'admin') {
      const u = getCurrentUser();
      if (u) {
        try {
          window.sessionStorage.setItem(`rp_opened_admin_${getUserKey(u)}`, '1');
        } catch {
          // ignore
        }
      }
    }
  });

  portalHooks.on('afterAdminTabSwitch', (subTab) => {
    if (subTab === 'users') {
      window.setTimeout(() => {
        ensureAdminLeadsCrmCardMounted();
        void loadAdminAdmissionLeads(false);
      }, 80);
    }
  });
}
