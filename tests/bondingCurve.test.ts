import { describe, it, expect } from "vitest";
import {
  calculateBuyTokens,
  calculateSolCost,
  quoteDevBuyForPercent,
  quoteLaunchFunding,
} from "../src/pumpfun/bondingCurve.js";

// Pump.fun-like initial reserves (approx): 1.073B virtual tokens, 30 SOL virtual.
const V_TOKEN = 1_073_000_000_000_000n; // 6 decimals
const V_SOL = 30_000_000_000n; // 30 SOL in lamports
const TOTAL_SUPPLY = 1_000_000_000_000_000n; // 1B tokens, 6 decimals

describe("calculateBuyTokens / calculateSolCost", () => {
  it("buying tokens then pricing them round-trips within rounding", () => {
    const sol = 1_000_000_000n; // 1 SOL
    const tokens = calculateBuyTokens(sol, V_TOKEN, V_SOL);
    expect(tokens).toBeGreaterThan(0n);
    const cost = calculateSolCost(tokens, V_TOKEN, V_SOL);
    // cost to buy that many tokens should be ~= the SOL we put in (within a tiny rounding band)
    const diff = cost > sol ? cost - sol : sol - cost;
    expect(diff).toBeLessThan(10n);
  });

  it("more tokens cost more SOL (monotonic)", () => {
    const a = calculateSolCost(1_000_000_000n, V_TOKEN, V_SOL);
    const b = calculateSolCost(2_000_000_000n, V_TOKEN, V_SOL);
    expect(b).toBeGreaterThan(a);
  });

  it("rejects buying at/above the virtual reserves", () => {
    expect(() => calculateSolCost(V_TOKEN, V_TOKEN, V_SOL)).toThrow();
  });

  it("zero inputs are zero", () => {
    expect(calculateBuyTokens(0n, V_TOKEN, V_SOL)).toBe(0n);
    expect(calculateSolCost(0n, V_TOKEN, V_SOL)).toBe(0n);
  });
});

describe("quoteDevBuyForPercent", () => {
  it("buys the target fraction of total supply and prices it with slippage", () => {
    const q = quoteDevBuyForPercent(0.05, TOTAL_SUPPLY, V_TOKEN, V_SOL, 0.1);
    expect(q.tokenAmount).toBe(TOTAL_SUPPLY / 20n); // 5%
    expect(q.solCostLamports).toBeGreaterThan(0n);
    expect(q.maxSolCostLamports).toBeGreaterThan(q.solCostLamports); // slippage added
  });

  it("a bigger % costs more SOL", () => {
    const small = quoteDevBuyForPercent(0.01, TOTAL_SUPPLY, V_TOKEN, V_SOL);
    const big = quoteDevBuyForPercent(0.1, TOTAL_SUPPLY, V_TOKEN, V_SOL);
    expect(big.solCostLamports).toBeGreaterThan(small.solCostLamports);
  });

  it("rejects out-of-range percentages", () => {
    expect(() => quoteDevBuyForPercent(0, TOTAL_SUPPLY, V_TOKEN, V_SOL)).toThrow();
    expect(() => quoteDevBuyForPercent(1.5, TOTAL_SUPPLY, V_TOKEN, V_SOL)).toThrow();
  });
});

describe("quoteLaunchFunding", () => {
  it("totals create rent + combined buy + fee headroom", () => {
    const createRent = 20_000_000n; // 0.02 SOL
    const feeHeadroom = 5_000_000n; // 0.005 SOL
    const r = quoteLaunchFunding({
      airdropPct: 0.05,
      ownPct: 0.02,
      totalSupply: TOTAL_SUPPLY,
      virtualTokenReserves: V_TOKEN,
      virtualSolReserves: V_SOL,
      createRentLamports: createRent,
      feeHeadroomLamports: feeHeadroom,
    });
    const combined = quoteDevBuyForPercent(0.07, TOTAL_SUPPLY, V_TOKEN, V_SOL, 0.1);
    expect(r.totalLamports).toBe(createRent + combined.maxSolCostLamports + feeHeadroom);
    expect(r.airdrop.tokenAmount).toBe(TOTAL_SUPPLY / 20n);
    expect(r.own.tokenAmount).toBe((TOTAL_SUPPLY * 200n) / 10_000n);
  });
});
