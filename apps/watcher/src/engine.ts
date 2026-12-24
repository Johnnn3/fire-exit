// The watcher's engine: every tick, ask each pool's triggers; if one fires, run the ladder
// for every armed exit on that pool. All sends go through one queue (one fee payer).
import type { TriggerResult } from '@fire-exit/core';
import type { ExitStore } from '@fire-exit/core/node';
import { SerialQueue, type Chain } from './chain.js';
import { fireGroup, groupExits, type GroupResult } from './fire.js';
import type { Notify } from './notify.js';
import { makeTriggers } from './triggers/index.js';

export interface FireReport {
  poolId: string;
  trigger: string;
  reason: string;
  at: string;
  groups: GroupResult[];
}

export interface EngineOptions {
  chain: Chain;
  store: ExitStore;
  notify: Notify;
  pools: string[];
  demoMode: boolean;
  feePayer: string;
}

export class Engine {
  readonly triggers;
  private queue = new SerialQueue();
  private busy = false;
  /** pool -> name of the trigger that fired on the last tick (for "say it once" logging) */
  private firing = new Map<string, string>();
  ticks = 0;
  lastTick?: string;
  lastError?: string;
  ledger?: number;
  fires: FireReport[] = [];

  constructor(readonly o: EngineOptions) {
    this.triggers = makeTriggers(o.chain, { demoMode: o.demoMode });
    for (const p of o.pools) this.triggers.forPool(p);
  }

  /** warm = every trigger of every watched pool has enough history to judge */
  get warm(): boolean {
    return this.o.pools.every((p) => this.triggers.forPool(p).triggers.every((t) => t.warm));
  }

  async tick(now = new Date()): Promise<void> {
    if (this.busy) return; // never overlap two ticks
    this.busy = true;
    try {
      this.ledger = await this.o.chain.latestLedger();
      const expired = this.o.store.expire(this.ledger);
      if (expired) await this.o.notify(expired + ' exit(s) expired. The lender must re-arm.');
      for (const poolId of this.o.pools) {
        // Ask EVERY trigger (each keeps its own history; they share one pool read), then act on the first that fired.
        let hit: { name: string; r: Extract<TriggerResult, { fire: true }> } | undefined;
        for (const t of this.triggers.forPool(poolId).triggers) {
          const r: TriggerResult = await t.check(now);
          if (r.fire && !hit) hit = { name: t.name, r };
        }
        if (!hit) {
          this.firing.delete(poolId);
          continue;
        }
        if (this.o.store.armed(poolId).length) {
          await this.o.notify('TRIGGER ' + hit.name + ' fired on ' + poolId.slice(0, 6) + ': ' + hit.r.reason);
          await this.fireNow(poolId, hit.name, hit.r.reason);
        } else if (this.firing.get(poolId) !== hit.name) {
          // nothing to fire, but say so once (not every tick) so the log shows what the watcher saw
          await this.o.notify('TRIGGER ' + hit.name + ' fired on ' + poolId.slice(0, 6) + ': ' + hit.r.reason + ' (no armed exits on this pool)');
        }
        this.firing.set(poolId, hit.name);
      }
      this.ticks++;
      this.lastTick = now.toISOString();
      this.lastError = undefined;
    } catch (e) {
      this.lastError = String((e as Error).message ?? e).slice(0, 200);
      await this.o.notify('tick error: ' + this.lastError);
    } finally {
      this.busy = false;
    }
  }

  /** Fire every armed exit on a pool, one ladder after another. */
  fireNow(poolId: string, trigger: string, reason: string): Promise<FireReport> {
    return this.queue.run(async () => {
      const groups: GroupResult[] = [];
      for (const g of groupExits(this.o.store.armed(poolId))) {
        groups.push(await fireGroup(this.o.chain, this.o.store, g, this.o.notify));
      }
      const report = { poolId, trigger, reason, at: new Date().toISOString(), groups };
      this.fires.push(report);
      return report;
    });
  }
}
