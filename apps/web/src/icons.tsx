// One small outline icon set, drawn for Fire Exit (1.75 px stroke, 16 or 20 px). Every icon sits beside a text
// label, so each is aria-hidden. Only the icons the pages use are here.
import type { ReactNode } from 'react';

export type IconName =
  | 'chevron' | 'copy' | 'check' | 'external' | 'caution' | 'fail' | 'success' | 'info' | 'clock'
  | 'beaker' | 'globe' | 'assume' | 'notbuilt' | 'play' | 'skip' | 'terminal' | 'arrow-down' | 'arrow-right' | 'link';

const PATHS: Record<IconName, ReactNode> = {
  chevron: <path d="M6 9l6 6 6-6" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  external: <><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" /></>,
  caution: <><path d="M12 3.5l9.5 16.5h-19z" /><path d="M12 10v4.5" /><path d="M12 17.5v.01" /></>,
  fail: <><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></>,
  success: <><circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.8 2.8L16.5 9.5" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><path d="M12 7.5v.01" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  beaker: <><path d="M9 3.5h6" /><path d="M10 3.5v6L4.8 18.2A1.5 1.5 0 0 0 6.1 20.5h11.8a1.5 1.5 0 0 0 1.3-2.3L14 9.5v-6" /><path d="M7.5 14h9" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18" /></>,
  assume: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .9-1 1.6v.6" /><path d="M12 17v.01" /></>,
  notbuilt: <><circle cx="12" cy="12" r="9" strokeDasharray="3 3" /><path d="M8.5 12h7" /></>,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  skip: <><path d="M6 5.5v13l9-6.5z" /><path d="M18 5.5v13" /></>,
  terminal: <><rect x="3" y="4.5" width="18" height="15" rx="2" /><path d="M7 9.5l3 2.5-3 2.5" /><path d="M12.5 15h4.5" /></>,
  'arrow-down': <><path d="M12 4v15" /><path d="M6 13l6 6 6-6" /></>,
  'arrow-right': <><path d="M4 12h15" /><path d="M13 6l6 6-6 6" /></>,
  link: <><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" /></>,
};

export function Icon({ name, size = 16, className }: { name: IconName; size?: 16 | 20; className?: string }) {
  return (
    <svg
      className={'icon' + (className ? ' ' + className : '')}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75 * (24 / size)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

/** The Fire Exit mark: an open door with an arrow leaving through it (original drawing). */
export function ExitMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="exit-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="4" fill="var(--exit)" />
      <path d="M9 25V7h10v18" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M9 7l6 2.5v18L9 25" fill="#fff" />
      <path d="M18.5 16h8M23.5 12.5L27 16l-3.5 3.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
