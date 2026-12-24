// The page copy in apps/web/src/content.ts is taken from the README, not rewritten: these tests fail if the two drift.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP, HERO, HOW_IT_WORKS, LIMITS, PROOF_PAGE, PROOF_RUNS, fill } from '../src/content';
import { contentVars } from '../src/replayModel';
import proof from '../../../data/testnet-proof.json';

const read = (p: string) => readFileSync(new URL('../../../' + p, import.meta.url), 'utf8');
/** README text with markdown removed: links to their text, no emphasis or code marks, one space between words. */
const plain = (md: string) => md
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/[*`]/g, '')
  .replace(/^\s*(?:- |\d+\. )/gm, ' ')
  .replace(/\s+/g, ' ');
const README = plain(read('README.md'));
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
const vars = contentVars();

describe('page copy matches the README', () => {
  it('fills every placeholder from the data (no {name} left)', () => {
    for (const l of LIMITS) expect(fill(l.lead + l.text, vars)).not.toMatch(/\{\w+\}/);
    for (const s of HOW_IT_WORKS) expect(fill(s.lead + s.text, vars)).not.toMatch(/\{\w+\}/);
  });

  it.each(LIMITS.map((l) => [l.lead, l] as const))('limit "%s" is in README section 7, word for word', (_lead, l) => {
    expect(README).toContain(norm(fill(l.lead + l.text, vars)));
  });

  it('has all 14 points of README section 7', () => {
    const section = read('README.md').split('## 7. Limits (honest)')[1].split('\n## ')[0];
    expect(section.match(/^- \*\*/gm)).toHaveLength(LIMITS.length);
  });

  it.each(HOW_IT_WORKS.map((s) => [s.title, s] as const))('how it works, "%s", is in README section 2', (_t, s) => {
    expect(README).toContain(norm(fill(s.lead + s.text, vars)));
    for (const [name, text] of s.triggers ?? []) expect(README).toContain(norm(name + ': ' + fill(text, vars)));
  });

  it('the hero lines are the README introduction', () => {
    expect(README).toContain(HERO.lines.join(' '));
  });

  it('the one-line description is the one the page has always used', () => {
    expect(read('apps/web/index.html')).toContain(norm(APP.description));
  });
});

describe('Proof run summaries', () => {
  it('cover exactly the runs in data/testnet-proof.json, each with its own fragment', () => {
    expect(Object.keys(PROOF_RUNS).sort()).toEqual(proof.groups.map((g) => g.id).sort());
    const fragments = Object.values(PROOF_RUNS).map((r) => r.fragment);
    expect(new Set(fragments).size).toBe(fragments.length);
  });

  it('mark only run 5 as a failure, as the data does', () => {
    const failed = Object.entries(PROOF_RUNS).filter(([, r]) => r.outcome === 'fail').map(([id]) => id);
    expect(failed).toEqual(['run5']);
    expect(proof.groups.find((g) => g.id === 'run5')!.title).toMatch(/failure case/);
  });

  it('keeps every sentence of the old Proof introduction', () => {
    const intro = [PROOF_PAGE.lead, ...PROOF_PAGE.terms.map((t) => t.term + ' ' + t.text), PROOF_PAGE.test, 'Mocked: ' + PROOF_PAGE.mocked].join(' ');
    for (const word of ['stellar.expert', 'saved output', "Horizon's copy", 'none is typed by hand', 'admin sets it', 'Test money only']) {
      expect(intro).toContain(word);
    }
  });
});
