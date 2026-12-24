// Reads a pool's state at most once per tick, so several triggers share one set of RPC calls.
import type { Chain, PoolState } from '../chain.js';

export class PoolFeed {
  private at = -1;
  private pending?: Promise<PoolState>;
  last?: PoolState;

  constructor(private chain: Chain, readonly poolId: string) {}

  read(now: Date): Promise<PoolState> {
    if (this.pending && this.at === now.getTime()) return this.pending;
    this.at = now.getTime();
    this.pending = this.chain.poolState(this.poolId).then((s) => (this.last = s));
    return this.pending;
  }
}
