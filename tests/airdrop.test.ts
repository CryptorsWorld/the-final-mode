import { describe, it, expect } from "vitest";
import { computeAirdropAllocations, epochDripFor } from "../src/airdrop/allocate.js";
import type { HolderMap } from "../src/types.js";

const map = (e: [string, bigint][]): HolderMap => new Map(e);
const total = (r: { allocations: { amount: bigint }[] }) =>
  r.allocations.reduce((s, a) => s + a.amount, 0n);

describe("computeAirdropAllocations", () => {
  it("splits the whole drip pro-rata by balance (default 100%)", () => {
    const r = computeAirdropAllocations({
      epochDripAmount: 1_000_000n,
      eligible: map([["whale", 900n], ["shrimp", 100n]]),
    });
    expect(r.allocations).toEqual([
      { owner: "shrimp", amount: 100_000n }, // sorted by owner
      { owner: "whale", amount: 900_000n },
    ]);
    expect(r.distributedAmount).toBe(1_000_000n);
    expect(r.remainderAmount).toBe(0n);
  });

  it("conservation: distributed + remainder === drip (with rounding)", () => {
    const r = computeAirdropAllocations({
      epochDripAmount: 1_000n,
      eligible: map([["a", 1n], ["b", 1n], ["c", 1n]]), // 333 each, 1 remainder
    });
    expect(total(r)).toBe(999n);
    expect(r.remainderAmount).toBe(1n);
    expect(r.distributedAmount + r.remainderAmount).toBe(r.epochDripAmount);
  });

  it("honors a withheld percentage (rest stays in vault)", () => {
    const r = computeAirdropAllocations({
      epochDripAmount: 1_000_000n,
      distributionPct: 0.5,
      eligible: map([["a", 1n]]),
    });
    expect(r.distributableAmount).toBe(500_000n);
    expect(r.distributedAmount).toBe(500_000n);
    expect(r.remainderAmount).toBe(500_000n);
  });

  it("drops dust below the token floor into the remainder", () => {
    const r = computeAirdropAllocations({
      epochDripAmount: 1_000_000n,
      eligible: map([["whale", 999_999n], ["shrimp", 1n]]),
      minPayoutTokens: 100n,
    });
    expect(r.allocations.map((a) => a.owner)).toEqual(["whale"]);
    expect(r.dustDroppedCount).toBe(1);
    expect(r.distributedAmount + r.remainderAmount).toBe(r.epochDripAmount);
  });

  it("no eligible holders → nothing distributed, whole drip is remainder", () => {
    const r = computeAirdropAllocations({ epochDripAmount: 5_000n, eligible: map([]) });
    expect(r.allocations).toHaveLength(0);
    expect(r.remainderAmount).toBe(5_000n);
  });
});

describe("epochDripFor (linear vesting)", () => {
  it("sums to exactly totalSupply across all epochs", () => {
    const totalSupply = 1_000_000_007n; // deliberately not divisible
    const epochs = 7;
    let sum = 0n;
    for (let i = 0; i < epochs; i++) sum += epochDripFor(totalSupply, epochs, i);
    expect(sum).toBe(totalSupply);
  });

  it("is even when divisible", () => {
    expect(epochDripFor(1000n, 4, 0)).toBe(250n);
    expect(epochDripFor(1000n, 4, 3)).toBe(250n);
  });

  it("rejects bad epoch indices and counts", () => {
    expect(() => epochDripFor(100n, 0, 0)).toThrow();
    expect(() => epochDripFor(100n, 4, 4)).toThrow();
    expect(() => epochDripFor(100n, 4, -1)).toThrow();
  });
});
