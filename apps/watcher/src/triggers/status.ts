// PoolStatus: fires when the pool leaves Active, i.e. it goes on ice or is frozen (by its admin or
// automatically because the backstop shrank). Pool admins do this when something is wrong, which is a
// good reason for lenders to leave. Blend still allows withdrawals in those states.
// Status numbers (Blend v2): 0 and 1 Active, 2 and 3 On ice, 4 and 5 Frozen, 6 Setup.
//
// Limit: it reacts to a CHANGE it saw. If the watcher starts while the pool is already on ice, that is
// the starting point, not a change, so it does not fire.
import { statusName, type Trigger, type TriggerResult } from '@fire-exit/core';
import type { PoolFeed } from './feed.js';

const isActive = (s: number) => s === 0 || s === 1;

export class PoolStatus implements Trigger {
  name = 'pool-status';
  private last?: number;

  constructor(private feed: PoolFeed) {}

  /** needs one earlier reading to see a change */
  get warm(): boolean {
    return this.last !== undefined;
  }

  async check(now: Date): Promise<TriggerResult> {
    const { status } = (await this.feed.read(now)).snapshot;
    const was = this.last;
    this.last = status;
    if (was !== undefined && isActive(was) && !isActive(status) && status !== 6) {
      return {
        fire: true,
        reason: 'pool status changed from ' + statusName(was) + ' (' + was + ') to ' + statusName(status) + ' (' + status + ')',
        evidence: { was, status },
      };
    }
    return { fire: false };
  }
}
