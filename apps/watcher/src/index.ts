// apps/watcher/src/index.ts     run: npm run watcher   (demo: $env:DEMO_MODE=1; npm run watcher)
// Starts the watcher: opens the encrypted store, watches the pools, serves the API.
// Run exactly ONE watcher process: two would both try to fire the same exits.
import 'dotenv/config';
import { Keypair } from '@stellar/stellar-sdk';
import { netFromEnv } from '@fire-exit/core';
import { ExitStore } from '@fire-exit/core/node';
import { liveChain } from './chain.js';
import { Engine } from './engine.js';
import { createApi } from './api.js';
import { makeNotify } from './notify.js';
import { watchedPools } from './config.js';

const env = process.env;
if (!env.WATCHER_SECRET || !env.EXIT_STORE_KEY) {
  console.error('WATCHER_SECRET and EXIT_STORE_KEY must be set in .env. Run: npm run keys');
  process.exit(1);
}
const net = netFromEnv(env);
const feePayer = Keypair.fromSecret(env.WATCHER_SECRET);
const demoMode = env.DEMO_MODE === '1' || env.DEMO_MODE === 'true';
const store = new ExitStore(env.EXIT_STORE_FILE || 'data/exits.json', env.EXIT_STORE_KEY);
const notify = makeNotify({ logFile: 'data/watcher.log', telegramToken: env.TELEGRAM_BOT_TOKEN, telegramChat: env.TELEGRAM_CHAT_ID });
const pools = watchedPools(env);

const engine = new Engine({ chain: liveChain(net, feePayer), store, notify, pools, demoMode, feePayer: feePayer.publicKey() });
const port = Number(env.WATCHER_PORT ?? 8787);
const tickMs = Number(env.TICK_MS ?? 5000);

createApi(engine).listen(port, '127.0.0.1', () => {
  console.log('Fire Exit watcher on http://127.0.0.1:' + port + '  (testnet, ' + (demoMode ? 'DEMO_MODE on' : 'demo endpoints off') + ')');
  console.log('fee payer ' + feePayer.publicKey() + '   tick every ' + tickMs + ' ms');
  console.log('watching  ' + pools.join(', '));
  console.log(store.armed().length + ' armed exit(s) in the store');
});

await engine.recoverAtStart();
await engine.tick();
setInterval(() => void engine.tick(), tickMs);
