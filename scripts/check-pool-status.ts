// scripts/check-pool-status.ts     run: npm run check:status      (Stellar TESTNET, throwaway keys from npm run keys)
//
// Live check of the PoolStatus trigger on our own Blend test pool:
//   Alice arms Fire Exit. The pool ADMIN puts the pool on ice (set_status 2), as a real pool admin does
//   when something is wrong. The watcher must notice the change and send Alice's pre-signed exit.
//   At the end the admin ALWAYS sets the pool back to Active (set_status 0), so `npm run demo` keeps working.
// `npm run check:status -- restore` only sets the pool back to Active.
import { writeFileSync } from 'node:fs';
import { PoolContractV2 } from '@blend-capital/blend-sdk';
import { net, key, sleep } from './lib/env.js';
import { loadMarket, resetMarket } from './lib/market.js';
import { startDemoWatcher, type DemoWatcher } from './lib/watcher-proc.js';
import { sendOperation, toOp, poolSnapshot, positionOf, balances, arm, txLink, fromStroops } from '@fire-exit/core';

const [admin, alice, bob, attacker] = ['ADMIN', 'ALICE', 'BOB', 'ATTACKER'].map(key);
const m = loadMarket(net, admin);
const out: string[] = [];
const log = (s = '') => {
  console.log(s);
  out.push(s);
};
const say = (s: string) => log('\n=== ' + s);
const statusOp = (status: number) => toOp(new PoolContractV2(m.pool).setStatus(status));
const poolStatus = async () => {
  const s = await poolSnapshot(net, m.pool);
  return s.statusName + ' (' + s.status + ')';
};

async function restore() {
  say('Restore: the admin sets the pool back to Active (set_status 0)');
  try {
    const r = await sendOperation(net, statusOp(0), admin);
    log('   ' + txLink(r.hash));
  } catch (e) {
    log('   RESTORE FAILED: ' + String((e as Error).message ?? e).slice(0, 300));
    log('   The test pool is still not Active, so borrowing (and npm run demo) will not work. Retry: npm run check:status -- restore');
    process.exitCode = 1;
  }
  log('   pool status now: ' + (await poolStatus()));
}

if (process.argv.includes('restore')) {
  await restore();
  process.exit();
}

let w: DemoWatcher | undefined;
let changed = false;
try {
  log('FIRE EXIT: live check of the PoolStatus trigger on Stellar TESTNET (test money only)');
  log('pool ' + m.pool);
  w = await startDemoWatcher({ poolId: m.pool, storeFile: 'data/status-check-exits.json', log });
  const watcher = w.client;

  say('0. Reset the test market (Alice lends 5,000 USDC)');
  await resetMarket(net, m, { admin, alice, bob, attacker }, (l) => log('   ' + l));
  const start = await poolSnapshot(net, m.pool);
  log('   pool status: ' + start.statusName + ' (' + start.status + ')');
  if (start.status > 1) throw new Error('the pool is not Active at the start. Run: npm run check:status -- restore');
  const usdc = async () => (await balances(net, alice.publicKey()))['USDC:' + m.admin] ?? 0;
  const walletStart = await usdc();

  say('1. Alice arms Fire Exit');
  await arm({ net, watcherUrl: w.url, poolId: m.pool, asset: m.usdc, owner: alice.publicKey(), signer: alice, days: 7, progress: (s) => log('   ' + s) });

  say('2. Waiting until the pool-status trigger has seen the pool once (it reacts to a CHANGE)');
  for (;;) {
    const pool = (await watcher.status()).pools.find((p: any) => p.poolId === m.pool);
    if (pool?.triggers.find((t: any) => t.name === 'pool-status')?.warm) break;
    await sleep(1);
  }
  log('   ready');

  say('3. The pool ADMIN puts the pool on ice (set_status 2). Borrowing stops; withdrawals are still allowed.');
  const ice = await sendOperation(net, statusOp(2), admin);
  changed = true;
  const iceAt = Date.now();
  log('   ' + txLink(ice.hash));
  log('   pool status now: ' + (await poolStatus()));

  say('4. Waiting (up to 60 s) for the watcher to send Alice\'s exit');
  let group: any;
  while (!group && Date.now() - iceAt < 60_000) {
    const s = await watcher.status();
    group = s.fires.filter((f: any) => f.trigger === 'pool-status').flatMap((f: any) => f.groups).find((g: any) => g.owner === alice.publicKey());
    if (!group) await sleep(1);
  }
  const secs = ((Date.now() - iceAt) / 1000).toFixed(0);
  if (group?.ok) {
    log('   about ' + secs + ' s after the status change: Alice\'s exit (' + group.firedRung + ')   ' + txLink(group.txHash));
  } else if (group) {
    log('   the watcher fired but every rung failed: ' + JSON.stringify(group.attempts).slice(0, 300));
  } else {
    log('   the watcher did not fire within 60 s');
  }
  const after = await positionOf(net, m.pool, alice.publicKey(), m.usdc);
  log('   Alice: USDC in pool ' + fromStroops(after.supply).toFixed(2) + ', USDC back in her wallet +' + ((await usdc()) - walletStart).toFixed(2));
  log('');
  log(group?.ok
    ? '   RESULT: PASS. The pool left Active, the pool-status trigger fired, Alice\'s exit landed while the pool was on ice.'
    : '   RESULT: FAIL.');
  if (!group?.ok) process.exitCode = 1;
} catch (e) {
  log('\nCHECK FAILED: ' + String((e as Error).message ?? e));
  process.exitCode = 1;
} finally {
  if (changed) await restore();
  w?.stop();
  writeFileSync('data/status-check-last-run.txt', out.join('\n') + '\n');
}
