// @vitest-environment jsdom
// The app shell: deep links, back and forward, focus on route change, and the hosted notice in each mode.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App, { HostedNotice } from '../src/App';
import { HERO, HOSTED, PROOF_PAGE } from '../src/content';
import { click, render, settle, stubBrowser, type Rendered } from './dom';

beforeAll(stubBrowser);
let view: Rendered | undefined;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  history.replaceState(null, '', '/');
});

async function at(path: string, hosted: boolean) {
  history.replaceState(null, '', path);
  view = await render(<App hosted={hosted} />);
  await settle();
  return view.host;
}
const h1 = (host: HTMLElement) => host.querySelector('main h1')?.textContent;
const navLink = (host: HTMLElement, label: string) => [...host.querySelectorAll<HTMLAnchorElement>('.nav a')].find((a) => a.textContent === label)!;

describe('deep links', () => {
  it('/ opens the Replay page', async () => {
    const host = await at('/', true);
    expect(h1(host)).toBe(HERO.headline);
    expect(navLink(host, 'Replay').getAttribute('aria-current')).toBe('page');
  });

  it('/proof opens the Proof page directly', async () => {
    const host = await at('/proof', true);
    expect(h1(host)).toBe(PROOF_PAGE.title);
    expect(navLink(host, 'Proof').getAttribute('aria-current')).toBe('page');
    expect(navLink(host, 'Replay').hasAttribute('aria-current')).toBe(false);
    expect(document.title).toBe('Proof · Fire Exit (testnet)');
  });

  it('an unknown path says so and links to the four pages', async () => {
    const host = await at('/nope', true);
    expect(h1(host)).toBe('Page not found');
    expect(host.querySelectorAll('main .btn')).toHaveLength(4);
  });

  it('a nav link changes the page without a reload, moves focus to its heading, and back returns', async () => {
    const host = await at('/', true);
    await click(navLink(host, 'Proof'));
    await settle();
    expect(location.pathname).toBe('/proof');
    expect(h1(host)).toBe(PROOF_PAGE.title);
    expect(document.activeElement).toBe(host.querySelector('main h1'));
    await settle(() => {
      history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(h1(host)).toBe(HERO.headline);
  });
});

describe('the hosted notice', () => {
  it('hosted, on Replay: one line, collapsed; "Run it locally" opens the full text and commands', async () => {
    const host = await at('/', true);
    const bar = host.querySelector('.hosted-bar')!;
    expect(bar.textContent).toContain(HOSTED.bar);
    const toggle = bar.querySelector<HTMLButtonElement>('.hosted-toggle')!;
    const more = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(more.hidden).toBe(true);
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(more.hidden).toBe(false);
    expect(more.textContent).toContain(HOSTED.full);
    for (const c of HOSTED.commands) expect(more.textContent).toContain(c);
  });

  it('hosted, on Proof: the same one-line bar', async () => {
    const host = await at('/proof', true);
    expect(host.querySelector('.hosted-bar')).not.toBeNull();
  });

  it('hosted, on Arm and Status: expanded from the start', async () => {
    view = await render(<HostedNotice variant="panel" />);
    const toggle = view.host.querySelector<HTMLButtonElement>('.hosted-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)!.hidden).toBe(false);
  });

  it('local (the watcher can be reached): no notice at all', async () => {
    const host = await at('/', false);
    expect(host.querySelector('.hosted-bar')).toBeNull();
    expect(host.textContent).not.toContain(HOSTED.action);
  });
});
