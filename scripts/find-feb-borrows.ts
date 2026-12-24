// scripts/find-feb-borrows.ts    run once: npx tsx scripts/find-feb-borrows.ts
// Finds the full hashes of the two February 2026 borrow transactions on PUBLIC MAINNET
// HORIZON (read-only). The guide only kept their first 8 characters (ae721cac, 3e81a3f7)
// and their times (22 Feb 00:22:09 and 00:24:27 UTC). Writes data/feb2026/evidence.json.
import { readFileSync, writeFileSync } from 'node:fs';

const H = 'https://horizon.stellar.org';
const WANT = [
  { label: 'first borrow', prefix: 'ae721cac', time: '2026-02-22T00:22:09Z' },
  { label: 'second borrow', prefix: '3e81a3f7', time: '2026-02-22T00:24:27Z' },
];
const get = async (url: string): Promise<any> => {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(url).catch(() => undefined);
    if (r?.ok) return r.json();
    await new Promise((s) => setTimeout(s, 2000 * (i + 1)));
  }
  throw new Error('failed: ' + url);
};

const attack = JSON.parse(readFileSync('data/feb2026/attack_tx.json', 'utf8'));
// ledgers from 100 to 200 after the attack ledger (00:10:21 + ~9..19 minutes)
const start = ((BigInt(attack.ledger) + 100n) << 32n).toString();
const ledgers: any[] = [];
let url = H + '/ledgers?order=asc&limit=100&cursor=' + start;
for (let i = 0; i < 2; i++) {
  const j = await get(url);
  ledgers.push(...j._embedded.records);
  url = j._links.next.href;
}

const found: any[] = [];
for (const w of WANT) {
  const candidates = ledgers.filter((l) => l.closed_at === w.time);
  let hit: any;
  for (const l of candidates) {
    let turl = H + '/ledgers/' + l.sequence + '/transactions?limit=200&include_failed=true';
    for (let i = 0; i < 5 && !hit; i++) {
      const j = await get(turl);
      hit = j._embedded.records.find((t: any) => t.hash.startsWith(w.prefix));
      if (j._embedded.records.length < 200) break;
      turl = j._links.next.href;
    }
    if (hit) break;
  }
  console.log(w.label.padEnd(14), w.time, hit ? hit.hash + ' ledger ' + hit.ledger + ' successful=' + hit.successful : 'NOT FOUND (ledgers at that time: ' + candidates.map((c) => c.sequence).join(', ') + ')');
  found.push({ label: w.label, expected_time: w.time, prefix: w.prefix, hash: hit?.hash ?? null, ledger: hit?.ledger ?? null, created_at: hit?.created_at ?? null, successful: hit?.successful ?? null, source_account: hit?.source_account ?? null });
}

const gap = (Date.parse(WANT[0].time) - Date.parse(attack.created_at)) / 1000;
const evidence = {
  note: 'Fetched from public mainnet Horizon (read-only). Fire Exit never sends mainnet transactions.',
  fetched_at: new Date().toISOString(),
  pair: { base: 'USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC', counter: 'USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' },
  attack_trade: {
    hash: attack.hash, ledger: attack.ledger, time: attack.created_at,
    operation_id: attack.trade?.id?.split('-')[0] ?? null,
    base_amount: attack.trade?.base_amount ?? null, counter_amount: attack.trade?.counter_amount ?? null,
    price: attack.trade ? Number(attack.trade.price.n) / Number(attack.trade.price.d) : null,
  },
  borrows: found,
  gap_attack_trade_to_first_borrow_seconds: gap,
  loss_note: 'About $10.97M was reported lost (guide, from earlier research; not re-checked here).',
};
writeFileSync('data/feb2026/evidence.json', JSON.stringify(evidence, null, 2) + '\n');
console.log('gap from attack trade to first borrow:', Math.floor(gap / 60) + ' min ' + (gap % 60) + ' s');
console.log('saved data/feb2026/evidence.json');
