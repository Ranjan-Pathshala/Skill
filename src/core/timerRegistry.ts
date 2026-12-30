/**
 * RP Skill | Ranjan Pathshala — Lifecycle-Managed Timer Registry
 * Prevents background interval leaks and pauses non-essential polling while
 * document.hidden is true to save CPU and mobile battery.
 */

export interface ManagedTimerHandle {
  id: string;
  dispose: () => void;
}

interface TimerRecord {
  id: string;
  intervalMs: number;
  callback: () => void;
  pauseWhenHidden: boolean;
  timerId: ReturnType<typeof setInterval> | null;
}

export interface TimerScheduler {
  setIntervalFn: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalFn: (id: ReturnType<typeof setInterval>) => void;
  isHiddenFn: () => boolean;
}

function getDefaultScheduler(): TimerScheduler {
  return {
    setIntervalFn: (fn, ms) => globalThis.setInterval(fn, ms),
    clearIntervalFn: (id) => globalThis.clearInterval(id),
    isHiddenFn: () => typeof document !== 'undefined' && Boolean(document.hidden),
  };
}

export class ManagedTimerRegistry {
  private readonly records = new Map<string, TimerRecord>();
  private readonly scheduler: TimerScheduler;

  constructor(scheduler: TimerScheduler = getDefaultScheduler()) {
    this.scheduler = scheduler;
  }

  register(id: string, callback: () => void, intervalMs: number, pauseWhenHidden = true): ManagedTimerHandle {
    this.unregister(id);
    const safeMs = Math.max(50, Math.floor(intervalMs));
    const rec: TimerRecord = {
      id,
      intervalMs: safeMs,
      callback,
      pauseWhenHidden,
      timerId: null,
    };
    this.records.set(id, rec);
    if (!pauseWhenHidden || !this.scheduler.isHiddenFn()) {
      rec.timerId = this.scheduler.setIntervalFn(callback, safeMs);
    }
    return {
      id,
      dispose: () => this.unregister(id),
    };
  }

  unregister(id: string): boolean {
    const rec = this.records.get(id);
    if (!rec) return false;
    if (rec.timerId !== null) {
      this.scheduler.clearIntervalFn(rec.timerId);
      rec.timerId = null;
    }
    this.records.delete(id);
    return true;
  }

  syncVisibility(isHidden: boolean = this.scheduler.isHiddenFn()): void {
    for (const rec of this.records.values()) {
      if (!rec.pauseWhenHidden) continue;
      if (isHidden && rec.timerId !== null) {
        this.scheduler.clearIntervalFn(rec.timerId);
        rec.timerId = null;
      } else if (!isHidden && rec.timerId === null) {
        rec.timerId = this.scheduler.setIntervalFn(rec.callback, rec.intervalMs);
      }
    }
  }

  clearAll(): number {
    const count = this.records.size;
    for (const id of [...this.records.keys()]) {
      this.unregister(id);
    }
    return count;
  }

  getActiveCount(): number {
    let active = 0;
    for (const rec of this.records.values()) {
      if (rec.timerId !== null) active += 1;
    }
    return active;
  }

  getRegisteredIds(): string[] {
    return [...this.records.keys()];
  }
}

let sharedRegistry: ManagedTimerRegistry | null = null;

export function getSharedTimerRegistry(): ManagedTimerRegistry {
  if (!sharedRegistry) {
    sharedRegistry = new ManagedTimerRegistry();
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        sharedRegistry?.syncVisibility(Boolean(document.hidden));
      });
    }
  }
  return sharedRegistry;
}
