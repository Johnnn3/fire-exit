// A tiny rendering helper for the web tests (jsdom): React's own act() and createRoot, no testing library.
// jsdom has no layout, so the browser APIs the pages use only for layout and motion are stubbed here.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

export function stubBrowser() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      value: (query: string) => ({
        matches: false, media: query, onchange: null,
        addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
      }),
    });
  }
  const g = globalThis as Record<string, unknown>;
  g.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
  g.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
  window.scrollTo = (() => {}) as typeof window.scrollTo;
}

export interface Rendered { host: HTMLElement; unmount: () => Promise<void> }

export async function render(node: ReactNode): Promise<Rendered> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  let root!: Root;
  await act(async () => {
    root = createRoot(host);
    root.render(node);
  });
  return {
    host,
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

export async function click(el: Element | null | undefined) {
  if (!el) throw new Error('click: no element');
  await act(async () => (el as HTMLElement).click());
}

/** Runs a callback inside act() and lets effects and animation frames settle. */
export async function settle(fn: () => void = () => {}, ms = 30) {
  await act(async () => {
    fn();
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** The accordion header button whose title contains this text. */
export function header(host: HTMLElement, title: string): HTMLButtonElement {
  const b = [...host.querySelectorAll<HTMLButtonElement>('.acc-btn')].find((x) => x.querySelector('.acc-title')?.textContent?.includes(title));
  if (!b) throw new Error('no accordion titled ' + title);
  return b;
}
