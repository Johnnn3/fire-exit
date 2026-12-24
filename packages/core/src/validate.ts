// Check a signed entry before the watcher stores it. The watcher pays fees for whatever
// it submits, so it must not accept junk, and it must never store anything that could
// do more than send the owner's money back to the owner.
import { Address, inspectAuthEntry, scValToNative, type xdr } from '@stellar/stellar-sdk';
import type { PositionKind } from './exit.js';

/** At least about 90 minutes left before the signature expires. */
export const MIN_LEDGERS_LEFT = 1000;

export interface ValidateWant {
  owner: string;
  pools: string[];
  nowLedger: number;
  /** if given, the request's asset must be this one */
  asset?: string;
}

export interface ValidEntry {
  owner: string;
  poolId: string;
  asset: string;
  kind: PositionKind;
  amount: bigint;
  expiresAtLedger: number;
  credentialType: string;
}

export class InvalidEntry extends Error {}

const fail = (why: string): never => {
  throw new InvalidEntry(why);
};

/** Throws InvalidEntry with a plain reason if any rule is broken; otherwise returns what the entry does. */
export function validateEntry(entry: xdr.SorobanAuthorizationEntry, want: ValidateWant): ValidEntry {
  const info = inspectAuthEntry(entry);
  if (info.credentialType === 'sourceAccount' || info.address === null) fail('entry has no address credentials');
  if (!info.signed) fail('entry is not signed');
  if (info.address !== want.owner) fail('entry belongs to someone else');
  const expires = info.signatureExpirationLedger ?? 0;
  if (expires < want.nowLedger + MIN_LEDGERS_LEFT) fail('entry expires too soon (or has already expired)');
  if (entry.rootInvocation.subInvocations.length) fail('unexpected sub-calls');

  const fn = entry.rootInvocation.function as any;
  if (fn.type !== 'sorobanAuthorizedFunctionTypeContractFn' || !fn.contractFn) fail('not a contract call');
  const c = fn.contractFn;
  const poolId = Address.fromScAddress(c.contractAddress).toString();
  if (!want.pools.includes(poolId)) fail('unknown pool');
  if (String(c.functionName) !== 'submit') fail('not a submit call');
  if (c.args.length !== 4) fail('submit must have exactly 4 arguments');

  const [from, spender, to, requests] = c.args.map((a: xdr.ScVal) => scValToNative(a));
  if (from !== want.owner || spender !== want.owner || to !== want.owner) fail('destination is not the owner');
  if (!Array.isArray(requests) || requests.length !== 1) fail('an exit must hold exactly one request');
  const r = requests[0] as { request_type: number; address: string; amount: bigint };
  if (r.request_type !== 1 && r.request_type !== 3) fail('not a withdraw');
  if (typeof r.amount !== 'bigint' || r.amount <= 0n) fail('withdraw amount must be positive');
  if (want.asset && r.address !== want.asset) fail('asset does not match');

  return {
    owner: want.owner,
    poolId,
    asset: r.address,
    kind: r.request_type === 1 ? 'supply' : 'collateral',
    amount: r.amount,
    expiresAtLedger: expires,
    credentialType: info.credentialType,
  };
}
