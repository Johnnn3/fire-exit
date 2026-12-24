// Four routes on the History API: no router library for four pages.
// Deep links work on Vercel through the rewrites in vercel.json (and apps/web/public/vercel.json for a dist-only
// upload). "/" and "/proof" are also prerendered to HTML at build time (apps/web/prerender.mjs).
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

export type Route = 'replay' | 'proof' | 'arm' | 'status';
export const ROUTES: { id: Route; path: string; label: string }[] = [
  { id: 'replay', path: '/', label: 'Replay' },
  { id: 'proof', path: '/proof', label: 'Proof' },
  { id: 'arm', path: '/arm', label: 'Arm' },
  { id: 'status', path: '/status', label: 'Status' },
];

/** The route for a pathname ("/proof", "/proof/"), or undefined for an unknown path. */
export function routeOf(pathname: string): Route | undefined {
  const p = pathname.replace(/\/+$/, '') || '/';
  return ROUTES.find((r) => r.path === p)?.id;
}
export const pathOf = (route: Route) => ROUTES.find((r) => r.id === route)!.path;

/** The browser tab title of each page (also written into the prerendered HTML). */
export function pageTitle(route?: Route) {
  const names: Record<Route, string> = { replay: 'Replay Feb 2026', proof: 'Proof', arm: 'Arm', status: 'Status' };
  return (route ? names[route] + ' · ' : '') + 'Fire Exit (testnet)';
}

// The path React renders when there is no window (the prerender), and the path a prerendered page was made for
// during hydration (main.tsx sets it), so the first client render matches the HTML.
let serverPath = '/';
export function setServerPath(p: string) {
  serverPath = p;
}

const EVENT = 'fire-exit:navigate';
function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(EVENT, onChange);
  };
}
const snapshot = () => window.location.pathname;
const serverSnapshot = () => serverPath;

/** The current pathname; re-renders on navigate(), back and forward. */
export function usePathname(): string {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

/** Go to a path (optionally with a #fragment) without reloading the page. */
export function navigate(to: string) {
  if (to === window.location.pathname + window.location.hash) return;
  window.history.pushState(null, '', to);
  window.dispatchEvent(new Event(EVENT));
}

/** An ordinary link that navigates in the page; modified clicks (new tab, etc.) behave as usual. */
export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  function go(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  }
  return <a href={to} onClick={go} {...rest} />;
}
