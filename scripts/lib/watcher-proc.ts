// Start a demo-mode watcher as a child process (or reuse one already running), for the live scripts.
// Its output is relayed line by line with a "[watcher]" prefix.
import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { watcherClient } from '@fire-exit/core';
import { sleep } from './env.js';

export interface DemoWatcher {
  url: string;
  client: ReturnType<typeof watcherClient>;
  stop: () => void;
}

export async function startDemoWatcher(opts: {
  poolId: string;
  /** file for the encrypted exit store; deleted first so every run starts clean */
  storeFile: string;
  port?: number;
  log: (line: string) => void;
}): Promise<DemoWatcher> {
  const port = opts.port ?? Number(process.env.WATCHER_PORT ?? 8787);
  const url = 'http://127.0.0.1:' + port;
  const client = watcherClient(url);
  const running = await client.status().catch(() => undefined);
  if (running) {
    if (!running.demoMode || !running.pools.some((p: any) => p.poolId === opts.poolId)) {
      throw new Error('A watcher is already running on port ' + port + ' but not in demo mode for pool ' + opts.poolId + '. Stop it first.');
    }
    opts.log('Using the watcher already running at ' + url);
    return { url, client, stop: () => undefined };
  }
  rmSync(opts.storeFile, { force: true });
  const child: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'apps/watcher/src/index.ts'], {
    env: { ...process.env, DEMO_MODE: '1', WATCH_POOLS: opts.poolId, EXIT_STORE_FILE: opts.storeFile, WATCHER_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const relay = (b: Buffer) => b.toString().split(/\r?\n/).filter(Boolean).forEach((l) => opts.log('    [watcher] ' + l));
  child.stdout?.on('data', relay);
  child.stderr?.on('data', relay);
  const stop = () => {
    child.kill();
  };
  process.on('exit', stop);
  for (let i = 0; i < 60; i++) {
    if (await client.status().catch(() => undefined)) return { url, client, stop };
    await sleep(1);
  }
  stop();
  throw new Error('the watcher did not start');
}
