// Shared building blocks, built once and reused: provenance tags, callouts, copy buttons, evidence links,
// accordions, readouts and empty states. No Stellar SDK here (the Replay and Proof pages import this).
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

// ---------------------------------------------------------------- tags
export type TagKind = 'mainnet' | 'testnet' | 'mocked' | 'assumption' | 'notbuilt' | 'success' | 'fail' | 'neutral';
const TAG_ICON: Record<TagKind, IconName> = {
  mainnet: 'globe', testnet: 'beaker', mocked: 'beaker', assumption: 'assume', notbuilt: 'notbuilt', success: 'success', fail: 'fail', neutral: 'info',
};
const TAG_TEXT: Partial<Record<TagKind, string>> = {
  mainnet: 'Mainnet data', testnet: 'Testnet transaction', mocked: 'Mocked', assumption: 'Assumption', notbuilt: 'Not implemented',
};
/** A provenance or state label: always a word and an icon, never colour alone. */
export function Tag({ kind, children }: { kind: TagKind; children?: ReactNode }) {
  return (
    <span className={'tag tag-' + kind}>
      <Icon name={TAG_ICON[kind]} />
      <span>{children ?? TAG_TEXT[kind]}</span>
    </span>
  );
}

// ---------------------------------------------------------------- callouts
export function Callout({ kind, title, children, icon }: { kind: 'caution' | 'alarm' | 'exit' | 'info'; title?: ReactNode; children: ReactNode; icon?: IconName }) {
  const name = icon ?? ({ caution: 'caution', alarm: 'fail', exit: 'success', info: 'info' } as const)[kind];
  return (
    <div className={'callout callout-' + kind}>
      <Icon name={name} size={20} />
      <div>
        {title && <p className="callout-title">{title}</p>}
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- copy
/** Copies a text; the icon turns into a check with "Copied" for 1.5 s, announced politely. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // older browsers or a blocked clipboard: select-and-copy fallback
      const t = document.createElement('textarea');
      t.value = text;
      t.setAttribute('readonly', '');
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 1500);
  }
  return (
    <button type="button" className={'copy' + (done ? ' done' : '')} onClick={copy} aria-label={done ? 'Copied' : label}>
      <Icon name={done ? 'check' : 'copy'} />
      <span className="copy-text" aria-live="polite">{done ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

/** A command in monospace with its copy button. */
export function Command({ cmd }: { cmd: string }) {
  return (
    <span className="cmd">
      <code>{cmd}</code>
      <CopyButton text={cmd} label={'Copy the command ' + cmd} />
    </span>
  );
}

// ---------------------------------------------------------------- links
/**
 * An external link; opens in a new tab. `more` adds words for screen readers right after the visible text, so the
 * accessible name always starts with what is on screen (WCAG 2.5.3, label in name).
 */
export function ExtLink({ href, children, more }: { href: string; children: ReactNode; more?: string }) {
  return (
    <a className="ext" href={href} target="_blank" rel="noreferrer">
      {children}
      <span className="sr-only">{more ?? ''} (opens in a new tab)</span>
      <Icon name="external" />
    </a>
  );
}

/** The three evidence links of a testnet step: tx, output and record, each with a distinct accessible name. */
export function EvidenceLinks({ links, about }: { links: { kind: 'tx' | 'output' | 'record' | 'source' | 'contract'; href: string }[]; about: string }) {
  const NAMES = { tx: 'transaction', output: 'saved output', record: 'Horizon record', source: 'source', contract: 'contract' } as const;
  return (
    <span className="evidence">
      {links.map((l) => (
        <ExtLink key={l.kind} href={l.href} more={': ' + NAMES[l.kind] + ' for ' + about}>{l.kind}</ExtLink>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------- page band
/** The dark band at the top of a page, holding its tag, title and lead. */
export function PageBand({ children }: { children: ReactNode }) {
  return (
    <div className="page-band">
      <div className="container">
        <div className="page-head">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- accordion
/**
 * A disclosure: the header is one button inside a heading, with aria-expanded and aria-controls. A closed panel is
 * inert (out of the tab order and hidden from assistive technology) while its height animates. Several can be
 * open at once: each one keeps its own state.
 */
export function Accordion({
  id, title, summary, tag, meta, icon, open, onToggle, variant = 'standard', level = 3, children,
}: {
  id?: string;
  title: ReactNode;
  summary?: ReactNode;
  tag?: ReactNode;
  meta?: ReactNode;
  icon?: ReactNode;
  open: boolean;
  onToggle: (open: boolean) => void;
  variant?: 'standard' | 'run' | 'failure';
  level?: 2 | 3 | 4;
  children: ReactNode;
}) {
  const auto = useId();
  const base = id ?? 'acc' + auto.replace(/:/g, '');
  const H = ('h' + level) as 'h2' | 'h3' | 'h4';
  return (
    <div className={'acc acc-' + variant + (open ? ' open' : '')} id={id}>
      <H className="acc-h">
        <button type="button" className={'acc-btn' + (icon ? '' : ' no-icon')} aria-expanded={open} aria-controls={base + '-panel'} id={base + '-btn'} onClick={() => onToggle(!open)}>
          {icon && <span className="acc-icon">{icon}</span>}
          <span className="acc-main">
            <span className="acc-title">{title}</span>
            {summary && <span className="acc-summary">{summary}</span>}
          </span>
          {(tag || meta) && (
            <span className="acc-side">
              {tag}
              {meta && <span className="acc-meta">{meta}</span>}
            </span>
          )}
          <Icon name="chevron" size={20} className="acc-chev" />
        </button>
      </H>
      <div className="acc-panel" id={base + '-panel'} role="region" aria-labelledby={base + '-btn'} inert={!open}>
        <div className="acc-inner">
          <div className="acc-body">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Open/closed state for a set of accordions, by key. */
export function useOpenSet(initial: string[] = []) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(initial));
  const toggle = (k: string, v: boolean) => setOpen((s) => { const n = new Set(s); if (v) n.add(k); else n.delete(k); return n; });
  return { isOpen: (k: string) => open.has(k), toggle, setAll: (keys: string[]) => setOpen(new Set(keys)), open };
}

// ---------------------------------------------------------------- readouts and empty states
export function Readout({ label, children, loading }: { label: string; children?: ReactNode; loading?: boolean }) {
  return (
    <div className="readout">
      <span className="readout-label">{label}</span>
      {loading ? <span className="placeholder" aria-hidden="true" /> : <span className="readout-value">{children}</span>}
    </div>
  );
}

export function EmptyState({ icon = 'info', title, children }: { icon?: IconName; title: ReactNode; children: ReactNode }) {
  return (
    <div className="empty-state">
      <Icon name={icon} size={20} />
      <div>
        <p className="empty-state-title">{title}</p>
        {children}
      </div>
    </div>
  );
}

/** Visually hidden, read by screen readers. */
export const SrOnly = ({ children }: { children: ReactNode }) => <span className="sr-only">{children}</span>;
