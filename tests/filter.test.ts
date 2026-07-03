import { describe, it, expect } from "vitest";
import { filterHolders, DEFAULT_BURN_ADDRESSES } from "../src/filter.js";
import type { HolderMap } from "../src/types.js";

const map = (entries: [string, bigint][]): HolderMap => new Map(entries);

describe("filterHolders", () => {
  it("excludes the pool address — the most important exclusion (SPEC §3C)", () => {
    const holders = map([
      ["pool", 1_000_000n],
      ["alice", 100n],
    ]);
    const { eligible, excluded } = filterHolders(holders, {
      poolAddress: "pool",
      minHolding: 0n,
    });
    expect(eligible.has("pool")).toBe(false);
    expect(eligible.has("alice")).toBe(true);
    expect(excluded).toContainEqual({ address: "pool", balance: 1_000_000n, reason: "pool" });
  });

  it("DANGER CASE: if pool is not supplied, the pool stays eligible (pipeline must always pass it)", () => {
    const holders = map([
      ["pool", 1_000_000n],
      ["alice", 100n],
    ]);
    const { eligible } = filterHolders(holders, { minHolding: 0n });
    // documents the failure mode the pipeline must prevent
    expect(eligible.has("pool")).toBe(true);
  });

  it("excludes the creator wallet", () => {
    const holders = map([["creator", 500n], ["bob", 50n]]);
    const { eligible } = filterHolders(holders, { creatorWallet: "creator", minHolding: 0n });
    expect(eligible.has("creator")).toBe(false);
    expect(eligible.has("bob")).toBe(true);
  });

  it("excludes default burn addresses", () => {
    const burn = DEFAULT_BURN_ADDRESSES[0]!;
    const holders = map([[burn, 999n], ["carol", 10n]]);
    const { eligible, excluded } = filterHolders(holders, { minHolding: 0n });
    expect(eligible.has(burn)).toBe(false);
    expect(excluded.find((e) => e.address === burn)?.reason).toBe("burn");
  });

  it("excludes operator override list (CEX/custodial)", () => {
    const holders = map([["cex", 800n], ["dave", 20n]]);
    const { eligible } = filterHolders(holders, {
      excludeAddresses: ["cex"],
      minHolding: 0n,
    });
    expect(eligible.has("cex")).toBe(false);
    expect(eligible.has("dave")).toBe(true);
  });

  it("drops holders strictly below MIN_HOLDING, keeps those at the threshold", () => {
    const holders = map([
      ["low", 99n],
      ["exact", 100n],
      ["high", 101n],
    ]);
    const { eligible, excluded } = filterHolders(holders, { minHolding: 100n });
    expect(eligible.has("low")).toBe(false);
    expect(eligible.has("exact")).toBe(true);
    expect(eligible.has("high")).toBe(true);
    expect(excluded.find((e) => e.address === "low")?.reason).toBe("below-min-holding");
  });

  it("precedence: pool wins over min-holding (records the most important reason)", () => {
    const holders = map([["pool", 1n]]);
    const { excluded } = filterHolders(holders, {
      poolAddress: "pool",
      minHolding: 1_000n,
    });
    expect(excluded[0]?.reason).toBe("pool");
  });

  it("returns everyone when nothing is excluded", () => {
    const holders = map([["a", 10n], ["b", 20n]]);
    const { eligible, excluded } = filterHolders(holders, { minHolding: 0n });
    expect(eligible.size).toBe(2);
    expect(excluded).toHaveLength(0);
  });
});
