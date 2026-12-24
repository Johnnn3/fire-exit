// The heart of Fire Exit: build, sign, inspect and fire a pre-authorised withdrawal.
//
// The lender signs ONE Soroban authorisation entry for exactly this call:
//   pool.submit(from = lender, spender = lender, to = lender, [Withdraw <asset> <amount>])
// Anyone (the watcher) can later wrap that entry in a transaction and pay the fee.
// Because `to` is inside the signed bytes, the money can only go back to the lender.
import {
  Operation,
  xdr,
  authorizeInvocation,
  inspectAuthEntry,
  checkAuthEntryReadiness,
  type Keypair,
  type SigningCallback,
} from '@stellar/stellar-sdk';
import { PoolContractV2, RequestType } from '@blend-capital/blend-sdk';
import { sendOperation, type SendResult } from './chain.js';
import type { Net } from './config.js';

/** "Withdraw everything". Blend withdraws the whole position when asked for more. Never use max i128 (it can overflow). */
export const ALL = 10n ** 30n;
/** Ledgers close about every 5.5 s, so about 15,700 a day. An estimate: real dates can be a day off. */
export const LEDGERS_PER_DAY = 15_700;
export const DEFAULT_EXPIRY_DAYS = 7;

export type PositionKind = 'supply' | 'collateral';

export interface ExitSpec {
  poolId: string;
  user: string;
  asset: string;
  kind: PositionKind;
  amount: bigint;
}

/** 1. The exact call: pool.submit(from=user, spender=user, to=user, [Withdraw amount]). */
export function exitHostFunction(s: ExitSpec): xdr.HostFunction {
  if (s.amount <= 0n) throw new Error('exit amount must be positive (Blend refuses 0 or less)');
  const opB64 = new PoolContractV2(s.poolId).submit({
    from: s.user,
    spender: s.user,
    to: s.user,
    requests: [
      {
        request_type: s.kind === 'supply' ? RequestType.Withdraw : RequestType.WithdrawCollateral,
        address: s.asset,
        amount: s.amount,
      },
    ],
  });
  const op = xdr.Operation.fromXDR(opB64, 'base64');
  // SDK 17: plain properties, not op.body().invokeHostFunctionOp()
  return (op.body as any).invokeHostFunctionOp.hostFunction as xdr.HostFunction;
}

/** 2. What the lender approves: this one call, with no sub-calls. */
export function exitInvocation(hf: xdr.HostFunction): xdr.SorobanAuthorizedInvocation {
  const fn = (hf as any).invokeContract ?? (hf as any).value;
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(fn),
    subInvocations: [],
  });
}

export interface SignOptions {
  passphrase: string;
  validUntilLedger: number;
  /** Address-bound (CAP-71) credentials. SDK default is true; false = legacy credentials. */
  authV2?: boolean;
}

/** 3. Sign it. `signer` is a Keypair (scripts) or a callback (a wallet). */
export async function signExit(
  spec: ExitSpec,
  signer: Keypair | SigningCallback,
  o: SignOptions,
): Promise<xdr.SorobanAuthorizationEntry> {
  return authorizeInvocation({
    signer,
    publicKey: spec.user,
    validUntilLedgerSeq: o.validUntilLedger,
    invocation: exitInvocation(exitHostFunction(spec)),
    networkPassphrase: o.passphrase,
    authV2: o.authV2 ?? true,
  });
}

/** 4. Look inside a signed entry. */
export function describeEntry(entry: xdr.SorobanAuthorizationEntry, nowLedger: number) {
  const info = inspectAuthEntry(entry);
  return {
    credentialType: info.credentialType,
    address: info.address,
    signed: info.signed,
    expiresAtLedger: info.signatureExpirationLedger,
    ready: checkAuthEntryReadiness(entry, nowLedger),
  };
}

/** 5. The watcher rebuilds the host function from the stored entry alone. */
export function fireHostFunction(entry: xdr.SorobanAuthorizationEntry): xdr.HostFunction {
  // SDK 17 union shape (checked): { type: 'sorobanAuthorizedFunctionTypeContractFn', contractFn }
  const fn = entry.rootInvocation.function as any;
  if (fn.type !== 'sorobanAuthorizedFunctionTypeContractFn' || !fn.contractFn) throw new Error('not a contract call');
  return xdr.HostFunction.hostFunctionTypeInvokeContract(fn.contractFn);
}

/** The operation the watcher sends: the rebuilt call plus the lender's signed entry. */
export function fireOperation(entry: xdr.SorobanAuthorizationEntry): xdr.Operation {
  return Operation.invokeHostFunction({ func: fireHostFunction(entry), auth: [entry] });
}

/** 6. Fire: the FEE PAYER signs the transaction; the lender's signature is already inside. */
export async function fireExit(
  net: Net,
  entry: xdr.SorobanAuthorizationEntry,
  feePayer: Keypair,
): Promise<SendResult> {
  return sendOperation(net, fireOperation(entry), feePayer);
}

export const entryToB64 = (e: xdr.SorobanAuthorizationEntry) => e.toXDR('base64');
export const entryFromB64 = (s: string) => xdr.SorobanAuthorizationEntry.fromXDR(s, 'base64');

/** Approximate date when a ledger will close, from the current ledger and the ledger rate. */
export function ledgerToDate(targetLedger: number, nowLedger: number, now = new Date()): Date {
  const secondsPerLedger = 86_400 / LEDGERS_PER_DAY;
  return new Date(now.getTime() + (targetLedger - nowLedger) * secondsPerLedger * 1000);
}
