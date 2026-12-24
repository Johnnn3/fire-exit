// scripts/run-demo.ts     run: npm run demo      (Stellar TESTNET, throwaway keys from npm run keys)
//
// The two-lender attack demo on our own Blend test market:
//   Alice is armed with Fire Exit, Bob is not. The (MOCK) oracle price of wETH jumps 100x.
//   The attacker waits ATTACKER_DELAY_SECONDS (default 30; in February 2026 it was 708),
//   then borrows all the USDC the pool allows against the fake price.
//   The watcher sees the jump on its next tick and sends Alice's pre-signed exit.
// One command: it starts its own watcher (DEMO_MODE=1) unless one is already running.
import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { RequestType } from '@blend-capital/blend-sdk';
import { net, key, sleep } from './lib/env.js';
import { loadMarket, resetMarket, marketSummary } from './lib/market.js';
import {
  sendOperation, submitOp, positionOf, poolSnapshot, balances, setPricesOp, arm, watcherClient,
  NORMAL, ATTACK, ALL, txLink, fromStroops,
} from '@fire-exit/core';

const DELAY = Number(process.env.ATTACKER_DELAY_SECONDS ?? 30);
const PORT = Number(process.env.WATCHER_PORT ?? 8787);
const W = 'http://127.0.0.1:' + PORT;
const [admin, alice, bob, attacker] = ['ADMIN', 'ALICE', 'BOB', 'ATTACKER'].map(key);
const m = loadMarket(net, admin);
const watcher = watcherClient(W);
const out: string[] = [];
const log = (s = '') => {
  console.log(s);
  out.push(s);
};
const say = (s: string) => log('\n=== ' + s);
const t0 = Date.now();
const clock = () => '[' + ((Date.now() - t0) / 1000).toFixed(0).padStart(3) + ' s]';
const usdcWallet = async (pub: string) => (await balances(net, pub))['USDC:' + m.admin] ?? 0;

// ---------------------------------------------------------------- start the watcher
let child: ChildProcess | undefined;
async function ensureWatcher() {
  const s = await watcher.status().catch(() => undefined);
  if (s) {
    if (!s.demoMode || !s.pools.some((p: any) => p.poolId === m.pool)) {
      throw new Error('A watcher is already running on port ' + PORT + ' but not in demo mode for pool ' + m.pool + '. Stop it first.');
    }
    log('Using the watcher already running at ' + W);
    return;
  }
  rmSync('data/demo-exits.json', { force: true });
  child = spawn(process.execPath, ['--import', 'tsx', 'apps/watcher/src/index.ts'], {
    env: { ...process.env, DEMO_MODE: '1', WATCH_POOLS: m.pool, EXIT_STORE_FILE: 'data/demo-exits.json', WATCHER_PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const relay = (b: Buffer) => b.toString().split(/\r?\n/).filter(Boolean).forEach((l) => log('    [watcher] ' + l));
  child.stdout?.on('data', relay);
  child.stderr?.on('data', relay);
  for (let i = 0; i < 60; i++) {
    if (await watcher.status().catch(() => undefined)) return;
    await sleep(1);
  }
  throw new Error('the watcher did not start');
}
const stopWatcher = () => child?.kill();
process.on('exit', stopWatcher);

try {
  log('FIRE EXIT: two-lender attack demo on Stellar TESTNET (test money only)');
  log('pool ' + m.pool + '   attacker delay ' + DELAY + ' s');
  await ensureWatcher();

  say('0. Reset the test market (normal prices, Alice and Bob lend 5,000 USDC each)');
  await resetMarket(net, m, { admin, alice, bob, attacker }, (l) => log('   ' + l));
  for (const l of await marketSummary(net, m, { Alice: alice.publicKey(), Bob: bob.publicKey(), Attacker: attacker.publicKey() })) log('   ' + l);
  const aliceWalletStart = await usdcWallet(alice.publicKey());
  const bobWalletStart = await usdcWallet(bob.publicKey());

  say('1. Alice arms Fire Exit (three signed exits: ALL, HALF, QUARTER). Bob does nothing.');
  const armed = await arm({ net, watcherUrl: W, poolId: m.pool, asset: m.usdc, owner: alice.publicKey(), signer: alice, days: 7, progress: (s) => log('   ' + s) });
  log('   valid until ledger ' + armed.validUntil + ' (about 7 days)');

  say('2. Waiting for the watcher to warm up (it needs 5 normal price readings in demo mode)');
  while (!(await watcher.status()).warm) await sleep(2);
  log('   ' + clock() + ' watcher is warm');

  say('3. ATTACK: the mock oracle price of wETH jumps 100x (4,000 -> 400,000)');
  const jump = await sendOperation(net, setPricesOp(m.oracle, ATTACK), admin);
  const jumpAt = Date.now();
  log('   ' + clock() + ' price jump in ledger ' + jump.ledger + '   ' + txLink(jump.hash));

  say('4. The attacker needs ' + DELAY + ' s before borrowing (in February 2026: 708 s). Fire Exit has its chance.');
  let aliceExit: any;
  while (Date.now() - jumpAt < DELAY * 1000) {
    if (!aliceExit) {
      const s = await watcher.status();
      aliceExit = s.fires.flatMap((f: any) => f.groups).find((g: any) => g.owner === alice.publicKey() && g.ok);
      if (aliceExit) log('   ' + clock() + ' watcher sent Alice\'s exit (' + aliceExit.firedRung + ')   ' + txLink(aliceExit.txHash));
    }
    await sleep(1);
  }

  say('5. The attacker borrows all the USDC the pool allows against the fake price');
  const snap = await poolSnapshot(net, m.pool);
  const r = snap.reserves.find((x) => x.asset === m.usdc)!;
  const room = Math.max(0, r.maxUtilisation * r.supplied - r.borrowed) * 0.995;
  const borrowAmount = BigInt(Math.floor(room * 1e7));
  log('   pool USDC before the borrow: supplied ' + r.supplied.toFixed(2) + ', borrowed ' + r.borrowed.toFixed(2) + ', so about ' + room.toFixed(2) + ' can be borrowed');
  let borrowTx: string | undefined;
  if (borrowAmount > 0n) {
    const b = await sendOperation(net, submitOp(m.pool, attacker.publicKey(), [{ request_type: RequestType.Borrow, address: m.usdc, amount: borrowAmount }]), attacker).catch((e) => {
      log('   borrow failed: ' + String(e.message ?? e).slice(0, 200));
      return undefined;
    });
    if (b) {
      borrowTx = b.hash;
      log('   ' + clock() + ' attacker borrowed ' + fromStroops(borrowAmount).toFixed(2) + ' USDC in ledger ' + b.ledger + '   ' + txLink(b.hash));
    }
  }
  if (!aliceExit) {
    const s = await watcher.status();
    aliceExit = s.fires.flatMap((f: any) => f.groups).find((g: any) => g.owner === alice.publicKey());
  }

  say('6. The attack is over: the price goes back to normal. The attacker\'s loan is now worth far more than its collateral.');
  log('   ' + txLink((await sendOperation(net, setPricesOp(m.oracle, NORMAL), admin)).hash));

  say('7. Bob tries to withdraw everything');
  let bobResult: string;
  const bobOut = await sendOperation(net, submitOp(m.pool, bob.publicKey(), [{ request_type: RequestType.Withdraw, address: m.usdc, amount: ALL }]), bob).catch((e) => e as Error);
  if (bobOut instanceof Error) {
    const codeText = String(bobOut.message).replace(/\s+/g, ' ').match(/Error\(Contract, #\d+\)/)?.[0] ?? 'a contract error';
    const named = codeText.includes('#1207') ? ' = InvalidUtilRate: not enough free cash' : '';
    bobResult = 'STUCK: the pool refused (' + codeText + named + ')';
  } else {
    bobResult = 'got out: ' + txLink(bobOut.hash);
  }
  log('   Bob ' + bobResult);

  // wait (up to 40 s) until the watcher has finished Alice's ladder, so the scoreboard is complete
  for (let i = 0; i < 40 && !(aliceExit?.ok || aliceExit?.attempts?.length >= 3); i++) {
    const s = await watcher.status();
    aliceExit = s.fires.flatMap((f: any) => f.groups).find((g: any) => g.owner === alice.publicKey()) ?? aliceExit;
    if (!(aliceExit?.ok || aliceExit?.attempts?.length >= 3)) await sleep(1);
  }

  say('8. Scoreboard');
  const aliceEnd = await positionOf(net, m.pool, alice.publicKey(), m.usdc);
  const bobEnd = await positionOf(net, m.pool, bob.publicKey(), m.usdc);
  const aliceWalletEnd = await usdcWallet(alice.publicKey());
  const bobWalletEnd = await usdcWallet(bob.publicKey());
  const end = await poolSnapshot(net, m.pool);
  const ru = end.reserves.find((x) => x.asset === m.usdc)!;
  log('   ALICE (armed)    USDC in pool ' + fromStroops(aliceEnd.supply).toFixed(2).padStart(9) + '   USDC back in her wallet +' + (aliceWalletEnd - aliceWalletStart).toFixed(2));
  log('   BOB   (not armed) USDC in pool ' + fromStroops(bobEnd.supply).toFixed(2).padStart(9) + '   USDC back in his wallet +' + (bobWalletEnd - bobWalletStart).toFixed(2) + '   ' + bobResult.split(':')[0]);
  log('   pool USDC free cash left: ' + ru.free.toFixed(2) + ' (Bob is owed ' + fromStroops(bobEnd.supply).toFixed(2) + ')');
  log('');
  log('   price jump      ' + txLink(jump.hash));
  if (aliceExit?.txHash) {
    log('   Alice exit      ' + txLink(aliceExit.txHash) + ' (' + aliceExit.firedRung + ', sent and paid for by the watcher)');
  } else if (aliceExit?.attempts?.length) {
    log('   Alice exit      NONE SUCCEEDED. The watcher tried every rung:');
    for (const a of aliceExit.attempts) log('                   ' + a.rung.padEnd(8) + ' ' + String(a.error).slice(0, 140));
  } else {
    log('   Alice exit      not fired');
  }
  log('   attacker borrow ' + (borrowTx ? txLink(borrowTx) : 'none'));
  log('   total time ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  log('');
  log(aliceExit?.ok
    ? '   RESULT: Alice got out before the attacker borrowed. Bob, who was not armed, is stuck.'
    : '   RESULT: the attacker borrowed before Alice\'s exit landed, so both lenders are stuck. Fire Exit needs the attack to be slower than one watcher tick plus one ledger.');
  log('\n   What is mocked: the oracle price jump (an admin-controlled mock oracle) and the attacker\'s delay (a setting).');
  log('   The real February 2026 attack and its real 11 min 48 s delay are shown by: npm run replay:feb');
  writeFileSync('data/demo-last-run.txt', out.join('\n') + '\n');
} catch (e) {
  log('\nDEMO FAILED: ' + String((e as Error).message ?? e));
  writeFileSync('data/demo-last-run.txt', out.join('\n') + '\n');
  process.exitCode = 1;
} finally {
  stopWatcher();
}
