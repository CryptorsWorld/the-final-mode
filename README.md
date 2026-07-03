# The Final Mode — Distribution Engine (core)

**[The Final Mode](https://finalmode.fun)** is a Solana launchpad where coins *reward the people who hold them*. A slice of every coin's supply is **locked on-chain** and drips to holders over time, and the coin's **creator fees are used to buy the token back and airdrop it to holders** — all on-chain, automatic, and verifiable.

- 🌐 **Live app:** https://finalmode.fun
- 📊 **Live transparency stats:** https://finalmode.fun/stats — every fee claimed, bought back, and airdropped, across every coin
- 🔒 **Flagship coin `$MODE`** — its airdrop supply is locked in a **non-cancelable Streamflow vesting stream** (provably un-ruggable):
  - Token mint: `4CPjy7dvX2hBFQKRwywECZUMkdbBHmiCyZHyMFVVLSEM`
  - Verify the lock yourself on [Streamflow](https://app.streamflow.finance) — stream `9xHaKw5EorKM5KgyLGmYJpCZcvs6jb5xPq3ihQYeJp4T`

## What's in this repository

The **transparent core** of the distribution engine — the pure, deterministic money-math that decides who receives what, fully unit-tested. There are **no RPC keys, no wallets, and no operational infrastructure here** — just the logic anyone can read and audit.

| Module | Responsibility |
|---|---|
| [`src/shares.ts`](src/shares.ts) | Pro-rata payout math. Floor division so **no holder is ever over-paid**; the rounding remainder rolls into a reserve. |
| [`src/filter.ts`](src/filter.ts) | Eligibility + exclusions. **The liquidity pool is always excluded** (paying it would just recycle value into liquidity), plus a minimum-holding floor, an optional whale cap, and a hysteresis grace so honest holders aren't ejected by a momentary price blip. |
| [`src/airdrop/allocate.ts`](src/airdrop/allocate.ts) | Per-epoch airdrop token allocation. Conservation invariant: `drip = distributed + remainder`. |
| [`src/airdrop/schedulePolicy.ts`](src/airdrop/schedulePolicy.ts) | Vesting-schedule builder — total duration, drip cadence, and phased drips. |
| [`src/airdrop/scheduler.ts`](src/airdrop/scheduler.ts) | Pure epoch timing — which drips are due, and when the next one unlocks. |
| [`src/pumpfun/bondingCurve.ts`](src/pumpfun/bondingCurve.ts) | Constant-product bonding-curve math — buy quotes and dev-buy sizing. |

Every module is **pure** (bigint arithmetic, no side effects, no network), which is why the whole thing is exhaustively unit-testable.

## The rules — enforced in code, not just promised

- **The pool is always excluded** from rewards.
- **No holder is ever over-paid** — payouts floor-divide; the remainder rolls into a reserve accumulator.
- **Holders are deduped by owner** — a token account is not a holder; balances are summed per owner.
- **Hold-time eligibility** — rewards go to holders who held through the previous cycle, so buy-and-dump flippers don't qualify.

## Run the tests

```bash
npm install
npm test
```

## License

[MIT](LICENSE)
