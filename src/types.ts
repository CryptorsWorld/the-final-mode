/** Shared domain types. Balances are in token base units (bigint); SOL amounts in lamports (bigint). */

/** A token-account row as returned by the RPC, before dedupe. */
export interface TokenAccountRow {
  owner: string;
  /** raw token amount in base units */
  amount: bigint;
}

/** Deduped holder: one entry per owner, balances summed. */
export type HolderMap = Map<string, bigint>;

/** A computed payout to a single owner, in lamports. */
export interface Payout {
  owner: string;
  lamports: bigint;
}

/** Per-coin airdrop config (token drip). Vault SECRET is stored separately, never here. */
/** One leg of a piecewise vesting cadence (e.g. 30-min drips for the first 12h, then 6h). */
export interface SchedulePhase {
  epochs: number;
  intervalSecs: number;
}

export interface CoinAirdrop {
  /** the service-held airdrop wallet pubkey holding the supply */
  vaultWallet: string;
  /** total airdrop supply to vest (token base units) */
  totalSupply: string;
  /** vesting schedule */
  startTs: number;
  intervalSecs: number;
  totalEpochs: number;
  /**
   * Piecewise cadence. When present, drip TIMING and AMOUNTS are time-weighted across these phases
   * (fixed total duration regardless of supply %). When absent, the legacy uniform intervalSecs/
   * totalEpochs (equal drips) applies. `totalEpochs` still equals the sum of phase epochs.
   */
  phases?: SchedulePhase[];
  /** fraction of each drip distributed (default 1.0) */
  distributionPct?: number;
  /** dust floor in token base units */
  minPayoutTokens?: string;
  /** total token supply (base units) — set for onboarded coins whose supply isn't on a pump curve */
  tokenTotalSupply?: string;
  /** Streamflow stream id — set when the supply is locked in a trustless vesting stream (onboarding) */
  vestingStreamId?: string;
}

/** A coin we launched (or are managing). The distributor reads the active one. */
export interface Coin {
  mint: string;
  name?: string;
  symbol?: string;
  /** coin image (IPFS gateway URL), for the launch UI cards/detail */
  imageUrl?: string;
  /** short description shown on the coin page */
  description?: string;
  /** social links shown on the coin page */
  socials?: { website?: string; twitter?: string; telegram?: string };
  /** creator wallet pubkey (base58) — the wallet whose vault accrues fees (we control it) */
  creatorWallet: string;
  /** pool / bonding-curve address, derived from the mint — the critical exclusion */
  poolAddress: string;
  /** the deployer/signer wallet (the customer in production) */
  signerWallet?: string;
  launchedAt: string;
  /** single-coin flag for the manual scripts (the scheduler services all coins) */
  active: boolean;
  /** scheduler opt-out: set false to stop auto-servicing this coin (default = serviced) */
  serviced?: boolean;
  /** true for an EXISTING token onboarded to our airdrop engine (we're not the creator → no buyback) */
  onboarded?: boolean;
  airdrop?: CoinAirdrop;
}

/** Result of the claim step. */
export interface ClaimResult {
  /** newly claimed amount this cycle = balanceAfter − balanceBefore */
  claimedLamports: bigint;
  balanceBeforeLamports: bigint;
  balanceAfterLamports: bigint;
  /** provider-specific tx signatures, for the audit log */
  signatures: string[];
}

/**
 * Batch lifecycle for crash-safe sending:
 *   pending   → not yet touched
 *   prepared  → blockhash chosen + persisted (so the tx is deterministic across a resume)
 *   sent      → broadcast; signature persisted
 *   confirmed → finalized on-chain; recipients are PAID, never re-send
 *   failed    → terminal failure for this attempt; eligible for a fresh re-prepare
 */
export type BatchStatus = "pending" | "prepared" | "sent" | "confirmed" | "failed";

export interface SendBatch {
  index: number;
  payouts: Payout[];
  status: BatchStatus;
  signature?: string;
}

/** Persisted record for one distribution cycle. Written before any send; updated as batches confirm. */
export interface CycleRecord {
  cycleId: string;
  createdAt: string;
  network: string;
  tokenMint: string;
  dryRun: boolean;

  claimedLamports: string;
  estimatedTxFeesLamports: string;
  netClaimedLamports: string;
  distributableLamports: string;
  reserveRolledLamports: string;

  /** holder snapshot (owner → balance string), for hold-time eligibility later */
  snapshot: Record<string, string>;
  eligibleSupply: string;

  batches: SerializedBatch[];
  status: "open" | "complete";
}

export interface SerializedBatch {
  index: number;
  status: BatchStatus;
  signature?: string;
  /** blockhash chosen at prepare time — persisted so a resumed send rebuilds the SAME tx */
  blockhash?: string;
  lastValidBlockHeight?: number;
  payouts: { owner: string; lamports: string }[];
}
