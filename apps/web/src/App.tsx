import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
// Only light code here (no Stellar SDK): Replay and Proof, which the hosted copy shows, load fast. Arm and Status,
// which need the SDKs and the wallet code, load when their page is opened.
import { HOSTED_WITHOUT_WATCHER, REPO_URL } from './config';
import type { Wallet } from './wallet';
import { isCommitHash } from '../commit-label';
import { ROUTES, routeOf, usePathname, pageTitle, Link, type Route } from './router';
import { ExitMark, Icon } from './icons';
import { Callout, Command, ExtLink, PageBand, Tag } from './components';
import { APP, HOSTED } from './content';
import ReplayPage from './pages/ReplayPage';
import ProofPage from './pages/ProofPage';

const ArmPage = lazy(() => import('./ArmPage'));
const StatusPage = lazy(() => import('./StatusPage'));

export default function App({ hosted = HOSTED_WITHOUT_WATCHER }: { hosted?: boolean }) {
  const pathname = usePathname();
  const route = routeOf(pathname);
  const [wallet, setWallet] = useState<Wallet | undefined>();
  const first = useRef(true);

  // On a route change (not on the first load): move focus to the new page's heading and start at its top,
  // or at the #fragment it names.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    document.documentElement.classList.add('navigated'); // pages fade in on later navigations, not on first load
    const target = window.location.hash ? document.getElementById(decodeURIComponent(window.location.hash.slice(1))) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
    // Arm and Status load on demand: if the heading is not there yet, focus it as soon as it appears.
    const focusHeading = () => {
      const h = document.querySelector<HTMLElement>('main h1');
      h?.focus({ preventScroll: true });
      return !!h;
    };
    if (focusHeading()) return;
    const main = document.getElementById('main');
    if (!main) return;
    const mo = new MutationObserver(() => { if (focusHeading()) mo.disconnect(); });
    mo.observe(main, { childList: true, subtree: true });
    const stop = setTimeout(() => mo.disconnect(), 10_000);
    return () => { mo.disconnect(); clearTimeout(stop); };
  }, [pathname]);

  useEffect(() => {
    document.title = pageTitle(route);
  }, [route]);

  // Arm and Status show these right under their title band.
  const notice = (wallet?.kind === 'demo' || hosted) && (
    <div>
      {wallet?.kind === 'demo' && (
        <div className="banner-demo">
          <Callout kind="alarm" title="Demo wallet: test money only.">
            <p>The key lives in this browser tab and is thrown away when you close it.</p>
          </Callout>
        </div>
      )}
      {hosted && <HostedNotice variant="panel" />}
    </div>
  );

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <AppBar route={route} />
      {hosted && (route === 'replay' || route === 'proof' || route === undefined) && <HostedNotice variant="bar" />}
      <main id="main" tabIndex={-1}>
        {route === 'replay' && <ReplayPage />}
        {route === 'proof' && <ProofPage />}
        {(route === 'arm' || route === 'status') && (
          <Suspense fallback={<div className="container page"><p className="caption" role="status">Loading the {route === 'arm' ? 'Arm' : 'Status'} page...</p></div>}>
            {route === 'arm' && <ArmPage wallet={wallet} setWallet={setWallet} notice={notice} />}
            {route === 'status' && <StatusPage wallet={wallet} notice={notice} />}
          </Suspense>
        )}
        {route === undefined && <NotFound />}
      </main>
      <Footer />
    </>
  );
}

function AppBar({ route }: { route?: Route }) {
  const nav = useRef<HTMLElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number }>();
  // the 3 px underline slides to the current page's link
  useLayoutEffect(() => {
    const place = () => {
      const a = nav.current?.querySelector<HTMLElement>('a[aria-current="page"]');
      setBar(a ? { x: a.offsetLeft, w: a.offsetWidth } : undefined);
    };
    place();
    const ro = new ResizeObserver(place);
    if (nav.current) ro.observe(nav.current);
    return () => ro.disconnect();
  }, [route]);
  return (
    <header className="appbar">
      <div className="container appbar-in">
        <Link to="/" className="brand" aria-label="Fire Exit, home">
          <ExitMark />
          <span>{APP.name}</span>
        </Link>
        <nav className="nav" aria-label="Pages" ref={nav}>
          {ROUTES.map((r) => (
            <Link key={r.id} to={r.path} aria-current={route === r.id ? 'page' : undefined}>{r.label}</Link>
          ))}
          {bar && <span className="nav-bar" aria-hidden="true" style={{ '--x': bar.x + 'px', '--w': bar.w + 'px' } as CSSProperties} />}
        </nav>
        <div className="appbar-side">
          <Tag kind="success">Testnet</Tag>
          <span className="appbar-gh"><ExtLink href={REPO_URL} more=" repository">GitHub</ExtLink></span>
        </div>
      </div>
    </header>
  );
}

/**
 * The hosted copy cannot reach a watcher (it runs on the user's computer). On Replay and Proof a one-line bar with
 * a "Run it locally" disclosure; on Arm and Status the same explanation, open, next to what it affects.
 */
export function HostedNotice({ variant }: { variant: 'bar' | 'panel' }) {
  const [open, setOpen] = useState(variant === 'panel');
  const more = (
    <div className="hosted-more" id={'hosted-more-' + variant} hidden={!open}>
      <p>{HOSTED.full}</p>
      <div className="hosted-cmds">{HOSTED.commands.map((c) => <Command key={c} cmd={c} />)}</div>
      <p>
        Step by step, with the keys and the watcher: <ExtLink href={REPO_URL + '#4-try-it-live-on-stellar-testnet'}>the README</ExtLink>.
      </p>
    </div>
  );
  const toggle = (
    <button type="button" className="hosted-toggle" aria-expanded={open} aria-controls={'hosted-more-' + variant} onClick={() => setOpen(!open)}>
      {HOSTED.action}
      <Icon name="chevron" />
    </button>
  );
  if (variant === 'panel') {
    return (
      <div className="hosted-panel">
        <Callout kind="caution" icon="terminal" title={<>{HOSTED.bar} {toggle}</>}>
          {more}
        </Callout>
      </div>
    );
  }
  return (
    <aside className="hosted-bar" aria-label="About this hosted copy">
      <div className="container">
        <div className="hosted-bar-in">
          <Icon name="terminal" />
          <span>{HOSTED.bar}</span>
          {toggle}
        </div>
        {more}
      </div>
    </aside>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-in">
        <span className="brand-sm"><ExitMark size={22} />{APP.name}</span>
        <ExtLink href={REPO_URL}>GitHub: Johnnn3/fire-exit</ExtLink>
        <span>Stellar testnet only, unaudited</span>
        <span>
          build{' '}
          {isCommitHash(__COMMIT__)
            ? <a href={REPO_URL + '/commit/' + __COMMIT__} target="_blank" rel="noreferrer"><code>{__COMMIT__}</code></a>
            : <code>{__COMMIT__}</code>}
        </span>
      </div>
    </footer>
  );
}

function NotFound() {
  return (
    <>
      <PageBand>
        <h1 tabIndex={-1}>Page not found</h1>
        <p className="lead">This address is not one of the four pages.</p>
      </PageBand>
      <div className="container page">
        <div className="row">
          {ROUTES.map((r) => <Link key={r.id} className="btn btn-secondary" to={r.path}>{r.label}</Link>)}
        </div>
      </div>
    </>
  );
}
