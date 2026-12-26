// The Replay page: the February 2026 attack, computed in the browser from the saved mainnet data with the same
// code as npm run replay:feb. Numbers, times and hashes come from replayModel (never typed here).
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link } from '../router';
import { ExitMark, Icon } from '../icons';
import { Accordion, Callout, ExtLink, Tag } from '../components';
import { HERO, APP, HOW_IT_WORKS, LIMITS, PROOF_PAGE, fill, type Vars } from '../content';
import {
  replayAt, timelineModel, thresholdResults, catchSentence, excerptRows, keyBacktestRows, backtestVerdict, contentVars,
  candles, evidence, backtest, hms, hm, pct, ukDay, minSec, LIMITS_OFFERED, DEFAULT_LIMIT, WATCHER_TICK_MS, SEND_CONFIRM_MS,
  type Replay, type TimelineEvent,
} from '../replayModel';
import { Timeline, type EventText } from './Timeline';
import { StepArt } from './art';

const BLOCKSEC = 'https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain';
const HALBORN = 'https://halborn.com/blog/post/explained-the-yieldblox-hack-february-2026';
const SECTIONS = [
  { id: 'incident', label: 'Incident' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'detector', label: 'Detector' },
  { id: 'false-alarms', label: 'False alarms' },
  { id: 'limits', label: 'Limits' },
];
/** The small label above a section's title: the section index's own label (decoration: the title says it). */
const Eyebrow = ({ id }: { id: string }) => <p className="eyebrow" aria-hidden="true">{SECTIONS.find((s) => s.id === id)?.label}</p>;
const tick = WATCHER_TICK_MS / 1000;
const send = SEND_CONFIRM_MS / 1000;

export default function ReplayPage() {
  const base = useMemo(() => replayAt(), []);
  const vars = useMemo(() => contentVars(base), [base]);
  const [playToken, setPlayToken] = useState(0);
  const play = () => setPlayToken((t) => t + 1);
  const active = useSectionSpy(SECTIONS.map((s) => s.id));
  return (
    <>
      <div className="hero-band">
        <div className="container"><Hero r={base} /></div>
      </div>
      <div className="container">
      <div className="replay-grid">
        <nav className="toc" aria-label="Sections of this page">
          <ol>
            {SECTIONS.map((s) => (
              <li key={s.id}><a href={'#' + s.id} aria-current={active === s.id ? 'true' : undefined}>{s.label}</a></li>
            ))}
          </ol>
        </nav>
        <div>
          <Incident r={base} playToken={playToken} onPlay={play} />
          <HowItWorks vars={vars} />
          <Detector onPlayTimeline={() => {
            const panel = document.getElementById('incident');
            const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            panel?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
            play();
          }} />
          <CriedWolf />
          <Limits vars={vars} />
        </div>
      </div>
      <ProofCta />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- hero and sign plate
function Hero({ r }: { r: Replay }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById('incident');
    if (!target) return;
    e.preventDefault();
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(null, '', '#incident');
    target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  };
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-tag row"><Tag kind="mocked">{APP.status}</Tag></div>
      <h1 id="hero-title" className="hero-h1" tabIndex={-1}><Headline /></h1>
      <div className="plate-wrap">
        <span className="plate-deco" aria-hidden="true">
          <span className="ring r1" /><span className="ring r2" /><span className="orbit" />
          <span className="dot a" /><span className="dot b" />
        </span>
        <SignPlate r={r} />
      </div>
      <p className="hero-lines">{APP.description} {HERO.lines.join(' ')}</p>
      <div className="hero-actions">
        <a className="btn btn-primary" href="#incident" onClick={go}><Icon name="arrow-down" />{HERO.seeReplay}</a>
        <Link className="btn btn-secondary" to="/proof">{HERO.checkProof}<Icon name="arrow-right" /></Link>
      </div>
      <ul className="hero-trust" aria-label="The three triggers">
        {TRIGGERS.map((t) => <li key={t}><Icon name="check" />{t}</li>)}
      </ul>
    </section>
  );
}

const TRIGGERS = HOW_IT_WORKS.flatMap((s) => s.triggers?.map(([name]) => name) ?? []);

/** The headline, with its accent word in exit green; the text stays exactly HERO.headline. */
function Headline() {
  const at = HERO.headline.indexOf(' ' + HERO.accent + ' ');
  if (at < 0) return <>{HERO.headline}</>;
  const end = at + HERO.accent.length + 2;
  return <>{HERO.headline.slice(0, at + 1)}<span className="accent">{HERO.accent}</span>{HERO.headline.slice(end - 1)}</>;
}

function SignPlate({ r }: { r: Replay }) {
  if (r.headline.marginS === undefined || r.headline.exitBy === undefined) return null;
  return (
    <div className="plate-card" role="group" aria-label="The replay's result">
      <div className="plate">
        <span className="plate-kicker"><Icon name="clock" /> February 2026, in our replay</span>
        <span className="plate-number">{minSec(r.headline.marginS)}</span>
        <p className="plate-meaning">before the first borrow, in our replay.</p>
        <p className="plate-times">exit confirmed {hms(r.headline.exitBy)} UTC · first borrow {hms(r.firstBorrow)} UTC</p>
      </div>
      <p className="plate-caveat">
        <Icon name="caution" />
        <span>"Would have fired" is not "would have saved". The {send} s to send and confirm is an assumption.</span>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- the incident panel
function Incident({ r, playToken, onPlay }: { r: Replay; playToken: number; onPlay: () => void }) {
  const ou = evidence.oracle_update;
  const at = evidence.attack_trade;
  const ledger = (i: number) => evidence.borrows[i]?.ledger?.toLocaleString('en-GB');
  const texts: Record<TimelineEvent['id'], EventText> = {
    trade: {
      sentence: <>A tiny trade on the Stellar DEX: {at.base_amount} USTRY for {at.counter_amount} USDC. Price {at.price?.toFixed(4)} USDC, about 100x normal.</>,
      tag: <Tag kind="mainnet" />, linkName: 'fake trade',
    },
    notbuilt: {
      sentence: r.upside.fireCandle !== undefined && r.upside.exitBy !== undefined && r.upside.marginS !== undefined
        ? <>A trigger that watched the DEX market itself would fire on the {hm(r.upside.fireCandle)} candle; exit by {hms(r.upside.exitBy)} UTC (end of minute + {send} s): {minSec(r.upside.marginS)} before the first borrow. Not implemented: a next step.</>
        : <>A trigger on the DEX market itself would not fire. Not implemented.</>,
      tag: <Tag kind="notbuilt" />, linkName: 'DEX-market trigger',
    },
    oracle: {
      sentence: <>The oracle update: the pool's price becomes about {Math.floor(ou.price_matching_trade.value)} USDC ({ou.price_matching_trade.value.toFixed(4)}, one of the {ou.prices_in_update} prices in this update). The pool reads this oracle.</>,
      tag: <Tag kind="mainnet" />, linkName: 'oracle update',
    },
    exit: {
      sentence: r.headline.exitBy !== undefined && r.headline.marginS !== undefined
        ? <>What the watcher we built would have done: it fires on the oracle update; one {tick} s watcher check + {send} s to send and confirm (an assumption) puts the confirmed exit at {hms(r.headline.exitBy)} UTC, {minSec(r.headline.marginS)} before the first borrow.</>
        : <>No fire.</>,
      tag: <Tag kind="assumption">Replay assumption</Tag>, linkName: 'exit',
    },
    supply: {
      sentence: <>The attacker supplies collateral to the pool, {r.supplyBeforeBorrowS} s before the first borrow.</>,
      tag: <Tag kind="mainnet" />, linkName: "attacker's supply",
    },
    borrow1: { sentence: <>The first borrow against the fake price (ledger {ledger(0)}).</>, tag: <Tag kind="mainnet" />, linkName: 'first borrow' },
    borrow2: { sentence: <>The second borrow (ledger {ledger(1)}).</>, tag: <Tag kind="mainnet" />, linkName: 'second borrow' },
  };
  return (
    <section id="incident" className="incident" aria-labelledby="incident-title">
      <div className="incident-head">
        <div className="row"><Tag kind="mainnet" /></div>
        <h2 id="incident-title" tabIndex={-1}>The real attack, February 2026 (Stellar mainnet data)</h2>
        <p className="caption">To scale, {hm(timelineModel(r).start)} to {hms(timelineModel(r).end)} UTC on 22 February 2026. Select a marker for its transaction.</p>
      </div>
      <Timeline r={r} texts={texts} playToken={playToken} onPlay={onPlay} />
      <div className="tl-gaps">
        <p><b>{minSec(r.oracleToFirstBorrowS)}</b> from the oracle update to the first borrow</p>
        <p><b>{minSec(r.tradeToFirstBorrowS)}</b> from the trade to the first borrow</p>
      </div>
      <p className="caption provenance">
        Times and hashes were fetched from public mainnet Horizon (scripts/find-feb-borrows.ts, scripts/fetch-oracle-update.ts).
        The two hashes of the oracle update and the supply come from <ExtLink href={BLOCKSEC}>BlockSec's write-up</ExtLink>.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- how it works
function HowItWorks({ vars }: { vars: Vars }) {
  return (
    <section id="how-it-works" className="section" aria-labelledby="how-title">
      <div className="section-head">
        <Eyebrow id="how-it-works" />
        <h2 id="how-title" tabIndex={-1}>How it works: arm, watch, fire</h2>
      </div>
      <ol className="steps3">
        {HOW_IT_WORKS.map((s, i) => (
          <li key={s.title}>
            <div className="step-body">
              <div className="step-top">
                <span className="step-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <ExitArrow />
              </div>
              <h3>{s.title}</h3>
              <p><b>{fill(s.lead, vars)}</b>{fill(s.text, vars)}</p>
              {s.triggers && (
                <ul>
                  {s.triggers.map(([name, what]) => <li key={name}><b>{name}</b>: {fill(what, vars)}</li>)}
                </ul>
              )}
              {s.note && <p>{s.note}</p>}
            </div>
            <div className={'step-art art-' + s.title.toLowerCase()}>
              <StepArt kind={s.title.toLowerCase() as 'arm' | 'watch' | 'fire'} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------- the detector
function Detector({ onPlayTimeline }: { onPlayTimeline: () => void }) {
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const res = useMemo(() => replayAt(limit), [limit]);
  const results = useMemo(() => thresholdResults(), []);
  const catchLine = catchSentence(results);
  const [feedOpen, setFeedOpen] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const h = res.headline;
  const u = res.upside;
  const excerpt = excerptRows(res.rows);
  const announce = (h.exitBy !== undefined && h.marginS !== undefined
    ? `At ${pct(limit)}: fires on the oracle update; exit confirmed ${minSec(h.marginS)} before the first borrow.`
    : `At ${pct(limit)}: no fire.`) + ' ' + catchLine;
  return (
    <section id="detector" className="section" aria-labelledby="detector-title">
      <div className="section-head">
        <Eyebrow id="detector" />
        <h2 id="detector-title" tabIndex={-1}>Run the detector on it</h2>
        <p className="prose">This runs the same detector code the watcher uses, in your browser, on the saved mainnet data. Pick a limit: the result is recomputed at once.</p>
      </div>
      <fieldset className="seg">
        <legend>Fire if a price is more than this far from the recent median</legend>
        <div className="seg-opts">
          {LIMITS_OFFERED.map((l) => (
            <label key={l}>
              <input type="radio" name="limit" value={l} checked={limit === l} onChange={() => setLimit(l)} />
              {pct(l)}
            </label>
          ))}
        </div>
        <p className="caption seg-note">{pct(DEFAULT_LIMIT)} is the watcher's default.</p>
      </fieldset>
      <p className="catch"><Icon name="success" size={20} />{catchLine}</p>
      <p className="sr-only" aria-live="polite">{announce}</p>

      <div className="result-grid">
        <div className="result main">
          <div className="result-head">
            <h3>What the watcher we built would have done</h3>
            <Tag kind="assumption" />
          </div>
          {h.exitBy !== undefined && h.marginS !== undefined ? (
            <>
              <p className="result-big">{minSec(h.marginS)} <span className="caption">before the first borrow</span></p>
              <p>It reads the pool's oracle: it fires on the oracle update at {hms(res.oracleAt)} UTC. Exit sent and confirmed by {hms(h.exitBy)} UTC (one {tick} s watcher check + {send} s to send and confirm, an assumption).</p>
            </>
          ) : <p className="result-big">No fire.</p>}
        </div>
        <div className="result notbuilt">
          <div className="result-head">
            <h3>Upside, not implemented (a next step)</h3>
            <Tag kind="notbuilt" />
          </div>
          {u.fireCandle !== undefined && u.exitBy !== undefined && u.marginS !== undefined ? (
            <>
              <p className="result-big">{minSec(u.marginS)}</p>
              <p>A trigger that watched the DEX market itself would fire on the {hm(u.fireCandle)} candle; exit by {hms(u.exitBy)} UTC (end of minute + {send} s): {minSec(u.marginS)} before the first borrow.</p>
            </>
          ) : <p>A trigger that watched the DEX market itself would not fire.</p>}
        </div>
      </div>
      <div className="stack-md" style={{ marginTop: 'var(--s5)' }}>
        <Callout kind="caution" title={'"Would have fired" is not "would have saved"'}>
          <p>An exit also needs free cash in the pool at that moment.</p>
        </Callout>
        <div className="row">
          <button type="button" className="btn btn-secondary" onClick={onPlayTimeline}><Icon name="play" /> Run replay on the timeline</button>
        </div>
        <Accordion title="How the detector is fed" summary="The data, and where it comes from" open={feedOpen} onToggle={setFeedOpen}>
          <p className="prose">
            The oracle's own price history was not saved, so the detector is fed the {candles.length} saved minute
            candles of the market (21 Feb 18:00 to 22 Feb 00:30 UTC), which is what the oracle averages, and then the
            price the oracle published at its update (its averaging window held only the attack trade, per{' '}
            <ExtLink href={HALBORN}>Halborn's write-up</ExtLink>). It judges each minute's high and low, not the last price.
          </p>
          <p className="prose">Scripts: scripts/replay-feb.ts (npm run replay:feb), with the data fetched by scripts/fetch-feb.ts, scripts/find-feb-borrows.ts and scripts/fetch-oracle-update.ts.</p>
        </Accordion>
        <MarketTable rows={excerpt} caption={`Market minutes around the attack (${excerpt.length} of the ${res.rows.length} market minutes)`} />
        <Accordion title={`All ${res.rows.length} market minutes`} summary="Every minute with trades, oldest first" open={allOpen} onToggle={setAllOpen}>
          <MarketTable rows={res.rows} caption={`All ${res.rows.length} market minutes with trades (UTC)`} sticky />
        </Accordion>
      </div>
    </section>
  );
}

function MarketTable({ rows, caption, sticky }: { rows: Replay['rows']; caption: string; sticky?: boolean }) {
  return (
    <div className="table-wrap">
      <table className={'stack' + (sticky ? ' sticky-head' : '')}>
        <caption className="sr-only">{caption}</caption>
        <thead><tr><th scope="col">Minute (UTC)</th><th scope="col" className="num">High</th><th scope="col" className="num">Low</th><th scope="col">Verdict</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.t} className={r.fire ? 'fire' : ''}>
              <td data-label="Minute (UTC)" className="mono">{new Date(r.t).toISOString().slice(0, 16).replace('T', ' ')}</td>
              <td data-label="High" className="num">{r.high.toFixed(4)}</td>
              <td data-label="Low" className="num">{r.low.toFixed(4)}</td>
              <td data-label="Verdict">
                {r.fire
                  ? <span className="verdict"><Icon name="caution" />FIRE {((r.dev ?? 0) * 100).toFixed(0)}% from median</span>
                  : r.warm ? 'ok (' + ((r.dev ?? 0) * 100).toFixed(2) + '% from median)' : 'ok (warming up)'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- the false-alarm backtest
function CriedWolf() {
  const b = backtest;
  const [open, setOpen] = useState(false);
  return (
    <section id="false-alarms" className="section" aria-labelledby="wolf-title">
      <div className="section-head">
        <Eyebrow id="false-alarms" />
        <div className="tags"><Tag kind="mainnet" /></div>
        <h2 id="wolf-title" tabIndex={-1}>Would it have cried wolf? The {b.quietDays} quiet days before the attack</h2>
        <p className="catch" style={{ marginTop: 0 }}><Icon name="success" size={20} />{backtestVerdict()}</p>
        <p className="prose">
          Real {b.pair} daily candles from {ukDay(b.firstQuietDay)} to {ukDay(b.lastQuietDay)} (Stellar mainnet). For each limit:
          on how many quiet days would a price have been further than that from the median (a false alarm), and is the
          attack day ({ukDay(b.attackDay)}) caught? A day's high and low bound every trade of that day.
        </p>
      </div>
      <div className="stack-md">
        <BacktestTable rows={keyBacktestRows()} caption="Three limits: the last with a false alarm, the first without, and the default" />
        <Accordion title={`All ${b.rows.length} thresholds`} summary="False-alarm days and the attack day, for every limit tested" open={open} onToggle={setOpen}>
          <BacktestTable rows={b.rows} caption={`All ${b.rows.length} limits`} />
        </Accordion>
        <p>Worst quiet day: <b>{ukDay(b.worstQuietDay)}</b>, a price {pct(b.worstQuietDeviation, 2)} from the median. The attack day: <b>{pct(b.attackDeviation)}</b>.</p>
        <Callout kind="caution" title="A small sample">
          <p>One asset, {b.quietDays} days: a small sample. A slow manipulation that stays under the limit would not be caught (see the limits below).</p>
        </Callout>
      </div>
    </section>
  );
}

function BacktestTable({ rows, caption }: { rows: typeof backtest.rows; caption: string }) {
  return (
    <div className="table-wrap">
      <table className="stack">
        <caption className="sr-only">{caption}</caption>
        <thead><tr><th scope="col">Fire if more than</th><th scope="col" className="num">False-alarm days</th><th scope="col">Attack caught</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.limit} className={r.limit === backtest.defaultLimit ? 'chosen' : ''}>
              <td data-label="Fire if more than">{pct(r.limit)} from the median{r.limit === backtest.defaultLimit && <b> (the watcher's default)</b>}</td>
              <td data-label="False-alarm days" className="num">{r.falseAlarmDays.length}{r.falseAlarmDays.length > 0 && ' (' + r.falseAlarmDays.map(ukDay).join(', ') + ')'}</td>
              <td data-label="Attack caught">{r.caught ? <span className="verdict"><Icon name="success" />yes</span> : <span className="verdict err"><Icon name="fail" />NO</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- limits
function Limits({ vars }: { vars: Vars }) {
  return (
    <section id="limits" className="section" aria-labelledby="limits-title">
      <div className="section-head">
        <Eyebrow id="limits" />
        <h2 id="limits-title" tabIndex={-1}>What it cannot do</h2>
        <p className="prose">The limits, as the README states them.</p>
      </div>
      <ul className="limits">
        {LIMITS.map((l) => (
          <li key={l.lead}>
            <Icon name="caution" />
            <span><b>{fill(l.lead, vars)}</b><span className="txt">{fill(l.text, vars)}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- the way to the proof
function ProofCta() {
  return (
    <section className="cta" aria-labelledby="cta-title">
      <div className="cta-text">
        <h2 id="cta-title">{PROOF_PAGE.title}</h2>
        <p>{PROOF_PAGE.lead}</p>
        <Link className="btn btn-primary" to="/proof">{HERO.checkProof}<Icon name="arrow-right" /></Link>
      </div>
      <div className="cta-art" aria-hidden="true">
        <span className="ring r2" /><span className="ring" />
        <ExitMark size={88} />
      </div>
    </section>
  );
}

/** A small arrow leaving to the right: the mark on each "How it works" card (decoration). */
function ExitArrow() {
  return (
    <svg className="step-mark" width="28" height="16" viewBox="0 0 28 16" aria-hidden="true" focusable="false">
      <path d="M2 8h20M16 2l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---------------------------------------------------------------- the section index
/** The id of the section nearest the top of the screen. */
function useSectionSpy(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  const seen = useRef(new Map<string, number>());
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.current.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : Infinity);
      const visible = ids.filter((id) => (seen.current.get(id) ?? Infinity) !== Infinity);
      if (visible.length) setActive(visible[0]);
    }, { rootMargin: '-80px 0px -55% 0px' });
    for (const id of ids) { const el = document.getElementById(id); if (el) io.observe(el); }
    return () => io.disconnect();
  }, []);
  return active;
}
