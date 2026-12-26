// @vitest-environment jsdom
// The prerendered HTML (src/entry-server.tsx, used by prerender.mjs at build time) hydrates without a mismatch,
// so the hosted copy paints its content before JavaScript and React takes it over as it is.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import App from '../src/App';
import { render as prerender } from '../src/entry-server';
import { setServerPath } from '../src/router';
import { HERO, PROOF_PAGE } from '../src/content';
import { stubBrowser } from './dom';

beforeAll(stubBrowser);
let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = undefined;
  setServerPath('/');
  history.replaceState(null, '', '/');
});

describe.each([
  ['/', HERO.headline, 'Replay Feb 2026 · Fire Exit (testnet)'],
  ['/proof', PROOF_PAGE.title, 'Proof · Fire Exit (testnet)'],
])('prerendered %s', (path, h1, title) => {
  it('contains the page and its title', () => {
    const out = prerender(path);
    expect(out.title).toBe(title);
    const page = document.createElement('div');
    page.innerHTML = out.html;
    expect(page.querySelector('main h1')!.textContent).toBe(h1); // the text, whatever its markup (an accent word)
    expect(out.html).toContain('Hosted copy: Replay and Proof work here.');
  });

  it('hydrates in the browser with no mismatch', async () => {
    const { html } = prerender(path);
    history.replaceState(null, '', path);
    host = document.createElement('div');
    host.innerHTML = html;
    document.body.appendChild(host);
    const recoverable = vi.fn();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    setServerPath(path);
    await act(async () => {
      root = hydrateRoot(host!, <App hosted />, { onRecoverableError: recoverable });
    });
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(host.querySelector('main h1')!.textContent).toBe(h1);
  });
});
