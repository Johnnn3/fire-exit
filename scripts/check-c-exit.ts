// scripts/check-c-exit.ts     run: npm run check:c   (or: npx tsx scripts/check-c-exit.ts [POOL_ID] [ASSET_ID] [amount])
//   Defaults: the Blend team's public testnet pool and native XLM, 100 XLM. Needs only `npm run keys`.
//
// Check C, the heart of Fire Exit:
//   1. Alice supplies to the pool the normal way.
//   2. Alice signs ONE pre-authorised exit: submit(from=Alice, spender=Alice, to=Alice, [Withdraw 10^30]).
//   3. The signed entry is stored to a file, and reloaded from that file alone.
//   4. Tamper dry run: the same signature with to=Bob is rejected by the network (simulation only).
//   5. A DIFFERENT account (the watcher) wraps the entry in a transaction, pays the fee and sends it.
//   6. We check that Alice's position is 0 and the XLM landed in Alice's own account.
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { xdr } from '@stellar/stellar-sdk';
import { PoolContractV2, RequestType } from '@blend-capital/blend-sdk';
import { net, key, json, PUBLIC_POOL, XLM_CONTRACT } from './lib/env.js';
import {
  sendOperation, simulateOperation, positionOf, submitOp, supplyRequest, signExit, describeEntry,
  entryToB64, entryFromB64, fireExit, fireOperation, exitInvocation, latestLedger, xlmBalance,
  ALL, LEDGERS_PER_DAY, DEFAULT_EXPIRY_DAYS, txLink, fromStroops,
} from '@fire-exit/core';

const [poolId = PUBLIC_POOL, asset = XLM_CONTRACT, amountText = '100'] = process.argv.slice(2);
const alice = key('ALICE');
const watcher = key('WATCHER');
const bob = key('BOB');
const me = alice.publicKey();
const amount = BigInt(Math.round(Number(amountText) * 1e7));
const supplyOf = async () => (await positionOf(net, poolId, me, asset)).supply;

console.log('Check C on pool', poolId, 'asset', asset);
console.log('lender  (Alice)  ', me);
console.log('fee payer (watcher)', watcher.publicKey(), '\n');

// 1. Alice supplies the normal way
const s = await sendOperation(net, submitOp(poolId, me, [supplyRequest(asset, amount)]), alice);
console.log('1. Alice supplied ' + amountText + '      tx', s.hash);
const before = await supplyOf();
console.log('   Alice position', fromStroops(before));

// 2. Alice signs the exit (7 days)
const ledger = await latestLedger(net);
const validUntil = ledger + DEFAULT_EXPIRY_DAYS * LEDGERS_PER_DAY;
const signed = await signExit({ poolId, user: me, asset, kind: 'supply', amount: ALL }, alice, {
  passphrase: net.passphrase,
  validUntilLedger: validUntil,
});
console.log('2. Alice signed the exit. entry:', json(describeEntry(signed, ledger)));

// 3. Store it, then reload from the stored text alone (this is what the watcher keeps)
mkdirSync('data', { recursive: true });
const file = 'data/check-c.entry.json';
writeFileSync(file, json({ owner: me, poolId, asset, entry: entryToB64(signed), expiresAtLedger: validUntil }));
const stored = JSON.parse(readFileSync(file, 'utf8'));
const entry = entryFromB64(stored.entry);
console.log('3. Stored to', file, '(' + stored.entry.length + ' base64 chars) and reloaded.');

// 4. Tamper dry run: keep Alice's signature, change the destination to Bob
const tamperedCall = xdr.Operation.fromXDR(
  new PoolContractV2(poolId).submit({
    from: me, spender: me, to: bob.publicKey(),
    requests: [{ request_type: RequestType.Withdraw, address: asset, amount: ALL }],
  }),
  'base64',
);
const tamperedHf = (tamperedCall.body as any).invokeHostFunctionOp.hostFunction as xdr.HostFunction;
const tampered = new xdr.SorobanAuthorizationEntry({
  credentials: entry.credentials,
  rootInvocation: exitInvocation(tamperedHf),
});
const tamperResult = await simulateOperation(net, fireOperation(tampered), watcher.publicKey()).then(
  () => 'ACCEPTED (this would be a serious bug)',
  (e) => 'REJECTED: ' + String(e.message ?? e).replace(/\s+/g, ' ').slice(0, 220),
);
console.log('4. Tamper dry run (same signature, to = Bob):', tamperResult);

// 5. The WATCHER sends it. Alice does nothing.
const aliceXlmBefore = await xlmBalance(net, me);
const watcherXlmBefore = await xlmBalance(net, watcher.publicKey());
const { hash, ledger: firedLedger } = await fireExit(net, entry, watcher);
console.log('5. Watcher fired the exit     tx', hash, '(ledger ' + firedLedger + ')');

// 6. Check where the money went
const after = await supplyOf();
const aliceXlmAfter = await xlmBalance(net, me);
const watcherXlmAfter = await xlmBalance(net, watcher.publicKey());
console.log('6. Alice position after       ', fromStroops(after));
console.log('   Alice XLM balance           ', aliceXlmBefore, '->', aliceXlmAfter, '(+' + ((aliceXlmAfter ?? 0) - (aliceXlmBefore ?? 0)).toFixed(7) + ')');
console.log('   Watcher XLM balance (fee)   ', watcherXlmBefore, '->', watcherXlmAfter, '(' + ((watcherXlmAfter ?? 0) - (watcherXlmBefore ?? 0)).toFixed(7) + ')');

const pass =
  after === 0n &&
  tamperResult.startsWith('REJECTED') &&
  (aliceXlmAfter ?? 0) - (aliceXlmBefore ?? 0) >= fromStroops(before) * 0.999 &&
  (watcherXlmAfter ?? 0) < (watcherXlmBefore ?? 0);

console.log('\n' + json({ check: 'C', poolId, asset, lender: me, feePayer: watcher.publicKey(), supplyTx: s.hash, exitTx: hash, validUntilLedger: validUntil, tamper: tamperResult, finalSupply: after }));
console.log(txLink(s.hash));
console.log(txLink(hash));
console.log(pass ? 'PASS: the watcher sent Alice\'s pre-signed exit; the money went back to Alice only.' : 'FAIL');
process.exit(pass ? 0 : 1);
