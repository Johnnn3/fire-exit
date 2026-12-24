import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { ExitStore, seal, unseal, toPublic } from '../src/node.js';

const KEY = randomBytes(32).toString('hex');
const ENTRY = 'AAAAAQAAAAAAAAAA-this-stands-in-for-a-base64-entry';
const row = (owner = 'GOWNER') => ({
  owner, poolId: 'CPOOL', asset: 'CASSET', kind: 'supply' as const, rung: 'ALL' as const,
  amount: '1000', entry: ENTRY, expiresAtLedger: 500,
});

let file: string;
beforeEach(() => {
  file = join(mkdtempSync(join(tmpdir(), 'fire-exit-')), 'exits.json');
});

describe('seal / unseal (AES-256-GCM)', () => {
  it('round trips', () => {
    expect(unseal(seal('hello', KEY), KEY)).toBe('hello');
  });
  it('gives a different ciphertext each time (random IV)', () => {
    expect(seal('hello', KEY)).not.toBe(seal('hello', KEY));
  });
  it('refuses the wrong key', () => {
    expect(() => unseal(seal('hello', KEY), randomBytes(32).toString('hex'))).toThrow();
  });
  it('refuses a modified ciphertext', () => {
    const [iv, tag, ct] = seal('hello', KEY).split(':');
    const flipped = (parseInt(ct.slice(0, 2), 16) ^ 1).toString(16).padStart(2, '0') + ct.slice(2);
    expect(() => unseal([iv, tag, flipped].join(':'), KEY)).toThrow();
  });
  it('refuses a key that is not 64 hex characters', () => {
    expect(() => seal('x', 'abc')).toThrow(/64 hex/);
  });
});

describe('ExitStore', () => {
  it('adds, reloads from disk, and keeps the entry encrypted on disk', () => {
    const s = new ExitStore(file, KEY);
    const a = s.add(row());
    expect(a.status).toBe('armed');
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).not.toContain(ENTRY);
    const again = new ExitStore(file, KEY);
    expect(again.all()).toHaveLength(1);
    expect(again.get(a.id)?.entry).toBe(ENTRY);
  });

  it('throws a clear error with the wrong key', () => {
    new ExitStore(file, KEY).add(row());
    expect(() => new ExitStore(file, randomBytes(32).toString('hex'))).toThrow(/wrong EXIT_STORE_KEY/);
  });

  it('filters armed exits by pool and owner, and updates status', () => {
    const s = new ExitStore(file, KEY);
    const a = s.add(row('GA'));
    s.add({ ...row('GB'), poolId: 'COTHER' });
    expect(s.armed('CPOOL').map((x) => x.owner)).toEqual(['GA']);
    expect(s.byOwner('GB')).toHaveLength(1);
    s.update(a.id, { status: 'fired', txHash: 'abc' });
    expect(new ExitStore(file, KEY).get(a.id)?.status).toBe('fired');
    expect(s.armed('CPOOL')).toHaveLength(0);
  });

  it('marks exits past their expiry ledger as expired', () => {
    const s = new ExitStore(file, KEY);
    s.add(row());
    expect(s.expire(499)).toBe(0);
    expect(s.expire(500)).toBe(1);
    expect(s.all()[0].status).toBe('expired');
  });

  it('never exposes the entry in the public view', () => {
    const s = new ExitStore(file, KEY);
    const pub = toPublic(s.add(row()));
    expect(JSON.stringify(pub)).not.toContain(ENTRY);
  });

  it('does not leave a temporary file behind', () => {
    new ExitStore(file, KEY).add(row());
    expect(existsSync(file + '.tmp')).toBe(false);
  });
});
