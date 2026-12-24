// Arm Fire Exit for one lender and one asset: read the position, build the ladder,
// sign each rung, and hand the signed entries to the watcher. Browser-safe (uses fetch),
// so the web app and the scripts share it. `signer` is a Keypair or a wallet callback.
import type { Keypair, SigningCallback } from '@stellar/stellar-sdk';
import type { Net } from './config.js';
import { latestLedger } from './chain.js';
import { positionOf, hasAnyLoan } from './blend.js';
import { rungSpecs, type Rung } from './ladder.js';
import { signExit, entryToB64, LEDGERS_PER_DAY } from './exit.js';

export interface ArmOptions {
  net: Net;
  watcherUrl: string;
  poolId: string;
  asset: string;
  owner: string;
  signer: Keypair | SigningCallback;
  days: number;
  authV2?: boolean;
  progress?: (s: string) => void;
}

export interface ArmedRung {
  id: string;
  rung: Rung;
  amount: string;
  expiresAtLedger: number;
}

export async function arm(o: ArmOptions): Promise<{ position: bigint; validUntil: number; rungs: ArmedRung[] }> {
  const say = o.progress ?? (() => undefined);
  const pos = await positionOf(o.net, o.poolId, o.owner, o.asset);
  if (pos.liabilities > 0n || (await hasAnyLoan(o.net, o.poolId, o.owner))) {
    throw new Error('Fire Exit is for lenders without loans. This address has a loan in the pool.');
  }
  if (pos.supply === 0n) throw new Error('Nothing is supplied to this pool for this asset.');
  const ledger = await latestLedger(o.net);
  const validUntil = ledger + o.days * LEDGERS_PER_DAY;
  const specs = rungSpecs({ poolId: o.poolId, user: o.owner, asset: o.asset, kind: 'supply' }, pos.supply);
  const rungs: ArmedRung[] = [];
  let n = 0;
  for (const { rung, spec } of specs) {
    say('Signing exit ' + ++n + ' of ' + specs.length + ' (' + rung + ')');
    const entry = await signExit(spec, o.signer, { passphrase: o.net.passphrase, validUntilLedger: validUntil, authV2: o.authV2 });
    const res = await fetch(o.watcherUrl + '/exits', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ owner: o.owner, poolId: o.poolId, asset: o.asset, kind: 'supply', rung, entry: entryToB64(entry) }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string; amount?: string; expiresAtLedger?: number };
    if (!res.ok || !body.id) throw new Error('Watcher refused the ' + rung + ' exit: ' + (body.error ?? res.status));
    rungs.push({ id: body.id, rung, amount: body.amount ?? spec.amount.toString(), expiresAtLedger: body.expiresAtLedger ?? validUntil });
  }
  say('Armed. The money can only return to ' + o.owner.slice(0, 6) + '...');
  return { position: pos.supply, validUntil, rungs };
}

/** Small client for the watcher API (used by scripts and the web app). */
export const watcherClient = (url: string) => ({
  status: async () => (await fetch(url + '/status')).json() as Promise<any>,
  exits: async (owner: string) => (await fetch(url + '/exits?owner=' + owner)).json() as Promise<any[]>,
  /** Disarm needs the lender's signature (see disarm.ts). Returns the watcher's answer; `error` is set if refused. */
  disarm: async (id: string, auth: { expires: number; signature: string }) => {
    const r = await fetch(url + '/exits/' + id, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify(auth) });
    return (await r.json().catch(() => ({ error: 'HTTP ' + r.status }))) as any;
  },
  demoFire: async (poolId: string) => {
    const r = await fetch(url + '/demo/fire', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ poolId }) });
    const j = (await r.json()) as any;
    if (!r.ok) throw new Error('demo fire refused: ' + (j.error ?? r.status));
    return j;
  },
});
