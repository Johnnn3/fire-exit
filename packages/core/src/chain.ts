// RPC helpers: build a transaction around ONE operation, simulate it, sign it with the
// fee payer ("source"), send it and wait for the result.
import { rpc, TransactionBuilder, xdr, type Keypair, type Transaction } from '@stellar/stellar-sdk';
import { assertTestnet, type Net } from './config.js';

export const rpcServer = (n: Net) =>
  new rpc.Server(n.rpcUrl, { allowHttp: n.rpcUrl.startsWith('http://') });

export const toOp = (b64: string) => xdr.Operation.fromXDR(b64, 'base64');

/**
 * Extra CPU instructions added on top of the simulation's estimate.
 * Found on testnet (docs/DEVLOG.md, Check A): a Blend withdraw failed with
 * resource_limit_exceeded because it needed 65 instructions more than simulated
 * (interest accrues between simulation and execution). 1M is ~1% of the per-tx limit.
 */
export const CPU_LEEWAY = 1_000_000;

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry a read-only network call a few times: public RPC sometimes drops a request. */
export async function withRetry<T>(what: string, fn: () => Promise<T>, attempts = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const msg = String((e as Error)?.message ?? e);
      // only retry network-level failures, not contract or validation errors
      if (!/fetch failed|ECONNRESET|ETIMEDOUT|socket|network|503|502|504|429/i.test(msg)) throw e;
      await sleepMs(1000 * (i + 1));
    }
  }
  throw new Error(what + ' failed after ' + attempts + ' attempts: ' + String(last));
}

export async function latestLedger(net: Net): Promise<number> {
  return (await withRetry('getLatestLedger', () => rpcServer(net).getLatestLedger())).sequence;
}

export interface SendResult {
  hash: string;
  ledger: number;
}

/** Every transaction we build is valid for this long after it is built; after that it can never land. */
export const TX_TIMEOUT_SECONDS = 120;

/**
 * The transaction was accepted for sending, but the network had not confirmed it when we stopped polling
 * (NOT_FOUND). It may still land, so it is neither a success nor a failure yet: check it later with txStatus.
 */
export class UnconfirmedTx extends Error {
  constructor(readonly hash: string) {
    super('tx ' + hash + ' was sent but not confirmed when polling stopped (NOT_FOUND); it may still land');
    this.name = 'UnconfirmedTx';
  }
}

export type TxStatus = { status: 'SUCCESS'; ledger: number } | { status: 'FAILED'; ledger?: number } | { status: 'NOT_FOUND' };

/** What the network says about a transaction now. */
export async function txStatus(net: Net, hash: string): Promise<TxStatus> {
  const r = await withRetry('getTransaction', () => rpcServer(net).getTransaction(hash));
  if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) return { status: 'SUCCESS', ledger: r.ledger };
  if (r.status === rpc.Api.GetTransactionStatus.FAILED) return { status: 'FAILED', ledger: r.ledger };
  return { status: 'NOT_FOUND' };
}

/** Simulation error text, or undefined if the simulation succeeded. */
export function simulationError(sim: rpc.Api.SimulateTransactionResponse): string | undefined {
  return rpc.Api.isSimulationError(sim) ? sim.error : undefined;
}

async function buildTx(net: Net, op: xdr.Operation, sourcePublicKey: string): Promise<Transaction> {
  const s = rpcServer(net);
  const account = await withRetry('getAccount', () => s.getAccount(sourcePublicKey));
  return new TransactionBuilder(account, { fee: '1000000', networkPassphrase: net.passphrase })
    .addOperation(op)
    .setTimeout(TX_TIMEOUT_SECONDS)
    .build();
}

/** Dry run: simulate the operation without sending. Throws with the network's error text if it would fail. */
export async function simulateOperation(net: Net, op: xdr.Operation, sourcePublicKey: string): Promise<void> {
  const tx = await buildTx(net, op, sourcePublicKey);
  const sim = await withRetry('simulate', () => rpcServer(net).simulateTransaction(tx));
  const err = simulationError(sim);
  if (err) throw new Error('simulation failed: ' + err);
}

/**
 * Build a transaction around one operation, simulate it (adds resource fees and the
 * ledger footprint, plus CPU_LEEWAY), sign with `source`, send, and wait until it is
 * in a ledger. `source` pays the fee. Auth entries already inside `op` are kept.
 */
export async function sendOperation(net: Net, op: xdr.Operation, source: Keypair): Promise<SendResult> {
  assertTestnet(net);
  const s = rpcServer(net);
  const raw = await buildTx(net, op, source.publicKey());
  const sim = await withRetry('simulate', () => s.simulateTransaction(raw, { cpuInstructions: CPU_LEEWAY }));
  const err = simulationError(sim);
  if (err) throw new Error('simulation failed: ' + err);
  const tx = rpc.assembleTransaction(raw, sim).build();
  tx.sign(source);
  // Sending the same signed transaction twice is safe: it has one hash and one sequence number.
  const sent = await withRetry('sendTransaction', () => s.sendTransaction(tx));
  if (sent.status === 'ERROR') {
    const detail = sent.errorResult ? sent.errorResult.toXDR('base64') : 'no detail';
    throw new Error('send failed for tx ' + sent.hash + ': ' + detail);
  }
  if (sent.status === 'TRY_AGAIN_LATER') throw new Error('network busy (TRY_AGAIN_LATER) for tx ' + sent.hash);
  const done = await withRetry('pollTransaction', () =>
    s.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1500 }),
  );
  if (done.status === rpc.Api.GetTransactionStatus.NOT_FOUND) throw new UnconfirmedTx(sent.hash);
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error('tx ' + sent.hash + ' ended as ' + done.status);
  }
  return { hash: sent.hash, ledger: done.ledger };
}

/** An account's native XLM balance from Horizon, in XLM (undefined if the account does not exist). */
export async function xlmBalance(net: Net, publicKey: string): Promise<number | undefined> {
  const horizon = net.horizonUrl ?? 'https://horizon-testnet.stellar.org';
  const r = await withRetry('horizon account', () => fetch(horizon + '/accounts/' + publicKey));
  if (r.status === 404) return undefined;
  if (!r.ok) throw new Error('horizon returned ' + r.status);
  const j = (await r.json()) as { balances: { asset_type: string; balance: string }[] };
  const b = j.balances.find((x) => x.asset_type === 'native');
  return b ? Number(b.balance) : undefined;
}

/** Send classic operations (trustlines, payments) in one transaction signed by `source`. */
export async function sendClassic(net: Net, ops: xdr.Operation[], source: Keypair): Promise<SendResult> {
  assertTestnet(net);
  const s = rpcServer(net);
  const account = await withRetry('getAccount', () => s.getAccount(source.publicKey()));
  const b = new TransactionBuilder(account, { fee: '10000', networkPassphrase: net.passphrase }).setTimeout(120);
  for (const op of ops) b.addOperation(op);
  const tx = b.build();
  tx.sign(source);
  const sent = await withRetry('sendTransaction', () => s.sendTransaction(tx));
  if (sent.status === 'ERROR') {
    throw new Error('send failed for tx ' + sent.hash + ': ' + (sent.errorResult ? sent.errorResult.toXDR('base64') : 'no detail'));
  }
  const done = await withRetry('pollTransaction', () => s.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1500 }));
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error('tx ' + sent.hash + ' ended as ' + done.status);
  return { hash: sent.hash, ledger: done.ledger };
}

/** All balances of an account from Horizon: { 'native': 1.5, 'USDC:G...': 100 } */
export async function balances(net: Net, publicKey: string): Promise<Record<string, number>> {
  const horizon = net.horizonUrl ?? 'https://horizon-testnet.stellar.org';
  const r = await withRetry('horizon account', () => fetch(horizon + '/accounts/' + publicKey));
  if (!r.ok) throw new Error('horizon returned ' + r.status + ' for ' + publicKey);
  const j = (await r.json()) as { balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[] };
  return Object.fromEntries(
    j.balances.map((b) => [b.asset_type === 'native' ? 'native' : b.asset_code + ':' + b.asset_issuer, Number(b.balance)]),
  );
}
