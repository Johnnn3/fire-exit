// @vitest-environment jsdom
// The Proof page's accordions: toggle, several open at once, keyboard reachability, Expand/Collapse all,
// and #fragments that open a run (on load and on hashchange) and put its fragment in the address.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ProofPage from '../src/pages/ProofPage';
import proof from '../../../data/testnet-proof.json';
import { click, header, render, settle, stubBrowser, type Rendered } from './dom';

beforeAll(stubBrowser);
let view: Rendered | undefined;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  history.replaceState(null, '', '/');
});

async function open(path = '/proof') {
  history.replaceState(null, '', path);
  view = await render(<ProofPage />);
  await settle();
  return view.host;
}
const expanded = (b: HTMLButtonElement) => b.getAttribute('aria-expanded') === 'true';

describe('Proof page accordions', () => {
  it('renders one accordion per run plus the contracts, with only the first run open', async () => {
    const host = await open();
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('.acc-btn')];
    expect(buttons).toHaveLength(proof.groups.length + 1);
    expect(buttons.map(expanded)).toEqual([true, false, false, false, false, false]);
    expect(header(host, 'Contract IDs (9)')).toBeTruthy();
  });

  it('each header is a native button inside a heading, wired to its panel', async () => {
    const host = await open();
    for (const b of host.querySelectorAll<HTMLButtonElement>('.acc-btn')) {
      expect(b.tagName).toBe('BUTTON');
      expect(b.type).toBe('button');
      expect(b.parentElement!.tagName).toMatch(/^H[2-4]$/);
      const panel = document.getElementById(b.getAttribute('aria-controls')!)!;
      expect(panel.getAttribute('role')).toBe('region');
      expect(panel.getAttribute('aria-labelledby')).toBe(b.id);
      // a closed panel is out of the tab order and hidden from assistive technology
      expect(panel.hasAttribute('inert')).toBe(!expanded(b));
    }
  });

  it('is reachable by keyboard: headers take focus (Enter and Space work on a native button)', async () => {
    const host = await open();
    const b = header(host, 'Attack demo run 6');
    b.focus();
    expect(document.activeElement).toBe(b);
    // links inside a closed panel are inert, so Tab skips them
    const panel = document.getElementById(b.getAttribute('aria-controls')!)!;
    expect(panel.closest('[inert]')).not.toBeNull();
  });

  it('toggles a run and keeps others open (several can be open at once)', async () => {
    const host = await open();
    const c = header(host, 'Check C');
    const r6 = header(host, 'Attack demo run 6');
    await click(r6);
    expect(expanded(r6)).toBe(true);
    expect(expanded(c)).toBe(true);
    expect(location.hash).toBe('#run-6');
    await click(r6);
    expect(expanded(r6)).toBe(false);
    expect(expanded(c)).toBe(true);
    expect(location.hash).toBe('');
  });

  it('does not scroll on a normal toggle', async () => {
    const host = await open();
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView');
    await click(header(host, 'PoolStatus trigger'));
    await settle();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('Expand all opens every accordion; Collapse all closes them', async () => {
    const host = await open();
    const all = () => [...host.querySelectorAll<HTMLButtonElement>('.acc-btn')].map(expanded);
    await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Expand all'));
    expect(all().every(Boolean)).toBe(true);
    await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Collapse all'));
    expect(all().some(Boolean)).toBe(false);
  });

  it('opens and scrolls to the run a link names: /proof#run-5', async () => {
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView');
    const host = await open('/proof#run-5');
    expect(expanded(header(host, 'The failure case: run 5'))).toBe(true);
    await settle(() => {}, 350); // the scroll waits for the panel to open
    expect(spy.mock.contexts.some((el) => (el as Element).id === 'run-5')).toBe(true);
    spy.mockRestore();
  });

  it('opens a run when the fragment changes on the same page (hashchange)', async () => {
    const host = await open();
    expect(expanded(header(host, 'Contract IDs'))).toBe(false);
    await settle(() => {
      history.replaceState(null, '', '/proof#contracts');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(expanded(header(host, 'Contract IDs'))).toBe(true);
  });

  it('shows the run outcome as a word and every step count', async () => {
    const host = await open();
    const r5 = header(host, 'The failure case: run 5');
    expect(r5.textContent).toContain('Failed to exit');
    expect(r5.textContent).toContain('2 steps');
    expect(header(host, 'Check C').textContent).toContain('Exit succeeded');
  });

  it('links every step to its transaction, saved output and Horizon record', async () => {
    const host = await open();
    await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Expand all'));
    const hrefs = [...host.querySelectorAll<HTMLAnchorElement>('a[href]')].map((a) => a.href);
    for (const s of proof.steps) {
      expect(hrefs.some((h) => h.endsWith('/tx/' + s.hash))).toBe(true);
      expect(hrefs.some((h) => h.endsWith('/blob/main/' + s.evidence))).toBe(true);
      expect(hrefs.some((h) => h.endsWith('/blob/main/docs/evidence/tx-records/' + s.hash + '.json'))).toBe(true);
    }
    for (const c of proof.contracts) expect(hrefs.some((h) => h.endsWith(c.id))).toBe(true);
  });
});
