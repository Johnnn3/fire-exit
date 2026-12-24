import { useEffect, useRef, useState } from 'react';
import {
  arm, watcherClient, positionOf, poolSnapshot, xlmBalance, sendOperation, submitOp, supplyRequest,
  ledgerToDate, fromStroops, txLink, EXPLORER_CONTRACT, PriceWatch, DEFAULTS, type PoolSnapshot,
} from '@fire-exit/core';
import { NET, WATCHER_URL, POOLS, assetName, HOSTED_WITHOUT_WATCHER, REPO_URL } from './config';
import { demoWallet, forgetDemoWallet, fundWithFriendbot, connectVarial, WALLET_TIMEOUT_MS, type Wallet } from './wallet';
import candles from '../../../data/feb2026/ustry_usdc_1m.json';
import evidence from '../../../data/feb2026/evidence.json';
import backtest from '../../../data/feb2026/backtest-result.json';
import proof from '../../../data/testnet-proof.json';

type Page = 'replay' | 'proof' | 'arm' | 'status';
const TABS: { id: Page; label: string }[] = [
  { id: 'replay', label: 'Replay Feb 2026' },
  { id: 'proof', label: 'Proof' },
  { id: 'arm', label: 'Arm' },
  { id: 'status', label: 'Status' },
];
const watcher = watcherClient(WATCHER_URL);
const short = (s: string) => s.slice(0, 6) + '...' + s.slice(-4);
const fmtDate = (d: Date) => d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) + ' UK time';

export default function App() {
  // a hosted copy cannot reach the watcher, so it opens on the part that fully works there
  const [page, setPage] = useState<Page>(HOSTED_WITHOUT_WATCHER ? 'replay' : 'arm');
  const [wallet, setWallet] = useState<Wallet | undefined>();
  return (
    <div className="wrap">
      <header>
        <h1>Fire Exit</h1>
        <p className="sub">A pre-signed emergency exit for Blend lenders. Stellar <b>testnet</b> prototype, unaudited.</p>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={page === t.id ? 'tab on' : 'tab'} onClick={() => setPage(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      {HOSTED_WITHOUT_WATCHER && (
        <div className="banner amber">
          This is the hosted copy. The <b>Replay Feb 2026</b> tab works here, and the{' '}
          <button className="link" onClick={() => setPage('proof')}>Proof</button> tab lists the real testnet transactions,
          each with its saved evidence. <b>Arm</b> and <b>Status</b> need the Fire Exit
          watcher, which runs on your own computer because it holds the key that pays the fees. To try them, run the app
          locally: <code>npm run keys</code>, <code>npm run watcher</code>, <code>npm run web</code> (see the{' '}
          <a href={REPO_URL} target="_blank" rel="noreferrer">README</a>).
        </div>
      )}
      {wallet?.kind === 'demo' && <div className="banner red">Demo wallet: test money only. The key lives in this browser tab and is thrown away when you close it.</div>}
      {page === 'arm' && <ArmPage wallet={wallet} setWallet={setWallet} />}
      {page === 'status' && <StatusPage wallet={wallet} />}
      {page === 'replay' && <ReplayPage />}
      {page === 'proof' && <ProofPage />}
      <footer>
        <a href={REPO_URL} target="_blank" rel="noreferrer">GitHub: Johnnn3/fire-exit</a> · Stellar testnet only, unaudited ·
        build{' '}
        {__COMMIT__ === 'dev' ? <code>dev</code> : <a href={REPO_URL + '/commit/' + __COMMIT__} target="_blank" rel="noreferrer"><code>{__COMMIT__}</code></a>}
      </footer>
    </div>
  );
}

// ------------------------------------------------------------------ Arm
function ArmPage({ wallet, setWallet }: { wallet?: Wallet; setWallet: (w?: Wallet) => void }) {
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

// ------------------------------------------------------------------ Status
function StatusPage({ wallet }: { wallet?: Wallet }) {
  const [owner, setOwner] = useState(wallet?.address ?? '');
  const [status, setStatus] = useState<any>();
  const [exits, setExits] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState<string[]>([]);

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
                <td>{x.status === 'armed' && <button className="link" onClick={async () => { await watcher.disarm(x.id); void load(); }}>Disarm</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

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

// ------------------------------------------------------------------ Replay
interface ReplayRow { t: number; high: number; low: number; fire: boolean; warm: boolean; dev?: number }
function runReplay(limit: number) {
  const w = new PriceWatch({ ...DEFAULTS, maxDeviation: limit });
  const rows: ReplayRow[] = [];
  let fireAt: number | undefined;
  for (const c of candles as any[]) {
    const t = Number(c.timestamp);
    const v = w.feedRange(t, Number(c.high), Number(c.low));
    rows.push({ t, high: Number(c.high), low: Number(c.low), fire: v.fire, warm: v.fire || v.warm, dev: v.dev });
    if (v.fire && fireAt === undefined) fireAt = t + 60_000 + 15_000;
  }
  return { rows, fireAt };
}

function ReplayPage() {
  const [limit, setLimit] = useState(0.25);
  const [res, setRes] = useState<ReturnType<typeof runReplay>>();
  const box = useRef<HTMLDivElement>(null);
  // run once when the tab opens, with the default limit
  useEffect(() => setRes(runReplay(limit)), []);
  // the interesting minutes are at the end: show them first, the earlier ones are a scroll up
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [res]);
  const trade = Date.parse(evidence.attack_trade.time);
  const borrow = Date.parse(evidence.borrows[0].created_at!);
  const margin = res?.fireAt ? (borrow - res.fireAt) / 1000 : undefined;
  const hm = (ms: number) => new Date(ms).toISOString().slice(11, 19);
  return (
    <section>
      <h2>The real attack, February 2026 (Stellar mainnet data)</h2>
      <table>
        <tbody>
          <tr><td>{hm(trade)} UTC</td><td>A tiny trade: {evidence.attack_trade.base_amount} USTRY for {evidence.attack_trade.counter_amount} USDC. Price {evidence.attack_trade.price?.toFixed(4)} USDC, about 100x normal. <a href={'https://stellar.expert/explorer/public/tx/' + evidence.attack_trade.hash} target="_blank" rel="noreferrer">tx</a></td></tr>
          {evidence.borrows.map((b) => (
            <tr key={b.hash ?? b.label}><td>{b.created_at?.slice(11, 19)} UTC</td><td>{b.label} <a href={'https://stellar.expert/explorer/public/tx/' + b.hash} target="_blank" rel="noreferrer">tx</a></td></tr>
          ))}
          <tr><td>gap</td><td><b>{Math.floor(evidence.gap_attack_trade_to_first_borrow_seconds / 60)} min {evidence.gap_attack_trade_to_first_borrow_seconds % 60} s</b> between the fake price and the first borrow</td></tr>
        </tbody>
      </table>
      <h2>Run the detector on it</h2>
      <p className="muted">This runs the same detector code the watcher uses, in your browser, on the {candles.length} saved minute candles (21 Feb 18:00 to 22 Feb 00:30 UTC). It judges each minute's high and low, not the last price, because the spike reverted within 36 seconds.</p>
      <div className="row">
        <label>Fire if a price is more than <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>{[0.06, 0.1, 0.25, 0.5, 0.9].map((l) => <option key={l} value={l}>{l * 100}%</option>)}</select> from the recent median</label>
        <button onClick={() => setRes(runReplay(limit))}>Run replay</button>
      </div>
      {res && (
        <>
          <p>
            {res.fireAt ? <>Fires on the <b>{new Date(res.fireAt - 75_000).toISOString().slice(11, 16)}</b> candle. Exit submitted by {hm(res.fireAt)} UTC at the latest (end of minute + 15 s, an assumption): <b>{Math.floor(margin! / 60)} min {Math.round(margin! % 60)} s before the first borrow.</b></> : <b>No fire.</b>}
          </p>
          <p className="muted">"Would have fired" is not "would have saved": an exit also needs free cash in the pool at that moment.</p>
          <p className="muted">All {res.rows.length} minutes with trades, oldest first (scroll up for the earlier ones).</p>
          <div className="scroll" ref={box}>
            <table>
              <thead><tr><th>minute (UTC)</th><th>high</th><th>low</th><th>verdict</th></tr></thead>
              <tbody>
                {res.rows.map((r) => (
                  <tr key={r.t} className={r.fire ? 'hot' : ''}>
                    <td>{new Date(r.t).toISOString().slice(0, 16).replace('T', ' ')}</td><td>{r.high.toFixed(4)}</td><td>{r.low.toFixed(4)}</td>
                    <td>{r.fire ? 'FIRE ' + ((r.dev ?? 0) * 100).toFixed(0) + '% from median' : r.warm ? 'ok (' + ((r.dev ?? 0) * 100).toFixed(2) + '% from median)' : 'ok (warming up)'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <CriedWolf />
    </section>
  );
}

// The false-alarm backtest (npm run backtest). Every number comes from data/feb2026/backtest-result.json.
const pct = (x: number, digits = 0) => (x * 100).toFixed(digits) + '%';
const ukDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function CriedWolf() {
  const b = backtest;
  return (
    <>
      <h2>Would it have cried wolf? The {b.quietDays} quiet days before the attack</h2>
      <p className="muted">
        Real {b.pair} daily candles from {ukDay(b.firstQuietDay)} to {ukDay(b.lastQuietDay)} (Stellar mainnet). For each limit:
        on how many quiet days would a price have been further than that from the median (a false alarm), and is the
        attack day ({ukDay(b.attackDay)}) caught? A day's high and low bound every trade of that day.
      </p>
      <table>
        <thead><tr><th>fire if more than</th><th>false-alarm days</th><th>attack caught</th></tr></thead>
        <tbody>
          {b.rows.map((r) => (
            <tr key={r.limit} className={r.limit === b.defaultLimit ? 'chosen' : ''}>
              <td>{pct(r.limit)} from the median{r.limit === b.defaultLimit && <b> (the watcher's default)</b>}</td>
              <td>{r.falseAlarmDays.length}{r.falseAlarmDays.length > 0 && ' (' + r.falseAlarmDays.map(ukDay).join(', ') + ')'}</td>
              <td>{r.caught ? 'yes' : 'NO'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Worst quiet day: <b>{ukDay(b.worstQuietDay)}</b>, a price {pct(b.worstQuietDeviation, 2)} from the median. The attack day:{' '}
        <b>{pct(b.attackDeviation)}</b>.
      </p>
      <p className="muted">One asset, {b.quietDays} days: a small sample. A slow manipulation that stays under the limit would not be caught (see the README's limits).</p>
    </>
  );
}

// ------------------------------------------------------------------ Proof
const repoFile = (path: string) => REPO_URL + '/blob/main/' + path;
function ProofPage() {
  return (
    <section>
      <h2>Proof it works: real transactions on Stellar testnet</h2>
      <p className="muted">
        Each step below is a real testnet transaction from a saved run. <b>tx</b> opens it on stellar.expert;{' '}
        <b>output</b> is the full saved output of the run; <b>record</b> is Horizon's copy of the transaction, kept in the
        repository because Stellar resets its testnet from time to time (then the stellar.expert links stop working).
        A unit test checks that every hash here appears in the output it came from, so none is typed by hand.
        Mocked: the oracle price jump (an admin sets it) and the attacker's delay (a setting). Test money only.
      </p>
      {proof.groups.map((g) => (
        <div key={g.id} className="card">
          <h3>{g.title}</h3>
          <p className="muted">{g.intro}</p>
          <table>
            <tbody>
              {proof.steps.filter((s) => s.group === g.id).map((s) => (
                <tr key={s.hash}>
                  <td className="step"><b>{s.label}</b><br /><code>{s.hash.slice(0, 8)}…</code></td>
                  <td>{s.proves}</td>
                  <td className="links">
                    <a href={txLink(s.hash)} target="_blank" rel="noreferrer">tx</a>{' · '}
                    <a href={repoFile(s.evidence)} target="_blank" rel="noreferrer">output</a>{' · '}
                    <a href={repoFile('docs/evidence/tx-records/' + s.hash + '.json')} target="_blank" rel="noreferrer">record</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <h2>Contract IDs (testnet)</h2>
      <table>
        <tbody>
          {proof.contracts.map((c) => (
            <tr key={c.id}>
              <td>{c.label}</td>
              <td><a href={EXPLORER_CONTRACT + c.id} target="_blank" rel="noreferrer"><code>{short(c.id)}</code></a></td>
              <td className="links"><a href={repoFile(c.source)} target="_blank" rel="noreferrer">source</a></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        More: every row of the README's proof table, with its output file, is in{' '}
        <a href={REPO_URL + '#5-proof-it-works-stellar-testnet'} target="_blank" rel="noreferrer">section 5 of the README</a>.
        To re-check every hash live on Horizon testnet: <code>npm run verify:evidence</code>.
      </p>
    </section>
  );
}

// Always in the page, even when empty: screen readers announce lines added to a live region that already exists.
function Log({ lines }: { lines: string[] }) {
  return (
    <pre className={lines.length ? 'log' : 'log empty'} role="log" aria-live="polite">
      {lines.map((l, i) => {
        const m = l.match(/https:\/\/stellar\.expert\S+/);
        return <div key={i}>{m ? <>{l.slice(0, m.index)}<a href={m[0]} target="_blank" rel="noreferrer">{m[0]}</a>{l.slice(m.index! + m[0].length)}</> : l}</div>;
      })}
    </pre>
  );
}
