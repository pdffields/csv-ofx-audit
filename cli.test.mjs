import assert from 'node:assert/strict';
import { auditBankCsvForOfx } from './cli.mjs';

const csv = [
  'Date,Description,Amount',
  '2026-12-01,Client Deposit,1500.00',
  '2026-12-02,Cloud Hosting,-49.95',
  '2026-12-02,Cloud Hosting,-49.95',
].join('\n');
const r = auditBankCsvForOfx(csv);
assert.equal(r.rows, 3);
assert.equal(r.creditsUsd, '1500.00');
assert.equal(r.debitsUsd, '-99.90');
assert.equal(r.netUsd, '1400.10');
assert.equal(r.duplicateCandidates, 1);
assert.equal(r.readyForOfx, true);

const bad = 'Date,Description,Amount\nbad-date,=HYPERLINK("x"),abc\n';
const b = auditBankCsvForOfx(bad);
assert.equal(b.invalidDates, 1);
assert.equal(b.invalidAmounts, 1);
assert.equal(b.formulaRisks, 1);
assert.equal(b.readyForOfx, false);
console.log('csv-ofx-audit: 2/2 tests passed');
