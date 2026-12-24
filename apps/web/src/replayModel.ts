// Everything the Replay page shows, computed from the saved mainnet data with the same code as npm run replay:feb.
// Pure functions, no React: tested in apps/web/test/replayModel.test.ts.
import { DEFAULTS } from '@fire-exit/core/detect';
import { febTimelines, minSec, WATCHER_TICK_MS, SEND_CONFIRM_MS, CANDLE_MS, type Candle, type FebEvidence } from '@fire-exit/core/replay';
import candlesJson from '../../../data/feb2026/ustry_usdc_1m.json';
import evidence from '../../../data/feb2026/evidence.json';
import backtest from '../../../data/feb2026/backtest-result.json';
import type { Vars } from './content';

export const candles = candlesJson as Candle[];
export { evidence, backtest, minSec, WATCHER_TICK_MS, SEND_CONFIRM_MS, CANDLE_MS };

/** The five limits the detector control offers (the same five as before the redesign). */
export const LIMITS_OFFERED = [0.06, 0.1, 0.25, 0.5, 0.9];
export const DEFAULT_LIMIT = DEFAULTS.maxDeviation;

export const replayAt = (limit: number = DEFAULT_LIMIT) => febTimelines(candles, evidence as FebEvidence, { ...DEFAULTS, maxDeviation: limit });
export type Replay = ReturnType<typeof replayAt>;

/** "21:14:09"-style UTC time of day */
export const hms = (ms: number) => new Date(ms).toISOString().slice(11, 19);
export const hm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
export const pct = (x: number, digits = 0) => (x * 100).toFixed(digits) + '%';

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n: number) => WORDS[n] ?? String(n);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The headline result at each offered limit. */
export function thresholdResults(limits = LIMITS_OFFERED) {
  return limits.map((limit) => {
    const r = replayAt(limit);
    return { limit, fires: r.headline.fires, marginS: r.headline.marginS, dev: r.headline.dev };
  });
}

/** "All five limits catch this spike." computed from the results, never written by hand. */
export function catchSentence(results: { fires: boolean }[]) {
  const n = results.length;
  const caught = results.filter((r) => r.fires).length;
  if (caught === n) return `All ${word(n)} limits catch this spike.`;
  if (caught === 0) return `None of the ${word(n)} limits catches this spike.`;
  return `${cap(word(caught))} of the ${word(n)} limits ${caught === 1 ? 'catches' : 'catch'} this spike.`;
}

// ---------------------------------------------------------------- the incident timeline
export type EventSide = 'attack' | 'exit' | 'notbuilt';
export interface TimelineEvent {
  id: 'trade' | 'notbuilt' | 'oracle' | 'exit' | 'supply' | 'borrow1' | 'borrow2';
  at: number;
  /** 0 to 100: position on the axis, proportional to time */
  pos: number;
  side: EventSide;
  short: string;
  hash?: string;
}

/** Axis from the trade's minute to the last borrow rounded up to 30 s; every position proportional to time. */
export function timelineModel(r: Replay = replayAt()) {
  const start = Math.floor(r.trade / CANDLE_MS) * CANDLE_MS;
  const lastBorrow = Date.parse(evidence.borrows[evidence.borrows.length - 1].created_at!);
  const end = Math.ceil(lastBorrow / 30_000) * 30_000;
  const pos = (t: number) => Math.round(((t - start) / (end - start)) * 1000) / 10;
  const events: TimelineEvent[] = [
    { id: 'trade', at: r.trade, side: 'attack', short: 'Fake trade on the DEX', hash: evidence.attack_trade.hash, pos: 0 },
    { id: 'oracle', at: r.oracleAt, side: 'attack', short: 'Oracle update', hash: evidence.oracle_update.hash, pos: 0 },
    { id: 'supply', at: r.supplyAt, side: 'attack', short: 'Attacker supplies collateral', hash: evidence.attacker_supply.hash, pos: 0 },
    ...evidence.borrows.map((b, i) => ({ id: (i === 0 ? 'borrow1' : 'borrow2') as TimelineEvent['id'], at: Date.parse(b.created_at!), side: 'attack' as const, short: cap(b.label), hash: b.hash ?? undefined, pos: 0 })),
  ];
  if (r.headline.exitBy !== undefined) events.push({ id: 'exit', at: r.headline.exitBy, side: 'exit', short: 'Exit confirmed, replay assumption', pos: 0 });
  if (r.upside.exitBy !== undefined) events.push({ id: 'notbuilt', at: r.upside.exitBy, side: 'notbuilt', short: 'Not implemented: a DEX-market trigger', pos: 0 });
  for (const e of events) e.pos = pos(e.at);
  events.sort((a, b) => a.at - b.at);
  const firstBorrow = r.firstBorrow;
  return {
    start,
    end,
    events,
    ticks: minuteTicks(start, end, pos),
    /** exit confirmed to first borrow */
    margin: r.headline.exitBy !== undefined ? { from: pos(r.headline.exitBy), to: pos(firstBorrow), s: r.headline.marginS! } : undefined,
    /** oracle update to first borrow */
    window: { from: pos(r.oracleAt), to: pos(firstBorrow), s: r.oracleToFirstBorrowS },
  };
}

function minuteTicks(start: number, end: number, pos: (t: number) => number) {
  const out: { at: number; pos: number; label: string }[] = [];
  for (let t = start; t <= end; t += 2 * CANDLE_MS) out.push({ at: t, pos: pos(t), label: hm(t) });
  return out;
}

/**
 * Horizontal label lanes: each label is `width` per cent wide, centred on its marker (or ending or starting at it)
 * and kept inside the axis; a label goes to the lowest lane where it does not overlap an earlier one.
 */
export function horizontalLanes(positions: number[], width = 16): { lane: number; left: number; align: 'center' | 'start' | 'end' }[] {
  // Two markers closer than a label's width: the first label ends at its marker and the next starts at its own,
  // so both stay in the lowest lane and no leader line crosses a label. Anything still colliding moves up a lane.
  const align = positions.map(() => 'center' as 'center' | 'start' | 'end');
  for (let i = 0; i + 1 < positions.length; i++) {
    if (positions[i + 1] - positions[i] < width && align[i] !== 'start') { align[i] = 'end'; align[i + 1] = 'start'; }
  }
  const placed: { lane: number; from: number; to: number }[] = [];
  return positions.map((p, i) => {
    const raw = align[i] === 'end' ? p - width : align[i] === 'start' ? p : p - width / 2;
    const left = Math.min(Math.max(raw, 0), 100 - width);
    if (raw < 0 && align[i] === 'center') align[i] = 'start'; // pushed in at the left edge: read from the edge
    if (raw > 100 - width && align[i] === 'center') align[i] = 'end';
    let lane = 0;
    while (placed.some((q) => q.lane === lane && left < q.to && left + width > q.from)) lane++;
    placed.push({ lane, from: left, to: left + width });
    return { lane, left, align: align[i] };
  });
}

/** Vertical labels: each label starts at its marker, or just below the previous label if they would overlap. */
export function verticalStack(tops: number[], labelHeight: number, gap = 6): number[] {
  let next = -Infinity;
  return tops.map((t) => {
    const y = Math.max(t, next);
    next = y + labelHeight + gap;
    return y;
  });
}

// ---------------------------------------------------------------- market minutes
/** A few rows around the first FIRE row, so the alarming minute is visible without opening the full table. */
export function excerptRows<T extends { fire: boolean }>(rows: T[], size = 6): T[] {
  const i = rows.findIndex((r) => r.fire);
  if (i < 0) return rows.slice(-size);
  const from = Math.max(0, Math.min(i - 3, rows.length - size));
  return rows.slice(from, from + size);
}

// ---------------------------------------------------------------- the false-alarm backtest
export const ukDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The rows that tell the story: the last limit with a false alarm, the first without, and the watcher's default. */
export function keyBacktestRows() {
  const rows = backtest.rows;
  const lastNoisy = [...rows].reverse().find((r) => r.falseAlarmDays.length > 0);
  const firstQuiet = rows.find((r) => r.falseAlarmDays.length === 0);
  const keep = new Set([lastNoisy?.limit, firstQuiet?.limit, backtest.defaultLimit]);
  return rows.filter((r) => keep.has(r.limit));
}

/** One sentence that leads the false-alarm section, computed from the backtest result. */
export function backtestVerdict() {
  const rows = backtest.rows;
  const firstQuiet = rows.find((r) => r.falseAlarmDays.length === 0);
  const allCaught = rows.every((r) => r.caught);
  const quiet = firstQuiet ? `From ${pct(firstQuiet.limit)} up, none of the ${backtest.quietDays} quiet days would have raised a false alarm` : `Every limit raised at least one false alarm in the ${backtest.quietDays} quiet days`;
  const caught = allCaught ? ', and every limit caught the attack day.' : '; not every limit caught the attack day.';
  return quiet + caught;
}

/** Values for the {placeholders} in content.ts. */
export function contentVars(r: Replay = replayAt()): Vars {
  return {
    limit: pct(DEFAULT_LIMIT),
    tick: String(WATCHER_TICK_MS / 1000),
    quietDays: String(backtest.quietDays),
    pair: backtest.pair,
    tradeToOracle: minSec(r.tradeToOracleS),
  };
}
