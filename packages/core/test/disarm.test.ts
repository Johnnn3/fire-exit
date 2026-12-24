import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { disarmMessage, disarmAuth, keypairMessageSigner, checkDisarm, DISARM_MAX_LIFETIME_S } from '../src/disarm.js';

const alice = Keypair.random();
const NOW = Date.parse('2026-12-24T12:00:00Z');

describe('signed disarm (the message and its check)', () => {
  it('signs "fire-exit:disarm:<id>:<expires>" as a SEP-53 message (what wallets sign)', async () => {
    const auth = await disarmAuth('exit-1', keypairMessageSigner(alice), NOW);
    expect(auth.expires).toBe(NOW / 1000 + 120);
    const msg = disarmMessage('exit-1', auth.expires);
    expect(msg).toBe('fire-exit:disarm:exit-1:' + auth.expires);
    // SEP-53 by hand: ed25519 over SHA-256("Stellar Signed Message:\n" + message)
    const digest = createHash('sha256').update('Stellar Signed Message:\n' + msg, 'utf8').digest();
    expect(alice.verify(digest, Buffer.from(auth.signature, 'base64'))).toBe(true);
  });

  it('accepts the lender\'s own signature in time, and nothing else', async () => {
    const auth = await disarmAuth('exit-1', keypairMessageSigner(alice), NOW);
    expect(checkDisarm(alice.publicKey(), 'exit-1', auth, NOW)).toMatchObject({ ok: true });
    expect(checkDisarm(alice.publicKey(), 'exit-2', auth, NOW)).toMatchObject({ ok: false });
    expect(checkDisarm(Keypair.random().publicKey(), 'exit-1', auth, NOW)).toMatchObject({ ok: false });
    expect(checkDisarm(alice.publicKey(), 'exit-1', auth, NOW + 121_000)).toMatchObject({ ok: false, error: 'this disarm signature has expired' });
    const far = await disarmAuth('exit-1', keypairMessageSigner(alice), NOW, DISARM_MAX_LIFETIME_S + 1);
    expect(checkDisarm(alice.publicKey(), 'exit-1', far, NOW)).toMatchObject({ ok: false });
    expect(checkDisarm(alice.publicKey(), 'exit-1', { ...auth, signature: 'c2hvcnQ=' }, NOW)).toMatchObject({ ok: false, error: 'the signature must be 64 bytes, base64' });
    expect(checkDisarm(alice.publicKey(), 'exit-1', {}, NOW)).toMatchObject({ ok: false });
  });
});
