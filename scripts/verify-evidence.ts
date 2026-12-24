// scripts/verify-evidence.ts     run: npm run verify:evidence      (reads Horizon TESTNET; no keys needed)
//
// Re-checks, live, every testnet transaction we cite (README proof table + data/testnet-proof.json): it must
// exist on Horizon testnet and be successful, and match the saved record in docs/evidence/tx-records/.
// After a testnet reset this fails with "not found": the saved records are then the proof.
import { existsSync, readFileSync } from 'node:fs';
import { assertTestnet, TESTNET_HORIZON } from '@fire-exit/core';
import { net } from './lib/env.js';
import { allProofHashes, TX_RECORDS_DIR } from './lib/proof-table.js';

assertTestnet(net);
const HORIZON = (net.horizonUrl ?? TESTNET_HORIZON).replace(/\/$/, '');

const list = allProofHashes();
console.log('Checking ' + list.length + ' testnet transactions on ' + HORIZON + '\n');
console.log('hash      ledger    time (UTC)            ok?   saved record   evidence file');
let bad = 0;
for (const { hash, evidenceFile } of list) {
  const file = TX_RECORDS_DIR + '/' + hash + '.json';
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  let ledger = '-';
  let time = '-';
  let ok = 'MISSING';
  try {
    const r = await fetch(HORIZON + '/transactions/' + hash);
    if (r.status === 404) {
      ok = 'NOT FOUND';
    } else if (r.ok) {
      const tx = (await r.json()) as any;
      ledger = String(tx.ledger);
      time = tx.created_at;
      ok = tx.successful ? 'yes' : 'NO';
      if (saved && saved.ledger !== tx.ledger) ok = 'LEDGER DIFFERS';
    } else {
      ok = 'HTTP ' + r.status;
    }
  } catch (e) {
    ok = 'ERROR ' + String((e as Error).message ?? e).slice(0, 40);
  }
  if (ok !== 'yes') bad++;
  console.log([hash.slice(0, 8), ledger.padEnd(9), time.padEnd(21), ok.padEnd(5), (saved ? 'saved' : 'NOT SAVED').padEnd(14), evidenceFile ?? '-'].join(' '));
}
console.log('\n' + (list.length - bad) + ' of ' + list.length + ' found on testnet and successful.');
if (bad) {
  console.log('If testnet was reset, the saved records in ' + TX_RECORDS_DIR + '/ are the proof.');
  process.exitCode = 1;
}
