// scripts/setup-testnet.ts     run: npm run setup:testnet
// Puts our own Blend test market (data/testnet.addresses.json) in the demo's starting state.
// Safe to run again: it only tops up what is missing.
import { net, key } from './lib/env.js';
import { loadMarket, resetMarket, marketSummary } from './lib/market.js';
import { oraclePrices } from '@fire-exit/core';

const [admin, alice, bob, attacker] = ['ADMIN', 'ALICE', 'BOB', 'ATTACKER'].map(key);
const m = loadMarket(net, admin);
console.log('Preparing the test market on Stellar testnet...\n');
await resetMarket(net, m, { admin, alice, bob, attacker });
console.log('');
for (const l of await marketSummary(net, m, { Alice: alice.publicKey(), Bob: bob.publicKey(), Attacker: attacker.publicKey() })) console.log(l);
const prices = await oraclePrices(net, m.pool);
console.log('oracle prices: USDC ' + prices[m.usdc] + ', wETH ' + prices[m.weth] + ', XLM ' + prices[m.xlm]);
console.log('\nReady. Next: npm run demo');
