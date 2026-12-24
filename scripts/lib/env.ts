// Shared helpers for the scripts: load .env, read a named key, print safely.
import 'dotenv/config';
import { Keypair } from '@stellar/stellar-sdk';
import { netFromEnv } from '@fire-exit/core';

export const net = netFromEnv(process.env);

/** Load a throwaway testnet key from .env by name (ALICE, BOB, WATCHER...). Never prints it. */
export function key(name: string): Keypair {
  const secret = process.env[name + '_SECRET'];
  if (!secret) {
    console.error('Missing ' + name + '_SECRET in .env. Run: npm run keys');
    process.exit(1);
  }
  return Keypair.fromSecret(secret);
}

export const short = (s: string) => s.slice(0, 6) + '...' + s.slice(-4);
export const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
/** JSON.stringify that turns bigint into text. */
export const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x));
