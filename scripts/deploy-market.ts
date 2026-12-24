// scripts/deploy-market.ts     run: npm run market:deploy      (Stellar TESTNET, one time, several minutes)
//
// Deploys YOUR OWN Blend test market (test tokens, mock oracle, backstop, pool "TestnetV2") with the Blend
// team's blend-utils toolkit (MIT licence), exactly as this project's market was made (docs/DEVLOG.md, Step 7).
// You need it only for the live attack demo (npm run demo): a market's test tokens and mock oracle are
// controlled by the ADMIN key that deployed it, so you cannot drive the project's own market with your keys.
//
// What it does:
//   1. clones blend-utils at a pinned commit NEXT TO this project (../blend-utils; BLEND_UTILS_DIR to change)
//   2. installs and compiles it
//   3. writes ../blend-utils/.env from your ADMIN and WHALE throwaway testnet keys (never printed;
//      blend-utils ignores its .env in git)
//   4. runs its mock-example script on testnet (it funds, deploys and seeds the market)
//   5. copies the new contract IDs into data/testnet.addresses.json and checks the pool is Active
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { assertTestnet, poolSnapshot } from '@fire-exit/core';
import { net, key } from './lib/env.js';
import { ADDRESSES_FILE, loadMarket } from './lib/market.js';

const REPO = 'https://github.com/blend-capital/blend-utils.git';
const COMMIT = 'b05242df'; // the commit this project was built and tested with
const DIR = resolve(process.env.BLEND_UTILS_DIR ?? '../blend-utils');

assertTestnet(net);
const admin = key('ADMIN');
const whale = key('WHALE');

// Re-running mock-example with the same admin tries to deploy everything twice. Refuse unless asked.
let alreadyOurs = false;
try {
  loadMarket(net, admin);
  alreadyOurs = true;
} catch {
  /* not a market of this admin key: deploy */
}
if (alreadyOurs && !process.argv.includes('--force')) {
  console.log(ADDRESSES_FILE + ' already holds a market deployed by your ADMIN key. Nothing to do.');
  console.log('Next: npm run demo. (To deploy another one anyway: npm run market:deploy -- --force)');
  process.exit(0);
}

/**
 * Run a program and stop on failure. npm/npx are .cmd files on Windows and need a shell; for those the whole
 * command is one fixed string with no path in it (paths go in `cwd`), so nothing needs quoting.
 */
function run(cmd: string, args: string[], cwd: string, shell = false) {
  const line = [cmd, ...args].join(' ');
  console.log('\n> ' + line + '      (in ' + cwd + ')');
  const r = shell ? spawnSync(line, { cwd, stdio: 'inherit', shell: true }) : spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(line + ' failed (exit code ' + r.status + ')');
}

try {
  console.log('Deploying your own Blend test market on Stellar TESTNET with blend-utils (' + COMMIT + ') in ' + DIR);

  if (!existsSync(DIR)) {
    run('git', ['clone', REPO, DIR], dirname(DIR));
    run('git', ['-c', 'advice.detachedHead=false', 'checkout', COMMIT], DIR);
  } else if (!existsSync(join(DIR, 'lib', 'v2')) && !existsSync(join(DIR, 'src', 'v2'))) {
    throw new Error(DIR + ' exists but does not look like blend-utils. Move it away or set BLEND_UTILS_DIR.');
  } else {
    console.log('Using the blend-utils already at ' + DIR);
  }
  if (!existsSync(join(DIR, 'node_modules'))) run('npm', ['ci'], DIR, true);
  // its own "npm run build" uses rm -rf, which Windows cmd does not have; plain tsc does the same job
  run('npx', ['tsc'], DIR, true);

  // blend-utils reads these names from its .env
  writeFileSync(
    join(DIR, '.env'),
    [
      'RPC_URL=' + net.rpcUrl,
      'FRIENDBOT_URL=' + (process.env.FRIENDBOT_URL || 'https://friendbot.stellar.org'),
      'NETWORK_PASSPHRASE=' + net.passphrase,
      'ADMIN=' + admin.secret(),
      'WHALE=' + whale.secret(),
      '',
    ].join('\n'),
  );
  console.log('\nwrote ' + join(DIR, '.env') + ' (your ADMIN and WHALE throwaway testnet keys; not printed)');

  const contracts = join(DIR, 'testnet.contracts.json');
  const backup = join(DIR, 'testnet.contracts.backup.json');
  if (existsSync(contracts) && !existsSync(backup)) copyFileSync(contracts, backup);

  run(process.execPath, [join('lib', 'v2', 'testing-scripts', 'mock-example.js'), 'testnet'], DIR);
  console.log('\n(An "already deployed" or "ExistingValue" error for native XLM above is expected: the XLM wrapper already exists on testnet.)');

  writeFileSync(ADDRESSES_FILE, readFileSync(contracts, 'utf8'));
  const m = loadMarket(net, admin); // checks the new tokens were issued by your ADMIN key
  const s = await poolSnapshot(net, m.pool);
  console.log('\nMarket deployed and copied to ' + ADDRESSES_FILE + ':');
  console.log('  pool    ' + m.pool + '  "' + s.name + '"  status ' + s.status + ' (' + s.statusName + ')');
  console.log('  oracle  ' + m.oracle);
  console.log('  USDC    ' + m.usdc);
  console.log('  wETH    ' + m.weth);
  if (s.status > 1) {
    console.log('\nThe pool is not Active yet. Its backstop may need funding: see the README troubleshooting table.');
    process.exitCode = 1;
  } else {
    console.log('\nNext: npm run demo   (it resets the market itself; npm run setup:testnet does only that reset)');
  }
} catch (e) {
  console.error('\nMARKET DEPLOY FAILED: ' + String((e as Error).message ?? e));
  console.error('If it stopped halfway: wait a few minutes (Friendbot or RPC limits), make fresh keys with npm run keys, and run it again.');
  process.exitCode = 1;
}
