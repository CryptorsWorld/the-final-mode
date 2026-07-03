import { describe, it, expect } from "vitest";
import { phasedEpochDripFor } from "../src/airdrop/allocate.js";
import { currentEpochIndex, dueEpochs, expandPhaseIntervals } from "../src/airdrop/scheduler.js";
import type { SchedulePhase } from "../src/types.js";

// the production 22-day policy: 30-min drips for the first 12h, then 6h drips
const PHASES: SchedulePhase[] = [
  { epochs: 24, intervalSecs: 1800 }, // 12h at 30 min
  { epochs: 86, intervalSecs: 21600 }, // 21.5 days at 6h
];
const TOTAL_EPOCHS = 110;
const TWENTY_TWO_DAYS = 22 * 86400; // 1,900,800s
const SUPPLY = 300_000_000_000_000n; // 300M tokens (30% of 1B) in base units

describe("phased 22-day schedule", () => {
  const intervals = expandPhaseIntervals(PHASES);

  it("spans exactly 22 days over 110 epochs", () => {
    expect(intervals.length).toBe(TOTAL_EPOCHS);
    expect(intervals.reduce((a, b) => a + b, 0)).toBe(TWENTY_TWO_DAYS);
  });

  it("conserves supply exactly (sum of drips === totalSupply)", () => {
    let sum = 0n;
    for (let i = 0; i < TOTAL_EPOCHS; i++) sum += phasedEpochDripFor(SUPPLY, intervals, i);
    expect(sum).toBe(SUPPLY);
  });

  it("is time-weighted: a 6h drip is ~12x a 30-min drip", () => {
    const early = phasedEpochDripFor(SUPPLY, intervals, 0); // 30-min drip
    const late = phasedEpochDripFor(SUPPLY, intervals, 50); // 6h drip
    const ratio = Number(late) / Number(early);
    expect(ratio).toBeGreaterThan(11.9);
    expect(ratio).toBeLessThan(12.1);
  });

  it("duration is independent of supply size (5% vests over the same 22 days)", () => {
    const small = 50_000_000_000_000n; // 5% of 1B
    let sum = 0n;
    for (let i = 0; i < TOTAL_EPOCHS; i++) sum += phasedEpochDripFor(small, intervals, i);
    expect(sum).toBe(small); // same 110 epochs / 22 days, just proportionally smaller drips
  });

  it("first 12h releases ~2.3% of supply (small, frequent, attention-rolling)", () => {
    let first12h = 0n;
    for (let i = 0; i < 24; i++) first12h += phasedEpochDripFor(SUPPLY, intervals, i);
    const pct = Number(first12h) / Number(SUPPLY);
    expect(pct).toBeGreaterThan(0.022);
    expect(pct).toBeLessThan(0.024); // 12h / 528h ≈ 0.0227
  });
});

describe("phased currentEpochIndex / dueEpochs timing", () => {
  const schedule = { startTs: 1000, intervalSecs: 1800, totalEpochs: TOTAL_EPOCHS, phases: PHASES };

  it("fires the first drip one interval after launch, not instantly", () => {
    expect(currentEpochIndex(schedule, 1000)).toBe(-1); // at launch: nothing yet
    expect(currentEpochIndex(schedule, 1000 + 1799)).toBe(-1); // just before 30 min
    expect(currentEpochIndex(schedule, 1000 + 1800)).toBe(0); // exactly 30 min → epoch 0
  });

  it("completes 24 epochs by the 12h mark, then slows to 6h cadence", () => {
    expect(currentEpochIndex(schedule, 1000 + 12 * 3600)).toBe(23); // 12h → 24 epochs done (0..23)
    expect(currentEpochIndex(schedule, 1000 + 12 * 3600 + 21600)).toBe(24); // +6h → epoch 24
  });

  it("lands the final epoch at exactly 22 days and caps there", () => {
    expect(currentEpochIndex(schedule, 1000 + TWENTY_TWO_DAYS)).toBe(TOTAL_EPOCHS - 1);
    expect(currentEpochIndex(schedule, 1000 + TWENTY_TWO_DAYS + 999999)).toBe(TOTAL_EPOCHS - 1);
  });

  it("catches up all missed epochs after downtime", () => {
    const due = dueEpochs(schedule, 1000 + 12 * 3600, []); // scheduler offline through 12h
    expect(due).toEqual(Array.from({ length: 24 }, (_, i) => i)); // epochs 0..23 all due
  });
});
