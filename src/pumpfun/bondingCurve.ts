/**
 * Pump.fun bonding-curve math (pure). Constant-product AMM: k = virtualTokenReserves ×
 * virtualSolReserves. Used to (a) size a dev buy for a target % of supply and (b) compute the SOL a
 * customer must fund. All bigint — these feed money math, so no float.
 *
 * Live reserves come from the on-chain global account (readGlobalAccount); the formulas here are
 * the stable curve math the program uses.
 */

const BPS = 10_000n;

/** Tokens received for spending `solLamports`: tokensOut = vToken × solIn / (vSol + solIn). */
export function calculateBuyTokens(
  solLamports: bigint,
  virtualTokenReserves: bigint,
  virtualSolReserves: bigint,
): bigint {
  if (solLamports <= 0n) return 0n;
  return (virtualTokenReserves * solLamports) / (virtualSolReserves + solLamports);
}

/**
 * SOL cost (lamports) to buy exactly `tokenAmount` tokens: vSol × tokens / (vToken − tokens), +1 to
 * round up so we never under-pay. Throws if the amount exceeds the virtual token reserves.
 */
export function calculateSolCost(
  tokenAmount: bigint,
  virtualTokenReserves: bigint,
  virtualSolReserves: bigint,
): bigint {
  if (tokenAmount <= 0n) return 0n;
  if (tokenAmount >= virtualTokenReserves) {
    throw new Error("token amount exceeds virtual token reserves");
  }
  return (virtualSolReserves * tokenAmount) / (virtualTokenReserves - tokenAmount) + 1n;
}

export interface SpendQuote {
  /** tokens received for spending the SOL */
  tokenAmount: bigint;
  /** max lamports to allow (slippage cap) — use as max_sol_cost on the buy */
  maxSolCostLamports: bigint;
}

/** Quote a buy by SOL spend (for the fee buyback): how many tokens `solLamports` gets, + slippage cap. */
export function quoteBuyForSol(
  solLamports: bigint,
  virtualTokenReserves: bigint,
  virtualSolReserves: bigint,
  slippagePct = 0.1,
): SpendQuote {
  const tokenAmount = calculateBuyTokens(solLamports, virtualTokenReserves, virtualSolReserves);
  const slipBps = BigInt(Math.round((1 + slippagePct) * 10_000));
  const maxSolCostLamports = (solLamports * slipBps) / 10_000n;
  return { tokenAmount, maxSolCostLamports };
}

export interface DevBuyQuote {
  /** tokens to buy (base units) = totalSupply × targetPct */
  tokenAmount: bigint;
  /** SOL cost in lamports at the current curve state */
  solCostLamports: bigint;
  /** SOL cost incl. slippage tolerance — use as max_sol_cost on the buy */
  maxSolCostLamports: bigint;
}

/**
 * Quote a dev buy for a target fraction of total supply (e.g. 0.05 = 5%). `targetPct` in [0,1].
 * Reserves are the current curve state (initial reserves at launch).
 */
export function quoteDevBuyForPercent(
  targetPct: number,
  totalSupply: bigint,
  virtualTokenReserves: bigint,
  virtualSolReserves: bigint,
  slippagePct = 0.1,
): DevBuyQuote {
  if (!Number.isFinite(targetPct) || targetPct <= 0 || targetPct > 1) {
    throw new Error(`targetPct must be in (0,1], got ${targetPct}`);
  }
  const targetBps = BigInt(Math.round(targetPct * 10_000));
  const tokenAmount = (totalSupply * targetBps) / BPS;
  const solCostLamports = calculateSolCost(tokenAmount, virtualTokenReserves, virtualSolReserves);
  const slipBps = BigInt(Math.round((1 + slippagePct) * 10_000));
  const maxSolCostLamports = (solCostLamports * slipBps) / BPS;
  return { tokenAmount, solCostLamports, maxSolCostLamports };
}

/**
 * Total SOL a customer must fund the launch wallet with: create rent + the cost of buying BOTH the
 * airdrop and own-supply portions + tx-fee headroom + a safety buffer. Returns lamports.
 */
export function quoteLaunchFunding(args: {
  airdropPct: number;
  ownPct: number;
  totalSupply: bigint;
  virtualTokenReserves: bigint;
  virtualSolReserves: bigint;
  createRentLamports: bigint;
  feeHeadroomLamports: bigint;
  vaultBootstrapLamports?: bigint;
  slippagePct?: number;
}): { totalLamports: bigint; airdrop: DevBuyQuote; own: DevBuyQuote } {
  // Both portions buy off the SAME initial curve in one tx; quote the combined token amount so the
  // slippage/curve movement is captured, then split is informational.
  const combinedPct = args.airdropPct + args.ownPct;
  const combined = quoteDevBuyForPercent(
    combinedPct,
    args.totalSupply,
    args.virtualTokenReserves,
    args.virtualSolReserves,
    args.slippagePct,
  );
  const airdrop = quoteDevBuyForPercent(
    args.airdropPct,
    args.totalSupply,
    args.virtualTokenReserves,
    args.virtualSolReserves,
    args.slippagePct,
  );
  // own can be 0 (all airdrop, no dev bag) — quoteDevBuyForPercent requires > 0, so guard it
  const own: DevBuyQuote =
    args.ownPct > 0
      ? quoteDevBuyForPercent(
          args.ownPct,
          args.totalSupply,
          args.virtualTokenReserves,
          args.virtualSolReserves,
          args.slippagePct,
        )
      : { tokenAmount: 0n, solCostLamports: 0n, maxSolCostLamports: 0n };
  const totalLamports =
    args.createRentLamports +
    combined.maxSolCostLamports +
    args.feeHeadroomLamports +
    (args.vaultBootstrapLamports ?? 0n);
  return { totalLamports, airdrop, own };
}
