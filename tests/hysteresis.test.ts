import { describe, it, expect } from "vitest";
import { filterHolders } from "../src/filter.js";

// Token-retention grace: enter at minHolding (=100), but a holder already eligible last cycle stays in
// as long as they still hold ≥ their personal retention floor (keepEligible: owner → floor). This is a
// TOKEN test — a price dump doesn't change token count, so a real holder isn't ejected; only selling is.
const ENTER = 100n;

describe("token-retention grace band", () => {
  it("a NEW holder (not in keepEligible) needs the full entry threshold", () => {
    const holders = new Map([["new-90", 90n], ["new-100", 100n]]);
    const { eligible } = filterHolders(holders, { minHolding: ENTER, keepEligible: new Map() });
    expect(eligible.has("new-90")).toBe(false);
    expect(eligible.has("new-100")).toBe(true);
  });

  it("an existing holder STAYS as long as they hold ≥ their retention floor (a 100x dump can't eject them)", () => {
    // Bought 500 tokens ($50 at the top). Coin dumps 100x — token count is STILL 500. Floor = 80% of 500 = 400.
    // Even though 500 tokens is now worth pennies and the ENTER line is now huge, they keep holding → stay in.
    const holders = new Map([["diamond", 500n]]);
    const { eligible } = filterHolders(holders, {
      minHolding: 1_000_000n, // ENTER line ballooned after the dump
      keepEligible: new Map([["diamond", 400n]]), // floor = 80% of their prior 500
    });
    expect(eligible.has("diamond")).toBe(true); // held their tokens → still in
  });

  it("an existing holder drops out only if they SELL below their floor", () => {
    const holders = new Map([["seller", 350n]]); // sold from 500 down to 350 (< 400 floor)
    const { eligible } = filterHolders(holders, { minHolding: 1_000_000n, keepEligible: new Map([["seller", 400n]]) });
    expect(eligible.has("seller")).toBe(false);
  });

  it("no keepEligible → hard entry threshold", () => {
    const holders = new Map([["a", 85n]]);
    const { eligible } = filterHolders(holders, { minHolding: ENTER });
    expect(eligible.has("a")).toBe(false);
  });
});
