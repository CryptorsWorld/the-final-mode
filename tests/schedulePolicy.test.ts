import { describe, it, expect } from "vitest";
import { buildVestingSchedule, type VestingPolicy } from "../src/airdrop/schedulePolicy.js";
import { phasedEpochDripFor } from "../src/airdrop/allocate.js";
import { expandPhaseIntervals } from "../src/airdrop/scheduler.js";

const POLICY: VestingPolicy = {
  totalDays: 22,
  scaleCapPct: 0.3,
  phase1Hours: 12,
  phase1IntervalSecs: 1800,
  phase2IntervalSecs: 21600,
};

describe("buildVestingSchedule — 30% cap then extend", () => {
  it("at/under the cap: fixed 22 days, 110 epochs", () => {
    for (const pct of [0.05, 0.1, 0.3]) {
      const s = buildVestingSchedule(pct, POLICY)!;
      expect(s.durationDays).toBe(22);
      expect(s.totalEpochs).toBe(110);
    }
  });

  it("above the cap: duration extends proportionally (80% → ~58.7 days)", () => {
    const s = buildVestingSchedule(0.8, POLICY)!;
    expect(s.durationDays).toBeGreaterThan(58);
    expect(s.durationDays).toBeLessThan(59);
  });

  it("above the cap the drip AMOUNT matches the capped (30%) rate", () => {
    // 80% airdrop over extended time should drip the same per-interval as a 30% airdrop over 22d
    const supplyBase = 1_000_000_000n * 10n ** 6n; // 1B tokens
    const s30 = buildVestingSchedule(0.3, POLICY)!;
    const s80 = buildVestingSchedule(0.8, POLICY)!;
    const drip30 = phasedEpochDripFor((supplyBase * 30n) / 100n, expandPhaseIntervals(s30.phases), 50);
    const drip80 = phasedEpochDripFor((supplyBase * 80n) / 100n, expandPhaseIntervals(s80.phases), 50);
    const ratio = Number(drip80) / Number(drip30);
    expect(ratio).toBeGreaterThan(0.99);
    expect(ratio).toBeLessThan(1.01); // ~identical drip amounts
  });

  it("conserves supply regardless of size", () => {
    const supply = 800_000_000n * 10n ** 6n; // 80% of 1B
    const s = buildVestingSchedule(0.8, POLICY)!;
    const iv = expandPhaseIntervals(s.phases);
    let sum = 0n;
    for (let i = 0; i < s.totalEpochs; i++) sum += phasedEpochDripFor(supply, iv, i);
    expect(sum).toBe(supply);
  });

  it("totalDays=0 disables phasing (uniform fallback)", () => {
    expect(buildVestingSchedule(0.3, { ...POLICY, totalDays: 0 })).toBeNull();
  });
});
