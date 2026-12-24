// Everything the watcher needs from the blockchain, behind one small interface.
// The live version talks to Stellar testnet; tests pass a fake.
import type { Keypair, xdr } from '@stellar/stellar-sdk';
import {
  latestLedger, simulateOperation, fireOperation, fireExit, hasAnyLoan, poolSnapshot, oraclePrices,
  type Net, type SendResult, type PoolSnapshot,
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
  fire(entry: xdr.SorobanAuthorizationEntry): Promise<SendResult>;
  poolState(poolId: string): Promise<PoolState>;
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
