// The February 2026 replay, computed from the saved mainnet data (data/feb2026/). These numbers are the README's
// headline: if the data or the detector changes, this test says so.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { febTimelines, minSec, WATCHER_TICK_MS, SEND_CONFIRM_MS } from '../src/replay.js';
import { DEFAULTS } from '../src/detect.js';

const candles = JSON.parse(readFileSync('data/feb2026/ustry_usdc_1m.json', 'utf8'));
const ev = JSON.parse(readFileSync('data/feb2026/evidence.json', 'utf8'));
const iso = (ms?: number) => new Date(ms!).toISOString().replace('.000', '');
const r = febTimelines(candles, ev);

describe('February 2026 replay: two timelines', () => {
  it('uses the saved Horizon times: trade, oracle update, attacker supply, first borrow', () => {
    expect(iso(r.trade)).toBe('2026-02-22T00:10:21Z');
    expect(iso(r.oracleAt)).toBe(ev.oracle_update.time);
    expect(ev.oracle_update.successful).toBe(true);
    expect(ev.oracle_update.first_borrow_reads_this_oracle).toBe(true);
    expect(r.supplyBeforeBorrowS).toBe(18);
    expect(minSec(r.tradeToFirstBorrowS)).toBe('11 min 48 s');
    expect(minSec(r.oracleToFirstBorrowS)).toBe('6 min 47 s');
  });

  it('(a) headline, the watcher we built: fires on the oracle price, exit by update + 5 s + 15 s = 6 min 27 s before the first borrow', () => {
    expect(WATCHER_TICK_MS + SEND_CONFIRM_MS).toBe(20_000);
    expect(r.headline.fires).toBe(true);
    expect(r.headline.oraclePrice).toBeCloseTo(106.7373, 4);
    expect(iso(r.headline.exitBy)).toBe('2026-02-22T00:15:42Z');
    expect(r.headline.marginS).toBe(387);
    expect(minSec(r.headline.marginS!)).toBe('6 min 27 s');
  });

  it('(b) upside, not built: a market trigger would fire on the 00:10 candle, 10 min 54 s before the first borrow', () => {
    expect(iso(r.upside.fireCandle)).toBe('2026-02-22T00:10:00Z');
    expect(iso(r.upside.exitBy)).toBe('2026-02-22T00:11:15Z');
    expect(minSec(r.upside.marginS!)).toBe('10 min 54 s');
    expect(minSec(r.upside.marginS! - r.headline.marginS!)).toBe('4 min 27 s');
  });

  it('uses the detector defaults (25%, window 60, warm-up 20) and every saved minute', () => {
    expect(r.params).toEqual(DEFAULTS);
    expect(DEFAULTS).toEqual({ window: 60, minHistory: 20, maxDeviation: 0.25 });
    expect(r.rows).toHaveLength(candles.length);
  });
});
