// The demo's attack lever: blend-utils' MOCK oracle lets its admin set prices directly.
// Prices are in the oracle's asset order [USDC, XLM, wETH, wBTC], 7 decimals.
// This is a TESTNET mock. A real oracle cannot be set like this; that is what makes the
// live demo "mocked" (see README, "What is mocked").
import { Contract, nativeToScVal, xdr } from '@stellar/stellar-sdk';

export function setPricesOp(oracleId: string, prices: bigint[]): xdr.Operation {
  return new Contract(oracleId).call(
    'set_price_stable',
    xdr.ScVal.scvVec(prices.map((p) => nativeToScVal(p, { type: 'i128' }))),
  );
}

/** blend-utils mock-example prices: USDC $1, XLM $0.42, wETH $4,000, wBTC $100,000 */
export const NORMAL = [1_0000000n, 4200000n, 4000_0000000n, 100000_0000000n];
/** wETH x100, the same shape as February 2026 (one thin collateral token looks 100x more valuable) */
export const ATTACK = [1_0000000n, 4200000n, 400000_0000000n, 100000_0000000n];
