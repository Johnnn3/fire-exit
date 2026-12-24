// Read Blend pools, lender positions and oracle prices (read-only, no keys).
import { PoolV2, PoolContractV2, RequestType, type Request } from '@blend-capital/blend-sdk';
import type { Net } from './config.js';
import { toOp } from './chain.js';

const bnet = (n: Net) => ({ rpc: n.rpcUrl, passphrase: n.passphrase });

export const loadPool = (net: Net, poolId: string) => PoolV2.load(bnet(net), poolId);

/** Pool status numbers (Blend v2 source): 0,1 Active; 2,3 On ice; 4,5 Frozen; 6 Setup. */
export function statusName(status: number): string {
  if (status <= 1) return 'Active';
  if (status <= 3) return 'On ice';
  if (status <= 5) return 'Frozen';
  if (status === 6) return 'Setup';
  return 'Unknown';
}

export interface Position {
  supply: bigint;
  collateral: bigint;
  liabilities: bigint;
}

export async function positionOf(net: Net, poolId: string, user: string, asset: string): Promise<Position> {
  const pool = await loadPool(net, poolId);
  const reserve = pool.reserves.get(asset);
  if (!reserve) throw new Error('asset ' + asset + ' is not a reserve of pool ' + poolId);
  const u = await pool.loadUser(user);
  return {
    supply: u.getSupply(reserve),
    collateral: u.getCollateral(reserve),
    liabilities: u.getLiabilities(reserve),
  };
}

/** True when the user has any loan anywhere in the pool. Fire Exit v1 refuses to arm borrowers. */
export async function hasAnyLoan(net: Net, poolId: string, user: string): Promise<boolean> {
  const pool = await loadPool(net, poolId);
  const u = await pool.loadUser(user);
  return [...u.positions.liabilities.values()].some((v) => v > 0n);
}

export interface ReserveSnapshot {
  asset: string;
  supplied: number;
  borrowed: number;
  free: number;
  utilisation: number;
  maxUtilisation: number;
}

export interface PoolSnapshot {
  name: string;
  status: number;
  statusName: string;
  oracle: string;
  admin: string;
  latestLedger: number;
  reserves: ReserveSnapshot[];
}

export async function poolSnapshot(net: Net, poolId: string): Promise<PoolSnapshot> {
  const pool = await loadPool(net, poolId);
  return {
    name: pool.metadata.name,
    status: pool.metadata.status,
    statusName: statusName(pool.metadata.status),
    oracle: pool.metadata.oracle,
    admin: pool.metadata.admin,
    latestLedger: pool.metadata.latestLedger,
    reserves: [...pool.reserves.entries()].map(([asset, r]) => {
      const supplied = r.totalSupplyFloat();
      const borrowed = r.totalLiabilitiesFloat();
      return {
        asset,
        supplied,
        borrowed,
        free: supplied - borrowed,
        utilisation: r.getUtilizationFloat(),
        maxUtilisation: r.config.max_util / 10 ** 7,
      };
    }),
  };
}

/** Oracle price of every reserve, as floats (undefined if the oracle has no price). */
export async function oraclePrices(net: Net, poolId: string): Promise<Record<string, number | undefined>> {
  const pool = await loadPool(net, poolId);
  const oracle = await pool.loadOracle();
  return Object.fromEntries([...pool.reserves.keys()].map((a) => [a, oracle.getPriceFloat(a)]));
}

/** A plain (non pre-signed) submit call where the user signs as transaction source. */
export function submitOp(poolId: string, user: string, requests: Request[]) {
  return toOp(new PoolContractV2(poolId).submit({ from: user, spender: user, to: user, requests }));
}

export const supplyRequest = (asset: string, amount: bigint): Request => ({
  request_type: RequestType.Supply,
  address: asset,
  amount,
});
export const withdrawRequest = (asset: string, amount: bigint): Request => ({
  request_type: RequestType.Withdraw,
  address: asset,
  amount,
});

/** 7-decimal fixed point to a readable number. */
export const fromStroops = (v: bigint, decimals = 7) => Number(v) / 10 ** decimals;
