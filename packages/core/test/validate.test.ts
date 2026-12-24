import { describe, it, expect } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { RequestType } from '@blend-capital/blend-sdk';
import { validateEntry, ALL, MIN_LEDGERS_LEFT } from '../src/index.js';
import { sign, submitInvocation, withInvocation, withdraw, borrow, POOL, ASSET, OTHER_POOL, EXPIRY } from './helpers.js';

const user = Keypair.random();
const me = user.publicKey();
const want = { owner: me, pools: [POOL], nowLedger: 1000 };

describe('validateEntry', () => {
  it('accepts a correct exit and reports what it does', async () => {
    const v = validateEntry(await sign(user), want);
    expect(v).toMatchObject({ owner: me, poolId: POOL, asset: ASSET, kind: 'supply', amount: ALL, expiresAtLedger: EXPIRY });
  });

  it('accepts a WithdrawCollateral exit', async () => {
    expect(validateEntry(await sign(user, { kind: 'collateral' }), want).kind).toBe('collateral');
  });

  it('accepts legacy credentials', async () => {
    expect(validateEntry(await sign(user, {}, false), want).credentialType).toBe('address');
  });

  it('rejects an entry signed by someone else', async () => {
    const e = await sign(user);
    expect(() => validateEntry(e, { ...want, owner: Keypair.random().publicKey() })).toThrow(/someone else/);
  });

  it('rejects an entry that expires too soon', async () => {
    const e = await sign(user);
    expect(() => validateEntry(e, { ...want, nowLedger: EXPIRY - MIN_LEDGERS_LEFT + 1 })).toThrow(/expires too soon/);
  });

  it('rejects an unknown pool', async () => {
    const e = await sign(user);
    expect(() => validateEntry(e, { ...want, pools: [OTHER_POOL] })).toThrow(/unknown pool/);
  });

  it('rejects the wrong asset when one is required', async () => {
    const e = await sign(user);
    expect(() => validateEntry(e, { ...want, asset: OTHER_POOL })).toThrow(/asset/);
  });

  it('rejects a different destination', async () => {
    const e = withInvocation(await sign(user), submitInvocation(POOL, me, me, Keypair.random().publicKey(), [withdraw()]));
    expect(() => validateEntry(e, want)).toThrow(/destination/);
  });

  it('rejects a different spender', async () => {
    const e = withInvocation(await sign(user), submitInvocation(POOL, me, Keypair.random().publicKey(), me, [withdraw()]));
    expect(() => validateEntry(e, want)).toThrow(/destination/);
  });

  it('rejects a Borrow and any request type other than 1 and 3', async () => {
    const base = await sign(user);
    for (let t = 0; t <= 9; t++) {
      const e = withInvocation(base, submitInvocation(POOL, me, me, me, [{ request_type: t as RequestType, address: ASSET, amount: 5n }]));
      if (t === 1 || t === 3) expect(() => validateEntry(e, want)).not.toThrow();
      else expect(() => validateEntry(e, want), 'request type ' + t).toThrow(/not a withdraw/);
    }
  });

  it('rejects a withdraw plus a borrow', async () => {
    const e = withInvocation(await sign(user), submitInvocation(POOL, me, me, me, [withdraw(), borrow()]));
    expect(() => validateEntry(e, want)).toThrow(/exactly one request/);
  });

  it('rejects an empty request list', async () => {
    const e = withInvocation(await sign(user), submitInvocation(POOL, me, me, me, []));
    expect(() => validateEntry(e, want)).toThrow(/exactly one request/);
  });

  it('rejects a zero amount', async () => {
    const e = withInvocation(await sign(user), submitInvocation(POOL, me, me, me, [withdraw(0n)]));
    expect(() => validateEntry(e, want)).toThrow(/positive/);
  });
});
