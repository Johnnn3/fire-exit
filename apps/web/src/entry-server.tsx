// Build-time only: renders a page to HTML for apps/web/prerender.mjs. The prerendered pages are the hosted copy's
// (no watcher), so they paint before any JavaScript runs; main.tsx then hydrates them.
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import App from './App';
import { setServerPath, routeOf, pageTitle } from './router';

export function render(path: string): { html: string; title: string } {
  setServerPath(path);
  const html = renderToString(
    <StrictMode>
      <App hosted />
    </StrictMode>,
  );
  return { html, title: pageTitle(routeOf(path)) };
}
