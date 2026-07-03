/**
 * Pure epoch-timing for the linear vesting drip. The scheduler decides WHICH epochs are due to run;
 * the runner (epoch.ts) executes them. Times are unix seconds (injected, never read from a clock
 * here, so it stays pure/testable).
 */

export interface SchedulePhase {
  epochs: number;
  intervalSecs: number;
}

export interface AirdropSchedule {
  /** unix seconds when vesting starts (typically the launch time) */
  startTs: number;
  /** seconds between epochs (small for testing, larger for production) */
  intervalSecs: number;
  /** total number of epochs over the whole vesting lifecycle */
  totalEpochs: number;
  /** piecewise cadence; when present, overrides the uniform intervalSecs */
  phases?: SchedulePhase[];
}

/** Per-epoch interval seconds expanded from phases (length = sum of phase.epochs). */
export function expandPhaseIntervals(phases: SchedulePhase[]): number[] {
  const out: number[] = [];
  for (const ph of phases) {
    for (let e = 0; e < ph.epochs; e++) out.push(ph.intervalSecs);
  }
  return out;
}

/**
 * The highest epoch index that has become unlockable by `nowTs`. Returns -1 before the first drip.
 *
 * Uniform: epoch i unlocks at startTs + i·interval (epoch 0 fires immediately at launch).
 * Phased: epoch i unlocks at the END of its interval (startTs + Σ intervals[0..i]) — so the first
 * drip lands one interval after launch (holders get a moment to buy in before the first snapshot),
 * and the last drip lands exactly at the total duration.
 */
export function currentEpochIndex(schedule: AirdropSchedule, nowTs: number, extend = false): number {
  if (nowTs < schedule.startTs) return -1;
  const elapsed = nowTs - schedule.startTs;
  const phased = schedule.phases && schedule.phases.length > 0;
  const intervals = phased ? expandPhaseIntervals(schedule.phases!) : null;
  const totalDur = intervals ? intervals.reduce((a, b) => a + b, 0) : schedule.intervalSecs * schedule.totalEpochs;
  const lastInterval = intervals ? intervals[intervals.length - 1]! : schedule.intervalSecs;

  // Past the original schedule, `extend` keeps counting epochs at the steady (last) interval — used for
  // top-ups: extra supply is drained by these extended epochs, so the airdrop runs LONGER at the same rate.
  if (extend && elapsed > totalDur && lastInterval > 0) {
    return schedule.totalEpochs - 1 + Math.floor((elapsed - totalDur) / lastInterval);
  }

  if (intervals) {
    let acc = 0;
    let idx = -1;
    for (let i = 0; i < intervals.length; i++) {
      acc += intervals[i]!; // end of epoch i
      if (acc <= elapsed) idx = i;
      else break;
    }
    return Math.min(idx, schedule.totalEpochs - 1);
  }
  return Math.min(Math.floor(elapsed / schedule.intervalSecs), schedule.totalEpochs - 1);
}

/**
 * Epochs that are due but not yet completed: every index in [0, currentEpoch] not in `completed`.
 * (Catches up if the scheduler was offline across several intervals.)
 */
export function dueEpochs(
  schedule: AirdropSchedule,
  nowTs: number,
  completed: Iterable<number>,
  extend = false,
): number[] {
  const done = new Set(completed);
  const current = currentEpochIndex(schedule, nowTs, extend);
  const due: number[] = [];
  for (let i = 0; i <= current; i++) {
    if (!done.has(i)) due.push(i);
  }
  return due;
}

/** unix-seconds timestamp when a given epoch unlocks. */
export function epochUnlockTime(schedule: AirdropSchedule, epochIndex: number): number {
  return schedule.startTs + epochIndex * schedule.intervalSecs;
}

/**
 * unix-seconds when the NEXT drip unlocks (the first epoch that unlocks after nowTs), or null if the
 * schedule is fully unlocked. Drives the "next drip in ~Xh" hint so a coin mid-cadence doesn't look stalled.
 */
export function nextEpochUnlockTime(schedule: AirdropSchedule, nowTs: number): number | null {
  const next = currentEpochIndex(schedule, nowTs) + 1; // first not-yet-unlocked epoch
  if (next >= schedule.totalEpochs) return null;
  if (schedule.phases && schedule.phases.length > 0) {
    const intervals = expandPhaseIntervals(schedule.phases);
    let acc = 0;
    for (let i = 0; i <= next && i < intervals.length; i++) acc += intervals[i]!;
    return schedule.startTs + acc;
  }
  return schedule.startTs + next * schedule.intervalSecs; // epoch `next` unlocks at startTs + next·interval
}
