import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { request, type Server } from 'node:http';
import { Keypair, Networks, type xdr } from '@stellar/stellar-sdk';
import {
  signExit, entryToB64, rungSpecs, statusName, ALL, UnconfirmedTx, disarmAuth, keypairMessageSigner, type ExitSpec, type TxStatus,
} from '@fire-exit/core';
import { ExitStore } from '@fire-exit/core/node';
import { Engine, UNCONFIRMED_GIVE_UP_MS } from '../src/engine.js';
import { createApi, MAX_EXITS_PER_OWNER } from '../src/api.js';
import type { Chain, PoolState } from '../src/chain.js';

const POOL = 'CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF';
const ASSET = 'CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU';
const NOW_LEDGER = 1_000;

/** A fake chain: records what was fired; ALL can be told to fail (no free cash) or to stay unconfirmed. */
class FakeChain implements Chain {
  fired: string[] = [];
  failAmounts = new Set<bigint>();
  failMessage = 'simulation failed: Error(Contract, #1207)';
  /** sends of these amounts end NOT_FOUND after polling; their hash is 'pending-<amount>' */
  unconfirmedAmounts = new Set<bigint>();
  /** what getTransaction answers per hash (default NOT_FOUND) */
  txStatuses = new Map<string, TxStatus>();
  txStatus = async (hash: string): Promise<TxStatus> => this.txStatuses.get(hash) ?? { status: 'NOT_FOUND' };
  price = 1;
  loan = false;
  dryRunError?: string;
  latestLedger = async () => NOW_LEDGER;
  dryRun = async () => this.dryRunError;
  hasLoan = async () => this.loan;
  fire = async (entry: xdr.SorobanAuthorizationEntry) => {
    const args = (entry.rootInvocation.function as any).contractFn.args;
    const amount = BigInt((args[3] as any).vec[0].map[1].val.i128.lo.toString()) + (BigInt((args[3] as any).vec[0].map[1].val.i128.hi.toString()) << 64n);
    if (this.failAmounts.has(amount)) throw new Error(this.failMessage);
    if (this.unconfirmedAmounts.has(amount)) throw new UnconfirmedTx('pending-' + amount);
    this.fired.push(amount.toString());
    return { hash: 'hash' + this.fired.length, ledger: NOW_LEDGER + 1 };
  };
  status = 0;
  supplied = 10_000;
  borrowed = 0;
  poolState = async (): Promise<PoolState> => ({
    snapshot: {
      name: 'Fake', status: this.status, statusName: statusName(this.status), oracle: 'O', admin: 'A', latestLedger: NOW_LEDGER,
      reserves: [{
        asset: ASSET, supplied: this.supplied, borrowed: this.borrowed, free: this.supplied - this.borrowed,
        utilisation: this.borrowed / this.supplied, maxUtilisation: 0.95,
      }],
    },
    prices: { [ASSET]: this.price },
  });
}

const alice = Keypair.random();
const spec = (amount: bigint): ExitSpec => ({ poolId: POOL, user: alice.publicKey(), asset: ASSET, kind: 'supply', amount });
const signed = async (amount: bigint, validUntilLedger = NOW_LEDGER + 7 * 15_700, who = alice) =>
  entryToB64(await signExit({ ...spec(amount), user: who.publicKey() }, who, { passphrase: Networks.TESTNET, validUntilLedger }));

let chain: FakeChain;
let store: ExitStore;
let engine: Engine;
let server: Server;
let base: string;
let storeFile: string;
let storeKey: string;
const quiet = async () => undefined;

beforeEach(async () => {
  chain = new FakeChain();
  storeFile = join(mkdtempSync(join(tmpdir(), 'fe-watch-')), 'exits.json');
  storeKey = randomBytes(32).toString('hex');
  store = new ExitStore(storeFile, storeKey);
  engine = new Engine({ chain, store, notify: quiet, pools: [POOL], demoMode: true, feePayer: 'GFEE' });
  server = createApi(engine).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});
afterEach(() => new Promise<void>((r) => server.close(() => r())));

const post = (path: string, body: unknown) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const del = (id: string, body?: unknown) =>
  fetch(base + '/exits/' + id, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const arm = async (rung: string, amount: bigint) =>
  post('/exits', { owner: alice.publicKey(), poolId: POOL, asset: ASSET, rung, entry: await signed(amount) });

describe('POST /exits', () => {
  it('stores a valid exit and never returns the entry', async () => {
    const r = await arm('ALL', ALL);
    expect(r.status).toBe(201);
    const j = await r.json() as any;
    expect(j).toMatchObject({ owner: alice.publicKey(), poolId: POOL, asset: ASSET, rung: 'ALL', status: 'armed', amount: ALL.toString() });
    expect(j.entry).toBeUndefined();
    const list = await (await fetch(base + '/exits?owner=' + alice.publicKey())).json() as any;
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain('"entry"');
  });

  it('rejects an entry signed for someone else', async () => {
    const bob = Keypair.random();
    const r = await post('/exits', { owner: alice.publicKey(), rung: 'ALL', entry: await signed(ALL, undefined, bob) });
    expect(r.status).toBe(400);
    expect((await r.json() as any).error).toMatch(/someone else/);
  });

  it('rejects an entry that expires too soon', async () => {
    const r = await post('/exits', { owner: alice.publicKey(), rung: 'ALL', entry: await signed(ALL, NOW_LEDGER + 10) });
    expect(r.status).toBe(400);
    expect((await r.json() as any).error).toMatch(/expires too soon/);
  });

  it('rejects junk, a bad rung and a bad owner', async () => {
    expect((await post('/exits', { owner: alice.publicKey(), rung: 'ALL', entry: 'not-xdr' })).status).toBe(400);
    expect((await post('/exits', { owner: alice.publicKey(), rung: 'MOST', entry: await signed(ALL) })).status).toBe(400);
    expect((await post('/exits', { owner: 'nobody', rung: 'ALL', entry: await signed(ALL) })).status).toBe(400);
  });

  it('rejects a borrower, a duplicate, and an auth failure in the dry run', async () => {
    chain.loan = true;
    expect((await arm('ALL', ALL)).status).toBe(400);
    chain.loan = false;
    const e = await signed(ALL);
    expect((await post('/exits', { owner: alice.publicKey(), rung: 'ALL', entry: e })).status).toBe(201);
    expect((await post('/exits', { owner: alice.publicKey(), rung: 'ALL', entry: e })).status).toBe(409);
    chain.dryRunError = 'simulation failed: HostError: Error(Auth, InvalidAction)';
    expect((await arm('HALF', 500n)).status).toBe(400);
  });

  it('caps the number of armed exits per owner', async () => {
    for (let i = 0; i < MAX_EXITS_PER_OWNER; i++) expect((await arm('QUARTER', BigInt(100 + i))).status).toBe(201);
    expect((await arm('QUARTER', 999n)).status).toBe(429);
  });

  it('refuses a body over 20 kB without a stack trace', async () => {
    const r = await post('/exits', { owner: alice.publicKey(), rung: 'ALL', entry: 'A'.repeat(30_000) });
    expect(r.status).toBe(413);
    expect(await r.text()).not.toMatch(/at .*\.ts/);
  });
});

describe('disarm and status', () => {
  it('DELETE with the lender\'s signature marks the exit removed', async () => {
    const { id } = await (await arm('ALL', ALL)).json() as any;
    const r = await del(id, await disarmAuth(id, keypairMessageSigner(alice)));
    expect(r.status).toBe(200);
    expect((await r.json() as any).status).toBe('removed');
    expect(store.armed()).toHaveLength(0);
  });

  it('refuses a disarm with no signature, another key, an expired or too-long signature, or one for another exit', async () => {
    const { id } = await (await arm('ALL', ALL)).json() as any;
    const { id: id2 } = await (await arm('ALL', ALL - 1n)).json() as any;
    const bob = Keypair.random();
    const cases: [string, unknown, string][] = [
      ['no signature', undefined, 'disarm needs the lender'],
      ['wrong key', await disarmAuth(id, keypairMessageSigner(bob)), 'not by the lender'],
      ['expired', await disarmAuth(id, keypairMessageSigner(alice), Date.now() - 10 * 60_000), 'has expired'],
      ['too far ahead', await disarmAuth(id, keypairMessageSigner(alice), Date.now(), 3600), 'too far ahead'],
      ['signed for another exit', await disarmAuth(id2, keypairMessageSigner(alice)), 'not by the lender'],
    ];
    for (const [what, body, error] of cases) {
      const r = await del(id, body);
      expect(r.status, what).toBe(401);
      expect((await r.json() as any).error, what).toContain(error);
    }
    expect(store.get(id)!.status).toBe('armed');
  });

  it('a disarm signature works once: sent again it is refused', async () => {
    const { id } = await (await arm('ALL', ALL)).json() as any;
    const auth = await disarmAuth(id, keypairMessageSigner(alice));
    expect((await del(id, auth)).status).toBe(200);
    const again = await del(id, auth);
    expect(again.status).toBe(409);
    expect((await again.json() as any).error).toBe('this disarm signature was already used');
  });

  it('GET /status reports warm only after enough ticks (5 in demo mode)', async () => {
    for (let i = 0; i < 4; i++) await engine.tick(new Date(1_000_000 + i * 5000));
    expect((await (await fetch(base + '/status')).json() as any).warm).toBe(false);
    await engine.tick(new Date(1_000_000 + 5 * 5000));
    const s = await (await fetch(base + '/status')).json() as any;
    expect(s.warm).toBe(true);
    expect(s.pools[0].triggers[0]).toEqual({ name: 'oracle-jump', warm: true });
  });
});

describe('firing the ladder', () => {
  const armLadder = async () => {
    for (const { rung, spec: s } of rungSpecs({ poolId: POOL, user: alice.publicKey(), asset: ASSET, kind: 'supply' }, 1000n)) {
      expect((await arm(rung, s.amount)).status).toBe(201);
    }
  };

  it('fires ALL first and removes the other rungs', async () => {
    await armLadder();
    const r = await (await post('/demo/fire', { poolId: POOL })).json() as any;
    expect(r.groups[0]).toMatchObject({ ok: true, firedRung: 'ALL', txHash: 'hash1' });
    expect(chain.fired).toEqual([ALL.toString()]);
    expect(store.all().map((x) => x.status).sort()).toEqual(['fired', 'removed', 'removed']);
  });

  it('falls back to HALF when ALL fails (no free cash)', async () => {
    await armLadder();
    chain.failAmounts.add(ALL);
    const r = await (await post('/demo/fire', { poolId: POOL })).json() as any;
    expect(r.groups[0]).toMatchObject({ ok: true, firedRung: 'HALF' });
    expect(r.groups[0].attempts.map((a: any) => a.ok)).toEqual([false, true]);
    expect(store.all().map((x) => x.status).sort()).toEqual(['failed', 'fired', 'removed']);
  });

  it('the oracle-jump trigger fires the exits on the next tick after a 100x jump', async () => {
    await armLadder();
    for (let i = 0; i < 6; i++) await engine.tick(new Date(2_000_000 + i * 5000));
    expect(chain.fired).toEqual([]);
    chain.price = 100;
    await engine.tick(new Date(2_000_000 + 7 * 5000));
    expect(chain.fired).toEqual([ALL.toString()]);
    expect(engine.fires[0].trigger).toBe('oracle-jump');
  });

  it('does not fire on normal prices', async () => {
    await armLadder();
    for (let i = 0; i < 30; i++) {
      chain.price = 1 + (i % 3) * 0.01;
      await engine.tick(new Date(3_000_000 + i * 5000));
    }
    expect(chain.fired).toEqual([]);
  });

  it('the liquidity-drain trigger fires when borrowers take the free cash', async () => {
    await armLadder();
    for (let i = 0; i < 2; i++) await engine.tick(new Date(4_000_000 + i * 5000));
    chain.borrowed = 9_200; // free cash 10,000 -> 800
    await engine.tick(new Date(4_000_000 + 2 * 5000));
    expect(chain.fired).toEqual([ALL.toString()]);
    expect(engine.fires[0].trigger).toBe('liquidity-drain');
    expect(engine.fires[0].reason).toContain('92%');
  });

  it('a big honest withdrawal does not fire (no cascade of exits)', async () => {
    await armLadder();
    for (let i = 0; i < 2; i++) await engine.tick(new Date(5_000_000 + i * 5000));
    chain.supplied = 4_000; // free cash 10,000 -> 4,000, but nobody borrowed
    for (let i = 2; i < 6; i++) await engine.tick(new Date(5_000_000 + i * 5000));
    expect(chain.fired).toEqual([]);
  });

  it('the pool-status trigger fires when the pool goes on ice', async () => {
    await armLadder();
    for (let i = 0; i < 2; i++) await engine.tick(new Date(6_000_000 + i * 5000));
    chain.status = 2;
    await engine.tick(new Date(6_000_000 + 2 * 5000));
    expect(chain.fired).toEqual([ALL.toString()]);
    expect(engine.fires[0]).toMatchObject({ trigger: 'pool-status', reason: 'pool status changed from Active (0) to On ice (2)' });
  });

  it('with no armed exits, a trigger is logged once, not on every tick', async () => {
    const lines: string[] = [];
    const e2 = new Engine({ chain, store, notify: async (m) => { lines.push(m); }, pools: [POOL], demoMode: true, feePayer: 'GFEE' });
    await e2.tick(new Date(7_000_000));
    chain.borrowed = 9_000;
    for (let i = 1; i < 5; i++) await e2.tick(new Date(7_000_000 + i * 5000));
    expect(lines.filter((l) => l.includes('liquidity-drain'))).toHaveLength(1);
    expect(lines[0]).toContain('(no armed exits on this pool)');
    expect(chain.fired).toEqual([]);
  });
});

// ------------------------------------------------------------------ review item 7: hardening

/** A raw request with any Host header (fetch does not let a page choose it; an attacker's browser sends its own). */
const raw = (method: string, path: string, headers: Record<string, string>) =>
  new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: new URL(base).port, path, method, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
const ladder = async () => {
  const specs = rungSpecs({ poolId: POOL, user: alice.publicKey(), asset: ASSET, kind: 'supply' }, 1000n);
  for (const { rung, spec: s } of specs) expect((await arm(rung, s.amount)).status).toBe(201);
  return Object.fromEntries(specs.map((x) => [x.rung, x.spec.amount])) as Record<string, bigint>;
};
const byRungStatus = () => Object.fromEntries(store.all().map((x) => [x.rung, x.status]));

describe('DNS-rebinding guard (Host header)', () => {
  it('refuses any other host name or port with 403 and a plain message, and changes nothing', async () => {
    const port = new URL(base).port;
    const { id } = await (await arm('ALL', ALL)).json() as any;
    for (const host of ['evil.example:' + port, 'evil.example', '127.0.0.1:1', 'localhost', '127.0.0.1.evil.example:' + port]) {
      const r = await raw('GET', '/status', { host });
      expect(r.status, host).toBe(403);
      expect(JSON.parse(r.body).error).toBe('forbidden: this watcher only answers requests addressed to 127.0.0.1:' + port + ' or localhost:' + port);
    }
    expect((await raw('DELETE', '/exits/' + id, { host: 'evil.example:' + port })).status).toBe(403);
    expect(store.get(id)!.status).toBe('armed');
  });

  it('answers 127.0.0.1:<port> and localhost:<port>, and CORS is unchanged', async () => {
    const port = new URL(base).port;
    expect((await raw('GET', '/status', { host: 'localhost:' + port })).status).toBe(200);
    const ok = await raw('GET', '/status', { host: '127.0.0.1:' + port, origin: 'http://localhost:5173' });
    expect(ok.status).toBe(200);
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const other = await raw('GET', '/status', { host: '127.0.0.1:' + port, origin: 'https://evil.example' });
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('restart: exits left "firing"', () => {
  it('at start, one "firing" for over 2 minutes is armed again (also in the file); a recent one is left alone', async () => {
    const a = await (await arm('ALL', ALL)).json() as any;
    const b = await (await arm('ALL', ALL - 1n)).json() as any;
    const now = Date.now();
    store.update(a.id, { status: 'firing' });
    store.update(b.id, { status: 'firing' });
    store.get(a.id)!.updatedAt = new Date(now - 3 * 60_000).toISOString();
    store.get(b.id)!.updatedAt = new Date(now - 30_000).toISOString();
    expect(await engine.recoverAtStart(now)).toBe(1);
    expect(store.get(a.id)).toMatchObject({ status: 'armed' });
    expect(store.get(a.id)!.note).toContain('ExistingValue');
    expect(store.get(b.id)!.status).toBe('firing');
    expect(new ExitStore(storeFile, storeKey).get(a.id)!.status).toBe('armed');
  });

  it('if that first send did land, the chain refuses the entry again and the note says why', async () => {
    await arm('ALL', ALL);
    chain.failAmounts.add(ALL);
    chain.failMessage = 'simulation failed: HostError: Error(Auth, ExistingValue)';
    await post('/demo/fire', { poolId: POOL });
    expect(store.all()[0].status).toBe('failed');
    expect(store.all()[0].note).toMatch(/^this signed exit was already used on chain/);
  });
});

describe('sends that are not confirmed in time', () => {
  it('are "unconfirmed" with the hash (not failed); the other rungs wait; SUCCESS later makes it "fired"', async () => {
    await ladder();
    chain.unconfirmedAmounts.add(ALL);
    const r = await (await post('/demo/fire', { poolId: POOL })).json() as any;
    expect(r.groups[0]).toMatchObject({ ok: false, unconfirmed: true, txHash: 'pending-' + ALL });
    expect(byRungStatus()).toEqual({ ALL: 'unconfirmed', HALF: 'armed', QUARTER: 'armed' });
    const list = await (await fetch(base + '/exits?owner=' + alice.publicKey())).json() as any[];
    expect(list.find((x) => x.rung === 'ALL')).toMatchObject({ status: 'unconfirmed', txHash: 'pending-' + ALL });

    // a trigger firing again meanwhile does not send another rung of this ladder
    expect((await (await post('/demo/fire', { poolId: POOL })).json() as any).groups).toEqual([]);
    await engine.tick(); // still NOT_FOUND: nothing changes
    expect(byRungStatus()).toEqual({ ALL: 'unconfirmed', HALF: 'armed', QUARTER: 'armed' });
    expect(chain.fired).toEqual([]);

    chain.txStatuses.set('pending-' + ALL, { status: 'SUCCESS', ledger: NOW_LEDGER + 3 });
    await engine.tick();
    expect(store.all().find((x) => x.rung === 'ALL')).toMatchObject({ status: 'fired', txHash: 'pending-' + ALL, note: 'confirmed in ledger 1003' });
    expect(byRungStatus()).toEqual({ ALL: 'fired', HALF: 'removed', QUARTER: 'removed' });
  });

  it('FAILED later makes it "failed", and the ladder goes on with HALF', async () => {
    const amounts = await ladder();
    chain.unconfirmedAmounts.add(ALL);
    await post('/demo/fire', { poolId: POOL });
    chain.txStatuses.set('pending-' + ALL, { status: 'FAILED', ledger: NOW_LEDGER + 2 });
    await engine.tick();
    expect(store.all().find((x) => x.rung === 'ALL')!.note).toBe('the network says this transaction FAILED (ledger 1002)');
    expect(byRungStatus()).toEqual({ ALL: 'failed', HALF: 'fired', QUARTER: 'removed' });
    expect(chain.fired).toEqual([amounts.HALF.toString()]);
    expect(engine.fires.at(-1)).toMatchObject({ trigger: 'ladder-continued', groups: [{ ok: true, firedRung: 'HALF' }] });
  });

  it('still not found after its time limit: "failed" (it can no longer land), and the ladder goes on', async () => {
    await ladder();
    chain.unconfirmedAmounts.add(ALL);
    await post('/demo/fire', { poolId: POOL });
    await engine.tick(new Date(Date.now() + UNCONFIRMED_GIVE_UP_MS - 5_000));
    expect(byRungStatus().ALL).toBe('unconfirmed');
    await engine.tick(new Date(Date.now() + UNCONFIRMED_GIVE_UP_MS + 5_000));
    expect(store.all().find((x) => x.rung === 'ALL')!.note).toMatch(/^never confirmed: its 120 s time limit has passed/);
    expect(byRungStatus()).toEqual({ ALL: 'failed', HALF: 'fired', QUARTER: 'removed' });
  });
});
