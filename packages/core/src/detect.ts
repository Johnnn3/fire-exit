// The detector: a small PURE function (no network, no clock). The same code runs in the
// live watcher (on oracle prices) and in the February 2026 replay (on saved mainnet trades).
export interface Sample {
  t: number;
  price: number;
}

export interface DetectParams {
  /** how many recent normal prices form the median */
  window: number;
  /** how many normal prices are needed before judging anything (warm-up) */
  minHistory: number;
  /** fire when |price / median - 1| is above this (0.25 = 25%) */
  maxDeviation: number;
}

export const DEFAULTS: DetectParams = { window: 60, minHistory: 20, maxDeviation: 0.25 };

export function median(xs: number[]): number {
  if (!xs.length) throw new Error('median of an empty list');
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export type Verdict =
  | { fire: false; warm: boolean; base?: number; dev?: number }
  | { fire: true; base: number; dev: number; price: number };

/** history = recent NORMAL prices, oldest first. next = the new price to judge. */
export function judge(history: Sample[], next: number, p: DetectParams = DEFAULTS): Verdict {
  if (history.length < p.minHistory) return { fire: false, warm: false };
  if (!(next > 0) || !Number.isFinite(next)) {
    // a zero, negative or broken price is itself abnormal
    const base = median(history.slice(-p.window).map((s) => s.price));
    return { fire: true, base, dev: Infinity, price: next };
  }
  const base = median(history.slice(-p.window).map((s) => s.price));
  const dev = Math.abs(next / base - 1);
  return dev > p.maxDeviation ? { fire: true, base, dev, price: next } : { fire: false, warm: true, base, dev };
}

/**
 * Rolling history that NEVER stores a price it judged to be an outlier,
 * so an attacker cannot teach the detector that the fake price is normal.
 */
export class PriceWatch {
  private hist: Sample[] = [];
  constructor(private p: DetectParams = DEFAULTS) {}

  feed(t: number, price: number): Verdict {
    const v = judge(this.hist, price, this.p);
    if (!v.fire) {
      this.hist.push({ t, price });
      if (this.hist.length > this.p.window * 2) this.hist.shift();
    }
    return v;
  }

  /** Judge the highest and lowest price of a period (not the last one: a spike can revert within seconds). */
  feedRange(t: number, high: number, low: number): Verdict {
    const hi = this.feed(t, high);
    if (hi.fire) return hi;
    return this.feed(t, low);
  }

  get warm(): boolean {
    return this.hist.length >= this.p.minHistory;
  }

  get size(): number {
    return this.hist.length;
  }
}
