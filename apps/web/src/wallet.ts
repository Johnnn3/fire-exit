// The Arm page does not care whether the signer is a real wallet or the demo wallet.
import { requestAccess, signAuthEntry, getNetworkDetails } from '@stellar/varial-sdk';
import { Keypair, type SigningCallback } from '@stellar/stellar-sdk';
import { withTimeout } from '@fire-exit/core';
import { NET, FRIENDBOT } from './config';

/** With no Varial extension installed, requestAccess() never returns: give up after this long. */
export const WALLET_TIMEOUT_MS = 10_000;
export const NO_WALLET_ANSWER = 'Varial wallet not found or no answer. Use the demo wallet.';
/** Signing waits for a person to read and approve the request in the wallet, so it gets longer. */
const SIGN_TIMEOUT_MS = 120_000;
const errText = (e: unknown) => (typeof e === 'object' && e && 'message' in e ? String((e as any).message) : JSON.stringify(e));

export interface Wallet {
  address: string;
  signer: Keypair | SigningCallback;
  kind: 'varial' | 'demo';
  /** demo wallet only: the key can also sign ordinary transactions (to supply test money) */
  keypair?: Keypair;
}

const DEMO_KEY = 'fire-exit-demo-wallet';

/**
 * DEMO WALLET, TESTNET ONLY. A throwaway key made in this browser tab and kept in
 * sessionStorage (gone when the tab closes). Never use a real key here.
 */
export function demoWallet(): Wallet {
  let secret = sessionStorage.getItem(DEMO_KEY);
  if (!secret) {
    secret = Keypair.random().secret();
    sessionStorage.setItem(DEMO_KEY, secret);
  }
  const kp = Keypair.fromSecret(secret);
  return { address: kp.publicKey(), signer: kp, kind: 'demo', keypair: kp };
}

export function forgetDemoWallet() {
  sessionStorage.removeItem(DEMO_KEY);
}

export async function fundWithFriendbot(address: string): Promise<boolean> {
  const r = await fetch(FRIENDBOT + '?addr=' + address);
  return r.ok;
}

/**
 * EXPERIMENTAL: the Varial (formerly Freighter) browser wallet.
 * Check B in the guide; see docs/DEVLOG.md for whether it has been confirmed.
 * Every signature the wallet returns is verified against the payload the SDK expects.
 */
export async function connectVarial(log: (s: string) => void = () => undefined): Promise<Wallet> {
  const a = await withTimeout(requestAccess(), WALLET_TIMEOUT_MS, NO_WALLET_ANSWER);
  if (a.error || !a.address) throw new Error('Varial wallet refused access (' + errText(a.error) + '). Use the demo wallet.');
  const address = a.address;
  const nd = await withTimeout(getNetworkDetails(), WALLET_TIMEOUT_MS, NO_WALLET_ANSWER);
  if (nd.error) throw new Error('Could not read the Varial wallet network (' + errText(nd.error) + '). Use the demo wallet.');
  if (nd.networkPassphrase !== NET.passphrase) {
    throw new Error('Your wallet is on "' + nd.network + '". Switch it to Testnet. Fire Exit is testnet only.');
  }
  const signer: SigningCallback = async (preimage, payload) => {
    const r = await withTimeout(
      signAuthEntry(preimage.toXDR('base64'), { address, networkPassphrase: NET.passphrase }),
      SIGN_TIMEOUT_MS,
      'The Varial wallet gave no answer to the signing request within 2 minutes. Nothing was armed.',
    );
    if (r.error || !r.signedAuthEntry) throw new Error('Wallet refused to sign: ' + JSON.stringify(r.error));
    const sig = Uint8Array.from(atob(r.signedAuthEntry), (c) => c.charCodeAt(0));
    const ok = Keypair.fromPublicKey(address).verify(Buffer.from(payload), Buffer.from(sig));
    log('wallet signature: preimage type ' + String((preimage as any).type ?? '?') + ', matches the expected payload: ' + ok);
    if (!ok) throw new Error('The wallet signature does not match what the network expects.');
    return sig;
  };
  return { address, signer, kind: 'varial' };
}
