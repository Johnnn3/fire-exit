import { describe, it, expect } from 'vitest';
import { Keypair, Networks } from '@stellar/stellar-sdk';
import {
  signExit, describeEntry, entryToB64, entryFromB64, fireHostFunction, fireOperation,
  exitHostFunction, exitInvocation, ledgerToDate, ALL, LEDGERS_PER_DAY,
} from '../src/index.js';
import { sign, specFor, submitInvocation, withInvocation, signatureVerifies, withdraw, borrow, POOL, OTHER_POOL, EXPIRY } from './helpers.js';

const user = Keypair.random();
const spec = specFor(user);

describe('signed exit', () => {
  it('is signed by the lender and carries the chosen expiry', async () => {
    const info = describeEntry(await sign(user), 1);
    expect(info.address).toBe(user.publicKey());
    expect(info.signed).toBe(true);
    expect(info.credentialType).toBe('addressV2');
    expect(info.expiresAtLedger).toBe(EXPIRY);
    expect(info.ready.ready).toBe(true);
    expect(info.ready.expired).toBe(false);
  });

  it('is expired at and after its expiry ledger', async () => {
    const e = await sign(user);
    expect(describeEntry(e, EXPIRY - 1).ready.expired).toBe(false);
    expect(describeEntry(e, EXPIRY).ready.expired).toBe(true); // expiry is exclusive
    expect(describeEntry(e, 3_000_000).ready.ready).toBe(false);
  });

  it('works with legacy credentials too (authV2: false)', async () => {
    const info = describeEntry(await sign(user, {}, false), 1);
    expect(info.signed).toBe(true);
    expect(info.credentialType).toBe('address');
  });

  it('can be signed by a wallet-style callback (decode, SHA-256, sign)', async () => {
    let seenPreimageType = '';
    const e = await signExit(spec, async (preimage, payload) => {
      seenPreimageType = String((preimage as any).type ?? '');
      return user.sign(Buffer.from(payload));
    }, { passphrase: Networks.TESTNET, validUntilLedger: EXPIRY });
    expect(describeEntry(e, 1).signed).toBe(true);
    expect(signatureVerifies(e)).toBe(true);
    expect(seenPreimageType).toMatch(/WithAddress/i); // the address-bound (CAP-71) preimage
  });

  it('carries a valid signature over exactly this call', async () => {
    expect(signatureVerifies(await sign(user))).toBe(true);
    expect(signatureVerifies(await sign(user, {}, false))).toBe(true);
  });

  it('survives being saved and loaded', async () => {
    const e = await sign(user);
    expect(entryToB64(entryFromB64(entryToB64(e)))).toBe(entryToB64(e));
  });

  it('rebuilds the same call from the entry alone', async () => {
    const e = entryFromB64(entryToB64(await sign(user)));
    expect(fireHostFunction(e).toXDR('base64')).toBe(exitHostFunction(spec).toXDR('base64'));
  });

  it('builds a fire operation holding exactly one auth entry', async () => {
    const op = fireOperation(await sign(user));
    expect((op.body as any).invokeHostFunctionOp.auth.length).toBe(1);
  });

  it('refuses a zero or negative amount (Blend panics on those)', () => {
    expect(() => exitHostFunction({ ...spec, amount: 0n })).toThrow(/positive/);
    expect(() => exitHostFunction({ ...spec, amount: -5n })).toThrow(/positive/);
  });

  it('uses 10^30 for ALL, never the max i128', () => {
    expect(ALL).toBe(10n ** 30n);
    expect(ALL < 2n ** 127n - 1n).toBe(true);
  });
});

describe('tamper checks: the signature locks the call', () => {
  const thief = Keypair.random().publicKey();
  const me = user.publicKey();

  it('changing the destination (to) breaks the signature', async () => {
    const e = await sign(user);
    const t = withInvocation(e, submitInvocation(POOL, me, me, thief, [withdraw()]));
    expect(signatureVerifies(e)).toBe(true);
    expect(signatureVerifies(t)).toBe(false);
  });

  it('adding a Borrow breaks the signature', async () => {
    const e = await sign(user);
    const t = withInvocation(e, submitInvocation(POOL, me, me, me, [withdraw(), borrow()]));
    expect(signatureVerifies(t)).toBe(false);
  });

  it('pointing it at another pool breaks the signature', async () => {
    const e = await sign(user);
    const t = withInvocation(e, submitInvocation(OTHER_POOL, me, me, me, [withdraw()]));
    expect(signatureVerifies(t)).toBe(false);
  });

  it('a signature for testnet does not verify for another network', async () => {
    expect(signatureVerifies(await sign(user), Networks.PUBLIC)).toBe(false);
  });

  it('a different destination is a different signed call', () => {
    const a = exitInvocation(exitHostFunction(spec)).toXDR('base64');
    const b = submitInvocation(POOL, me, me, thief, [withdraw()]).toXDR('base64');
    expect(a).not.toBe(b);
  });
});

describe('ledgerToDate', () => {
  it('turns a ledger gap into an approximate date', () => {
    const now = new Date('2026-12-24T12:00:00Z');
    const d = ledgerToDate(1000 + 7 * LEDGERS_PER_DAY, 1000, now);
    expect(Math.round((d.getTime() - now.getTime()) / 86_400_000)).toBe(7);
  });
});
