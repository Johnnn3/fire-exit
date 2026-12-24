import { describe, it, expect } from 'vitest';
import { judge, median, PriceWatch, DEFAULTS } from '../src/index.js';

// deterministic "random" wobble so the test never flakes
function wobble(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31 - 0.5; // -0.5 .. 0.5
  };
}

const quiet = (n: number, around = 1.057, pct = 0.003, seed = 7) => {
  const r = wobble(seed);
  return Array.from({ length: n }, () => around * (1 + 2 * pct * r()));
};

describe('median', () => {
  it('works for odd and even lengths', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('PriceWatch (defaults: window 60, minHistory 20, limit 25%)', () => {
  it('40 quiet prices around 1.057 never fire', () => {
    const w = new PriceWatch();
    for (const [i, p] of quiet(40).entries()) expect(w.feed(i, p).fire).toBe(false);
    expect(w.warm).toBe(true);
  });

  it('then 106.74 fires, about 10,000% away', () => {
    const w = new PriceWatch();
    quiet(40).forEach((p, i) => w.feed(i, p));
    const v = w.feed(41, 106.7372828);
    expect(v.fire).toBe(true);
    if (v.fire) expect(v.dev).toBeGreaterThan(99);
  });

  it('never learns the outlier: normal prices after a fire do not fire', () => {
    const w = new PriceWatch();
    quiet(40).forEach((p, i) => w.feed(i, p));
    for (let i = 0; i < 30; i++) expect(w.feed(100 + i, 106.74).fire).toBe(true); // a sustained attack keeps firing
    expect(w.feed(200, 1.057).fire).toBe(false);
  });

  it('a slow drift of 0.5% per sample over 200 samples never fires (the median follows)', () => {
    const w = new PriceWatch();
    let p = 1;
    for (let i = 0; i < 200; i++) {
      p *= 1.005;
      expect(w.feed(i, p).fire).toBe(false);
    }
  });

  it('fewer than 20 samples never fire (warming up)', () => {
    const w = new PriceWatch();
    quiet(19).forEach((p, i) => w.feed(i, p));
    expect(w.warm).toBe(false);
    const v = w.feed(20, 1000);
    expect(v.fire).toBe(false);
    if (!v.fire) expect(v.warm).toBe(false);
  });

  it('KNOWN LIMIT: a sudden but real 30% move also fires (volatile assets need a bigger limit)', () => {
    const w = new PriceWatch();
    quiet(40).forEach((p, i) => w.feed(i, p));
    expect(w.feed(50, 1.057 * 1.3).fire).toBe(true);
    const wide = new PriceWatch({ ...DEFAULTS, maxDeviation: 0.5 });
    quiet(40).forEach((p, i) => wide.feed(i, p));
    expect(wide.feed(50, 1.057 * 1.3).fire).toBe(false);
  });

  it('a crash (price falls 90%) fires too', () => {
    const w = new PriceWatch();
    quiet(40).forEach((p, i) => w.feed(i, p));
    expect(w.feed(50, 0.1).fire).toBe(true);
  });

  it('a zero or broken price fires', () => {
    const hist = quiet(30).map((price, t) => ({ t, price }));
    expect(judge(hist, 0).fire).toBe(true);
    expect(judge(hist, Number.NaN).fire).toBe(true);
  });

  it('feedRange judges the high and the low, so a spike that reverts is still caught', () => {
    const w = new PriceWatch();
    quiet(40).forEach((p, i) => w.feedRange(i, p * 1.001, p * 0.999));
    // the Feb 2026 minute: high 106.74, but the close was back at 1.057
    expect(w.feedRange(41, 106.7372828, 1.057).fire).toBe(true);
    // a detector that only looks at the close would have seen nothing
    const closeOnly = new PriceWatch();
    quiet(40).forEach((p, i) => closeOnly.feed(i, p));
    expect(closeOnly.feed(41, 1.057).fire).toBe(false);
  });
});
