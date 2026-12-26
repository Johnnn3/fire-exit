// The drawings at the foot of the three "How it works" cards (original, decoration only: aria-hidden, no text).
// Arm: a signed exit and its three rungs (all, half, quarter). Watch: a calm price, then a spike past the dashed
// limit. Fire: the money leaves through the exit door, back to the lender.

const INK = '#0b1110';
const SIGNAL = '#2fdc8a';
const EMBER = '#ff7a45';

export function StepArt({ kind }: { kind: 'arm' | 'watch' | 'fire' }) {
  return (
    <svg viewBox="0 0 240 120" aria-hidden="true" focusable="false">
      {kind === 'arm' && <Arm />}
      {kind === 'watch' && <Watch />}
      {kind === 'fire' && <Fire />}
    </svg>
  );
}

function Arm() {
  return (
    <>
      <rect x="46" y="16" width="84" height="92" rx="10" fill="#f2f5f3" />
      <rect x="58" y="30" width="44" height="7" rx="3.5" fill={INK} />
      <rect x="58" y="45" width="60" height="5" rx="2.5" fill="#c5ccc8" />
      <rect x="58" y="56" width="52" height="5" rx="2.5" fill="#c5ccc8" />
      <path d="M58 84c6-10 10-10 12-2s6 6 10-4 8-4 10 2" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="124" cy="94" r="15" fill={SIGNAL} stroke={INK} strokeWidth="2.5" />
      <path d="M117 94l5 5 9-10" fill="none" stroke={INK} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="152" y="34" width="56" height="12" rx="6" fill={SIGNAL} />
      <rect x="152" y="56" width="28" height="12" rx="6" fill={SIGNAL} opacity="0.7" />
      <rect x="152" y="78" width="14" height="12" rx="6" fill={SIGNAL} opacity="0.45" />
    </>
  );
}

function Watch() {
  return (
    <>
      <rect x="24" y="14" width="192" height="92" rx="12" fill="#fff" stroke={INK} strokeWidth="2.5" />
      <path d="M36 42h168" stroke={EMBER} strokeWidth="2.5" strokeDasharray="7 6" strokeLinecap="round" />
      <path d="M36 82l14-3 12 4 12-5 12 3 12-2 12 4 12-3 10 2 8-58 8 56 12-2 12 3 12-1" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="152" cy="22" r="11" fill={EMBER} opacity="0.25" />
      <circle cx="152" cy="22" r="6" fill={EMBER} stroke={INK} strokeWidth="2.5" />
    </>
  );
}

function Fire() {
  return (
    <>
      <path d="M58 104V20h52v84" fill="none" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M58 20l26 10v82l-26-8z" fill={INK} />
      <circle cx="77" cy="68" r="3" fill={EMBER} />
      <path d="M100 62h78" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      <path d="M164 46l18 16-18 16" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="204" cy="62" r="15" fill="#fff" stroke={INK} strokeWidth="3" />
      <circle cx="204" cy="62" r="7" fill="none" stroke={INK} strokeWidth="2.5" />
    </>
  );
}
