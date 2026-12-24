// scripts/milestone1.ts    run: npx tsx scripts/milestone1.ts [POOL_ID] [ASSET_ID] [amount]
// Needs the watcher running in another terminal with DEMO_MODE=1 (see README).
//   1. Alice supplies to the pool.  2. Alice arms Fire Exit (3 signed rungs, sent to the watcher).
//   3. A FORCED trigger (POST /demo/fire).  4. The watcher sends the exit and pays the fee.
//   5. Alice's position is 0 and her money is back in her own account.
import { net, key, json } from './lib/env.js';
import { sendOperation, submitOp, supplyRequest, positionOf, xlmBalance, arm, watcherClient, txLink, fromStroops } from '@fire-exit/core';

const POOL = process.argv[2] ?? 'CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF';
const ASSET = process.argv[3] ?? 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const amount = BigInt(Math.round(Number(process.argv[4] ?? '100') * 1e7));
const W = process.env.WATCHER_URL ?? 'http://127.0.0.1:' + (process.env.WATCHER_PORT ?? 8787);
const alice = key('ALICE');
const me = alice.publicKey();
const watcher = watcherClient(W);

const status = await watcher.status().catch(() => {
  console.error('The watcher is not running at ' + W + '. Start it first:  $env:DEMO_MODE=1; npm run watcher');
  process.exit(1);
});
if (!status.demoMode) {
  console.error('The watcher is running without DEMO_MODE=1, so the forced trigger is off. Restart it with DEMO_MODE=1.');
  process.exit(1);
}
console.log('watcher', W, 'fee payer', status.feePayer, '\n');

const s = await sendOperation(net, submitOp(POOL, me, [supplyRequest(ASSET, amount)]), alice);
const pos = (await positionOf(net, POOL, me, ASSET)).supply;
console.log('1. Alice supplied', fromStroops(amount), ' tx', s.hash, ' position', fromStroops(pos));

const armed = await arm({ net, watcherUrl: W, poolId: POOL, asset: ASSET, owner: me, signer: alice, days: 7, progress: (m) => console.log('   ' + m) });
console.log('2. Armed', armed.rungs.map((r) => r.rung).join(' + '), 'valid until ledger', armed.validUntil);

const before = await xlmBalance(net, me);
console.log('3. Forced trigger: POST /demo/fire');
const report = await watcher.demoFire(POOL);
const mine = report.groups.find((g: any) => g.owner === me);
console.log('4. Watcher result:', json(mine));

const after = (await positionOf(net, POOL, me, ASSET)).supply;
const balAfter = await xlmBalance(net, me);
console.log('5. Alice position', fromStroops(pos), '->', fromStroops(after), '  XLM balance', before, '->', balAfter, '(+' + ((balAfter ?? 0) - (before ?? 0)).toFixed(7) + ')');
const list = await watcher.exits(me);
console.log('   stored exits:', list.filter((x: any) => armed.rungs.some((r) => r.id === x.id)).map((x: any) => x.rung + '=' + x.status).join(', '));
if (mine?.txHash) console.log(txLink(mine.txHash));
console.log('\n' + json({ milestone: 1, poolId: POOL, asset: ASSET, lender: me, supplyTx: s.hash, exitTx: mine?.txHash, firedRung: mine?.firedRung, finalSupply: after }));
const pass = mine?.ok && after === 0n && (balAfter ?? 0) > (before ?? 0);
console.log(pass ? 'PASS: armed, forced trigger, the watcher sent the exit, Alice has her money back.' : 'FAIL');
process.exit(pass ? 0 : 1);
