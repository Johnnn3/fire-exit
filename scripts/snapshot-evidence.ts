// scripts/snapshot-evidence.ts     run: npm run snapshot:evidence  [-- --force]   (reads Horizon TESTNET; no keys needed)
//
// Stellar resets its testnet from time to time, and then every testnet transaction disappears. This saves the
// public record of each transaction we cite (the README proof table and data/testnet-proof.json) to
// docs/evidence/tx-records/<hash>.json, so the proof outlives a reset. Each file keeps the signed transaction
// itself (envelope_xdr): its hash can be recomputed offline, which the unit test in test/evidence.test.ts does.
// A record already saved is kept as it is (after a reset Horizon could not give it again); --force fetches it anew.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { assertTestnet, TESTNET_HORIZON } from '@fire-exit/core';
import { net } from './lib/env.js';
import { allProofHashes, TX_RECORDS_DIR } from './lib/proof-table.js';

assertTestnet(net);
const HORIZON = (net.horizonUrl ?? TESTNET_HORIZON).replace(/\/$/, '');

async function getJson(url: string): Promise<any> {
  for (let i = 1; ; i++) {
    const r = await fetch(url).catch((e) => e as Error);
    if (!(r instanceof Error) && r.ok) return r.json();
    if (!(r instanceof Error) && r.status === 404) throw new Error('not found on Horizon testnet (testnet reset?)');
    if (i >= 4) throw new Error(r instanceof Error ? r.message : 'HTTP ' + r.status);
    await new Promise((res) => setTimeout(res, 1500 * i));
  }
}

mkdirSync(TX_RECORDS_DIR, { recursive: true });
const list = allProofHashes();
console.log('Saving ' + list.length + ' testnet transaction records from ' + HORIZON + '\n');
const force = process.argv.includes('--force');
let failed = 0;
let kept = 0;
for (const { hash, evidenceFile, what } of list) {
  if (!force && existsSync(TX_RECORDS_DIR + '/' + hash + '.json')) {
    kept++;
    console.log('kept   ' + hash.slice(0, 8) + '  (already saved)');
    continue;
  }
  try {
    const tx = await getJson(HORIZON + '/transactions/' + hash);
    const ops = await getJson(HORIZON + '/transactions/' + hash + '/operations?limit=200');
    const record = {
      note: 'Public record of a Stellar TESTNET transaction, saved by npm run snapshot:evidence. Testnet resets can erase the original; this copy is the permanent record.',
      network: 'testnet',
      horizon: HORIZON,
      fetched_at: new Date().toISOString(),
      cited_as: what,
      evidence_file: evidenceFile ?? null,
      hash: tx.hash,
      ledger: tx.ledger,
      created_at: tx.created_at,
      source_account: tx.source_account,
      successful: tx.successful,
      fee_charged: tx.fee_charged,
      operation_count: tx.operation_count,
      operations: (ops._embedded?.records ?? []).map((o: any) => ({
        type: o.type,
        source_account: o.source_account,
        function: o.function,
        parameters: o.parameters,
        asset_balance_changes: o.asset_balance_changes,
      })),
      envelope_xdr: tx.envelope_xdr,
      result_xdr: tx.result_xdr,
    };
    writeFileSync(TX_RECORDS_DIR + '/' + hash + '.json', JSON.stringify(record, null, 2) + '\n');
    console.log('saved  ' + hash.slice(0, 8) + '  ledger ' + tx.ledger + '  ' + tx.created_at + '  successful=' + tx.successful);
  } catch (e) {
    failed++;
    console.log('FAILED ' + hash.slice(0, 8) + '  ' + String((e as Error).message ?? e));
  }
}
console.log('\n' + (list.length - failed - kept) + ' saved, ' + kept + ' already saved, ' + failed + ' failed (' + list.length + ' in all) in ' + TX_RECORDS_DIR + '/');
if (failed) process.exitCode = 1;
