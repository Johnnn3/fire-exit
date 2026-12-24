// scripts/check-a-pool.ts      run: npx tsx scripts/check-a-pool.ts <POOL_ID>
// Read-only look at a Blend pool on testnet: status, oracle, reserves, utilisation.
import { net } from './lib/env.js';
import { poolSnapshot, oraclePrices } from '@fire-exit/core';

const poolId = process.argv[2];
if (!poolId) {
  console.error('usage: npx tsx scripts/check-a-pool.ts <POOL_ID>');
  process.exit(1);
}
const snap = await poolSnapshot(net, poolId);
console.log('pool   ', poolId, '"' + snap.name + '"');
console.log('status ', snap.status, '(' + snap.statusName + ')', ' ledger', snap.latestLedger);
console.log('oracle ', snap.oracle);
console.log('admin  ', snap.admin);
const prices = await oraclePrices(net, poolId).catch((e) => {
  console.log('oracle read failed:', String(e).slice(0, 160));
  return {} as Record<string, number | undefined>;
});
for (const r of snap.reserves) {
  console.log(
    r.asset,
    'supplied',
    r.supplied.toFixed(2).padStart(16),
    'borrowed',
    r.borrowed.toFixed(2).padStart(16),
    'free',
    r.free.toFixed(2).padStart(16),
    'util',
    (r.utilisation * 100).toFixed(1).padStart(5) + '%',
    'max',
    (r.maxUtilisation * 100).toFixed(0) + '%',
    'price',
    prices[r.asset] ?? '?',
  );
}
