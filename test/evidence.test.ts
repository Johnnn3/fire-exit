// Keyless checks that nothing in the proof is hand-typed: every testnet hash the README cites must appear in
// the evidence file named on the same row (saved output of a real run), and every saved transaction record
// must really be that transaction (its signed envelope hashes to the file name, offline).
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { readmeProofRows, allProofHashes, TX_RECORDS_DIR } from '../scripts/lib/proof-table.js';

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
