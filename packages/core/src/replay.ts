// The February 2026 replay, shared by scripts/replay-feb.ts and the web app's Replay tab (no SDK: browser-light).
//
// Two timelines, both computed from the saved mainnet data (data/feb2026/):
//  (a) HEADLINE, what the watcher we built would have done. Its OracleJump trigger reads the POOL'S ORACLE, which
//      carried the attack price only from the oracle update (00:15:22 UTC), not from the DEX trade (00:10:21).
//  (b) UPSIDE, NOT IMPLEMENTED: a trigger that watched the DEX market itself (the trades the oracle averages)
//      would have seen the trade's minute.
// The oracle's own price history was not saved, so the detector is warmed up on the market prices (what the oracle
// averages) and then given the price the oracle published at its update.
import { PriceWatch, DEFAULTS, type DetectParams } from './detect.js';

/** The watcher checks every 5 s (TICK_MS default, apps/watcher/src/index.ts): it sees a new price within one check. */
export const WATCHER_TICK_MS = 5_000;
/** ASSUMPTION: time to send the exit and see it confirmed. Our testnet demo exits landed 5 to 10 s after the price jump was confirmed. */
export const SEND_CONFIRM_MS = 15_000;
/** Upside only: a minute-candle trigger learns about a trade when its minute ends (worst case). */
export const CANDLE_MS = 60_000;

export interface Candle {
  timestamp: string | number;
  high: string | number;
  low: string | number;
}
export interface FebEvidence {
  attack_trade: { time: string; price: number | null; hash: string };
  oracle_update: { time: string; hash: string; price_matching_trade: { value: number } };
  attacker_supply: { time: string; hash: string };
  borrows: { created_at: string | null; hash: string | null }[];
}
export interface MarketRow { t: number; high: number; low: number; fire: boolean; warm: boolean; dev?: number }

export function febTimelines(candles: Candle[], ev: FebEvidence, params: DetectParams = DEFAULTS) {
  const trade = Date.parse(ev.attack_trade.time);
  const oracleAt = Date.parse(ev.oracle_update.time);
  const firstBorrow = Date.parse(ev.borrows[0].created_at!);
  const supplyAt = Date.parse(ev.attacker_supply.time);

  // (b) the market: every saved minute candle through the detector
  const market = new PriceWatch(params);
  const rows: MarketRow[] = [];
  let fireCandle: number | undefined;
  for (const c of candles) {
    const t = Number(c.timestamp);
    const v = market.feedRange(t, Number(c.high), Number(c.low));
    rows.push({ t, high: Number(c.high), low: Number(c.low), fire: v.fire, warm: v.fire || v.warm, dev: v.dev });
    if (v.fire && fireCandle === undefined) fireCandle = t;
  }
  const marketExitBy = fireCandle === undefined ? undefined : fireCandle + CANDLE_MS + SEND_CONFIRM_MS;

  // (a) the oracle: warm up on the market prices before the attack minute, then the price published at the update
  const oracle = new PriceWatch(params);
  const tradeMinute = trade - (trade % CANDLE_MS);
  for (const c of candles) if (Number(c.timestamp) < tradeMinute) oracle.feedRange(Number(c.timestamp), Number(c.high), Number(c.low));
  const oraclePrice = ev.oracle_update.price_matching_trade.value;
  const ov = oracle.feedRange(oracleAt, oraclePrice, oraclePrice);
  const oracleExitBy = ov.fire ? oracleAt + WATCHER_TICK_MS + SEND_CONFIRM_MS : undefined;

  const margin = (exitBy?: number) => (exitBy === undefined ? undefined : (firstBorrow - exitBy) / 1000);
  return {
    params,
    trade,
    oracleAt,
    supplyAt,
    firstBorrow,
    tradeToFirstBorrowS: (firstBorrow - trade) / 1000,
    tradeToOracleS: (oracleAt - trade) / 1000,
    /** the time a watcher of the pool's own (oracle) price had, before any send and confirm */
    oracleToFirstBorrowS: (firstBorrow - oracleAt) / 1000,
    supplyBeforeBorrowS: (firstBorrow - supplyAt) / 1000,
    headline: { fires: ov.fire, oraclePrice, dev: ov.dev, base: ov.base, exitBy: oracleExitBy, marginS: margin(oracleExitBy) },
    upside: { fireCandle, exitBy: marketExitBy, marginS: margin(marketExitBy) },
    rows,
  };
}

/** "6 min 27 s" */
export const minSec = (s: number) => Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s';
