// OracleJump: fires when the price the pool's oracle reports for any reserve is far from
// that reserve's recent median. This is the trigger the live testnet demo uses.
import { PriceWatch, DEFAULTS, type DetectParams, type Trigger, type TriggerResult } from '@fire-exit/core';
import type { PoolFeed } from './feed.js';

export class OracleJump implements Trigger {
  name = 'oracle-jump';
  private watches = new Map<string, PriceWatch>();

  constructor(private feed: PoolFeed, private params: Partial<DetectParams> = {}) {}

  get warm(): boolean {
    return this.watches.size > 0 && [...this.watches.values()].every((w) => w.warm);
  }

  async check(now: Date): Promise<TriggerResult> {
    const { prices } = await this.feed.read(now);
    for (const [asset, price] of Object.entries(prices)) {
      if (price === undefined) continue;
      let w = this.watches.get(asset);
      if (!w) {
        w = new PriceWatch({ ...DEFAULTS, ...this.params });
        this.watches.set(asset, w);
      }
      const v = w.feed(now.getTime(), price);
      if (v.fire) {
        return {
          fire: true,
          reason:
            asset.slice(0, 6) + ' oracle price ' + price + ' is ' + (v.dev * 100).toFixed(0) +
            '% away from its median ' + v.base.toFixed(4),
          evidence: { asset, price, median: v.base, deviation: v.dev },
        };
      }
    }
    return { fire: false };
  }
}
