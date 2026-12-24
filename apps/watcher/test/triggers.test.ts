// Unit tests of the LiquidityDrain and PoolStatus triggers, fed by a fake pool (no network).
import { describe, it, expect } from 'vitest';
import { statusName } from '@fire-exit/core';
import type { Chain, PoolState } from '../src/chain.js';
import { PoolFeed } from '../src/triggers/feed.js';
import { LiquidityDrain } from '../src/triggers/liquidity.js';
import { PoolStatus } from '../src/triggers/status.js';

const USDC = 'CUSDC';
const XLM = 'CXLM';
const MIN = 60_000;

/** A pool whose status and reserves the test sets before each reading. */
class FakePool {
  status = 0;
  reserves: Record<string, { supplied: number; borrowed: number }> = {
    [USDC]: { supplied: 10_000, borrowed: 0 },
    [XLM]: { supplied: 50_000, borrowed: 1_000 },
  };
  reads = 0;
  chain = {
    poolState: async (): Promise<PoolState> => {
      this.reads++;
      return {
        snapshot: {
          name: 'Fake', status: this.status, statusName: statusName(this.status), oracle: 'O', admin: 'A', latestLedger: 1,
          reserves: Object.entries(this.reserves).map(([asset, r]) => ({
            asset, supplied: r.supplied, borrowed: r.borrowed, free: r.supplied - r.borrowed,
            utilisation: r.borrowed / r.supplied, maxUtilisation: 0.95,
          })),
        },
        prices: {},
      };
    },
  } as unknown as Chain;
}

const at = (minutes: number) => new Date(1_700_000_000_000 + minutes * MIN);

describe('LiquidityDrain', () => {
  const setup = () => {
    const pool = new FakePool();
    return { pool, drain: new LiquidityDrain(new PoolFeed(pool.chain, 'P')) };
  };

  it('is not warm before its first reading and never fires on it', async () => {
    const { pool, drain } = setup();
    expect(drain.warm).toBe(false);
    pool.reserves[USDC].borrowed = 9_000;
    expect((await drain.check(at(0))).fire).toBe(false);
    expect(drain.warm).toBe(true);
  });

  it('fires when new borrowing takes 40% or more of the free cash within 10 minutes', async () => {
    const { pool, drain } = setup();
    await drain.check(at(0));
    pool.reserves[USDC].borrowed = 4_100; // free 10,000 -> 5,900: 41%
    const r = await drain.check(at(3));
    expect(r.fire).toBe(true);
    if (r.fire) {
      expect(r.reason).toContain('CUSDC');
      expect(r.reason).toContain('41%');
      expect(r.evidence).toMatchObject({ asset: USDC, peak: 10_000, free: 5_900, newBorrowing: 4_100 });
    }
  });

  it('does not fire at 39%', async () => {
    const { pool, drain } = setup();
    await drain.check(at(0));
    pool.reserves[USDC].borrowed = 3_900;
    expect((await drain.check(at(3))).fire).toBe(false);
  });

  it('does not fire when lenders withdraw (free cash falls, no new borrowing)', async () => {
    const { pool, drain } = setup();
    await drain.check(at(0));
    pool.reserves[USDC].supplied = 2_000; // 80% of the free cash left by withdrawal
    expect((await drain.check(at(1))).fire).toBe(false);
  });

  it('does not fire on a supply-and-borrow loop (borrowing rises, free cash does not fall)', async () => {
    const { pool, drain } = setup();
    await drain.check(at(0));
    pool.reserves[USDC] = { supplied: 30_000, borrowed: 20_000 };
    expect((await drain.check(at(1))).fire).toBe(false);
  });

  it('does not fire on a slow drain spread over more than the window', async () => {
    const { pool, drain } = setup();
    // 15% of the starting cash every 5 minutes: 60% gone after 20 minutes, never 40% inside 10 minutes
    for (let step = 0; step <= 4; step++) {
      pool.reserves[USDC].borrowed = step * 1_500;
      expect((await drain.check(at(step * 5))).fire).toBe(false);
    }
  });

  it('compares with the PEAK in the window, so a drain in small steps still fires', async () => {
    const { pool, drain } = setup();
    let fired = false;
    for (let step = 0; step <= 6; step++) {
      pool.reserves[USDC].borrowed = step * 1_000; // 10% per minute
      const r = await drain.check(at(step));
      if (r.fire) {
        fired = true;
        expect(step).toBe(4); // 40% after 4 minutes
        break;
      }
    }
    expect(fired).toBe(true);
  });

  it('watches every reserve, not only the first', async () => {
    const { pool, drain } = setup();
    await drain.check(at(0));
    pool.reserves[XLM].borrowed = 40_000; // free 49,000 -> 10,000
    const r = await drain.check(at(1));
    expect(r.fire && r.evidence.asset).toBe(XLM);
  });

  it('accepts its own limit and window', async () => {
    const pool = new FakePool();
    const drain = new LiquidityDrain(new PoolFeed(pool.chain, 'P'), { dropFraction: 0.2, windowMs: 2 * MIN });
    await drain.check(at(0));
    pool.reserves[USDC].borrowed = 2_500;
    expect((await drain.check(at(1))).fire).toBe(true);
    const later = new LiquidityDrain(new PoolFeed(pool.chain, 'P'), { dropFraction: 0.2, windowMs: 2 * MIN });
    pool.reserves[USDC].borrowed = 0;
    await later.check(at(0));
    pool.reserves[USDC].borrowed = 2_500;
    expect((await later.check(at(3))).fire).toBe(false); // the first reading is outside the 2-minute window
  });
});

describe('PoolStatus', () => {
  const setup = () => {
    const pool = new FakePool();
    return { pool, trigger: new PoolStatus(new PoolFeed(pool.chain, 'P')) };
  };

  it('fires when an Active pool goes on ice or is frozen', async () => {
    for (const next of [2, 3, 4, 5]) {
      const { pool, trigger } = setup();
      await trigger.check(at(0));
      pool.status = next;
      const r = await trigger.check(at(1));
      expect(r.fire).toBe(true);
      if (r.fire) expect(r.evidence).toEqual({ was: 0, status: next });
    }
  });

  it('fires only on the change, not again on the next tick', async () => {
    const { pool, trigger } = setup();
    await trigger.check(at(0));
    pool.status = 4;
    expect((await trigger.check(at(1))).fire).toBe(true);
    expect((await trigger.check(at(2))).fire).toBe(false);
  });

  it('does not fire on its first reading, between the two Active numbers, or when a pool goes to Setup', async () => {
    const { pool, trigger } = setup();
    pool.status = 4;
    expect((await trigger.check(at(0))).fire).toBe(false); // already frozen when the watcher started
    pool.status = 1;
    expect((await trigger.check(at(1))).fire).toBe(false); // back to Active
    pool.status = 0;
    expect((await trigger.check(at(2))).fire).toBe(false);
    pool.status = 6;
    expect((await trigger.check(at(3))).fire).toBe(false);
  });

  it('shares one pool read per tick with the other triggers', async () => {
    const pool = new FakePool();
    const feed = new PoolFeed(pool.chain, 'P');
    const status = new PoolStatus(feed);
    const drain = new LiquidityDrain(feed);
    await Promise.all([status.check(at(0)), drain.check(at(0))]);
    await status.check(at(1));
    await drain.check(at(1));
    expect(pool.reads).toBe(2);
  });
});
