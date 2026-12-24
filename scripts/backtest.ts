// scripts/backtest.ts       run: npm run backtest      (no keys, no network)
// Uses the saved DAILY candles (20 Jan to 22 Feb 2026) to choose the threshold from data:
// for each limit, how many quiet days would have false-alarmed, and is the attack caught?
// A day's high and low bound every trade of that day, so this is a bound on every trade.
import { readFileSync, writeFileSync } from 'node:fs';
import { median, DEFAULTS } from '@fire-exit/core';

const days: any[] = JSON.parse(readFileSync('data/feb2026/ustry_usdc_1d.json', 'utf8'));
const ATTACK_DAY = Date.parse('2026-02-22T00:00:00Z');
const quiet = days.filter((d) => Number(d.timestamp) < ATTACK_DAY);
const attack = days.find((d) => Number(d.timestamp) === ATTACK_DAY);
const base = median(quiet.map((d) => Number(d.avg)));
const devOf = (d: any) => Math.max(Math.abs(Number(d.high) / base - 1), Math.abs(Number(d.low) / base - 1));
const day = (d: any) => new Date(Number(d.timestamp)).toISOString().slice(0, 10);

const worst = quiet.reduce((a, d) => (devOf(d) > devOf(a) ? d : a), quiet[0]);
console.log('USTRY/USDC daily candles, real mainnet data. Quiet days: ' + quiet.length + ' (' + day(quiet[0]) + ' to ' + day(quiet[quiet.length - 1]) + ')');
console.log('median of daily average prices: ' + base.toFixed(4));
console.log('lowest quiet low  : ' + Math.min(...quiet.map((d) => Number(d.low))).toFixed(4));
console.log('highest quiet high: ' + Math.max(...quiet.map((d) => Number(d.high))).toFixed(4) + ' on ' + day(worst));
console.log('worst quiet day   : ' + (devOf(worst) * 100).toFixed(2) + '% from the median (' + day(worst) + ')');
console.log('attack day high   : ' + Number(attack.high).toFixed(4) + ' = ' + (devOf(attack) * 100).toFixed(0) + '% from the median\n');

console.log('limit   false-alarm days   attack caught');
const rows = [0.01, 0.02, 0.03, 0.05, 0.06, 0.1, 0.25, 0.5, 0.9].map((limit) => {
  const falseDays = quiet.filter((d) => devOf(d) > limit).map(day);
  const caught = devOf(attack) > limit;
  console.log((limit * 100 + '%').padStart(5) + String(falseDays.length).padStart(13) + (falseDays.length ? ' (' + falseDays.join(', ') + ')' : '').padEnd(15) + (caught ? 'yes' : 'NO').padStart(10));
  return { limit, falseAlarmDays: falseDays, caught };
});
// read by the web app's Replay tab ("Would it have cried wolf?"): it shows these numbers, it does not retype them
const result = {
  pair: 'USTRY/USDC',
  quietDays: quiet.length,
  firstQuietDay: day(quiet[0]),
  lastQuietDay: day(quiet[quiet.length - 1]),
  attackDay: day(attack),
  defaultLimit: DEFAULTS.maxDeviation,
  median: base,
  worstQuietDay: day(worst),
  worstQuietDeviation: devOf(worst),
  attackDeviation: devOf(attack),
  rows,
};
writeFileSync('data/feb2026/backtest-result.json', JSON.stringify(result, null, 2) + '\n');
