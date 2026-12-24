// scripts/check-c-replay.ts    run: npm run check:c-replay   (after npm run check:c)
// After Check C: try to use the SAME signed entry again (dry run only, nothing is sent).
// Soroban records the used nonce, so a copy of a fired exit must be refused.
import { existsSync, readFileSync } from 'node:fs';
import { net, key } from './lib/env.js';
import { simulateOperation, fireOperation, entryFromB64, describeEntry, latestLedger, json } from './lib/reexport.js';

const file = 'data/check-c.entry.json';
if (!existsSync(file)) {
  console.error('No ' + file + ' yet. Run npm run check:c first: it fires an exit and keeps its signed entry.');
  process.exit(1);
}
const stored = JSON.parse(readFileSync(file, 'utf8'));
const entry = entryFromB64(stored.entry);
console.log('stored entry:', json(describeEntry(entry, await latestLedger(net))));
const result = await simulateOperation(net, fireOperation(entry), key('WATCHER').publicKey()).then(
  () => 'ACCEPTED (unexpected)',
  (e) => 'REJECTED: ' + String(e.message ?? e).replace(/\s+/g, ' ').slice(0, 220),
);
console.log('replay of the already-fired entry (dry run):', result);
process.exit(result.startsWith('REJECTED') ? 0 : 1);
