// Which pools the watcher watches: WATCH_POOLS (comma separated), else our own test
// market from data/testnet.addresses.json if it exists, plus the public TestnetV2 pool.
import { existsSync, readFileSync } from 'node:fs';

export const PUBLIC_TESTNET_POOL = 'CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF';

export function watchedPools(env: Record<string, string | undefined>, addressesFile = 'data/testnet.addresses.json'): string[] {
  if (env.WATCH_POOLS) return env.WATCH_POOLS.split(',').map((s) => s.trim()).filter(Boolean);
  const pools = new Set<string>();
  if (existsSync(addressesFile)) {
    const ids = JSON.parse(readFileSync(addressesFile, 'utf8')).ids ?? {};
    if (ids.TestnetV2) pools.add(ids.TestnetV2);
  }
  pools.add(PUBLIC_TESTNET_POOL);
  return [...pools];
}
