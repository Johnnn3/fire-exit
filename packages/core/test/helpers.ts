import { Keypair, Networks, xdr, buildAuthorizationEntryPreimage, hash, inspectAuthEntry } from '@stellar/stellar-sdk';
import { PoolContractV2, RequestType, type Request } from '@blend-capital/blend-sdk';
import { signExit, exitInvocation, ALL, type ExitSpec } from '../src/index.js';

export const POOL = 'CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF';
export const ASSET = 'CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU';
export const OTHER_POOL = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
export const EXPIRY = 2_000_000;

export const specFor = (user: Keypair, over: Partial<ExitSpec> = {}): ExitSpec => ({
  poolId: POOL, user: user.publicKey(), asset: ASSET, kind: 'supply', amount: ALL, ...over,
});

export const sign = (user: Keypair, over: Partial<ExitSpec> = {}, authV2 = true, validUntilLedger = EXPIRY) =>
  signExit(specFor(user, over), user, { passphrase: Networks.TESTNET, validUntilLedger, authV2 });

/** Any submit call, written by hand (lets a test set from/spender/to and requests freely). */
export function submitInvocation(poolId: string, from: string, spender: string, to: string, requests: Request[]) {
  const op = xdr.Operation.fromXDR(new PoolContractV2(poolId).submit({ from, spender, to, requests }), 'base64');
  return exitInvocation((op.body as any).invokeHostFunctionOp.hostFunction);
}

/** Keep an entry's credentials (and so its signature) but swap the call it authorises. */
export const withInvocation = (e: xdr.SorobanAuthorizationEntry, inv: xdr.SorobanAuthorizedInvocation) =>
  new xdr.SorobanAuthorizationEntry({ credentials: e.credentials, rootInvocation: inv });

/** Verify the entry's ed25519 signature against the payload its CURRENT contents imply (what the network checks). */
export function signatureVerifies(e: xdr.SorobanAuthorizationEntry, passphrase = Networks.TESTNET): boolean {
  const info = inspectAuthEntry(e);
  const sig = info.signers[0]?.signatures?.[0];
  if (!sig) return false;
  const payload = hash(buildAuthorizationEntryPreimage(e, info.signatureExpirationLedger!, passphrase).toXDR());
  return Keypair.fromPublicKey(sig.publicKey).verify(payload, Buffer.from(sig.signature)) && sig.publicKey === info.address;
}

export const withdraw = (amount = ALL, asset = ASSET): Request => ({ request_type: RequestType.Withdraw, address: asset, amount });
export const borrow = (amount = 1n, asset = ASSET): Request => ({ request_type: RequestType.Borrow, address: asset, amount });
