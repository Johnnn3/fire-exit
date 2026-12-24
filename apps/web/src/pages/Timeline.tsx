// The incident timeline: every marker's position is proportional to its real time (replayModel.timelineModel).
// Horizontal from 768 px; vertical (still to scale, 640 px tall) below. The markers are buttons; the selected
// event's full sentence and transaction link show in the detail strip. An ordered list repeats every event for
// screen readers. CSS positions use --hpos (a percentage, horizontal) and --vpos (a number, vertical).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../icons';
import { ExtLink } from '../components';
import { horizontalLanes, verticalStack, hms, minSec, timelineModel, type Replay, type TimelineEvent } from '../replayModel';

const V_HEIGHT = 640; // px, the vertical axis
const V_LABEL = 38; // px, a vertical label (name + time)
const H_LABEL_W = 16; // %, an attack label above the horizontal axis
const H_BELOW_W = 22; // %, an exit label below it
const PLAY_MS = 4000;
const explorer = (hash: string) => 'https://stellar.expert/explorer/public/tx/' + hash;
const css = (v: Record<string, string | number>) => v as CSSProperties;

export interface EventText { sentence: ReactNode; tag: ReactNode; linkName: string }

export function Timeline({ r, texts, playToken, onPlay }: {
  r: Replay;
  texts: Record<TimelineEvent['id'], EventText>;
  playToken: number;
  onPlay: () => void;
}) {
  const model = useMemo(() => timelineModel(r), [r]);
  const [showNotBuilt, setShowNotBuilt] = useState(false);
  const events = model.events.filter((e) => showNotBuilt || e.side !== 'notbuilt');
  const [selected, setSelected] = useState<TimelineEvent['id']>('oracle');
  const [p, setP] = useState(1); // play progress, 0 to 1 (1 = the finished timeline)
  const playing = p < 1;
  const raf = useRef(0);

  // Run replay: a playhead crosses the axis in 4 s (compressed time), markers light as it passes, brackets last.
  useEffect(() => {
    if (playToken === 0) return;
    cancelAnimationFrame(raf.current);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setP(1); return; }
    const t0 = performance.now();
    const step = (now: number) => {
      const v = Math.min(1, (now - t0) / PLAY_MS);
      setP(v);
      if (v < 1) raf.current = requestAnimationFrame(step);
    };
    setP(0);
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [playToken]);
  const skip = () => { cancelAnimationFrame(raf.current); setP(1); };

  // horizontal: attack labels above the axis in lanes; exit labels below it
  const attack = events.filter((e) => e.side === 'attack');
  const lanes = horizontalLanes(attack.map((e) => e.pos), H_LABEL_W);
  const laneOf = new Map(attack.map((e, i) => [e.id, lanes[i]]));
  const belowLeft = (pos: number) => Math.min(Math.max(pos - H_BELOW_W / 2, 0), 100 - H_BELOW_W);
  // vertical: every label to the right, pushed down where it would overlap the one before
  const ys = verticalStack(events.map((e) => (e.pos * V_HEIGHT) / 100), V_LABEL);
  const yOf = new Map(events.map((e, i) => [e.id, ys[i]]));
  const vExtra = Math.max(40, Math.max(...ys) + V_LABEL + 8 - V_HEIGHT);

  const sel = events.find((e) => e.id === selected) ?? events[0];
  const selIndex = sel ? events.indexOf(sel) : -1;
  const dur = minSec((model.end - model.start) / 1000);
  const m = model.margin;
  const w = model.window;
  const thickAt = m ? (m.from + m.to) / 2 : 0;
  const thinAt = (thickAt + w.to) / 2; // vertical: the thin bracket's label sits below the thick one's

  return (
    <>
      <div className="incident-tools">
        {!playing ? (
          <button type="button" className="btn btn-on-night" onClick={onPlay}><Icon name="play" /> Run replay</button>
        ) : (
          <button type="button" className="btn btn-on-night" onClick={skip}><Icon name="skip" /> Skip to the end</button>
        )}
        <label className="switch">
          <input type="checkbox" checked={showNotBuilt} onChange={(e) => setShowNotBuilt(e.target.checked)} />
          Show the DEX-market trigger (not implemented)
        </label>
        <span className="compressed" aria-live="polite">{playing ? 'Playing ' + dur + ' in 4 s: compressed time' : ''}</span>
      </div>

      <div className="tl" style={css({ '--p': p, '--h': V_HEIGHT + 'px', '--extra': vExtra + 'px', '--lanes': Math.max(0, ...lanes.map((l) => l.lane)) })}>
        <div className="tl-axis" />
        <div className="tl-progress" />
        {model.ticks.map((t) => (
          <span key={t.at} className="tl-tick" style={css({ '--hpos': t.pos + '%', '--vpos': t.pos })} aria-hidden="true">{t.label}</span>
        ))}
        {events.map((e) => {
          const lane = laneOf.get(e.id);
          const y = yOf.get(e.id)!;
          const drop = y - (e.pos * V_HEIGHT) / 100;
          const style = css({
            '--hpos': e.pos + '%',
            '--vpos': e.pos,
            '--left': (lane ? lane.left : belowLeft(e.pos)) + '%',
            '--lane': lane?.lane ?? 0,
            '--y': y + 'px',
            '--drop': drop + 'px',
          });
          const cls = e.side + (e.pos / 100 <= p + 1e-9 ? '' : ' unlit');
          const align = lane ? ' h-' + lane.align : '';
          return (
            <span key={e.id}>
              <button type="button" className={'tl-mark ' + cls} style={style} aria-pressed={sel?.id === e.id}
                onClick={() => setSelected(e.id)} aria-label={hms(e.at) + ' UTC, ' + e.short}>
                <span className="tl-dot" />
              </button>
              <span className={'tl-leader ' + e.side + (drop > 1 ? ' joined' : '')} style={style} aria-hidden="true" />
              <span className={'tl-label ' + cls + align} style={style} onClick={() => setSelected(e.id)} aria-hidden="true">
                <span className="s">{e.short}</span>
                <span className="t">{hms(e.at)}</span>
              </span>
            </span>
          );
        })}
        {m && (
          <>
            <span className={'tl-bracket thick' + (playing ? ' hidden' : '')} aria-hidden="true"
              style={css({ '--hfrom': m.from + '%', '--hto': m.to + '%', '--vfrom': m.from, '--vto': m.to, '--x': '66px' })} />
            <span className={'tl-bracket-label thick' + (playing ? ' hidden' : '')} aria-hidden="true"
              style={css({ '--hfrom': m.from + '%', '--hto': m.to + '%', '--vat': thickAt })}>
              {minSec(m.s)}
            </span>
          </>
        )}
        <span className={'tl-bracket thin' + (playing ? ' hidden' : '')} aria-hidden="true"
          style={css({ '--hfrom': w.from + '%', '--hto': w.to + '%', '--vfrom': w.from, '--vto': w.to, '--x': '76px' })} />
        <span className={'tl-bracket-label thin' + (playing ? ' hidden' : '')} aria-hidden="true"
          style={css({ '--hfrom': w.from + '%', '--hto': w.to + '%', '--vat': thinAt })}>
          {minSec(w.s)}: oracle update to first borrow
        </span>
        {playing && <span className="tl-playhead" aria-hidden="true" />}
      </div>

      {sel && (
        <div className="tl-detail">
          <div className="tl-detail-text" aria-live="polite">
            <div className="tl-detail-head">
              <span>{hms(sel.at)} UTC</span>
              {texts[sel.id].tag}
            </div>
            <p>
              {texts[sel.id].sentence}{' '}
              {sel.hash && <ExtLink href={explorer(sel.hash)} more={': transaction of the ' + texts[sel.id].linkName + ' on stellar.expert'}>tx</ExtLink>}
            </p>
          </div>
          {/* full-size controls for the same choice the markers make (some markers sit seconds apart) */}
          <div className="tl-step">
            <button type="button" className="btn btn-on-night btn-sm" disabled={selIndex <= 0} onClick={() => setSelected(events[selIndex - 1].id)}>
              <Icon name="arrow-right" className="flip" />Previous event
            </button>
            <button type="button" className="btn btn-on-night btn-sm" disabled={selIndex >= events.length - 1} onClick={() => setSelected(events[selIndex + 1].id)}>
              Next event<Icon name="arrow-right" />
            </button>
          </div>
        </div>
      )}

      <ol className="sr-only">
        {model.events.map((e) => (
          <li key={e.id}>
            {hms(e.at)} UTC: {texts[e.id].sentence}{' '}
            {e.hash && <a href={explorer(e.hash)} tabIndex={-1}>Transaction of the {texts[e.id].linkName}</a>}
          </li>
        ))}
      </ol>
    </>
  );
}
