// scripts/tx-info.ts    run: npx tsx scripts/tx-info.ts <TX_HASH>
// Prints a testnet transaction's status, plus its result and diagnostic events as
// base64 XDR (decode them with: stellar xdr decode --type TransactionResult).
import { net } from './lib/env.js';
import { rpcServer } from '@fire-exit/core';

const hash = process.argv[2];
if (!hash) {
  console.error('usage: npx tsx scripts/tx-info.ts <TX_HASH>');
  process.exit(1);
}
const r: any = await rpcServer(net).getTransaction(hash);
console.log('status', r.status, 'ledger', r.ledger);
if (r.resultXdr) console.log('RESULT', r.resultXdr.toXDR('base64'));
const events = r.diagnosticEventsXdr ?? r.events?.diagnosticEventsXdr ?? [];
for (const e of events) console.log('EVENT', e.toXDR('base64'));
