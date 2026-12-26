// The Proof page: the headline testnet runs from data/testnet-proof.json. Every hash there comes from a saved run;
// test/evidence.test.ts checks each one against its output file and its saved Horizon record.
import { memo, useEffect } from 'react';
import { txLink, EXPLORER_CONTRACT } from '@fire-exit/core/config';
import { REPO_URL } from '../config';
import { Icon } from '../icons';
import { Accordion, Callout, Command, CopyButton, EvidenceLinks, ExtLink, PageBand, Tag, useOpenSet } from '../components';
import { PROOF_PAGE, PROOF_RUNS } from '../content';
import { short } from '../ui';
import proof from '../../../../data/testnet-proof.json';

const repoFile = (path: string) => REPO_URL + '/blob/main/' + path;
const CONTRACTS = 'contracts';
const keys = [...proof.groups.map((g) => g.id), CONTRACTS];
const fragmentOf = (id: string) => (id === CONTRACTS ? CONTRACTS : PROOF_RUNS[id]?.fragment ?? id);

export default function ProofPage() {
  const open = useOpenSet([proof.groups[0].id]);

  // A #fragment (/proof#run-5) opens that run and scrolls to it, on load and when the fragment changes.
  useEffect(() => {
    const apply = () => {
      const f = decodeURIComponent(window.location.hash.slice(1));
      const id = keys.find((k) => fragmentOf(k) === f);
      if (!id) return;
      open.toggle(id, true);
      // scroll once the panel has finished opening (260 ms): before that the page may be too short for the run to
      // reach the top
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      setTimeout(() => document.getElementById(f)?.scrollIntoView(), reduce ? 0 : 300);
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);

  // Opening a run puts its fragment in the address (shareable) without scrolling; closing it removes it.
  const toggle = (id: string, v: boolean) => {
    open.toggle(id, v);
    const f = fragmentOf(id);
    if (v) history.replaceState(null, '', '#' + f);
    else if (window.location.hash === '#' + f) history.replaceState(null, '', window.location.pathname);
  };

  return (
    <>
    <PageBand>
      <div className="row"><Tag kind="testnet">Stellar testnet</Tag></div>
      <h1 tabIndex={-1}>{PROOF_PAGE.title}</h1>
      <p className="lead">{PROOF_PAGE.lead}</p>
    </PageBand>
    <div className="container page">
      <div className="stack-md">
        <div className="two">
          <dl className="terms">
            {PROOF_PAGE.terms.map((t) => (
              <div key={t.term}><dt><b>{t.term}</b></dt><dd>{t.text}</dd></div>
            ))}
          </dl>
          <div className="stack-sm">
            <Callout kind="info" title="Checked by a test">
              <p>{PROOF_PAGE.test}</p>
            </Callout>
            <Callout kind="caution" title={<Tag kind="mocked" />}>
              <p>{PROOF_PAGE.mocked}</p>
            </Callout>
          </div>
        </div>

        <section aria-labelledby="runs-title">
          <div className="proof-tools">
            <h2 id="runs-title">The runs</h2>
            <div className="row">
              <button type="button" className="btn btn-secondary" onClick={() => open.setAll(keys)}>Expand all</button>
              <button type="button" className="btn btn-quiet" onClick={() => { open.setAll([]); if (window.location.hash) history.replaceState(null, '', window.location.pathname); }}>Collapse all</button>
            </div>
          </div>
          {proof.groups.map((g, gi) => {
            const meta = PROOF_RUNS[g.id];
            const steps = proof.steps.filter((s) => s.group === g.id);
            const fail = meta?.outcome === 'fail';
            return (
              <Accordion
                key={g.id}
                id={fragmentOf(g.id)}
                variant={fail ? 'failure' : 'run'}
                level={3}
                open={open.isOpen(g.id)}
                onToggle={(v) => toggle(g.id, v)}
                icon={<span className={'run-num ' + (fail ? 'fail' : 'success')}><Icon name={fail ? 'fail' : 'success'} size={20} /><span className="sr-only">{gi + 1}.</span></span>}
                title={g.title}
                summary={meta?.summary}
                tag={meta && <Tag kind={meta.outcome}>{meta.outcomeText}</Tag>}
                meta={steps.length + (steps.length === 1 ? ' step' : ' steps')}
              >
                <RunBody g={g} />
              </Accordion>
            );
          })}
        </section>

        <Accordion id={CONTRACTS} level={2} title={`Contract IDs (${proof.contracts.length})`} summary="The testnet contracts these runs used, each with its source"
          open={open.isOpen(CONTRACTS)} onToggle={(v) => toggle(CONTRACTS, v)}>
          <Contracts />
        </Accordion>

        <p>
          More: every row of the README's proof table, with its output file, is in{' '}
          <ExtLink href={REPO_URL + '#5-proof-it-works-stellar-testnet'}>section 5 of the README</ExtLink>.
          To re-check every hash live on Horizon testnet: <Command cmd="npm run verify:evidence" />
        </p>
      </div>
    </div>
    </>
  );
}

type Group = (typeof proof.groups)[number];

// The panel contents never change: memo keeps a toggle (or Expand all) from re-rendering every run's steps, so only
// the headers update and the click paints sooner.
const RunBody = memo(function RunBody({ g }: { g: Group }) {
  const meta = PROOF_RUNS[g.id];
  const steps = proof.steps.filter((s) => s.group === g.id);
  return (
    <>
      <p className="run-intro">{g.intro}</p>
      <ol className="rail">
        {steps.map((s, i) => (
          <li key={s.hash}>
            <span className="rail-n" aria-hidden="true">{i + 1}</span>
            <div className="rail-body">
              <h4 className="rail-title">
                {s.label}
                {/\(mocked\)/i.test(s.label) ? <Tag kind="mocked" /> : <Tag kind="testnet" />}
              </h4>
              <div className="rail-hash">
                <code title={s.hash}>{s.hash.slice(0, 8)}…{s.hash.slice(-6)}</code>
                <CopyButton text={s.hash} label={'Copy the transaction hash of ' + s.label + ', ' + (meta?.short ?? g.title)} />
              </div>
              <p className="rail-proves">{s.proves}</p>
              <EvidenceLinks about={s.label + ', ' + (meta?.short ?? g.title)} links={[
                { kind: 'tx', href: txLink(s.hash) },
                { kind: 'output', href: repoFile(s.evidence) },
                { kind: 'record', href: repoFile('docs/evidence/tx-records/' + s.hash + '.json') },
              ]} />
            </div>
          </li>
        ))}
      </ol>
    </>
  );
});

const Contracts = memo(function Contracts() {
  return (
    <ul className="contracts">
      {proof.contracts.map((c) => (
        <li key={c.id}>
          <span>{c.label}</span>
          <span className="c-links">
            <ExtLink href={EXPLORER_CONTRACT + c.id} more={': contract ' + c.label + ' on stellar.expert'}><code>{short(c.id)}</code></ExtLink>
            <CopyButton text={c.id} label={'Copy the contract ID of ' + c.label} />
            <ExtLink href={repoFile(c.source)} more={' of the contract ID of ' + c.label}>source</ExtLink>
          </span>
        </li>
      ))}
    </ul>
  );
});
