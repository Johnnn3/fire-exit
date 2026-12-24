// scripts/check-a-roundtrip.ts   run: npm run check:a   (or: npx tsx scripts/check-a-roundtrip.ts [POOL_ID] [ASSET_ID] [amount])
//   Defaults: the Blend team's public testnet pool and native XLM, 100 XLM. Needs only `npm run keys`.
// Check A: Alice supplies a small amount the normal way, then withdraws everything.
import { net, key, json, PUBLIC_POOL, XLM_CONTRACT } from './lib/env.js';
import { sendOperation, positionOf, submitOp, supplyRequest, withdrawRequest, ALL, txLink, fromStroops } from '@fire-exit/core';

const [poolId = PUBLIC_POOL, asset = XLM_CONTRACT, amountText = '100'] = process.argv.slice(2);
const alice = key('ALICE');
const me = alice.publicKey();
const amount = BigInt(Math.round(Number(amountText) * 1e7));
const show = async (label: string) => {
  const p = await positionOf(net, poolId, me, asset);
  console.log(label.padEnd(10), 'supply', fromStroops(p.supply), 'collateral', fromStroops(p.collateral), 'liabilities', fromStroops(p.liabilities));
  return p;
};

console.log('Check A on pool', poolId, 'asset', asset, 'lender Alice', me, '\n');
await show('before');
const s = await sendOperation(net, submitOp(poolId, me, [supplyRequest(asset, amount)]), alice);
console.log('supply ' + amountText + ' tx', s.hash, '(ledger ' + s.ledger + ')');
await show('after supply');
const w = await sendOperation(net, submitOp(poolId, me, [withdrawRequest(asset, ALL)]), alice);
console.log('withdraw ALL tx', w.hash, '(ledger ' + w.ledger + ')');
const after = await show('after withdraw');
console.log('\n' + json({ check: 'A', poolId, asset, lender: me, supplyTx: s.hash, withdrawTx: w.hash, finalSupply: after.supply }));
console.log(txLink(s.hash));
console.log(txLink(w.hash));
if (after.supply !== 0n) {
  console.log('FAIL: supply is not back to 0');
  process.exit(1);
}
console.log('PASS: supplied and withdrew everything.');
