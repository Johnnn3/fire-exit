// scripts/make-keys.ts      run: npm run keys
//
// Creates throwaway TESTNET keys, asks Friendbot (the free testnet faucet) to fund
// each one with test XLM, and saves them in .env (which is git-ignored).
// Safe to run again: keys that already exist in .env are reused, never replaced.
// This script prints PUBLIC keys only. It never prints a secret.
import { Keypair } from '@stellar/stellar-sdk';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const NAMES = ['WATCHER', 'ADMIN', 'WHALE', 'ALICE', 'BOB', 'ATTACKER'];

if (!existsSync('.env.example')) {
  console.error('Run this from the project root folder (where .env.example is).');
  process.exit(1);
}
let env = readFileSync(existsSync('.env') ? '.env' : '.env.example', 'utf8');

const get = (k: string) => env.match(new RegExp('^' + k + '=(.*)$', 'm'))?.[1]?.trim() ?? '';
const set = (k: string, v: string) => {
  const re = new RegExp('^' + k + '=.*$', 'm');
  env = re.test(env) ? env.replace(re, k + '=' + v) : env.trimEnd() + '\n' + k + '=' + v + '\n';
};

const passphrase = get('NETWORK_PASSPHRASE') || 'Test SDF Network ; September 2015';
if (passphrase !== 'Test SDF Network ; September 2015') {
  console.error('NETWORK_PASSPHRASE is not Stellar testnet. This project is testnet only. Stopping.');
  process.exit(1);
}
const FRIENDBOT = get('FRIENDBOT_URL') || 'https://friendbot.stellar.org';
const HORIZON = get('HORIZON_URL') || 'https://horizon-testnet.stellar.org';

async function xlmBalance(pub: string): Promise<string | undefined> {
  const r = await fetch(HORIZON + '/accounts/' + pub);
  if (!r.ok) return undefined;
  const j = (await r.json()) as { balances: { asset_type: string; balance: string }[] };
  return j.balances.find((b) => b.asset_type === 'native')?.balance;
}

// Save new keys BEFORE calling Friendbot, so a network failure never loses a key.
let created = 0;
for (const n of NAMES) {
  if (!get(n + '_SECRET')) {
    set(n + '_SECRET', Keypair.random().secret());
    created++;
  }
}
if (!get('EXIT_STORE_KEY')) set('EXIT_STORE_KEY', randomBytes(32).toString('hex'));
writeFileSync('.env', env);
console.log(created + ' new key(s) created, ' + (NAMES.length - created) + ' reused. Saved to .env (git-ignored).\n');

let failures = 0;
for (const n of NAMES) {
  const pub = Keypair.fromSecret(get(n + '_SECRET')).publicKey();
  let balance = await xlmBalance(pub);
  let note = 'already funded';
  if (balance === undefined) {
    const r = await fetch(FRIENDBOT + '?addr=' + pub);
    note = r.ok ? 'funded by Friendbot' : 'Friendbot said ' + r.status;
    balance = await xlmBalance(pub);
  }
  if (balance === undefined) failures++;
  console.log(n.padEnd(9), pub, (balance ?? 'NOT FUNDED').padStart(16), 'XLM ', note);
}

if (failures) {
  console.log('\n' + failures + ' account(s) are not funded. Friendbot is rate limited: wait a few minutes and run "npm run keys" again.');
  process.exit(1);
}
console.log('\nAll accounts are funded on Stellar testnet. Never commit .env.');
