// Everything the watcher needs from the blockchain, behind one small interface.
// The live version talks to Stellar testnet; tests pass a fake.
import type { Keypair, xdr } from '@stellar/stellar-sdk';
import {
  latestLedger, simulateOperation, fireOperation, fireExit, hasAnyLoan, poolSnapshot, oraclePrices, txStatus,
  type Net, type SendResult, type PoolSnapshot, type TxStatus,
} from '@fire-exit/core';

export interface PoolState {
  snapshot: PoolSnapshot;
  prices: Record<string, number | undefined>;
}

export interface Chain {
  latestLedger(): Promise<number>;
  /** Simulate firing the entry with the fee payer as source. Error text, or undefined if it would succeed. */
  dryRun(entry: xdr.SorobanAuthorizationEntry): Promise<string | undefined>;
  hasLoan(poolId: string, owner: string): Promise<boolean>;
  /** Send the entry. Throws UnconfirmedTx (with the hash) if it was sent but not confirmed in time. */
  fire(entry: xdr.SorobanAuthorizationEntry): Promise<SendResult>;
  poolState(poolId: string): Promise<PoolState>;
  /** What the network says about a transaction now (for exits left "unconfirmed"). */
  txStatus(hash: string): Promise<TxStatus>;
}

export function liveChain(net: Net, feePayer: Keypair): Chain {
  return {
    latestLedger: () => latestLedger(net),
    dryRun: (entry) =>
      simulateOperation(net, fireOperation(entry), feePayer.publicKey()).then(
        () => undefined,
        (e) => String((e as Error).message ?? e),
      ),
    hasLoan: (poolId, owner) => hasAnyLoan(net, poolId, owner),
    fire: (entry) => fireExit(net, entry, feePayer),
    txStatus: (hash) => txStatus(net, hash),
    poolState: async (poolId) => {
      const [snapshot, prices] = await Promise.all([poolSnapshot(net, poolId), oraclePrices(net, poolId)]);
      return { snapshot, prices };
    },
  };
}

/** Run async jobs one at a time. One fee payer = one sequence number = one transaction at a time. */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.tail.then(job, job);
    this.tail = next.catch(() => undefined);
    return next;
  }
}
