// The Arm page: loaded only when it is opened (React.lazy in App.tsx), because it needs the Stellar and Blend SDKs
// and the wallet code, which the Replay and Proof pages do not. The redesign changed only how it looks: every
// call, state and message below is the same as before.
import { useEffect, useState, type ReactNode } from 'react';
import {
  arm, positionOf, poolSnapshot, xlmBalance, sendOperation, submitOp, supplyRequest, ledgerToDate, fromStroops, txLink,
  type PoolSnapshot,
} from '@fire-exit/core';
import { NET, WATCHER_URL, POOLS, assetName, HOSTED_WITHOUT_WATCHER } from './config';
import { demoWallet, forgetDemoWallet, fundWithFriendbot, connectVarial, WALLET_TIMEOUT_MS, type Wallet } from './wallet';
import { Log, short, fmtDate } from './ui';
import { Callout, CopyButton, PageBand, Readout, Tag } from './components';
import { Icon } from './icons';
import { SIGNING } from './content';

const money = (x: number) => x.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ------------------------------------------------------------------ Arm
export default function ArmPage({ wallet, setWallet, notice }: { wallet?: Wallet; setWallet: (w?: Wallet) => void; notice?: ReactNode }) {
  const [poolId, setPoolId] = useState(POOLS[0].id);
  const [pool, setPool] = useState<PoolSnapshot>();
  const [poolErr, setPoolErr] = useState('');
  const [asset, setAsset] = useState('');
  const [supply, setSupply] = useState<bigint>();
  const [xlm, setXlm] = useState<number>();
  const [days, setDays] = useState(7);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const add = (s: string) => setLog((l) => [...l, s]);

  useEffect(() => {
    setPool(undefined);
    setPoolErr('');
    poolSnapshot(NET, poolId).then((p) => {
      setPool(p);
      setAsset((a) => (p.reserves.some((r) => r.asset === a) ? a : p.reserves[0]?.asset ?? ''));
    }, (e) => {
      setPoolErr(String(e.message ?? e));
      add('Could not read the pool: ' + String(e.message ?? e));
    });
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

  const reserve = pool?.reserves.find((x) => x.asset === asset);
  const hasSupply = !!supply;
  // why "Arm Fire Exit" is off, shown right above it (the first reason that applies)
  const armReason = HOSTED_WITHOUT_WATCHER
    ? 'Arming is off in the hosted copy: the signed exits go to a watcher on your own computer.'
    : !wallet ? 'Choose a wallet first (step 1).'
      : !hasSupply ? 'Nothing to protect yet: you have no supply of this asset in this pool (step 2).'
        : busy ? 'Wait for the current step to finish.' : '';

  return (
    <>
    <PageBand>
      <div className="row"><Tag kind="testnet">Stellar testnet</Tag></div>
      <h1 tabIndex={-1}>Arm Fire Exit</h1>
      <p className="lead">Three steps: a wallet, the position to protect, then sign.</p>
    </PageBand>
    <div className="container page stack-md">
      {notice}
      <ol className="stepper">
        <Step n={1} title="Wallet" done={!!wallet}>
          {!wallet ? (
            <div className="row">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={useDemo}>Use a demo wallet (testnet, recommended)</button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={useVarial}>Connect Varial wallet (experimental)</button>
            </div>
          ) : (
            <div className="stack-sm">
              <div className="wallet-line">
                <span className="field-label">{wallet.kind === 'demo' ? 'Demo wallet' : 'Varial wallet'}</span>
                <code>{wallet.address}</code>
                <CopyButton text={wallet.address} label="Copy the wallet address" />
              </div>
              <div className="readouts">
                <Readout label="Balance" loading={xlm === undefined}>{xlm !== undefined && <>{money(xlm)} test XLM</>}</Readout>
              </div>
              <div>
                <button type="button" className="btn btn-quiet" onClick={() => { if (wallet.kind === 'demo') forgetDemoWallet(); setWallet(undefined); setLog([]); }}>Forget this wallet</button>
              </div>
            </div>
          )}
        </Step>

        <Step n={2} title="Pool and asset" done={!!wallet && hasSupply}>
          <div className="two">
            <label className="field">
              <span className="field-label">Pool</span>
              <select value={poolId} onChange={(e) => setPoolId(e.target.value)}>
                {POOLS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Asset</span>
              <select value={asset} onChange={(e) => setAsset(e.target.value)} disabled={!pool}>
                {pool?.reserves.map((r) => <option key={r.asset} value={r.asset}>{assetName(r.asset)}</option>)}
              </select>
            </label>
          </div>
          {poolErr ? (
            <Callout kind="alarm" title="Could not read the pool">
              <p>{poolErr}</p>
              <p>Testnet may be busy or reset. Choose the pool again to retry.</p>
            </Callout>
          ) : (
            <div className="readouts" aria-busy={!pool}>
              <Readout label="Pool status" loading={!pool}>{pool?.statusName}</Readout>
              <Readout label="Free cash in this reserve" loading={!pool}>{reserve && <>{money(reserve.free)} {assetName(asset)}</>}</Readout>
              <Readout label="Lent out" loading={!pool}>
                {reserve && (
                  <>
                    {(reserve.utilisation * 100).toFixed(1)}% <span className="readout-sub">of a {(reserve.maxUtilisation * 100).toFixed(0)}% limit</span>
                    <span className="meter" role="img" aria-label={(reserve.utilisation * 100).toFixed(1) + '% lent out; the pool refuses withdrawals past ' + (reserve.maxUtilisation * 100).toFixed(0) + '%'}>
                      <span className={'meter-fill' + (reserve.utilisation >= reserve.maxUtilisation ? ' high' : '')} style={{ width: Math.min(100, reserve.utilisation * 100) + '%' }} />
                      <span className="meter-limit" style={{ left: Math.min(100, reserve.maxUtilisation * 100) + '%' }} />
                    </span>
                  </>
                )}
              </Readout>
              {wallet && <Readout label="Your supply in this pool" loading={supply === undefined}>{supply !== undefined && <>{fromStroops(supply).toFixed(4)} {assetName(asset)}</>}</Readout>}
            </div>
          )}
          {wallet && supply === 0n && wallet.kind === 'demo' && asset === POOL_XLM(pool) && (
            <div><button type="button" className="btn btn-secondary" disabled={busy} onClick={supplyDemo}>Supply 100 test XLM first</button></div>
          )}
        </Step>

        <Step n={3} title="Review and arm" done={false}>
          <div className="two">
            <div className="check-group">
              <h3>What signing does</h3>
              <ul className="check can">{SIGNING.does.map((t) => <li key={t}><Icon name="success" />{t}</li>)}</ul>
            </div>
            <div className="stack-sm">
              <div className="check-group">
                <h3>What it cannot do</h3>
                <ul className="check cannot">{SIGNING.cannot.map((t) => <li key={t}><Icon name="fail" />{t}</li>)}</ul>
              </div>
              <div className="check-group">
                <h3>How it stops</h3>
                <ul className="check stop">{SIGNING.stop.map((t) => <li key={t}><Icon name="info" />{t}</li>)}</ul>
              </div>
            </div>
          </div>
          <Callout kind="caution" title="Who can arm"><p>{SIGNING.who}</p></Callout>
          <div className="arm-row">
            <label className="field arm-days">
              <span className="field-label">Lasts</span>
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 days</option><option value={30}>30 days</option></select>
            </label>
            <div className="arm-go">
              {armReason && <p className="disabled-reason" id="arm-reason"><Icon name="info" />{armReason}</p>}
              <button type="button" className="btn btn-primary" disabled={busy || !wallet || !supply || HOSTED_WITHOUT_WATCHER} onClick={doArm}
                aria-describedby={armReason ? 'arm-reason' : undefined}>Arm Fire Exit</button>
            </div>
          </div>
        </Step>
      </ol>

      <section aria-labelledby="activity-title" className="stack-sm">
        <h2 id="activity-title" className={log.length ? 'h3' : 'sr-only'}>Activity</h2>
        <Log lines={log} />
      </section>
    </div>
    </>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <li className={'step' + (done ? ' done' : '')}>
      <h2>
        <span className="step-num" aria-hidden="true">{done ? <Icon name="check" size={20} /> : n}</span>
        <span><span className="sr-only">Step {n}: </span>{title}</span>
        {done && <span className="step-state">Done</span>}
      </h2>
      {children}
    </li>
  );
}

const POOL_XLM = (p?: PoolSnapshot) => p?.reserves.find((r) => r.asset === 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC')?.asset;
