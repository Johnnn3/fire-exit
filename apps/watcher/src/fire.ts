// Fire one lender's ladder for one position: try ALL, then HALF, then QUARTER.
// Stop at the first that succeeds; the other rungs are then pointless.
import { entryFromB64, byRung, txLink } from '@fire-exit/core';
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
      for (const o of sorted) {
        if (o.id !== ex.id && store.get(o.id)?.status === 'armed') {
          store.update(o.id, { status: 'removed', note: 'superseded by ' + ex.rung });
        }
      }
      await notify('EXIT FIRED for ' + short(owner) + ' (' + ex.rung + ') ' + txLink(hash));
      return { owner, asset, ok: true, firedRung: ex.rung, txHash: hash, attempts };
    } catch (e) {
      const error = String((e as Error).message ?? e).replace(/\s+/g, ' ').slice(0, 300);
      store.update(ex.id, { status: 'failed', note: error });
      attempts.push({ id: ex.id, rung: ex.rung, ok: false, error });
      await notify('Rung ' + ex.rung + ' failed for ' + short(owner) + ': ' + error.slice(0, 160));
    }
  }
  if (attempts.length) await notify('ALL rungs failed for ' + short(owner) + '. The pool may have no free cash.');
  return { owner, asset, ok: false, attempts };
}

/** Group armed exits by lender and asset (one ladder each). */
export function groupExits(exits: StoredExit[]): StoredExit[][] {
  const groups = new Map<string, StoredExit[]>();
  for (const e of exits) {
    const k = e.owner + ':' + e.poolId + ':' + e.asset + ':' + e.kind;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return [...groups.values()];
}
