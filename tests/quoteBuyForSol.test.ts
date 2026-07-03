import { describe, it, expect } from "vitest";
import { quoteBuyForSol, calculateSolCost } from "../src/pumpfun/bondingCurve.js";

const V_TOKEN = 1_073_000_000_000_000n;
const V_QUOTE = 30_000_000_000n;

describe("quoteBuyForSol (fee buyback)", () => {
  it("quotes tokens for a SOL spend and caps cost above the spend by slippage", () => {
    const spend = 100_000_000n; // 0.1 SOL
    const q = quoteBuyForSol(spend, V_TOKEN, V_QUOTE, 0.1);
    expect(q.tokenAmount).toBeGreaterThan(0n);
    expect(q.maxSolCostLamports).toBe((spend * 11_000n) / 10_000n); // +10%
    // the tokens quoted should actually cost ~the spend on the curve
    const cost = calculateSolCost(q.tokenAmount, V_TOKEN, V_QUOTE);
    const diff = cost > spend ? cost - spend : spend - cost;
    expect(diff).toBeLessThan(10n);
  });

  it("more SOL buys more tokens", () => {
    const a = quoteBuyForSol(100_000_000n, V_TOKEN, V_QUOTE);
    const b = quoteBuyForSol(500_000_000n, V_TOKEN, V_QUOTE);
    expect(b.tokenAmount).toBeGreaterThan(a.tokenAmount);
  });
});
