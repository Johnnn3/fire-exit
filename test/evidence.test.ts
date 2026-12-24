// Keyless checks that nothing in the proof is hand-typed: every testnet hash the README cites must appear in
// the evidence file named on the same row (saved output of a real run), and every saved transaction record
// must really be that transaction (its signed envelope hashes to the file name, offline).
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { readmeProofRows, allProofHashes, TX_RECORDS_DIR, PROOF_STEPS_FILE, type ProofStepsFile } from '../scripts/lib/proof-table.js';

const rows = readmeProofRows();

describe('README proof table', () => {
  it('has rows, and every row names an evidence file that exists', () => {
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) {
      expect(r.evidenceFile, r.what).toBeDefined();
      expect(existsSync(r.evidenceFile!), r.evidenceFile).toBe(true);
    }
  });

  it('every hash in a row appears in the evidence file named in that row', () => {
    for (const r of rows) {
      const text = readFileSync(r.evidenceFile!, 'utf8');
      for (const h of r.hashes) expect(text.includes(h), h + ' in ' + r.evidenceFile).toBe(true);
    }
  });

  it('a row without a hash (a rejection) quotes an error that appears in its evidence file', () => {
    const readme = readFileSync('README.md', 'utf8');
    for (const r of rows.filter((x) => x.hashes.length === 0)) {
      const line = readme.split('\n').find((l) => l.includes(r.evidenceFile!) && !/explorer\/testnet\/tx\//.test(l))!;
      const err = line.match(/Error\([A-Za-z]+, [A-Za-z#0-9]+\)/)?.[0];
      expect(err, r.what).toBeDefined();
      expect(readFileSync(r.evidenceFile!, 'utf8').includes(err!), err + ' in ' + r.evidenceFile).toBe(true);
    }
  });
});

describe('saved transaction records (docs/evidence/tx-records)', () => {
  const all = allProofHashes();

  it('exist for every cited testnet hash, and each is a successful transaction', () => {
    for (const { hash } of all) {
      const file = TX_RECORDS_DIR + '/' + hash + '.json';
      expect(existsSync(file), file).toBe(true);
      const rec = JSON.parse(readFileSync(file, 'utf8'));
      expect(rec.hash).toBe(hash);
      expect(rec.network).toBe('testnet');
      expect(rec.successful, hash).toBe(true);
    }
  });

  it('really are those transactions: the saved signed envelope hashes to the file name (offline)', () => {
    for (const { hash } of all) {
      const rec = JSON.parse(readFileSync(TX_RECORDS_DIR + '/' + hash + '.json', 'utf8'));
      const tx = TransactionBuilder.fromXDR(rec.envelope_xdr, Networks.TESTNET);
      expect(Buffer.from(tx.hash()).toString('hex')).toBe(hash);
    }
  });
});

describe('the Proof tab list (data/testnet-proof.json)', () => {
  const proof = JSON.parse(readFileSync(PROOF_STEPS_FILE, 'utf8')) as ProofStepsFile;

  it('is testnet only and every step belongs to a listed group', () => {
    expect(proof.network).toBe('testnet');
    expect(proof.steps.length).toBeGreaterThan(5);
    const groups = new Set(proof.groups.map((g) => g.id));
    for (const s of proof.steps) expect(groups.has(s.group), s.label).toBe(true);
    for (const g of groups) expect(proof.steps.some((s) => s.group === g), g).toBe(true);
  });

  it('every hash appears in the evidence file named with it (nothing hand-typed)', () => {
    for (const s of proof.steps) {
      expect(s.hash, s.label).toMatch(/^[0-9a-f]{64}$/);
      expect(existsSync(s.evidence), s.evidence).toBe(true);
      expect(readFileSync(s.evidence, 'utf8').includes(s.hash), s.label + ': ' + s.hash + ' not in ' + s.evidence).toBe(true);
    }
  });

  it('every hash has a saved Horizon record', () => {
    for (const s of proof.steps) expect(existsSync(TX_RECORDS_DIR + '/' + s.hash + '.json'), s.hash).toBe(true);
  });

  it('every contract ID appears in the file named as its source', () => {
    expect(proof.contracts.length).toBeGreaterThan(3);
    for (const c of proof.contracts) {
      expect(c.id, c.label).toMatch(/^C[A-Z2-7]{55}$/);
      expect(readFileSync(c.source, 'utf8').includes(c.id), c.label + ' not in ' + c.source).toBe(true);
    }
  });
});
