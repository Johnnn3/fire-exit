// scripts/fetch-oracle-update.ts    run once: npx tsx scripts/fetch-oracle-update.ts
// Reads two more February 2026 transactions from PUBLIC MAINNET HORIZON (read-only; nothing is sent):
//   - the oracle price update that the public write-ups list as "Tx 3, Price Update" (BlockSec): from this
//     moment the pool's oracle carried the attack trade's price, so a watcher that reads the oracle (our
//     OracleJump trigger) could see the jump no earlier than this;
//   - the attacker's "Supply 1" (collateral), just before the first borrow.
// It checks both succeeded, decodes their contract calls, checks from the first borrow's footprint that the
// borrow read the same oracle contract, and adds `oracle_update` and `attacker_supply` to
// data/feb2026/evidence.json. The two hashes come from BlockSec's write-up; everything else is fetched here.
import { readFileSync, writeFileSync } from 'node:fs';
import { Address, xdr, scValToNative } from '@stellar/stellar-sdk';

const H = 'https://horizon.stellar.org';
const ORACLE_UPDATE = '56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51';
const ATTACKER_SUPPLY = 'b810ba4a8d7547bb024f17b58c32cc644533176206d0f8178d4ba0a545cb7597';
/** Reflector prices have 14 decimals */
const ORACLE_DECIMALS = 14;

const get = async (url: string): Promise<any> => {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(url).catch(() => undefined);
    if (r?.ok) return r.json();
    if (r?.status === 404) throw new Error('not found on mainnet Horizon: ' + url);
    await new Promise((s) => setTimeout(s, 2000 * (i + 1)));
  }
  throw new Error('failed: ' + url);
};
const show = (v: unknown): string => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));

async function call(hash: string) {
  const tx = await get(H + '/transactions/' + hash);
  const ops = await get(H + '/transactions/' + hash + '/operations');
  const op = ops._embedded.records[0];
  const args = (op.parameters ?? []).map((p: any) => scValToNative(xdr.ScVal.fromXDR(p.value, 'base64')));
  return { tx, op, contract: String(args[0]), fn: String(args[1]), args: args.slice(2) };
}

/** Contract ids a Soroban transaction declared it would read or write (its footprint), from the signed envelope. */
function footprintContracts(envelopeXdr: string): string[] {
  const env: any = xdr.TransactionEnvelope.fromXDR(envelopeXdr, 'base64');
  const fp = env.v1.tx.ext.sorobanData.resources.footprint;
  const ids = new Set<string>();
  for (const k of [...fp.readOnly, ...fp.readWrite]) {
    if (k.type === 'contractData' || k.type?.name === 'contractData') ids.add(Address.fromScAddress(k.contractData.contract).toString());
  }
  return [...ids];
}

const evidence = JSON.parse(readFileSync('data/feb2026/evidence.json', 'utf8'));
const trade = evidence.attack_trade;
const firstBorrow = evidence.borrows[0];
console.log('Read-only from ' + H + ' (public mainnet). Nothing is sent.\n');

// 1. the oracle update
const u = await call(ORACLE_UPDATE);
const prices = u.args[0] as bigint[];
const roundMs = Number(u.args[1]);
const scaled = prices.map((p) => Number(p) / 10 ** ORACLE_DECIMALS);
let idx = 0;
scaled.forEach((p, i) => { if (Math.abs(p - trade.price) < Math.abs(scaled[idx] - trade.price)) idx = i; });
console.log('ORACLE UPDATE  ' + u.tx.hash);
console.log('  successful ' + u.tx.successful + '   ledger ' + u.tx.ledger + '   created_at ' + u.tx.created_at + '   source ' + u.tx.source_account);
console.log('  call ' + u.contract + '.' + u.fn + '(' + prices.length + ' prices, round timestamp ' + roundMs + ' = ' + new Date(roundMs).toISOString() + ')');
console.log('  price closest to the attack trade price ' + trade.price + ': item ' + idx + ' = ' + prices[idx] + ' = ' + scaled[idx] + ' (' + ORACLE_DECIMALS + ' decimals)');
const afterTrade = (Date.parse(u.tx.created_at) - Date.parse(trade.time)) / 1000;
console.log('  ' + afterTrade + ' s after the attack trade (' + trade.time + ')');
if (!u.tx.successful) throw new Error('the oracle update did not succeed');

// 2. did the first borrow read this oracle contract?
const b = await get(H + '/transactions/' + firstBorrow.hash);
const borrowReads = footprintContracts(b.envelope_xdr);
const borrowReadsOracle = borrowReads.includes(u.contract);
console.log('\nFIRST BORROW   ' + firstBorrow.hash + '   ' + firstBorrow.created_at);
console.log('  its footprint (contracts it declared it would read or write): ' + borrowReads.length + ' contracts; includes the oracle ' + u.contract.slice(0, 6) + '...: ' + borrowReadsOracle);

// 3. the attacker's collateral supply
const s = await call(ATTACKER_SUPPLY);
const beforeBorrow = (Date.parse(firstBorrow.created_at) - Date.parse(s.tx.created_at)) / 1000;
console.log('\nATTACKER SUPPLY ' + s.tx.hash);
console.log('  successful ' + s.tx.successful + '   ledger ' + s.tx.ledger + '   created_at ' + s.tx.created_at + '   source ' + s.tx.source_account);
console.log('  call ' + s.contract + '.' + s.fn + '  requests ' + show(s.args[s.args.length - 1]));
console.log('  same account as the first borrow: ' + (s.tx.source_account === firstBorrow.source_account) + '   ' + beforeBorrow + ' s before the first borrow');
console.log('  the first borrow\'s footprint includes this pool ' + s.contract.slice(0, 6) + '...: ' + borrowReads.includes(s.contract));
if (!s.tx.successful) throw new Error('the supply did not succeed');

evidence.oracle_update = {
  label: 'oracle price update ("Tx 3, Price Update" in BlockSec\'s write-up)',
  hash: u.tx.hash,
  ledger: u.tx.ledger,
  time: u.tx.created_at,
  successful: u.tx.successful,
  source_account: u.tx.source_account,
  contract: u.contract,
  function: u.fn,
  prices_in_update: prices.length,
  round_timestamp: new Date(roundMs).toISOString(),
  price_matching_trade: { index: idx, raw: prices[idx].toString(), value: scaled[idx], decimals: ORACLE_DECIMALS },
  seconds_after_trade: afterTrade,
  first_borrow_reads_this_oracle: borrowReadsOracle,
};
evidence.attacker_supply = {
  label: 'attacker\'s collateral supply ("Supply 1" in BlockSec\'s write-up)',
  hash: s.tx.hash,
  ledger: s.tx.ledger,
  time: s.tx.created_at,
  successful: s.tx.successful,
  source_account: s.tx.source_account,
  pool: s.contract,
  function: s.fn,
  same_account_as_first_borrow: s.tx.source_account === firstBorrow.source_account,
  first_borrow_uses_this_pool: borrowReads.includes(s.contract),
  seconds_before_first_borrow: beforeBorrow,
};
evidence.oracle_fetched_at = new Date().toISOString();
writeFileSync('data/feb2026/evidence.json', JSON.stringify(evidence, null, 2) + '\n');
console.log('\nsaved oracle_update and attacker_supply in data/feb2026/evidence.json');
