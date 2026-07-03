import type { HolderMap } from "../types.js";
import { pctToBasisPoints } from "../shares.js";

/**
 * Pure pro-rata math for the token airdrop (Module 7). Mirrors the SOL `shares` engine, but in
 * token base units and with no tx-fee subtraction (token-transfer fees are paid in SOL by the vault
 * wallet, separately). All bigint; no float drift.
 */

const BPS = 10_000n;

export interface AirdropAllocation {
  owner: string;
  /** token amount in base units */
  amount: bigint;
}

export interface AirdropResult {
  epochDripAmount: bigint;
  /** epochDrip × distributionPct — the pool actually split among holders */
  distributableAmount: bigint;
  eligibleSupply: bigint;
  /** final allocations after the dust drop, sorted by owner */
  allocations: AirdropAllocation[];
  distributedAmount: bigint;
  /** tokens NOT sent this epoch (rounding + dust + the withheld pct) — stays in the vault */
  remainderAmount: bigint;
  dustDroppedAmount: bigint;
  dustDroppedCount: number;
}

export interface AirdropInput {
  /** tokens to release this epoch (base units) */
  epochDripAmount: bigint;
  /** fraction of the drip that goes to holders; default 1.0 (the whole drip) */
  distributionPct?: number;
  eligible: HolderMap;
  /** drop allocations below this many base units (dust); default 0 */
  minPayoutTokens?: bigint;
}

/**
 * Allocate one epoch's drip pro-rata to eligible holders by token balance. Conservation holds by
 * construction: epochDripAmount === distributedAmount + remainderAmount.
 */
export function computeAirdropAllocations(input: AirdropInput): AirdropResult {
  const distBps = pctToBasisPoints(input.distributionPct ?? 1);
  const minPayout = input.minPayoutTokens ?? 0n;
  const epochDripAmount = input.epochDripAmount < 0n ? 0n : input.epochDripAmount;
  const distributableAmount = (epochDripAmount * distBps) / BPS;

  let eligibleSupply = 0n;
  for (const b of input.eligible.values()) eligibleSupply += b;

  const pre: AirdropAllocation[] = [];
  let paid = 0n;
  if (eligibleSupply > 0n && distributableAmount > 0n) {
    for (const [owner, bal] of input.eligible) {
      const amount = (distributableAmount * bal) / eligibleSupply;
      if (amount > 0n) {
        pre.push({ owner, amount });
        paid += amount;
      }
    }
  }

  const allocations: AirdropAllocation[] = [];
  let dustDroppedAmount = 0n;
  let dustDroppedCount = 0;
  for (const a of pre) {
    if (a.amount < minPayout) {
      dustDroppedAmount += a.amount;
      dustDroppedCount += 1;
    } else {
      allocations.push(a);
    }
  }
  allocations.sort((a, b) => (a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : 0));

  const distributedAmount = allocations.reduce((s, a) => s + a.amount, 0n);
  const remainderAmount = epochDripAmount - distributedAmount;

  return {
    epochDripAmount,
    distributableAmount,
    eligibleSupply,
    allocations,
    distributedAmount,
    remainderAmount,
    dustDroppedAmount,
    dustDroppedCount,
  };
}

/**
 * Linear vesting schedule: how many tokens epoch `epochIndex` releases. Uses cumulative-floor so the
 * sum over all epochs equals `totalSupply` exactly (the rounding lands in the final epochs, never
 * stranding tokens).
 */
export function epochDripFor(
  totalSupply: bigint,
  totalEpochs: number,
  epochIndex: number,
): bigint {
  if (totalEpochs <= 0) throw new Error("totalEpochs must be > 0");
  if (epochIndex < 0 || epochIndex >= totalEpochs) {
    throw new Error(`epochIndex ${epochIndex} out of range [0, ${totalEpochs})`);
  }
  const n = BigInt(totalEpochs);
  const cumulative = (k: bigint) => (totalSupply * k) / n;
  return cumulative(BigInt(epochIndex) + 1n) - cumulative(BigInt(epochIndex));
}

/**
 * Time-weighted vesting: how many tokens epoch `epochIndex` releases when epochs have UNEQUAL
 * intervals (e.g. 30-min drips for 12h, then 6h). Each epoch's share is proportional to its own
 * interval, so the emission RATE is constant across phases and the whole supply vests over exactly
 * `Σ intervals` seconds — independent of supply size. Cumulative-floor telescopes so the sum over all
 * epochs equals `totalSupply` exactly (no stranded tokens; the last epochs absorb the rounding).
 */
export function phasedEpochDripFor(
  totalSupply: bigint,
  intervals: number[],
  epochIndex: number,
): bigint {
  if (intervals.length === 0) throw new Error("intervals must be non-empty");
  if (epochIndex < 0 || epochIndex >= intervals.length) {
    throw new Error(`epochIndex ${epochIndex} out of range [0, ${intervals.length})`);
  }
  let totalSecs = 0;
  for (const s of intervals) totalSecs += s;
  if (totalSecs <= 0) throw new Error("schedule has zero total duration");
  const totalBig = BigInt(totalSecs);
  const prefixSecs = (k: number) => {
    let s = 0;
    for (let i = 0; i < k; i++) s += intervals[i]!;
    return BigInt(s);
  };
  const cumulative = (k: number) => (totalSupply * prefixSecs(k)) / totalBig;
  return cumulative(epochIndex + 1) - cumulative(epochIndex);
}

