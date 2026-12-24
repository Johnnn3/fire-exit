// The Status page: loaded only when its tab is opened (React.lazy in App.tsx).
import { useEffect, useState } from 'react';
import { watcherClient, ledgerToDate, txLink, disarmAuth } from '@fire-exit/core';
import { WATCHER_URL, assetName, HOSTED_WITHOUT_WATCHER } from './config';
import type { Wallet } from './wallet';
import { Log, short, fmtDate } from './ui';

const watcher = watcherClient(WATCHER_URL);

// ------------------------------------------------------------------ Status
export default function StatusPage({ wallet }: { wallet?: Wallet }) {
  const [owner, setOwner] = useState(wallet?.address ?? '');
  const [status, setStatus] = useState<any>();
  const [exits, setExits] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState<string[]>([]);
  const [disarmLog, setDisarmLog] = useState<string[]>([]);

  async function load() {
    try {
      setStatus(await watcher.status());
      setErr('');
      if (/^G[A-Z2-7]{55}$/.test(owner)) setExits(await watcher.exits(owner));
    } catch {
      setErr('The watcher is not running at ' + WATCHER_URL + '. Start it with: npm run watcher');
      setStatus(undefined);
    }
  }
  useEffect(() => {
    if (HOSTED_WITHOUT_WATCHER) {
      // the watcher only answers pages served from this computer, so do not keep asking
      setErr('This hosted copy cannot reach a watcher. Run the app on your own computer to see armed exits (see the notice above).');
      return;
    }
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [owner]);

  // Disarm needs a signature by the lender's key: only the wallet that armed the exit can do it.
  async function disarm(id: string) {
    if (!wallet) return;
    try {
      const r = await watcher.disarm(id, await disarmAuth(id, wallet.signMessage));
      setDisarmLog([r.error ? 'Disarm refused: ' + r.error : 'Disarmed (signed by ' + short(wallet.address) + ').']);
    } catch (e) {
      setDisarmLog(['Disarm failed: ' + String((e as Error).message ?? e)]);
    }
    void load();
  }
  const armed = exits.filter((x) => x.status === 'armed');
  const unconfirmed = exits.filter((x) => x.status === 'unconfirmed');
  const groupText = (g: any) => short(g.owner) + (g.ok ? ' out (' + g.firedRung + ')' : g.unconfirmed ? ' sent, not confirmed yet' : ' failed');
  const until = armed.length && status?.ledger ? ledgerToDate(Math.min(...armed.map((x) => x.expiresAtLedger)), status.ledger) : undefined;
  const daysLeft = until ? (until.getTime() - Date.now()) / 86_400_000 : 0;

  return (
    <section>
      {err && <div className="banner red">{err}</div>}
      <h2>Your exits</h2>
      <input className="wide" placeholder="Your G... address" value={owner} onChange={(e) => setOwner(e.target.value.trim())} />
      {owner && (
        <div className={'badge ' + (armed.length ? 'green' : 'grey')}>
          {armed.length ? 'ARMED until about ' + fmtDate(until!) : 'NOT ARMED'}
        </div>
      )}
      {armed.length > 0 && daysLeft < 5 && <div className="banner amber">Fewer than 5 days left. Re-arm soon.</div>}
      {unconfirmed.length > 0 && (
        <div className="banner amber">
          An exit was sent, but the network has not confirmed it yet. The watcher checks it again every few seconds
          until it is confirmed (then "fired") or refused (then "failed"); the other rungs of that position wait.
        </div>
      )}
      {exits.length > 0 && (
        <table>
          <thead><tr><th>Rung</th><th>Asset</th><th>Pool</th><th>State</th><th>Transaction / note</th><th></th></tr></thead>
          <tbody>
            {exits.map((x) => (
              <tr key={x.id}>
                <td>{x.rung}</td><td>{assetName(x.asset)}</td><td>{short(x.poolId)}</td>
                <td>{x.status === 'unconfirmed' ? <b className="warn">unconfirmed (sent, checking)</b> : x.status}</td>
                <td>
                  {x.txHash && <a href={txLink(x.txHash)} target="_blank" rel="noreferrer">{short(x.txHash)}</a>}
                  {x.note && <span className="muted">{x.txHash ? ' · ' : ''}{x.note}</span>}
                </td>
                <td>
                  {x.status === 'armed' && (wallet?.address === x.owner
                    ? <button className="link" onClick={() => void disarm(x.id)}>Disarm</button>
                    : <span className="muted" title="Disarm needs a signature by the lender's key">use the wallet that armed it (Arm page) to disarm</span>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Log lines={disarmLog} />

      {status && (
        <>
          <h2>Watcher</h2>
          <p>
            Network {status.network} &middot; fee payer <code>{short(status.feePayer)}</code> &middot; warm: <b>{status.warm ? 'yes' : 'no (gathering normal prices)'}</b> &middot; ticks {status.ticks} &middot; {status.armed} armed exit(s)
            {status.lastError && <><br /><span className="err">last error: {status.lastError}</span></>}
          </p>
          {status.pools.map((p: any) => (
            <div key={p.poolId} className="card">
              <b>{p.name ?? short(p.poolId)}</b> <code>{short(p.poolId)}</code> &middot; {p.statusName ?? '...'} &middot; {p.armed} armed
              &middot; triggers: {p.triggers.map((t: any) => t.name + (t.warm ? ' (warm)' : ' (warming)')).join(', ')}
              {p.prices && <div className="muted">oracle prices: {Object.entries(p.prices).map(([a, v]) => assetName(a) + ' ' + v).join(' · ')}</div>}
              {status.demoMode && p.armed > 0 && (
                <button className="secondary" onClick={async () => {
                  const r = await watcher.demoFire(p.poolId);
                  setMsg(r.groups.map((g: any) => short(g.owner) + ': ' + (g.ok ? g.firedRung + ' fired ' + txLink(g.txHash) : g.unconfirmed ? 'sent, not confirmed yet ' + txLink(g.txHash) : 'all rungs failed')));
                  void load();
                }}>Fire now (demo mode)</button>
              )}
            </div>
          ))}
          <Log lines={msg} />
          {status.fires.length > 0 && <h3>Recent fires</h3>}
          {status.fires.slice().reverse().map((f: any, i: number) => (
            <p key={i} className="muted">{f.at}: {f.trigger} on {short(f.poolId)}: {f.reason}. {f.groups.map(groupText).join(', ')}</p>
          ))}
        </>
      )}
    </section>
  );
}

