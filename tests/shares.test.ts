import { describe, it, expect } from "vitest";
import { computeShares, pctToBasisPoints, totalPayout } from "../src/shares.js";
import type { HolderMap } from "../src/types.js";

const map = (entries: [string, bigint][]): HolderMap => new Map(entries);

/** The core safety property: no lamport is created or destroyed. */
function assertConservation(r: ReturnType<typeof computeShares>): void {
  expect(totalPayout(r.payouts) + r.creatorLamports + r.reserveRolledLamports).toBe(
    r.netClaimedLamports,
  );
}

describe("pctToBasisPoints", () => {
  it("converts fractions to basis points", () => {
    expect(pctToBasisPoints(0.9)).toBe(9000n);
    expect(pctToBasisPoints(0)).toBe(0n);
    expect(pctToBasisPoints(1)).toBe(10_000n);
  });
  it("rejects out-of-range values", () => {
    expect(() => pctToBasisPoints(-0.1)).toThrow();
    expect(() => pctToBasisPoints(1.5)).toThrow();
  });
});

describe("computeShares — split + conservation", () => {
  it("pays 90% of net to holders, creator keeps ~10%", () => {
    const r = computeShares({
      claimedLamports: 1_000_000n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 0.9,
      reservePct: 0,
      eligible: map([["a", 1n], ["b", 1n]]),
      minPayoutLamports: 0n,
    });
    expect(r.netClaimedLamports).toBe(1_000_000n);
    expect(r.holderGrossLamports).toBe(900_000n);
    expect(r.creatorLamports).toBe(100_000n);
    expect(totalPayout(r.payouts)).toBe(900_000n); // 450k each, exact
    expect(r.payouts).toEqual([
      { owner: "a", lamports: 450_000n },
      { owner: "b", lamports: 450_000n },
    ]);
    assertConservation(r);
  });

  it("subtracts estimated tx fees before splitting (netClaimed = claimed − fees)", () => {
    const r = computeShares({
      claimedLamports: 1_000_000n,
      estimatedTxFeesLamports: 50_000n,
      distributionPct: 0.9,
      reservePct: 0,
      eligible: map([["a", 1n]]),
      minPayoutLamports: 0n,
    });
    expect(r.netClaimedLamports).toBe(950_000n);
    expect(r.holderGrossLamports).toBe(855_000n);
    assertConservation(r);
  });

  it("clamps to zero when fees exceed claimed (never goes negative)", () => {
    const r = computeShares({
      claimedLamports: 100n,
      estimatedTxFeesLamports: 1_000n,
      distributionPct: 0.9,
      reservePct: 0,
      eligible: map([["a", 1n]]),
      minPayoutLamports: 0n,
    });
    expect(r.netClaimedLamports).toBe(0n);
    expect(r.payouts).toHaveLength(0);
    assertConservation(r);
  });
});

describe("computeShares — pro-rata correctness", () => {
  it("splits by balance weight, not headcount", () => {
    const r = computeShares({
      claimedLamports: 1_000_000n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 1,
      reservePct: 0,
      eligible: map([["whale", 900n], ["shrimp", 100n]]),
      minPayoutLamports: 0n,
    });
    expect(r.payouts).toEqual([
      { owner: "shrimp", lamports: 100_000n }, // sorted by owner
      { owner: "whale", lamports: 900_000n },
    ]);
    assertConservation(r);
  });

  it("single eligible holder receives the full distributable", () => {
    const r = computeShares({
      claimedLamports: 1_000_000n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 0.9,
      reservePct: 0,
      eligible: map([["solo", 12345n]]),
      minPayoutLamports: 0n,
    });
    expect(r.payouts).toEqual([{ owner: "solo", lamports: 900_000n }]);
    expect(r.roundingRemainderLamports).toBe(0n);
    assertConservation(r);
  });
});

describe("computeShares — rounding remainder", () => {
  it("floors each share and rolls the remainder into reserve", () => {
    // distributable 1000 split among 3 equal holders → 333 each, remainder 1
    const r = computeShares({
      claimedLamports: 1_000n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 1,
      reservePct: 0,
      eligible: map([["a", 1n], ["b", 1n], ["c", 1n]]),
      minPayoutLamports: 0n,
    });
    expect(totalPayout(r.payouts)).toBe(999n);
    expect(r.roundingRemainderLamports).toBe(1n);
    expect(r.reserveRolledLamports).toBe(1n);
    assertConservation(r);
  });
});

describe("computeShares — reserve", () => {
  it("holds back reservePct from the holder pool", () => {
    const r = computeShares({
      claimedLamports: 1_000_000n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 1,
      reservePct: 0.2,
      eligible: map([["a", 1n]]),
      minPayoutLamports: 0n,
    });
    expect(r.holderGrossLamports).toBe(1_000_000n);
    expect(r.reserveCutLamports).toBe(200_000n);
    expect(r.distributableLamports).toBe(800_000n);
    expect(totalPayout(r.payouts)).toBe(800_000n);
    expect(r.reserveRolledLamports).toBe(200_000n);
    assertConservation(r);
  });
});

describe("computeShares — dust", () => {
  it("drops payouts below the floor and rolls them into reserve", () => {
    // whale gets a big payout; shrimp's share is below the dust floor → dropped
    const r = computeShares({
      claimedLamports: 1_000_000n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 1,
      reservePct: 0,
      eligible: map([["whale", 999_999n], ["shrimp", 1n]]),
      minPayoutLamports: 100n,
    });
    const shrimp = r.payouts.find((p) => p.owner === "shrimp");
    expect(shrimp).toBeUndefined();
    expect(r.dustDroppedLamports).toBeGreaterThan(0n);
    expect(r.dustDroppedLamports).toBeLessThan(100n);
    assertConservation(r);
  });

  it("ALL-DUST: everyone below floor → no payouts, whole pool rolls to reserve", () => {
    const r = computeShares({
      claimedLamports: 1_000n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 1,
      reservePct: 0,
      eligible: map([["a", 1n], ["b", 1n]]),
      minPayoutLamports: 1_000_000n, // absurdly high floor
    });
    expect(r.payouts).toHaveLength(0);
    expect(r.reserveRolledLamports).toBe(1_000n);
    assertConservation(r);
  });
});

describe("computeShares — degenerate inputs", () => {
  it("no eligible holders → nothing distributed, all rolls to reserve, no divide-by-zero", () => {
    const r = computeShares({
      claimedLamports: 1_000_000n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 0.9,
      reservePct: 0,
      eligible: map([]),
      minPayoutLamports: 0n,
    });
    expect(r.eligibleSupply).toBe(0n);
    expect(r.payouts).toHaveLength(0);
    expect(r.creatorLamports).toBe(100_000n);
    expect(r.reserveRolledLamports).toBe(900_000n); // holderGross had nowhere to go
    assertConservation(r);
  });

  it("zero claimed → all zeros, no throw", () => {
    const r = computeShares({
      claimedLamports: 0n,
      estimatedTxFeesLamports: 0n,
      distributionPct: 0.9,
      reservePct: 0,
      eligible: map([["a", 1n]]),
      minPayoutLamports: 0n,
    });
    expect(r.netClaimedLamports).toBe(0n);
    expect(r.payouts).toHaveLength(0);
    assertConservation(r);
  });

  it("conservation holds for a messy realistic mix", () => {
    const r = computeShares({
      claimedLamports: 7_777_777n,
      estimatedTxFeesLamports: 33_333n,
      distributionPct: 0.9,
      reservePct: 0.15,
      eligible: map([
        ["a", 333n],
        ["b", 1_000_000n],
        ["c", 7n],
        ["d", 42_424n],
        ["e", 9n],
      ]),
      minPayoutLamports: 50n,
    });
    assertConservation(r);
  });
});
