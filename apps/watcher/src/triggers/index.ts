import type { Trigger } from '@fire-exit/core';
import type { Chain } from '../chain.js';
import { PoolFeed } from './feed.js';
import { OracleJump } from './oracle.js';

export interface PoolTriggers {
  feed: PoolFeed;
  triggers: Trigger[];
}

/** One feed and one list of triggers per watched pool, made on first use. */
export function makeTriggers(chain: Chain, opts: { demoMode: boolean }) {
  const cache = new Map<string, PoolTriggers>();
  return {
    forPool(poolId: string): PoolTriggers {
      let t = cache.get(poolId);
      if (!t) {
        const feed = new PoolFeed(chain, poolId);
        // demo mode: warm up after 5 ticks instead of 20, so the demo does not wait 2 minutes
        const params = opts.demoMode ? { minHistory: 5 } : {};
        t = { feed, triggers: [new OracleJump(feed, params)] };
        cache.set(poolId, t);
      }
      return t;
    },
    all: () => [...cache.entries()],
  };
}
