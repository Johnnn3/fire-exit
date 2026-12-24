// Reads the "Proof it works" table of README.md: for each row, its label, the TESTNET transaction hashes it
// links to, and the evidence file it names. Pure (no network), so a unit test can use it too.
import { existsSync, readFileSync } from 'node:fs';

export interface ProofRow {
  what: string;
  hashes: string[];
  /** path relative to the repository root, e.g. docs/evidence/step9-demo-run6-delay30.txt */
  evidenceFile?: string;
}

/** data/testnet-proof.json: the headline steps shown on the web app's Proof tab. */
export interface ProofStepsFile {
  note: string;
  network: 'testnet';
  groups: { id: string; title: string; intro: string }[];
  steps: { label: string; hash: string; evidence: string; proves: string; group: string }[];
  contracts: { label: string; id: string; source: string }[];
}

const TESTNET_TX = /stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/g;

/** Rows of the table that follows the heading "## 5. Proof it works". */
export function parseProofTable(readme: string): ProofRow[] {
  const start = readme.indexOf('## 5. Proof it works');
  if (start < 0) throw new Error('README has no "## 5. Proof it works" section');
  const section = readme.slice(start, readme.indexOf('\n## ', start + 5) > 0 ? readme.indexOf('\n## ', start + 5) : undefined);
  const lines = section.split('\n');
  const header = lines.findIndex((l) => /^\| What \| Transaction \| Evidence file \|/.test(l));
  if (header < 0) throw new Error('proof table header not found');
  const rows: ProofRow[] = [];
  for (const line of lines.slice(header + 2)) {
    if (!line.startsWith('|')) break;
    const cells = line.split(' | ');
    const what = cells[0].replace(/^\|\s*/, '').replace(/\*\*/g, '');
    const hashes = [...line.matchAll(TESTNET_TX)].map((m) => m[1]);
    const evidenceFile = cells[cells.length - 1].match(/\((docs\/evidence\/[^)]+)\)/)?.[1];
    rows.push({ what, hashes, evidenceFile });
  }
  return rows;
}

export const readmeProofRows = (file = 'README.md') => parseProofTable(readFileSync(file, 'utf8'));

export const PROOF_STEPS_FILE = 'data/testnet-proof.json';

/** Every testnet hash we keep a permanent record of: the README proof table plus the Proof tab's list. */
export function allProofHashes(readme = 'README.md', steps = PROOF_STEPS_FILE): { hash: string; evidenceFile?: string; what: string }[] {
  const out = new Map<string, { hash: string; evidenceFile?: string; what: string }>();
  for (const r of readmeProofRows(readme)) for (const h of r.hashes) out.set(h, { hash: h, evidenceFile: r.evidenceFile, what: r.what });
  if (existsSync(steps)) {
    const j = JSON.parse(readFileSync(steps, 'utf8')) as ProofStepsFile;
    for (const s of j.steps) if (!out.has(s.hash)) out.set(s.hash, { hash: s.hash, evidenceFile: s.evidence, what: s.label });
  }
  return [...out.values()];
}

export const TX_RECORDS_DIR = 'docs/evidence/tx-records';
