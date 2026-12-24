import { describe, expect, it } from 'vitest';
import {
  LIMITS_OFFERED, DEFAULT_LIMIT, backtest, backtestVerdict, catchSentence, excerptRows, horizontalLanes,
  keyBacktestRows, minSec, replayAt, thresholdResults, timelineModel, verticalStack,
} from '../src/replayModel';

describe('the incident timeline, to scale', () => {
  const m = timelineModel(replayAt());
  const at = (id: string) => m.events.find((e) => e.id === id)!.pos;

  it('runs from 00:10:00 to 00:24:30 UTC on 22 February 2026', () => {
    expect(new Date(m.start).toISOString()).toBe('2026-02-22T00:10:00.000Z');
    expect(new Date(m.end).toISOString()).toBe('2026-02-22T00:24:30.000Z');
  });

  it('puts every event where the design brief measured it (per cent of the axis)', () => {
    expect(at('trade')).toBe(2.4);
    expect(at('notbuilt')).toBe(8.6);
    expect(at('oracle')).toBe(37);
    expect(at('exit')).toBe(39.3);
    expect(at('supply')).toBe(81.7);
    expect(at('borrow1')).toBe(83.8);
    expect(at('borrow2')).toBe(99.7);
  });

  it('brackets 6 min 27 s (exit to first borrow) and 6 min 47 s (oracle update to first borrow)', () => {
    expect(m.margin).toEqual({ from: 39.3, to: 83.8, s: 387 });
    expect(minSec(m.margin!.s)).toBe('6 min 27 s');
    expect(m.window).toEqual({ from: 37, to: 83.8, s: 407 });
    expect(minSec(m.window.s)).toBe('6 min 47 s');
  });

  it('labels the exit as an assumption and the DEX trigger as not implemented', () => {
    expect(m.events.find((e) => e.id === 'exit')!.short).toBe('Exit confirmed, replay assumption');
    expect(m.events.find((e) => e.id === 'notbuilt')!.short).toMatch(/^Not implemented/);
  });
});

describe('label placement', () => {
  it('keeps close markers in one lane, the first label ending and the next starting at its marker', () => {
    const [trade, oracle, supply, b1, b2] = horizontalLanes([2.4, 37, 81.7, 83.8, 99.7], 16);
    expect(trade).toMatchObject({ lane: 0, left: 0, align: 'start' });
    expect(oracle).toMatchObject({ lane: 0, align: 'center' });
    expect(supply).toMatchObject({ lane: 0, align: 'end' });
    expect(b1).toMatchObject({ lane: 0, align: 'start' });
    expect(b2.lane).toBe(1);
  });

  it('never overlaps two labels in the same lane', () => {
    const ps = [1, 5, 9, 30, 31, 32, 70, 99];
    const l = horizontalLanes(ps, 16);
    for (let i = 0; i < l.length; i++) {
      for (let j = i + 1; j < l.length; j++) {
        if (l[i].lane !== l[j].lane) continue;
        expect(l[i].left + 16 <= l[j].left || l[j].left + 16 <= l[i].left).toBe(true);
      }
    }
  });

  it('stacks vertical labels without overlap', () => {
    expect(verticalStack([0, 10, 200], 30, 6)).toEqual([0, 36, 200]);
  });
});

describe('the detector control', () => {
  it('offers the same five limits as before the redesign, with 25% as the default', () => {
    expect(LIMITS_OFFERED).toEqual([0.06, 0.1, 0.25, 0.5, 0.9]);
    expect(DEFAULT_LIMIT).toBe(0.25);
  });

  it('computes each limit: every one fires on the oracle update, 6 min 27 s before the first borrow', () => {
    const rs = thresholdResults();
    expect(rs.map((r) => r.limit)).toEqual(LIMITS_OFFERED);
    for (const r of rs) {
      expect(r.fires).toBe(true);
      expect(minSec(r.marginS!)).toBe('6 min 27 s');
    }
    expect(catchSentence(rs)).toBe('All five limits catch this spike.');
  });

  it('writes the catch sentence from the results, whatever they are', () => {
    const f = (n: number) => Array.from({ length: 5 }, (_, i) => ({ fires: i < n }));
    expect(catchSentence(f(0))).toBe('None of the five limits catches this spike.');
    expect(catchSentence(f(4))).toBe('Four of the five limits catch this spike.');
    expect(catchSentence(f(1))).toBe('One of the five limits catches this spike.');
  });
});

describe('the market minutes excerpt', () => {
  it('shows three rows before the first FIRE row and the rows after it', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ i, fire: i === 10 }));
    expect(excerptRows(rows, 6).map((r) => r.i)).toEqual([7, 8, 9, 10, 11, 12]);
  });
  it('stays inside the table near its ends, and shows the last rows if nothing fired', () => {
    expect(excerptRows(Array.from({ length: 8 }, (_, i) => ({ i, fire: i === 1 })), 6).map((r) => r.i)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(excerptRows(Array.from({ length: 8 }, (_, i) => ({ i, fire: false })), 3).map((r) => r.i)).toEqual([5, 6, 7]);
  });
});

describe('would it have cried wolf?', () => {
  it('shows the last noisy limit, the first quiet one and the default (5%, 6% and 25%)', () => {
    expect(keyBacktestRows().map((r) => r.limit)).toEqual([0.05, 0.06, 0.25]);
  });
  it('leads with a sentence computed from the backtest', () => {
    expect(backtestVerdict()).toBe(`From 6% up, none of the ${backtest.quietDays} quiet days would have raised a false alarm, and every limit caught the attack day.`);
  });
});
