import type { SchedulePhase } from "../types.js";

/**
 * Vesting policy → concrete phase schedule, applied at launch and frozen per coin.
 *
 * Fixed total duration UP TO a supply cap (default 30%): at/under the cap the whole airdrop vests
 * over `totalDays` (22). ABOVE the cap the per-drip RATE stays capped at the cap's rate and the
 * DURATION extends proportionally — e.g. an 80% airdrop vests over 22 × (0.80/0.30) ≈ 58.7 days with
 * the same drip amounts a 30% airdrop would have. (Because the time-weighted drip is
 * supply × interval / totalDuration, scaling duration ∝ supply above the cap keeps the drip constant.)
 */
export interface VestingPolicy {
  /** base span in days at/under the cap (0 disables phasing → caller uses uniform legacy schedule) */
  totalDays: number;
  /** supply fraction at/under which duration is fixed; above it, duration extends (e.g. 0.30) */
  scaleCapPct: number;
  phase1Hours: number;
  phase1IntervalSecs: number;
  phase2IntervalSecs: number;
}

export interface VestingSchedule {
  phases: SchedulePhase[];
  totalEpochs: number;
  durationDays: number;
}

/**
 * @param airdropPct airdrop supply as a fraction of total token supply (e.g. 0.30 for 30%)
 */
export function buildVestingSchedule(airdropPct: number, p: VestingPolicy): VestingSchedule | null {
  if (!(p.totalDays > 0)) return null; // phasing disabled → legacy uniform schedule
  const cap = p.scaleCapPct > 0 ? p.scaleCapPct : 0.3;
  const scale = Math.max(1, airdropPct / cap); // >1 only above the cap
  const totalSecs = Math.round(p.totalDays * 86400 * scale);

  const p1Epochs = Math.max(0, Math.round((p.phase1Hours * 3600) / p.phase1IntervalSecs));
  const p2Secs = Math.max(0, totalSecs - p1Epochs * p.phase1IntervalSecs);
  const p2Epochs = Math.max(0, Math.round(p2Secs / p.phase2IntervalSecs));

  const phases: SchedulePhase[] = [];
  if (p1Epochs > 0) phases.push({ epochs: p1Epochs, intervalSecs: p.phase1IntervalSecs });
  if (p2Epochs > 0) phases.push({ epochs: p2Epochs, intervalSecs: p.phase2IntervalSecs });
  if (phases.length === 0) return null;

  const totalEpochs = phases.reduce((s, ph) => s + ph.epochs, 0);
  const durationDays = phases.reduce((s, ph) => s + ph.epochs * ph.intervalSecs, 0) / 86400;
  return { phases, totalEpochs, durationDays };
}
