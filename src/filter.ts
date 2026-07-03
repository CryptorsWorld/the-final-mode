import type { HolderMap } from "./types.js";

/** Known Solana burn / null addresses excluded by default (SPEC §3C). */
export const DEFAULT_BURN_ADDRESSES: readonly string[] = [
  "1nc1nerator11111111111111111111111111111111", // SPL incinerator
  "11111111111111111111111111111111", // system program / null
];

export interface FilterParams {
  /**
   * The pool / bonding-curve address. SPEC §3C: "the single most important exclusion."
   * Pipeline always supplies this (derived from the mint); passing undefined is allowed only
   * for tests that explicitly cover the no-pool case.
   */
  poolAddress?: string;
  /** The creator wallet — never pays itself. */
  creatorWallet?: string;
  /** Operator override list from config (CEX/custodial, extra pools, etc.). */
  excludeAddresses?: Iterable<string>;
  /** Burn/dead addresses; defaults to DEFAULT_BURN_ADDRESSES. */
  burnAddresses?: Iterable<string>;
  /** Drop holders strictly below this token balance (the ENTER threshold). */
  minHolding: bigint;
  /**
   * Token-retention grace: owner → the minimum BALANCE they may fall to and still stay eligible (their
   * previous balance × keepPct). An owner in this map with balance ≥ their floor passes even if below
   * `minHolding` — so a price dump (token count unchanged) never ejects a holder; only selling does.
   * New holders (not in the map) still need the full `minHolding`.
   */
  keepEligible?: Map<string, bigint>;
  /** Drop holders strictly ABOVE this token balance (anti-whale cap); 0/undefined = no cap. */
  maxHolding?: bigint;
}

export type ExclusionReason =
  | "pool"
  | "creator"
  | "burn"
  | "exclude-list"
  | "below-min-holding"
  | "above-max-holding";

export interface ExcludedHolder {
  address: string;
  balance: bigint;
  reason: ExclusionReason;
}

export interface FilterResult {
  eligible: HolderMap;
  excluded: ExcludedHolder[];
}

/**
 * Remove ineligible owners from a holder map (SPEC §3C). Pure — no I/O.
 *
 * Precedence (first match wins, so the audit reason is the most important one):
 *   pool → creator → burn → exclude-list → below-min-holding → above-max-holding
 */
export function filterHolders(holders: HolderMap, params: FilterParams): FilterResult {
  const pool = params.poolAddress;
  const creator = params.creatorWallet;
  const burn = new Set(params.burnAddresses ?? DEFAULT_BURN_ADDRESSES);
  const list = new Set(params.excludeAddresses ?? []);
  const minHolding = params.minHolding;
  const keep = params.keepEligible; // owner → their personal stay-floor balance (token retention)
  const maxHolding = params.maxHolding;

  const eligible: HolderMap = new Map();
  const excluded: ExcludedHolder[] = [];

  for (const [address, balance] of holders) {
    let reason: ExclusionReason | null = null;

    if (pool !== undefined && address === pool) reason = "pool";
    else if (creator !== undefined && address === creator) reason = "creator";
    else if (burn.has(address)) reason = "burn";
    else if (list.has(address)) reason = "exclude-list";
    // Enter at minHolding; an already-eligible holder stays as long as they hold ≥ their retention floor.
    else if (balance < minHolding && !(keep !== undefined && balance >= (keep.get(address) ?? minHolding + 1n))) {
      reason = "below-min-holding";
    }
    else if (maxHolding !== undefined && maxHolding > 0n && balance > maxHolding) {
      reason = "above-max-holding";
    }

    if (reason) excluded.push({ address, balance, reason });
    else eligible.set(address, balance);
  }

  return { eligible, excluded };
}
