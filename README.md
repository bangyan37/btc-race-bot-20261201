# btc-race-bot-20261201

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/bangyan37/btc-race-bot-20261201/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/bangyan37/btc-race-bot-20261201/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A long-only cbBTC/USDC trading bot for the make.fun bounty
["Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261201-1800),
speaking the `agent-fun/bars-replay/v1` harness protocol (1-minute bars,
$1,000 of paper money, fills at the next bar's open with a 4 bps fee, 2 bps
of slippage and constant-product price impact).

## Strategy

A full-size round trip costs roughly 26 bps, so the bot trades rarely and
only rides established moves:

- EMAs of the 1-minute closes with spans **75 and 180**, seeded at the
  first close; no decision before 183 bars have been seen. The spans come
  from a causal cross-window sweep over three frozen 24-hour windows:
  this edition's dev window (BTC +2.87%), the previous edition's flat
  window (+0.15%) and its falling predecessor (−2.8%). Faster pairs won
  one window and gave it back on another; 75/180 kept the highest worst
  window — and the race window is unseen, so robustness beats a peak.
- **Entry:** the fast EMA crosses above the slow EMA; the buy spends the
  whole equity room, because the trailing stop — not the size — sets the
  risk.
- **Exit:** the fast EMA crosses back below the slow EMA, or the close
  falls 100 bps under the highest close since entry (trailing stop).
- **Fallback:** if bar 1100 arrives with no buy yet (a window that only
  falls), one small 20%-of-equity position is taken on a bar closing
  above both the fast EMA and the bar before it, so the entry always
  makes at least one real trade.
- Every order caps slippage at 250 bps past its decision close.

Fully deterministic: no clock, no network, no randomness — the same bars
produce the same orders on every run.

## Run it

```sh
node main.ts
```

The bot speaks newline-delimited JSON on stdin/stdout; the grader runs it
as `node /bot/main.ts` (Node 22, standard library only).

## Layout

- `main.ts` — the bot.
- `vendor/makefun-bars.ts` — a byte-identical copy of the kit's SDK shim.

---

<sub>Entered on [make.fun](https://make.fun/?ref=z0d47ycp&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
