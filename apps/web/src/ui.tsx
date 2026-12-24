// Small helpers shared by the pages (kept light: no Stellar SDK here).
export const short = (s: string) => s.slice(0, 6) + '...' + s.slice(-4);
export const fmtDate = (d: Date) => d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) + ' UK time';

// Always in the page, even when empty: screen readers announce lines added to a live region that already exists.
export function Log({ lines }: { lines: string[] }) {
  return (
    <pre className={lines.length ? 'log' : 'log empty'} role="log" aria-live="polite">
      {lines.map((l, i) => {
        const m = l.match(/https:\/\/stellar\.expert\S+/);
        return <div key={i}>{m ? <>{l.slice(0, m.index)}<a href={m[0]} target="_blank" rel="noreferrer">{m[0]}</a>{l.slice(m.index! + m[0].length)}</> : l}</div>;
      })}
    </pre>
  );
}
