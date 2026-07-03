import { describe, it, expect } from "vitest";
import { currentEpochIndex, dueEpochs } from "../src/airdrop/scheduler.js";

// Top-up model: extra supply EXTENDS the airdrop past its original end at the same steady rate.
// These test the timing that drives it — epochs keep unlocking past totalEpochs when extend=true.
const PHASED = {
  startTs: 0,
  intervalSecs: 21600,
  totalEpochs: 3,
  phases: [{ epochs: 1, intervalSecs: 3600 }, { epochs: 2, intervalSecs: 21600 }], // 1h + 6h + 6h = 45900s total
};
const TOTAL = 3600 + 21600 + 21600; // 45900

describe("extend-duration schedule timing", () => {
  it("without extend, the epoch index is capped at the original end", () => {
    // long after the schedule ended
    expect(currentEpochIndex(PHASED, TOTAL + 21600 * 5, false)).toBe(2); // capped at totalEpochs-1
  });

  it("with extend, epochs keep unlocking past the end at the steady (last) interval", () => {
    expect(currentEpochIndex(PHASED, TOTAL, true)).toBe(2); // exactly at the end → last original epoch
    expect(currentEpochIndex(PHASED, TOTAL + 21600, true)).toBe(3); // +1 steady interval → one extended epoch
    expect(currentEpochIndex(PHASED, TOTAL + 21600 * 3, true)).toBe(5); // +3 → three extended epochs
  });

  it("dueEpochs(extend) surfaces the extended epochs so a top-up gets drained", () => {
    const due = dueEpochs(PHASED, TOTAL + 21600 * 2, [0, 1, 2], true); // originals done
    expect(due).toEqual([3, 4]); // two extended epochs are now due
  });

  it("before the schedule ends, extend has no effect (same as normal)", () => {
    expect(currentEpochIndex(PHASED, 3600, true)).toBe(0);
    expect(currentEpochIndex(PHASED, 3600, false)).toBe(0);
    expect(currentEpochIndex(PHASED, 3600 + 21600, true)).toBe(1);
  });
});
