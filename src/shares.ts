import type { HolderMap, Payout } from "./types.js";

const BPS_DENOMINATOR = 10_000n;

/** Convert a fraction in [0,1] to integer basis points (e.g. 0.90 → 9000n). */
export function pctToBasisPoints(pct: number): bigint {
  if (!Number.isFinite(pct) || pct < 0 || pct > 1) {
    throw new Error(`Percentage must be in [0,1], got ${pct}`);
  }
  return BigInt(Math.round(pct * 10_000));
}

export interface ShareInput {
  /** newly claimed creator fees this cycle, in lamports */
  claimedLamports: bigint;
  /** estimated total network fees to send the payouts, in lamports */
  estimatedTxFeesLamports: bigint;
  /** fraction of net claimed paid to holders (rest is creator's) */
  distributionPct: number;
  /** fraction of the holder pool held back as reserve (0 = distribute fully) */
  reservePct: number;
  /** eligible holders (already filtered): owner → token balance */
  eligible: HolderMap;
  /** drop any payout strictly below this; dropped lamports roll into the reserve */
  minPayoutLamports: bigint;
}

export interface ShareResult {
  netClaimedLamports: bigint;
  /** floor(netClaimed × distributionPct) — the holders' gross before reserve */
  holderGrossLamports: bigint;
  /** netClaimed − holderGross — what the creator keeps from the split (~10%) */
  creatorLamports: bigint;
  /** held back from holderGross by reservePct */
  reserveCutLamports: bigint;
  /** the pool actually paid out pro-rata, before the dust drop */
  distributableLamports: bigint;
  eligibleSupply: bigint;
  /** final payouts after the dust drop, sorted by owner for deterministic checkpoints */
  payouts: Payout[];
  /** distributable − sum(payouts before dust): lamports lost to floor() */
  roundingRemainderLamports: bigint;
  /** sum of payouts removed by the dust floor */
  dustDroppedLamports: bigint;
  /** how many recipients were dropped by the dust floor */
  dustDroppedCount: number;
  /** reserveCut + roundingRemainder + dustDropped — everything rolled into reserve */
  reserveRolledLamports: bigint;
}

/** max(0, a) for bigint */
function clampNonNeg(a: bigint): bigint {
  return a < 0n ? 0n : a;
}

/**
 * Compute pro-rata payouts (SPEC §3D). Pure — no I/O, fully deterministic.
 *
 * Money flow (all bigint, basis points so no float drift):
 *   netClaimed   = max(0, claimed − estimatedTxFees)
 *   holderGross  = floor(netClaimed × distributionBps / 10000)
 *   creator      = netClaimed − holderGross
 *   reserveCut   = floor(holderGross × reserveBps / 10000)
 *   distributable= holderGross − reserveCut
 *   payout(h)    = floor(distributable × balance(h) / eligibleSupply)
 *
 * Conservation invariant (enforced in tests):
 *   netClaimed === sum(payouts) + creatorLamports + reserveRolledLamports
 */
export function computeShares(input: ShareInput): ShareResult {
  const distBps = pctToBasisPoints(input.distributionPct);
  const reserveBps = pctToBasisPoints(input.reservePct);

  const netClaimedLamports = clampNonNeg(
    input.claimedLamports - input.estimatedTxFeesLamports,
  );

  const holderGrossLamports = (netClaimedLamports * distBps) / BPS_DENOMINATOR;
  const creatorLamports = netClaimedLamports - holderGrossLamports;

  const reserveCutLamports =
    (holderGrossLamports * reserveBps) / BPS_DENOMINATOR;
  const distributableLamports = holderGrossLamports - reserveCutLamports;

  // Eligible supply
  let eligibleSupply = 0n;
  for (const bal of input.eligible.values()) eligibleSupply += bal;

  // Pro-rata, floor each share.
  const preDust: Payout[] = [];
  let paidBeforeDust = 0n;
  if (eligibleSupply > 0n && distributableLamports > 0n) {
    for (const [owner, balance] of input.eligible) {
      const lamports = (distributableLamports * balance) / eligibleSupply;
      if (lamports > 0n) {
        preDust.push({ owner, lamports });
        paidBeforeDust += lamports;
      }
    }
  }
  const roundingRemainderLamports = distributableLamports - paidBeforeDust;

  // Dust drop: remove payouts below the floor; their lamports roll into reserve.
  const payouts: Payout[] = [];
  let dustDroppedLamports = 0n;
  let dustDroppedCount = 0;
  for (const p of preDust) {
    if (p.lamports < input.minPayoutLamports) {
      dustDroppedLamports += p.lamports;
      dustDroppedCount += 1;
    } else {
      payouts.push(p);
    }
  }
  payouts.sort((a, b) => (a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : 0));

  const reserveRolledLamports =
    reserveCutLamports + roundingRemainderLamports + dustDroppedLamports;

  return {
    netClaimedLamports,
    holderGrossLamports,
    creatorLamports,
    reserveCutLamports,
    distributableLamports,
    eligibleSupply,
    payouts,
    roundingRemainderLamports,
    dustDroppedLamports,
    dustDroppedCount,
    reserveRolledLamports,
  };
}

/** Sum of final payout lamports (helper for callers/logging). */
export function totalPayout(payouts: Payout[]): bigint {
  let sum = 0n;
  for (const p of payouts) sum += p.lamports;
  return sum;
}
