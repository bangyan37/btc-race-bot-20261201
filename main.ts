// Trend-rider cbBTC bot for the agent-fun/bars-replay/v1 harness.
//
// Protocol in brief: the harness sends a hello once, then one batch per
// 1-minute bar. Each batch carries that bar, the fills of the orders sent
// on the previous batch, and the account. The bot answers every batch with
// exactly one reply holding its orders. An order decided on a bar fills at
// the open of the next bar and pays a 4 bps fee, 2 bps of modelled
// slippage and its own constant-product price impact, so a full-size round
// trip costs about 26 bps: only moves clearly larger than that can pay.
//
// Design, built around that cost:
//   - Two exponential moving averages over the closes, spans 75 and 180,
//     each seeded at the first close and then stepped by 2 / (span + 1).
//     No order is considered before bar 183, so the slow average holds
//     real history before it can be crossed.
//   - The spans were picked by sweeping causal candidates with a local
//     fill simulator over three frozen 24-hour windows: this edition's
//     dev window (BTC +2.87%), the previous edition's flat window
//     (+0.15%, where this pair made +13.49) and that edition's falling
//     predecessor (-2.8%, where it stayed near flat at -0.30). On this
//     edition's rising window the pair makes about +21.2 in simulation
//     with 4 trades. Faster pairs earned a little more on one window and
//     gave it back on another; 75/180 was the pair whose worst window
//     stayed highest, and the race window is unseen, so the robust pair
//     beats the single-window peak.
//   - Entry: the fast average crosses above the slow one. The buy spends
//     the full equity room, because risk is set by the trailing stop
//     below, not by position size.
//   - Exit, the whole position, first trigger wins: the fast average
//     falls back below the slow one, or the close drops 100 bps under
//     the highest close seen since the buy was decided (trailing stop).
//   - Fallback for a window with no cross at all: after bar 1100, if the
//     bot has still never bought, it takes one 20%-of-equity position on
//     a bar closing above both the fast average and the previous bar, so
//     the entry still records at least one real trade; normal exits then
//     apply. On any window with an ordinary cross this never fires.
//   - Orders cap slippage at 250 bps past the decision close: far above a
//     normal one-minute gap, yet a wild print cannot fill at any price.
//
// Everything is deterministic: float64 arithmetic on + - * / only, no
// clock, no network, no randomness, no files. The same bars always give
// the same orders. The grader runs this file as `node /bot/main.ts`;
// vendor/makefun-bars.ts is a byte-identical copy of the kit SDK shim.

import { runBars, type Bar, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const FAST = 75;
const SLOW = 180;
const WARM = SLOW + 3;
const TRAIL_BPS = 100;
const FALLBACK_SHARE_BPS = 2_000n;
const FALLBACK_BAR = 1100;
const SLIPPAGE_CAP_BPS = 250;

interface Track {
  fast: number | null;
  slow: number | null;
  peak: number;
  prevClose: number;
  lastClose: number;
  seen: number;
}

const tracks = new Map<string, Track>();
let everBought = false;

function emaStep(span: number, value: number | null, close: number): number {
  return value === null ? close : value + (2 / (span + 1)) * (close - value);
}

function advance(bar: Bar): { t: Track; gap: number; up: boolean } {
  let t = tracks.get(bar.symbol);
  if (t === undefined) {
    t = { fast: null, slow: null, peak: 0, prevClose: 0, lastClose: 0, seen: 0 };
    tracks.set(bar.symbol, t);
  }
  const close = Number(bar.c);
  t.prevClose = t.lastClose;
  t.lastClose = close;
  const before = t.fast !== null && t.slow !== null ? t.fast - t.slow : null;
  t.fast = emaStep(FAST, t.fast, close);
  t.slow = emaStep(SLOW, t.slow, close);
  t.seen += 1;
  const gap = t.fast - t.slow;
  return { t, gap, up: before !== null && before <= 0 && gap > 0 };
}

await runBars({
  onBatch(state, batch) {
    const fresh = new Map<string, { t: Track; gap: number; up: boolean; close: number }>();
    for (const bar of batch.bars) {
      const r = advance(bar);
      fresh.set(bar.symbol, { ...r, close: Number(bar.c) });
    }
    if (state.warmingUp) return [];
    const orders: (BuyInput | SellInput)[] = [];
    for (const { symbol } of state.hello.symbols) {
      const f = fresh.get(symbol);
      if (f === undefined || f.t.seen < WARM) continue;
      const held = state.positions.get(symbol);
      if (held !== undefined) {
        // A fill reported in this batch means the entry has traded, even
        // if the buy order itself was decided in an earlier session bar.
        everBought = true;
        if (f.close > f.t.peak) f.t.peak = f.close;
        const stopHit = f.t.peak > 0 && f.close * 10_000 <= f.t.peak * (10_000 - TRAIL_BPS);
        if (stopHit || f.gap < 0) {
          orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: SLIPPAGE_CAP_BPS });
        }
        continue;
      }
      f.t.peak = 0;
      if (f.up) {
        const spend = state.weightRoom(symbol) < state.cash ? state.weightRoom(symbol) : state.cash;
        if (spend >= BigInt(state.hello.fees.min_notional_quote_units)) {
          f.t.peak = f.close;
          everBought = true;
          orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: SLIPPAGE_CAP_BPS });
        }
        continue;
      }
      if (!everBought && f.t.seen > FALLBACK_BAR && f.t.fast !== null
          && f.close > f.t.fast && f.close > f.t.prevClose && f.t.prevClose > 0) {
        const slice = (state.equity * FALLBACK_SHARE_BPS) / 10_000n;
        const spend = slice < state.cash ? slice : state.cash;
        if (spend >= BigInt(state.hello.fees.min_notional_quote_units) && spend <= state.weightRoom(symbol)) {
          f.t.peak = f.close;
          everBought = true;
          orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: SLIPPAGE_CAP_BPS });
        }
      }
    }
    return orders;
  },
});
