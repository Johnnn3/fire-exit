import { lazy, Suspense, useEffect, useRef, useState } from 'react';
// Only the light parts of core here (no Stellar SDK): the Replay and Proof tabs, which the hosted copy opens on,
// load fast. Arm and Status, which need the SDKs and the wallet code, load when their tab is opened.
import { txLink, EXPLORER_CONTRACT } from '@fire-exit/core/config';
import { DEFAULTS } from '@fire-exit/core/detect';
import { febTimelines, minSec, type Candle, type FebEvidence } from '@fire-exit/core/replay';
import { HOSTED_WITHOUT_WATCHER, REPO_URL } from './config';
import type { Wallet } from './wallet';
import { short } from './ui';
import { isCommitHash } from '../commit-label';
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
const ArmPage = lazy(() => import('./ArmPage'));
const StatusPage = lazy(() => import('./StatusPage'));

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
      <Suspense fallback={<p className="muted">Loading...</p>}>
        {page === 'arm' && <ArmPage wallet={wallet} setWallet={setWallet} />}
        {page === 'status' && <StatusPage wallet={wallet} />}
      </Suspense>
      {page === 'replay' && <ReplayPage />}
      {page === 'proof' && <ProofPage />}
      <footer>
        <a href={REPO_URL} target="_blank" rel="noreferrer">GitHub: Johnnn3/fire-exit</a> · Stellar testnet only, unaudited ·
        build{' '}
        {isCommitHash(__COMMIT__) ? <a href={REPO_URL + '/commit/' + __COMMIT__} target="_blank" rel="noreferrer"><code>{__COMMIT__}</code></a> : <code>{__COMMIT__}</code>}
      </footer>
    </div>
  );
}

// ------------------------------------------------------------------ Replay
// The same computation as npm run replay:feb (packages/core/src/replay.ts), on the saved mainnet data.
function runReplay(limit: number) {
  return febTimelines(candles as Candle[], evidence as FebEvidence, { ...DEFAULTS, maxDeviation: limit });
}

const txA = (hash: string) => <a href={'https://stellar.expert/explorer/public/tx/' + hash} target="_blank" rel="noreferrer">tx</a>;

function ReplayPage() {
  const [limit, setLimit] = useState(0.25);
  const [res, setRes] = useState<ReturnType<typeof runReplay>>();
  const box = useRef<HTMLDivElement>(null);
  // run once when the tab opens, with the default limit
  useEffect(() => setRes(runReplay(limit)), []);
  // the interesting minutes are at the end: show them first, the earlier ones are a scroll up
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [res]);
  const t = febTimelines(candles as Candle[], evidence as FebEvidence); // the times, the same at any limit
  const ou = evidence.oracle_update;
  const hm = (ms: number) => new Date(ms).toISOString().slice(11, 19);
  return (
    <section>
      <h2>The real attack, February 2026 (Stellar mainnet data)</h2>
      <table>
        <tbody>
          <tr><td>{hm(t.trade)} UTC</td><td>A tiny trade on the Stellar DEX: {evidence.attack_trade.base_amount} USTRY for {evidence.attack_trade.counter_amount} USDC. Price {evidence.attack_trade.price?.toFixed(4)} USDC, about 100x normal. {txA(evidence.attack_trade.hash)}</td></tr>
          <tr><td>{hm(t.oracleAt)} UTC</td><td>The oracle update: the pool's price becomes about {Math.floor(ou.price_matching_trade.value)} USDC ({ou.price_matching_trade.value.toFixed(4)}, one of the {ou.prices_in_update} prices in this update). The pool reads this oracle. {txA(ou.hash)}</td></tr>
          <tr><td>{hm(t.supplyAt)} UTC</td><td>The attacker supplies collateral to the pool, {t.supplyBeforeBorrowS} s before the first borrow. {txA(evidence.attacker_supply.hash)}</td></tr>
          {evidence.borrows.map((b) => (
            <tr key={b.hash ?? b.label}><td>{b.created_at?.slice(11, 19)} UTC</td><td>{b.label} {b.hash && txA(b.hash)}</td></tr>
          ))}
          <tr><td>gaps</td><td><b>{minSec(t.oracleToFirstBorrowS)}</b> from the oracle update to the first borrow; {minSec(t.tradeToFirstBorrowS)} from the trade to the first borrow</td></tr>
        </tbody>
      </table>
      <p className="muted">Times and hashes were fetched from public mainnet Horizon (scripts/find-feb-borrows.ts, scripts/fetch-oracle-update.ts). The two hashes of the oracle update and the supply come from <a href="https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain" target="_blank" rel="noreferrer">BlockSec's write-up</a>.</p>
      <h2>Run the detector on it</h2>
      <p className="muted">This runs the same detector code the watcher uses, in your browser. The oracle's own price history was not saved, so the detector is fed the {candles.length} saved minute candles of the market (21 Feb 18:00 to 22 Feb 00:30 UTC), which is what the oracle averages, and then the price the oracle published at its update (its averaging window held only the attack trade, per <a href="https://halborn.com/blog/post/explained-the-yieldblox-hack-february-2026" target="_blank" rel="noreferrer">Halborn's write-up</a>).</p>
      <div className="row">
        <label>Fire if a price is more than <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>{[0.06, 0.1, 0.25, 0.5, 0.9].map((l) => <option key={l} value={l}>{l * 100}%</option>)}</select> from the recent median</label>
        <button onClick={() => setRes(runReplay(limit))}>Run replay</button>
      </div>
      {res && (
        <>
          <p>
            <b>What the watcher we built would have done</b> (it reads the pool's oracle):{' '}
            {res.headline.exitBy !== undefined && res.headline.marginS !== undefined
              ? <>fires on the oracle update at {hm(res.oracleAt)}. Exit sent and confirmed by {hm(res.headline.exitBy)} UTC (one 5 s watcher check + 15 s to send and confirm, an assumption): <b>{minSec(res.headline.marginS)} before the first borrow.</b></>
              : <b>No fire.</b>}
          </p>
          <p>
            <b>Upside, not implemented (a next step):</b> a trigger that watched the DEX market itself{' '}
            {res.upside.fireCandle !== undefined && res.upside.exitBy !== undefined && res.upside.marginS !== undefined
              ? <>would fire on the {new Date(res.upside.fireCandle).toISOString().slice(11, 16)} candle; exit by {hm(res.upside.exitBy)} UTC (end of minute + 15 s): {minSec(res.upside.marginS)} before the first borrow.</>
              : <>would not fire.</>}
          </p>
          <p className="muted">"Would have fired" is not "would have saved": an exit also needs free cash in the pool at that moment.</p>
          <p className="muted">All {res.rows.length} market minutes with trades, oldest first (scroll up for the earlier ones).</p>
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
