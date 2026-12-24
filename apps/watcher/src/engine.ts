// The watcher's engine: every tick, ask each pool's triggers; if one fires, run the ladder
// for every armed exit on that pool. All sends go through one queue (one fee payer).
import { TX_TIMEOUT_SECONDS, txLink, type TriggerResult } from '@fire-exit/core';
import type { ExitStore } from '@fire-exit/core/node';
import { SerialQueue, type Chain } from './chain.js';
import { fireGroup, groupExits, armedSiblings, removeSiblings, ladderKey, type GroupResult } from './fire.js';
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

/** At start, an exit "firing" for longer than this is put back to "armed" (the watcher stopped mid-send). */
export const STUCK_FIRING_MS = 2 * 60_000;
/**
 * An "unconfirmed" send that is still NOT_FOUND this long after it was marked can never land any more (its
 * time limit, TX_TIMEOUT_SECONDS from building, has passed): it is then recorded as failed.
 */
export const UNCONFIRMED_GIVE_UP_MS = (TX_TIMEOUT_SECONDS + 180) * 1000;

const short = (s: string) => s.slice(0, 6) + '...' + s.slice(-4);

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

  /** Call once when the watcher starts, before the first tick. */
  async recoverAtStart(now = Date.now()): Promise<number> {
    const back = this.o.store.recoverStuckFiring(STUCK_FIRING_MS, now);
    for (const ex of back) await this.o.notify('Exit ' + ex.rung + ' for ' + short(ex.owner) + ' was left "firing" by a stopped watcher: armed again.');
    return back.length;
  }

  /**
   * Exits left "unconfirmed": ask the network about each hash. SUCCESS -> fired (other rungs removed);
   * FAILED, or still not found after its time limit -> failed, and the ladder goes on with the rungs still armed.
   */
  async checkUnconfirmed(now = Date.now()): Promise<void> {
    for (const ex of this.o.store.all().filter((x) => x.status === 'unconfirmed' && x.txHash)) {
      const r = await this.o.chain.txStatus(ex.txHash!);
      const since = Date.parse(ex.updatedAt ?? ex.createdAt);
      if (r.status === 'SUCCESS') {
        this.o.store.update(ex.id, { status: 'fired', note: 'confirmed in ledger ' + r.ledger });
        removeSiblings(this.o.store, ex);
        await this.o.notify('EXIT CONFIRMED for ' + short(ex.owner) + ' (' + ex.rung + ') ' + txLink(ex.txHash!));
        continue;
      }
      if (r.status === 'NOT_FOUND' && now - since <= UNCONFIRMED_GIVE_UP_MS) continue; // ask again next tick
      const note = r.status === 'FAILED'
        ? 'the network says this transaction FAILED' + (r.ledger ? ' (ledger ' + r.ledger + ')' : '')
        : 'never confirmed: its ' + TX_TIMEOUT_SECONDS + ' s time limit has passed, so it can no longer land';
      this.o.store.update(ex.id, { status: 'failed', note });
      await this.o.notify('Rung ' + ex.rung + ' for ' + short(ex.owner) + ' failed: ' + note);
      const rest = armedSiblings(this.o.store, ex);
      if (rest.length) {
        const g = await this.queue.run(() => fireGroup(this.o.chain, this.o.store, rest, this.o.notify));
        this.fires.push({ poolId: ex.poolId, trigger: 'ladder-continued', reason: 'rung ' + ex.rung + ' failed after being unconfirmed', at: new Date(now).toISOString(), groups: [g] });
      }
    }
  }

  async tick(now = new Date()): Promise<void> {
    if (this.busy) return; // never overlap two ticks
    this.busy = true;
    try {
      this.ledger = await this.o.chain.latestLedger();
      const expired = this.o.store.expire(this.ledger);
      if (expired) await this.o.notify(expired + ' exit(s) expired. The lender must re-arm.');
      await this.checkUnconfirmed(now.getTime());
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
      // a ladder with a rung still "unconfirmed" waits for that answer (checkUnconfirmed) before trying another rung
      const waiting = new Set(this.o.store.all().filter((x) => x.status === 'unconfirmed').map(ladderKey));
      for (const g of groupExits(this.o.store.armed(poolId).filter((x) => !waiting.has(ladderKey(x))))) {
        groups.push(await fireGroup(this.o.chain, this.o.store, g, this.o.notify));
      }
      const report = { poolId, trigger, reason, at: new Date().toISOString(), groups };
      this.fires.push(report);
      return report;
    });
  }
}
