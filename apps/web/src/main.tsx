import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App';
import { HOSTED_WITHOUT_WATCHER } from './config';
import { routeOf, setServerPath } from './router';
// Self-hosted fonts (SIL OFL 1.1), latin subset only: three woff2 files, see fonts/fonts.css.
import './fonts/fonts.css';
import './styles.css';

const root = document.getElementById('root')!;
const app = (
  <StrictMode>
    <App />
  </StrictMode>
);
// "/" and "/proof" arrive prerendered for the hosted copy (prerender.mjs). Hydrate that HTML when it is the page
// in the address bar and this is the hosted copy; otherwise (another route through the rewrite, a local run, the
// dev server) render from scratch.
const prerendered = root.dataset.path;
if (prerendered !== undefined && HOSTED_WITHOUT_WATCHER && routeOf(prerendered) === routeOf(window.location.pathname)) {
  setServerPath(prerendered);
  hydrateRoot(root, app);
} else {
  root.textContent = '';
  createRoot(root).render(app);
}
root.style.visibility = '';
