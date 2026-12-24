// scripts/fetch-feb.ts      run once:  npm run fetch:feb
//
// Downloads the real February 2026 USTRY/USDC market data from PUBLIC MAINNET HORIZON
// (read-only, no keys, no transactions) and saves it under data/feb2026/ so the replay
// runs offline. The saved files are committed: judges do not need to run this.
import { mkdirSync, writeFileSync } from 'node:fs';

const H = 'https://horizon.stellar.org'; // public mainnet Horizon: READ ONLY
const USTRY = { code: 'USTRY', issuer: 'GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC' };
const USDC = { code: 'USDC', issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' };
const PAIR =
  'base_asset_type=credit_alphanum12&base_asset_code=' + USTRY.code + '&base_asset_issuer=' + USTRY.issuer +
  '&counter_asset_type=credit_alphanum4&counter_asset_code=' + USDC.code + '&counter_asset_issuer=' + USDC.issuer;
const ATTACK_TX = '60fe039e96e88402d175c8de68e80651874ab125880dd384a1636914ba95bef1';

async function getJson(url: string): Promise<any> {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(url);
      if (r.status === 429) {
        await new Promise((s) => setTimeout(s, 3000 * (i + 1)));
        continue;
      }
      if (!r.ok) throw new Error(r.status + ' ' + url);
      return await r.json();
    } catch (e) {
      if (i === 4) throw e;
      await new Promise((s) => setTimeout(s, 1500 * (i + 1)));
    }
  }
}

async function pull(first: string, max = 30) {
  let url = first;
  const out: any[] = [];
  for (let i = 0; i < max; i++) {
    const j = await getJson(url);
    const recs = j._embedded?.records ?? [];
    if (!recs.length) break;
    out.push(...recs);
    if (recs.length < 200) break;
    url = j._links.next.href;
  }
  return out;
}

const agg = (res: number, from: string, to: string) =>
  H + '/trade_aggregations?' + PAIR + '&resolution=' + res + '&start_time=' + Date.parse(from) +
  '&end_time=' + Date.parse(to) + '&limit=200&order=asc';

mkdirSync('data/feb2026', { recursive: true });
const save = (name: string, v: unknown) => {
  writeFileSync('data/feb2026/' + name, JSON.stringify(v, null, 1) + '\n');
  console.log('saved data/feb2026/' + name);
};

// 1. minute candles: 21 Feb 18:00 -> 22 Feb 00:30 UTC (the replay input)
const minutes = await pull(agg(60_000, '2026-02-21T18:00:00Z', '2026-02-22T00:30:00Z'));
save('ustry_usdc_1m.json', minutes);
console.log('  ' + minutes.length + ' minute candles with trades');

// 2. daily candles: 20 Jan -> 22 Feb (for the threshold table / backtest)
const days = await pull(agg(86_400_000, '2026-01-20T00:00:00Z', '2026-02-23T00:00:00Z'));
save('ustry_usdc_1d.json', days);
console.log('  ' + days.length + ' daily candles');

// 3. the attack transaction, re-fetched (do not trust copies of the hash)
const tx = await getJson(H + '/transactions/' + ATTACK_TX);
const ops = await getJson(H + '/transactions/' + ATTACK_TX + '/operations?limit=50');
// 4. every trade of the pair from ~11 minutes before the attack ledger to 00:30 (shows the spike and the revert).
//    A trades cursor is an operation id; (ledger << 32) is the first operation id of that ledger.
const fromCursor = ((BigInt(tx.ledger) - 120n) << 32n).toString();
const window = (await pull(H + '/trades?' + PAIR + '&order=asc&limit=200&cursor=' + fromCursor, 5)).filter(
  (t: any) => t.ledger_close_time <= '2026-02-22T00:30:00Z',
);
save('ustry_usdc_trades_attack_window.json', window);
// a trade id is "<operation id>-<n>": find the trade made by an operation of the attack transaction
const opIds: string[] = ops._embedded.records.map((o: any) => o.id);
const attackTrade = window.find((t: any) => opIds.includes(t.id.split('-')[0]));

save('attack_tx.json', {
  fetched_from: H,
  fetched_at: new Date().toISOString(),
  hash: tx.hash,
  ledger: tx.ledger,
  created_at: tx.created_at,
  successful: tx.successful,
  source_account: tx.source_account,
  operations: ops._embedded.records.map((o: any) => ({ id: o.id, type: o.type, created_at: o.created_at })),
  trade: attackTrade ?? null,
});

console.log('\nattack tx ' + tx.hash + ' ledger ' + tx.ledger + ' at ' + tx.created_at + ' successful=' + tx.successful);
for (const o of ops._embedded.records) console.log('  operation ' + o.id + ' ' + o.type);
console.log('trades in the window 22 Feb up to 00:30:');
for (const t of window) {
  const price = Number(t.price.n) / Number(t.price.d);
  if (t.ledger_close_time >= '2026-02-22T00:00:00Z') {
    console.log('  ' + t.ledger_close_time + '  ' + t.base_amount.padStart(14) + ' USTRY  ' + t.counter_amount.padStart(14) + ' USDC  price ' + price.toFixed(7) + '  op ' + t.id.split('-')[0]);
  }
}
