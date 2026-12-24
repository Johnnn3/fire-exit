// The Arm page: loaded only when its tab is opened (React.lazy in App.tsx), because it needs the Stellar and
// Blend SDKs and the wallet code, which the Replay and Proof tabs do not.
import { useEffect, useState } from 'react';
import {
  arm, positionOf, poolSnapshot, xlmBalance, sendOperation, submitOp, supplyRequest, ledgerToDate, fromStroops, txLink,
  type PoolSnapshot,
} from '@fire-exit/core';
import { NET, WATCHER_URL, POOLS, assetName, HOSTED_WITHOUT_WATCHER } from './config';
import { demoWallet, forgetDemoWallet, fundWithFriendbot, connectVarial, WALLET_TIMEOUT_MS, type Wallet } from './wallet';
import { Log, short, fmtDate } from './ui';

// ------------------------------------------------------------------ Arm
export default function ArmPage({ wallet, setWallet }: { wallet?: Wallet; setWallet: (w?: Wallet) => void }) {
  const [poolId, setPoolId] = useState(POOLS[0].id);
  const [pool, setPool] = useState<PoolSnapshot>();
  const [asset, setAsset] = useState('');
  const [supply, setSupply] = useState<bigint>();
  const [xlm, setXlm] = useState<number>();
  const [days, setDays] = useState(7);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const add = (s: string) => setLog((l) => [...l, s]);

  useEffect(() => {
    setPool(undefined);
    poolSnapshot(NET, poolId).then((p) => {
      setPool(p);
      setAsset((a) => (p.reserves.some((r) => r.asset === a) ? a : p.reserves[0]?.asset ?? ''));
    }, (e) => add('Could not read the pool: ' + String(e.message ?? e)));
  }, [poolId]);

  async function refresh(w = wallet) {
    if (!w || !asset) return;
    setXlm(await xlmBalance(NET, w.address));
    setSupply((await positionOf(NET, poolId, w.address, asset)).supply);
  }
  useEffect(() => void refresh().catch(() => undefined), [wallet, asset, poolId]);

  const run = (f: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      add('FAILED: ' + String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const useDemo = run(async () => {
    const w = demoWallet();
    setWallet(w);
    add('Demo wallet ' + short(w.address) + ' created in this tab.');
    if ((await xlmBalance(NET, w.address)) === undefined) {
      add('Asking Friendbot for free test XLM...');
      add((await fundWithFriendbot(w.address)) ? 'Funded with 10,000 test XLM.' : 'Friendbot refused (rate limited?). Try again in a few minutes.');
    }
    await refresh(w);
  });
  const useVarial = run(async () => {
    add('Asking the Varial wallet (experimental; gives up after ' + WALLET_TIMEOUT_MS / 1000 + ' s)...');
    let w: Wallet;
    try {
      w = await connectVarial(add);
    } catch (e) {
      add(String((e as Error).message ?? e)); // plain message; the finally in run() re-enables both buttons
      return;
    }
    setWallet(w);
    add('Connected Varial wallet ' + short(w.address) + ' (testnet).');
    await refresh(w);
  });
  const supplyDemo = run(async () => {
    if (!wallet?.keypair) return;
    add('Supplying 100 ' + assetName(asset) + ' to the pool (a normal deposit, signed by the demo wallet)...');
    const r = await sendOperation(NET, submitOp(poolId, wallet.address, [supplyRequest(asset, 100_0000000n)]), wallet.keypair);
    add('Supplied: ' + txLink(r.hash));
    await refresh();
  });
  const doArm = run(async () => {
    if (!wallet) return;
    const res = await arm({ net: NET, watcherUrl: WATCHER_URL, poolId, asset, owner: wallet.address, signer: wallet.signer, days, progress: add });
    add('Armed ' + res.rungs.map((r) => r.rung).join(' + ') + ' until about ' + fmtDate(ledgerToDate(res.validUntil, res.validUntil - days * 15_700)) + '. See the Status page.');
  });

  return (
    <section>
      <h2>1. Wallet</h2>
      {!wallet ? (
        <div className="row">
          <button disabled={busy} onClick={useDemo}>Use a demo wallet (testnet, recommended)</button>
          <button disabled={busy} onClick={useVarial} className="secondary">Connect Varial wallet (experimental)</button>
        </div>
      ) : (
        <p>
          {wallet.kind === 'demo' ? 'Demo wallet' : 'Varial wallet'} <code>{wallet.address}</code>
          {xlm !== undefined && <> &middot; {xlm.toFixed(2)} test XLM</>}{' '}
          <button className="link" onClick={() => { if (wallet.kind === 'demo') forgetDemoWallet(); setWallet(undefined); setLog([]); }}>forget</button>
        </p>
      )}

      <h2>2. Pool and asset</h2>
      <div className="row">
        <select aria-label="Pool" value={poolId} onChange={(e) => setPoolId(e.target.value)}>
          {POOLS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <select aria-label="Asset" value={asset} onChange={(e) => setAsset(e.target.value)} disabled={!pool}>
          {pool?.reserves.map((r) => <option key={r.asset} value={r.asset}>{assetName(r.asset)}</option>)}
        </select>
      </div>
      {pool && (
        <p className="muted">
          Pool status: <b>{pool.statusName}</b>. {(() => { const r = pool.reserves.find((x) => x.asset === asset); return r ? 'Free cash in this reserve: ' + r.free.toFixed(2) + ' (' + (r.utilisation * 100).toFixed(1) + '% lent out, limit ' + (r.maxUtilisation * 100).toFixed(0) + '%).' : ''; })()}
        </p>
      )}
      {wallet && supply !== undefined && (
        <p>
          Your supply in this pool: <b>{fromStroops(supply).toFixed(4)} {assetName(asset)}</b>
          {supply === 0n && wallet.kind === 'demo' && asset === POOL_XLM(pool) && <> <button disabled={busy} onClick={supplyDemo}>Supply 100 test XLM first</button></>}
        </p>
      )}

      <h2>3. Arm</h2>
      <div className="box">
        This signs <b>three</b> withdrawals of your own position (all, half, a quarter) and gives them to the watcher.
        They can only send your money <b>back to your own address</b>; nobody can redirect them or add a borrow.
        If the watcher sees an attack (an oracle price far from normal), it sends one and pays the fee.
        You cannot un-sign: "Disarm" deletes them from the watcher, and they expire on their own.
        Lenders only: if you have a loan in this pool, arming is refused.
      </div>
      <div className="row">
        <label>Lasts <select value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 days</option><option value={30}>30 days</option></select></label>
        <button disabled={busy || !wallet || !supply || HOSTED_WITHOUT_WATCHER} onClick={doArm}>Arm Fire Exit</button>
      </div>
      {HOSTED_WITHOUT_WATCHER && <p className="muted">Arming is off in the hosted copy: the signed exits go to a watcher on your own computer.</p>}
      <Log lines={log} />
    </section>
  );
}
const POOL_XLM = (p?: PoolSnapshot) => p?.reserves.find((r) => r.asset === 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC')?.asset;

