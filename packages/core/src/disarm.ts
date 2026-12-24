// Signed Disarm. DELETE /exits/:id must carry a signature by the lender's own key over
//     fire-exit:disarm:<id>:<expires>          (expires = unix time in seconds, at most 5 minutes ahead)
// signed as a SEP-53 message: ed25519 over SHA-256("Stellar Signed Message:\n" + message). That is what the
// Stellar SDK's Keypair.signMessage does (the demo wallet) and what browser wallets' signMessage is meant to do.
// The watcher accepts each signature once and only until it expires.
import { Keypair } from '@stellar/stellar-sdk';

/** The longest a disarm signature may be valid for. */
export const DISARM_MAX_LIFETIME_S = 300;
/** What the web app asks for. */
export const DISARM_LIFETIME_S = 120;

export const disarmMessage = (id: string, expires: number) => 'fire-exit:disarm:' + id + ':' + expires;

/** The body of DELETE /exits/:id. */
export interface DisarmAuth {
  expires: number;
  /** 64-byte ed25519 signature, base64 */
  signature: string;
}

/** Signs a text message the SEP-53 way and returns the 64-byte signature. */
export type MessageSigner = (message: string) => Promise<Uint8Array>;

export const keypairMessageSigner = (kp: Keypair): MessageSigner => async (message) => kp.signMessage(message);

export async function disarmAuth(id: string, sign: MessageSigner, nowMs = Date.now(), lifetimeS = DISARM_LIFETIME_S): Promise<DisarmAuth> {
  const expires = Math.floor(nowMs / 1000) + lifetimeS;
  const sig = await sign(disarmMessage(id, expires));
  return { expires, signature: Buffer.from(sig).toString('base64') };
}

export type DisarmCheck = { ok: true; expires: number; signature: string } | { ok: false; error: string };

/** Checks a DELETE body against the exit's owner and id. Does not know about reuse: the caller tracks that. */
export function checkDisarm(owner: string, id: string, body: unknown, nowMs = Date.now()): DisarmCheck {
  const b = (body ?? {}) as Record<string, unknown>;
  const { expires, signature } = b;
  if (typeof expires !== 'number' || !Number.isInteger(expires) || typeof signature !== 'string' || !signature) {
    return { ok: false, error: 'disarm needs the lender\'s signature: send { expires, signature } signed over "fire-exit:disarm:<id>:<expires>" (SEP-53)' };
  }
  const now = Math.floor(nowMs / 1000);
  if (expires < now) return { ok: false, error: 'this disarm signature has expired' };
  if (expires > now + DISARM_MAX_LIFETIME_S) return { ok: false, error: 'the expiry is too far ahead (at most ' + DISARM_MAX_LIFETIME_S + ' s)' };
  const sig = Buffer.from(signature, 'base64');
  if (sig.length !== 64) return { ok: false, error: 'the signature must be 64 bytes, base64' };
  if (!Keypair.fromPublicKey(owner).verifyMessage(disarmMessage(id, expires), sig)) {
    return { ok: false, error: 'the signature is not by the lender who armed this exit (or not for this exit)' };
  }
  return { ok: true, expires, signature };
}
