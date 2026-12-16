/**
 * Monotonic, 1%-by-1% test submission progress controller.
 * Ensures test/exam submission percentages strictly step through every integer
 * (1%, 2%, 3%, ... 100%) smoothly without skipping numbers or freezing the UI.
 */

export interface SmoothProgressRenderPayload {
  pct: number;
  title: string;
  subtext: string;
}

export interface SmoothSubmissionProgressOptions {
  stepMs?: number;
  fastFinishMs?: number;
  maxFinishWaitMs?: number;
}

export function normalizeProgressPct(rawPct: number): number {
  const num = Number(rawPct);
  if (!Number.isFinite(num)) return 1;
  return Math.max(1, Math.min(100, Math.round(num)));
}

export function computeNextSmoothProgressPct(displayedPct: number, targetPct: number): number {
  const cur = normalizeProgressPct(displayedPct);
  const tgt = normalizeProgressPct(targetPct);
  if (cur < tgt) {
    return Math.min(100, cur + 1);
  }
  return cur;
}

export function createSmoothSubmissionProgressController(
  onRender: (payload: SmoothProgressRenderPayload) => void,
  options: SmoothSubmissionProgressOptions = {}
) {
  const stepMs = Math.max(4, Math.min(40, Number(options.stepMs) || 12));
  const fastFinishMs = Math.max(3, Math.min(20, Number(options.fastFinishMs) || 5));
  const maxFinishWaitMs = Math.max(400, Number(options.maxFinishWaitMs) || 2200);

  let active = false;
  let displayedPct = 1;
  let targetPct = 1;
  let latestTitle = 'Submitting Your Test...';
  let latestSubtext = 'Please wait while your response is evaluated and saved.';
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let waitResolvers: Array<() => void> = [];

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const flushWaiters = () => {
    if (waitResolvers.length === 0) return;
    const list = waitResolvers.slice();
    waitResolvers = [];
    for (let i = 0; i < list.length; i++) {
      try {
        list[i]();
      } catch (_e) {}
    }
  };

  const renderNow = () => {
    try {
      onRender({ pct: displayedPct, title: latestTitle, subtext: latestSubtext });
    } catch (_e) {}
  };

  const scheduleTick = () => {
    if (!active || timerId !== null) return;
    if (displayedPct >= targetPct) {
      if (displayedPct >= 100) {
        flushWaiters();
      }
      return;
    }
    const gap = targetPct - displayedPct;
    const delay = targetPct >= 100 ? (gap > 20 ? fastFinishMs : Math.max(6, stepMs - 3)) : (gap > 15 ? Math.max(5, stepMs - 4) : stepMs);
    timerId = setTimeout(() => {
      timerId = null;
      if (!active) return;
      if (displayedPct < targetPct) {
        displayedPct = computeNextSmoothProgressPct(displayedPct, targetPct);
        renderNow();
      }
      if (displayedPct < targetPct) {
        scheduleTick();
      } else if (displayedPct >= 100) {
        flushWaiters();
      }
    }, delay);
  };

  const update = (title?: string, pct?: number, subtext?: string) => {
    const nextTarget = normalizeProgressPct(pct ?? 1);
    if (title) latestTitle = String(title);
    if (subtext) latestSubtext = String(subtext);

    if (!active || nextTarget === 1 && displayedPct >= 100) {
      clearTimer();
      active = true;
      displayedPct = 1;
      targetPct = Math.max(1, nextTarget);
      renderNow();
      if (targetPct > displayedPct) {
        scheduleTick();
      }
      return;
    }

    if (nextTarget > targetPct) {
      targetPct = nextTarget;
    }
    renderNow();
    if (displayedPct < targetPct) {
      scheduleTick();
    } else if (displayedPct >= 100) {
      flushWaiters();
    }
  };

  const completeAndWait = (
    title = 'Scorecard Ready!',
    subtext = 'Your evaluation is complete.',
    holdMs = 95
  ): Promise<void> => {
    update(title, 100, subtext);
    if (displayedPct >= 100) {
      return new Promise((resolve) => {
        setTimeout(resolve, Math.max(0, holdMs));
      });
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(failsafe);
        setTimeout(resolve, Math.max(0, holdMs));
      };
      const failsafe = setTimeout(() => {
        if (active && displayedPct < 100) {
          displayedPct = 100;
          targetPct = 100;
          renderNow();
        }
        flushWaiters();
        finish();
      }, maxFinishWaitMs);
      waitResolvers.push(finish);
      scheduleTick();
    });
  };

  const reset = () => {
    active = false;
    clearTimer();
    displayedPct = 1;
    targetPct = 1;
    flushWaiters();
  };

  const getState = () => ({ active, displayedPct, targetPct, latestTitle, latestSubtext });

  return {
    update,
    completeAndWait,
    reset,
    getState,
  };
}
