// scripts/replay-feb.ts       run: npm run replay:feb     (no keys, no network, no .env)
//
// The REAL saved mainnet data from February 2026 (USTRY/USDC minute candles from scripts/fetch-feb.ts; transaction
// times from scripts/find-feb-borrows.ts and scripts/fetch-oracle-update.ts) through the SAME detector the live
// watcher uses. Two timelines, both computed here (packages/core/src/replay.ts), none typed in:
//   (a) HEADLINE: the watcher we built reads the pool's ORACLE, so it can react only after the oracle update;
//   (b) UPSIDE, NOT IMPLEMENTED: a trigger on the DEX market itself would have seen the trade minutes earlier.
// Optional: LIMIT=0.1 npm run replay:feb   (try another threshold)
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULTS } from '@fire-exit/core';
import { febTimelines, minSec, WATCHER_TICK_MS, SEND_CONFIRM_MS, CANDLE_MS, type FebEvidence } from '@fire-exit/core/replay';

const candles: any[] = JSON.parse(readFileSync('data/feb2026/ustry_usdc_1m.json', 'utf8'));
const ev: FebEvidence & any = JSON.parse(readFileSync('data/feb2026/evidence.json', 'utf8'));
const params = { ...DEFAULTS, maxDeviation: Number(process.env.LIMIT ?? DEFAULTS.maxDeviation) };
const r = febTimelines(candles, ev, params);
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const hms = (ms: number) => new Date(ms).toISOString().slice(11, 19);
const iso = (ms: number) => new Date(ms).toISOString().replace('.000', '');
const pct = (d?: number) => ((d ?? 0) * 100).toFixed(0) + '%';

console.log('FIRE EXIT REPLAY  USTRY/USDC  real mainnet data, 21 Feb 18:00 to 22 Feb 00:30 UTC (' + candles.length + ' minutes with trades)');
console.log('rule: fire if a price is more than ' + params.maxDeviation * 100 + '% from the median of the last ' +
  params.window + ' normal prices (warm-up ' + params.minHistory + ')\n');

console.log('Market prices (Stellar DEX minute candles) through the detector, each minute\'s high and low:');
let shown = 0;
let worstQuiet = 0;
for (const row of r.rows) {
  if (row.fire) {
    console.log(hhmm(row.t) + '  high ' + row.high.toFixed(4).padStart(9) + '  >>> FIRE  ' + pct(row.dev) + ' away from the median');
    break;
  }
  if (row.dev !== undefined) worstQuiet = Math.max(worstQuiet, row.dev);
  if (shown++ % 6 === 0) console.log(hhmm(row.t) + '  high ' + row.high.toFixed(4).padStart(9) + '  ok' + (row.warm ? '  (' + ((row.dev ?? 0) * 100).toFixed(2) + '% from median)' : '  (warming up)'));
}
if (!r.headline.fires || r.headline.exitBy === undefined || r.upside.exitBy === undefined) {
  console.log('NO FIRE: check your data');
  process.exit(1);
}

console.log('\nTIMELINE (UTC; fetched read-only from mainnet Horizon, saved in data/feb2026/evidence.json)');
console.log(hms(r.trade) + '  attack trade: ' + ev.attack_trade.base_amount + ' USTRY for ' + ev.attack_trade.counter_amount + ' USDC, price ' + ev.attack_trade.price + '   tx ' + ev.attack_trade.hash.slice(0, 16) + '...');
console.log(hms(r.oracleAt) + '  oracle update: the pool\'s oracle publishes ' + r.headline.oraclePrice.toFixed(4) + ' (' + minSec(r.tradeToOracleS) + ' after the trade)   tx ' + ev.oracle_update.hash.slice(0, 16) + '...');
console.log(hms(r.supplyAt) + '  attacker supplies collateral (' + r.supplyBeforeBorrowS + ' s before the first borrow)   tx ' + ev.attacker_supply.hash.slice(0, 16) + '...');
console.log(hms(r.firstBorrow) + '  first borrow   tx ' + ev.borrows[0].hash.slice(0, 16) + '...');
console.log('          trade to first borrow: ' + minSec(r.tradeToFirstBorrowS) + ';  oracle update to first borrow: ' + minSec(r.oracleToFirstBorrowS));

const hm = r.headline;
console.log('\n(a) HEADLINE: THE WATCHER WE BUILT (its OracleJump trigger reads the pool\'s oracle)');
console.log('    oracle price ' + hm.oraclePrice.toFixed(4) + ' is ' + pct(hm.dev) + ' from the median ' + hm.base!.toFixed(4) + ': FIRE');
console.log('    oracle update          ' + hms(r.oracleAt));
console.log('    + one watcher check    ' + WATCHER_TICK_MS / 1000 + ' s   (TICK_MS, the watcher\'s default)');
console.log('    + send and confirm    ' + SEND_CONFIRM_MS / 1000 + ' s   (an assumption: our testnet demo exits landed 5 to 10 s after the price jump was confirmed)');
console.log('    exit by                ' + hms(hm.exitBy!));
console.log('    margin                 ' + minSec(hm.marginS!) + ' before the first borrow');

const up = r.upside;
console.log('\n(b) UPSIDE, NOT IMPLEMENTED (a next step): a trigger that watched the DEX market itself');
console.log('    fires on the ' + hhmm(up.fireCandle!) + ' candle, the minute of the trade (' + hms(r.trade) + ')');
console.log('    exit by ' + hms(up.exitBy!) + '   (end of that minute, ' + CANDLE_MS / 1000 + ' s, + ' + SEND_CONFIRM_MS / 1000 + ' s to send and confirm: assumptions)');
console.log('    margin  ' + minSec(up.marginS!) + ' before the first borrow (' + minSec(up.marginS! - hm.marginS!) + ' more than (a))');

console.log('\nThe oracle\'s own price history was not saved: the detector is warmed up on the market prices (what the oracle');
console.log('averages), and at the update the oracle price became the trade price, because its averaging window held only');
console.log('that one trade (Halborn\'s write-up; BlockSec\'s lists the update transaction; the price in it matches the trade).');
console.log('largest move on a non-firing price before the attack: ' + (worstQuiet * 100).toFixed(2) + '% from the median');
console.log('This shows the detector WOULD HAVE FIRED in time. It does not prove every exit would have succeeded:');
console.log('an exit also needs free cash in the pool at that moment.');

writeFileSync(
  'data/feb2026/replay-result.json',
  JSON.stringify({
    params,
    assumptions: { watcherTickMs: WATCHER_TICK_MS, sendConfirmMs: SEND_CONFIRM_MS, candleMs: CANDLE_MS },
    attackTrade: iso(r.trade),
    oracleUpdate: iso(r.oracleAt),
    attackerSupply: iso(r.supplyAt),
    firstBorrow: iso(r.firstBorrow),
    tradeToFirstBorrowSeconds: r.tradeToFirstBorrowS,
    oracleUpdateToFirstBorrowSeconds: r.oracleToFirstBorrowS,
    headline_watcher_reads_oracle: { oraclePrice: hm.oraclePrice, deviation: hm.dev, median: hm.base, exitBy: iso(hm.exitBy!), marginSeconds: hm.marginS },
    upside_not_implemented_market_trigger: { fireCandle: iso(up.fireCandle!), exitBy: iso(up.exitBy!), marginSeconds: up.marginS },
    worstQuietDeviation: worstQuiet,
  }, null, 2) + '\n',
);
