// The Status page: loaded only when it is opened (React.lazy in App.tsx). The redesign changed only how it looks:
// the watcher calls, the polling, the signed Disarm and every message are the same as before.
import { useEffect, useId, useState, type ReactNode } from 'react';
import { watcherClient, ledgerToDate, txLink, disarmAuth } from '@fire-exit/core';
import { WATCHER_URL, assetName, HOSTED_WITHOUT_WATCHER } from './config';
import type { Wallet } from './wallet';
import { Log, short, fmtDate } from './ui';
import { Callout, Command, EmptyState, ExtLink, PageBand, Readout, Tag } from './components';
import { Icon } from './icons';

const watcher = watcherClient(WATCHER_URL);
const ADDRESS = /^G[A-Z2-7]{55}$/;
const STATE_TEXT: Record<string, string> = { unconfirmed: 'unconfirmed (sent, checking)' };

// ------------------------------------------------------------------ Status
export default function StatusPage({ wallet, notice }: { wallet?: Wallet; notice?: ReactNode }) {
  const [owner, setOwner] = useState(wallet?.address ?? '');
  const [status, setStatus] = useState<any>();
  const [exits, setExits] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState<string[]>([]);
  const [disarmLog, setDisarmLog] = useState<string[]>([]);
  const fieldId = useId();

  async function load() {
    try {
      setStatus(await watcher.status());
      setErr('');
      if (ADDRESS.test(owner)) setExits(await watcher.exits(owner));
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
  const valid = ADDRESS.test(owner);
  const invalid = owner !== '' && !valid;

  return (
    <>
    <PageBand>
      <div className="row"><Tag kind="testnet">Stellar testnet</Tag></div>
      <h1 tabIndex={-1}>Your exits</h1>
      <p className="lead">The exits the watcher on this computer holds for an address, and what the watcher sees.</p>
    </PageBand>
    <div className="container page stack-md">
      {notice}

      {HOSTED_WITHOUT_WATCHER ? (
        <EmptyState icon="terminal" title="No watcher here">
          <p>{err}</p>
        </EmptyState>
      ) : (
        <>
          {err && (
            <Callout kind="alarm" title="The watcher is not running">
              <p>{err}</p>
              <Command cmd="npm run watcher" />
            </Callout>
          )}

          <div className="field status-field">
            <label className="field-label" htmlFor={fieldId}>Your Stellar address</label>
            <span className="field-hint" id={fieldId + '-hint'}>The G... address you armed with.</span>
            <input id={fieldId} type="text" inputMode="text" autoComplete="off" spellCheck={false} placeholder="G..." value={owner}
              onChange={(e) => setOwner(e.target.value.trim())}
              aria-invalid={invalid || undefined} aria-describedby={fieldId + '-hint' + (invalid ? ' ' + fieldId + '-err' : '')} />
            {invalid && <span className="field-error" id={fieldId + '-err'}><Icon name="fail" />A Stellar address starts with G and has 56 letters and digits ({owner.length} now).</span>}
          </div>

          {valid && (
            <div className="row">
              <span className={'badge ' + (armed.length ? 'armed' : 'not')}>
                <Icon name={armed.length ? 'success' : 'info'} />
                {armed.length ? 'ARMED until about ' + fmtDate(until!) : 'NOT ARMED'}
              </span>
            </div>
          )}
          {armed.length > 0 && daysLeft < 5 && <Callout kind="caution" title="Fewer than 5 days left. Re-arm soon."><p>Exits expire on their own; arming again signs new ones.</p></Callout>}
          {unconfirmed.length > 0 && (
            <Callout kind="caution" title="Sent, not confirmed yet">
              <p>
                An exit was sent, but the network has not confirmed it yet. The watcher checks it again every few seconds
                until it is confirmed (then "fired") or refused (then "failed"); the other rungs of that position wait.
              </p>
            </Callout>
          )}
          {exits.length > 0 && (
            <div className="table-wrap">
              <table className="stack">
                <caption className="sr-only">Exits for {short(owner)}</caption>
                <thead><tr><th scope="col">Rung</th><th scope="col">Asset</th><th scope="col">Pool</th><th scope="col">State</th><th scope="col">Transaction / note</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {exits.map((x) => (
                    <tr key={x.id}>
                      <td data-label="Rung">{x.rung}</td>
                      <td data-label="Asset">{assetName(x.asset)}</td>
                      <td data-label="Pool"><code>{short(x.poolId)}</code></td>
                      <td data-label="State"><span className={'state state-' + x.status}>{STATE_TEXT[x.status] ?? x.status}</span></td>
                      <td data-label="Transaction / note">
                        {(x.txHash || x.note) && (
                          <span>
                            {x.txHash && <ExtLink href={txLink(x.txHash)} more={': transaction of the ' + x.rung + ' exit'}><code>{short(x.txHash)}</code></ExtLink>}
                            {x.note && <span className="caption">{x.txHash ? ' · ' : ''}{x.note}</span>}
                          </span>
                        )}
                      </td>
                      <td data-label="Action">
                        {x.status === 'armed' && (wallet?.address === x.owner
                          ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => void disarm(x.id)}>Disarm</button>
                          : <span className="caption">Disarm needs a signature by the lender's key: use the wallet that armed it (Arm page).</span>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Log lines={disarmLog} />

          {status && (
            <section aria-labelledby="watcher-title" className="stack-sm">
              <h2 id="watcher-title">Watcher</h2>
              <div className="readouts">
                <Readout label="Network">{status.network}</Readout>
                <Readout label="Fee payer"><code>{short(status.feePayer)}</code></Readout>
                <Readout label="Warm">{status.warm ? 'yes' : 'no (gathering normal prices)'}</Readout>
                <Readout label="Ticks">{status.ticks}</Readout>
                <Readout label="Armed exits">{status.armed}</Readout>
              </div>
              {status.lastError && <Callout kind="alarm" title="Last error"><p>{status.lastError}</p></Callout>}
              {status.pools.map((p: any) => (
                <div key={p.poolId} className="card">
                  <div className="card-head">
                    <b>{p.name ?? short(p.poolId)}</b> <code>{short(p.poolId)}</code>
                  </div>
                  <p>{p.statusName ?? '...'} · {p.armed} armed</p>
                  <p>Triggers: {p.triggers.map((t: any) => t.name + (t.warm ? ' (warm)' : ' (warming)')).join(', ')}</p>
                  {p.prices && <p className="caption">Oracle prices: {Object.entries(p.prices).map(([a, v]) => assetName(a) + ' ' + v).join(' · ')}</p>}
                  {status.demoMode && p.armed > 0 && (
                    <div>
                      <button type="button" className="btn btn-secondary" onClick={async () => {
                        const r = await watcher.demoFire(p.poolId);
                        setMsg(r.groups.map((g: any) => short(g.owner) + ': ' + (g.ok ? g.firedRung + ' fired ' + txLink(g.txHash) : g.unconfirmed ? 'sent, not confirmed yet ' + txLink(g.txHash) : 'all rungs failed')));
                        void load();
                      }}>Fire now (demo mode)</button>
                    </div>
                  )}
                </div>
              ))}
              <Log lines={msg} />
              {status.fires.length > 0 && <h3>Recent fires</h3>}
              {status.fires.length > 0 && (
                <ul className="fires">
                  {status.fires.slice().reverse().map((f: any, i: number) => (
                    <li key={i}><span className="mono">{f.at}</span>: {f.trigger} on {short(f.poolId)}: {f.reason}. {f.groups.map(groupText).join(', ')}</li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
    </>
  );
}
