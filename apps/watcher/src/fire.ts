// Fire one lender's ladder for one position: try ALL, then HALF, then QUARTER.
// Stop at the first that succeeds; the other rungs are then pointless.
// If a send is not confirmed in time (UnconfirmedTx), stop too: the exit is "unconfirmed" and the engine
// re-checks its hash every tick (see Engine.checkUnconfirmed); the other rungs wait, still armed.
import { entryFromB64, byRung, txLink, UnconfirmedTx } from '@fire-exit/core';
import type { ExitStore, StoredExit } from '@fire-exit/core/node';
import type { Chain } from './chain.js';
import type { Notify } from './notify.js';

export interface RungResult {
  id: string;
  rung: string;
  ok: boolean;
  txHash?: string;
  error?: string;
}

export interface GroupResult {
  owner: string;
  asset: string;
  ok: boolean;
  firedRung?: string;
  txHash?: string;
  /** sent but not confirmed yet: the outcome comes on a later tick */
  unconfirmed?: boolean;
  attempts: RungResult[];
}

const short = (s: string) => s.slice(0, 6) + '...' + s.slice(-4);

export async function fireGroup(chain: Chain, store: ExitStore, group: StoredExit[], notify: Notify): Promise<GroupResult> {
  const sorted = byRung(group);
  const owner = group[0].owner;
  const asset = group[0].asset;
  const attempts: RungResult[] = [];
  for (const ex of sorted) {
    if (store.get(ex.id)?.status !== 'armed') continue; // someone disarmed it, or it already ran
    store.update(ex.id, { status: 'firing' }); // write BEFORE sending: never fire twice
    try {
      const { hash } = await chain.fire(entryFromB64(ex.entry));
      store.update(ex.id, { status: 'fired', txHash: hash });
      attempts.push({ id: ex.id, rung: ex.rung, ok: true, txHash: hash });
      removeSiblings(store, ex);
      await notify('EXIT FIRED for ' + short(owner) + ' (' + ex.rung + ') ' + txLink(hash));
      return { owner, asset, ok: true, firedRung: ex.rung, txHash: hash, attempts };
    } catch (e) {
      if (e instanceof UnconfirmedTx) {
        store.update(ex.id, { status: 'unconfirmed', txHash: e.hash, note: 'sent, not confirmed yet: the watcher re-checks it every tick' });
        attempts.push({ id: ex.id, rung: ex.rung, ok: false, txHash: e.hash, error: 'unconfirmed' });
        await notify('Rung ' + ex.rung + ' for ' + short(owner) + ' sent but NOT CONFIRMED yet ' + txLink(e.hash) + '. Re-checking it every tick; the other rungs wait.');
        return { owner, asset, ok: false, unconfirmed: true, txHash: e.hash, attempts };
      }
      let error = String((e as Error).message ?? e).replace(/\s+/g, ' ').slice(0, 300);
      if (/ExistingValue/.test(error)) error = 'this signed exit was already used on chain (probably sent before a watcher restart): ' + error;
      store.update(ex.id, { status: 'failed', note: error.slice(0, 300) });
      attempts.push({ id: ex.id, rung: ex.rung, ok: false, error });
      await notify('Rung ' + ex.rung + ' failed for ' + short(owner) + ': ' + error.slice(0, 160));
    }
  }
  if (attempts.length) await notify('ALL rungs failed for ' + short(owner) + '. The pool may have no free cash.');
  return { owner, asset, ok: false, attempts };
}

/** One ladder = one lender's position: same owner, pool, asset and kind. */
export const ladderKey = (e: StoredExit) => e.owner + ':' + e.poolId + ':' + e.asset + ':' + e.kind;

/** Group armed exits by lender and asset (one ladder each). */
export function groupExits(exits: StoredExit[]): StoredExit[][] {
  const groups = new Map<string, StoredExit[]>();
  for (const e of exits) {
    const k = ladderKey(e);
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return [...groups.values()];
}

/** The rungs of the same ladder that are still armed. */
export const armedSiblings = (store: ExitStore, ex: StoredExit) =>
  store.armed(ex.poolId).filter((o) => o.id !== ex.id && ladderKey(o) === ladderKey(ex));

/** After one rung landed, the others are pointless. */
export function removeSiblings(store: ExitStore, ex: StoredExit) {
  for (const o of armedSiblings(store, ex)) store.update(o.id, { status: 'removed', note: 'superseded by ' + ex.rung });
}
