// scripts/replay-feb.ts       run: npm run replay:feb     (no keys, no network, no .env)
//
// Feeds the REAL saved mainnet data from February 2026 (USTRY/USDC minute candles,
// downloaded once by scripts/fetch-feb.ts) through the SAME detector the live watcher
// uses, and prints when Fire Exit would have fired compared with the first borrow.
// Optional: LIMIT=0.1 npm run replay:feb   (try another threshold)
import { readFileSync, writeFileSync } from 'node:fs';
import { PriceWatch, DEFAULTS } from '@fire-exit/core';

const candles: any[] = JSON.parse(readFileSync('data/feb2026/ustry_usdc_1m.json', 'utf8'));
const evidence = JSON.parse(readFileSync('data/feb2026/evidence.json', 'utf8'));
const TRADE_AT = Date.parse(evidence.attack_trade.time);
const FIRST_BORROW = Date.parse(evidence.borrows[0].created_at);
const LAG_MS = 15_000; // OUR ASSUMPTION: the exit lands 15 s after we see the finished candle
const params = { ...DEFAULTS, maxDeviation: Number(process.env.LIMIT ?? DEFAULTS.maxDeviation) };
const watch = new PriceWatch(params);
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const iso = (ms: number) => new Date(ms).toISOString().replace('.000', '');

console.log('FIRE EXIT REPLAY  USTRY/USDC  real mainnet data, 21 Feb 18:00 to 22 Feb 00:30 UTC (' + candles.length + ' minutes with trades)');
console.log('rule: fire if a minute\'s high or low is more than ' + params.maxDeviation * 100 + '% from the median of the last ' +
  params.window + ' normal prices (warm-up ' + params.minHistory + ')\n');

let fireAt: number | undefined;
let fired: { t: number; high: number; dev: number; base: number } | undefined;
let worstQuiet = 0;
let shown = 0;
for (const c of candles) {
  const t = Number(c.timestamp);
  const high = Number(c.high);
  const low = Number(c.low);
  // judge the extremes of the minute, not the close (the spike reverted within 36 s)
  const v = watch.feedRange(t, high, low);
  if (v.fire && fireAt === undefined) {
    fireAt = t + 60_000 + LAG_MS; // worst case: we only learn when the minute ends
    fired = { t, high, dev: v.dev, base: v.base };
    console.log(hhmm(t) + '  high ' + high.toFixed(4).padStart(9) + '  >>> FIRE  ' + (v.dev * 100).toFixed(0) + '% away from median ' + v.base.toFixed(4));
  } else if (!v.fire) {
    if (v.dev !== undefined) worstQuiet = Math.max(worstQuiet, v.dev);
    if (fireAt === undefined && shown++ % 6 === 0) {
      console.log(hhmm(t) + '  high ' + high.toFixed(4).padStart(9) + '  ok' + (v.warm ? '  (' + ((v.dev ?? 0) * 100).toFixed(2) + '% from median)' : '  (warming up)'));
    }
  }
}
if (fireAt === undefined || !fired) {
  console.log('NO FIRE: check your data');
  process.exit(1);
}
const margin = (FIRST_BORROW - fireAt) / 1000;
console.log('\nattack trade      ' + iso(TRADE_AT) + '   tx ' + evidence.attack_trade.hash.slice(0, 16) + '...');
console.log('detector fires on the ' + hhmm(fired.t) + ' candle (high ' + fired.high + ')');
console.log('exit submitted by ' + iso(fireAt) + '   (worst case: end of that minute + ' + LAG_MS / 1000 + ' s, an assumption)');
console.log('first borrow      ' + iso(FIRST_BORROW) + '   tx ' + evidence.borrows[0].hash.slice(0, 16) + '...');
console.log('margin            ' + Math.floor(margin / 60) + ' min ' + Math.round(margin % 60) + ' s before the first borrow');
console.log('largest move on a non-firing price in this window: ' + (worstQuiet * 100).toFixed(2) + '% from the median');
console.log('\nThis shows the detector WOULD HAVE FIRED in time. It does not prove every exit would have succeeded:');
console.log('an exit also needs free cash in the pool at that moment.');

writeFileSync(
  'data/feb2026/replay-result.json',
  JSON.stringify({ params, lagMs: LAG_MS, fireCandle: iso(fired.t), fireAt: iso(fireAt), firstBorrow: iso(FIRST_BORROW), marginSeconds: margin, deviation: fired.dev, median: fired.base, worstQuietDeviation: worstQuiet }, null, 2) + '\n',
);
