// The encrypted exit store (node only; exported from node.ts).
// One JSON file. The signed entry text is encrypted with AES-256-GCM (EXIT_STORE_KEY);
// the metadata (owner, pool, status) stays readable for debugging. Writes go to a
// temporary file first and are then renamed, so a crash cannot leave half a file.
//
// Honest framing: an entry can only send money back to its owner, so a leak is low
// impact anyway. Encryption at rest is a good habit, not the main defence.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Rung } from './ladder.js';
import type { PositionKind } from './exit.js';

/**
 * armed: waiting. firing: being sent right now. unconfirmed: sent, but the network had not confirmed it yet (the
 * watcher re-checks its hash every tick). fired / failed: final. expired / removed: no longer watched.
 */
export type ExitStatus = 'armed' | 'firing' | 'unconfirmed' | 'fired' | 'failed' | 'expired' | 'removed';

export interface StoredExit {
  id: string;
  owner: string;
  poolId: string;
  asset: string;
  kind: PositionKind;
  rung: Rung;
  amount: string; // bigint kept as text
  entry: string; // base64 entry. ENCRYPTED when written to disk
  expiresAtLedger: number;
  createdAt: string;
  status: ExitStatus;
  txHash?: string;
  note?: string;
  updatedAt?: string;
}

/** What the API returns: everything except the signed entry itself. */
export type PublicExit = Omit<StoredExit, 'entry'>;
export const toPublic = ({ entry: _entry, ...rest }: StoredExit): PublicExit => rest;

const checkKey = (keyHex: string) => {
  if (!/^[0-9a-fA-F]{64}$/.test(keyHex ?? '')) throw new Error('EXIT_STORE_KEY must be 64 hex characters (run: npm run keys)');
  return Buffer.from(keyHex, 'hex');
};

export function seal(plain: string, keyHex: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', checkKey(keyHex), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString('hex')).join(':');
}

export function unseal(sealed: string, keyHex: string): string {
  const parts = sealed.split(':');
  if (parts.length !== 3) throw new Error('stored entry is not in iv:tag:ciphertext form');
  const [iv, tag, ct] = parts.map((h) => Buffer.from(h, 'hex'));
  const d = createDecipheriv('aes-256-gcm', checkKey(keyHex), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
}

export class ExitStore {
  private rows: StoredExit[] = [];

  constructor(private file: string, private keyHex: string) {
    checkKey(keyHex);
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as StoredExit[];
      try {
        this.rows = raw.map((r) => ({ ...r, entry: unseal(r.entry, keyHex) }));
      } catch {
        throw new Error('cannot decrypt ' + file + ': wrong EXIT_STORE_KEY or a damaged file');
      }
    }
  }

  private save() {
    mkdirSync(dirname(this.file), { recursive: true });
    const out = this.rows.map((r) => ({ ...r, entry: seal(r.entry, this.keyHex) }));
    writeFileSync(this.file + '.tmp', JSON.stringify(out, null, 2));
    renameSync(this.file + '.tmp', this.file);
  }

  add(x: Omit<StoredExit, 'id' | 'createdAt' | 'status'>): StoredExit {
    const row: StoredExit = { ...x, id: randomUUID(), createdAt: new Date().toISOString(), status: 'armed' };
    this.rows.push(row);
    this.save();
    return row;
  }

  all(): StoredExit[] {
    return this.rows;
  }

  get(id: string): StoredExit | undefined {
    return this.rows.find((r) => r.id === id);
  }

  armed(poolId?: string): StoredExit[] {
    return this.rows.filter((r) => r.status === 'armed' && (!poolId || r.poolId === poolId));
  }

  byOwner(owner: string): StoredExit[] {
    return this.rows.filter((r) => r.owner === owner);
  }

  update(id: string, patch: Partial<Omit<StoredExit, 'id'>>): StoredExit | undefined {
    const r = this.rows.find((x) => x.id === id);
    if (!r) return undefined;
    Object.assign(r, patch, { updatedAt: new Date().toISOString() });
    this.save();
    return r;
  }

  /**
   * At watcher start: an exit still "firing" means the watcher stopped while sending it. If that was more than
   * `maxAgeMs` ago, put it back to "armed" so a later trigger can send it. Safe even if the first send did land:
   * the network refuses a second use of the same signed entry (Error(Auth, ExistingValue), see check-c-replay).
   * Returns the exits it put back.
   */
  recoverStuckFiring(maxAgeMs: number, now = Date.now()): StoredExit[] {
    const back: StoredExit[] = [];
    for (const r of this.rows) {
      const since = Date.parse(r.updatedAt ?? r.createdAt);
      if (r.status === 'firing' && now - since > maxAgeMs) {
        r.status = 'armed';
        r.note = 'was left "firing" when the watcher stopped (' + (r.updatedAt ?? r.createdAt) + '); armed again. '
          + 'If that send did land, the network refuses this entry a second time (ExistingValue).';
        r.updatedAt = new Date(now).toISOString();
        back.push(r);
      }
    }
    if (back.length) this.save();
    return back;
  }

  /** Mark every armed exit whose expiry ledger has passed as expired. Returns how many. */
  expire(nowLedger: number): number {
    let n = 0;
    for (const r of this.rows) {
      if (r.status === 'armed' && r.expiresAtLedger <= nowLedger) {
        r.status = 'expired';
        r.updatedAt = new Date().toISOString();
        n++;
      }
    }
    if (n) this.save();
    return n;
  }
}
