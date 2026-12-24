// LiquidityDrain: fires when NEW BORROWING eats a large part of a reserve's free cash within a short window
// (default: 40% within 10 minutes). Free cash is what lenders can still withdraw, so a fast drain by
// borrowers is the moment an exit stops being possible.
//
// Change from the guide: the guide fires on any 40% fall of free cash. Then one large honest withdrawal
// (or our own exits) would set off every other lender's exit, a bank run we caused ourselves. So we fire
// only if BOTH the free cash fell by the limit AND borrowing rose by at least as much. A withdrawal
// lowers free cash without new borrowing; a supply-and-borrow loop raises borrowing without lowering free
// cash. Neither fires.
//
// Limit: this is a late signal. When it fires the cash is already partly gone; the ladder then takes
// what is left (HALF or QUARTER). OracleJump is the early signal.
import type { Trigger, TriggerResult } from '@fire-exit/core';
import type { PoolFeed } from './feed.js';

export interface DrainParams {
  /** fraction of the recent peak free cash that must disappear to new borrowing (0.4 = 40%) */
  dropFraction: number;
  /** how far back the peak is looked for, in milliseconds */
  windowMs: number;
}

export const DRAIN_DEFAULTS: DrainParams = { dropFraction: 0.4, windowMs: 10 * 60_000 };

interface ReserveSample {
  free: number;
  borrowed: number;
}

export class LiquidityDrain implements Trigger {
  name = 'liquidity-drain';
  private seen: { t: number; reserves: Record<string, ReserveSample> }[] = [];
  private p: DrainParams;

  constructor(private feed: PoolFeed, params: Partial<DrainParams> = {}) {
    this.p = { ...DRAIN_DEFAULTS, ...params };
  }

  /** needs one earlier reading to compare with */
  get warm(): boolean {
    return this.seen.length > 0;
  }

  async check(now: Date): Promise<TriggerResult> {
    const { snapshot } = await this.feed.read(now);
    const t = now.getTime();
    const current: Record<string, ReserveSample> = Object.fromEntries(
      snapshot.reserves.map((r) => [r.asset, { free: r.free, borrowed: r.borrowed }]),
    );
    this.seen = this.seen.filter((s) => s.t > t - this.p.windowMs);

    let result: TriggerResult = { fire: false };
    for (const [asset, c] of Object.entries(current)) {
      const past = this.seen.map((s) => s.reserves[asset]).filter((x): x is ReserveSample => x !== undefined);
      if (!past.length) continue;
      const peak = Math.max(...past.map((p) => p.free));
      if (!(peak > 0)) continue;
      const fell = peak - c.free;
      const newBorrowing = c.borrowed - Math.min(...past.map((p) => p.borrowed));
      const limit = peak * this.p.dropFraction;
      if (fell >= limit && newBorrowing >= limit) {
        result = {
          fire: true,
          reason:
            'free cash of ' + asset.slice(0, 6) + ' fell from ' + peak.toFixed(2) + ' to ' + c.free.toFixed(2) +
            ' (' + ((fell / peak) * 100).toFixed(0) + '%) with ' + newBorrowing.toFixed(2) + ' of new borrowing in ' +
            Math.round(this.p.windowMs / 60_000) + ' min',
          evidence: { asset, peak, free: c.free, newBorrowing, dropFraction: this.p.dropFraction },
        };
        break;
      }
    }
    this.seen.push({ t, reserves: current });
    return result;
  }
}
