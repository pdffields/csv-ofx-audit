#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_ROWS = 200_000;

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function parseCents(raw) {
  const s = String(raw || '').trim().replace(/[$,\s]/g, '');
  const negParen = s.startsWith('(') && s.endsWith(')');
  const norm = negParen ? '-' + s.slice(1, -1) : s;
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(norm)) return null;
  const neg = norm.startsWith('-');
  const [whole, frac = ''] = norm.replace(/^[+-]/, '').split('.');
  const cents = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  return neg ? -cents : cents;
}

export function auditBankCsvForOfx(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Input CSV is empty');
  const byteLen = Buffer.byteLength(text, 'utf8');
  if (byteLen > MAX_BYTES) throw new Error(`CSV exceeds ${MAX_BYTES} byte cap`);
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new Error('CSV requires a header row and at least one transaction row');
  if (lines.length - 1 > MAX_ROWS) throw new Error(`CSV exceeds ${MAX_ROWS} row safety cap`);

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => /date/.test(h));
  const amtIdx = headers.findIndex((h) => /amount|amt/.test(h));
  const descIdx = headers.findIndex((h) => /desc|memo|name|payee/.test(h));
  if (dateIdx < 0 || amtIdx < 0) throw new Error('CSV must include Date and Amount columns');

  let creditsCents = 0n;
  let debitsCents = 0n;
  let invalidDates = 0;
  let invalidAmounts = 0;
  let formulaRisks = 0;
  const seen = new Set();
  let duplicateCandidates = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const dt = cols[dateIdx] || '';
    const amt = parseCents(cols[amtIdx]);
    const desc = descIdx >= 0 ? (cols[descIdx] || '') : '';
    if (!/^(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{8})$/.test(dt)) invalidDates++;
    if (amt === null) invalidAmounts++;
    else if (amt >= 0n) creditsCents += amt;
    else debitsCents += amt;
    if (/^[\t\r=+\-@]/.test(desc)) formulaRisks++;
    const key = `${dt}|${amt ?? 'NaN'}|${desc.toLowerCase()}`;
    if (seen.has(key)) duplicateCandidates++;
    else seen.add(key);
  }

  const netCents = creditsCents + debitsCents;
  return {
    rows: lines.length - 1,
    columns: headers.length,
    creditsUsd: (Number(creditsCents) / 100).toFixed(2),
    debitsUsd: (Number(debitsCents) / 100).toFixed(2),
    netUsd: (Number(netCents) / 100).toFixed(2),
    invalidDates,
    invalidAmounts,
    duplicateCandidates,
    formulaRisks,
    readyForOfx: invalidDates === 0 && invalidAmounts === 0,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node cli.mjs <transactions.csv> [--json]\nAudit bank CSVs before OFX conversion (zero uploads).');
    process.exit(0);
  }
  const file = args.find((a) => !a.startsWith('-'));
  const asJson = args.includes('--json');
  const res = auditBankCsvForOfx(fs.readFileSync(file, 'utf8'));
  if (asJson) console.log(JSON.stringify({ file: path.basename(file), ...res }, null, 2));
  else console.log(`${path.basename(file)}: ${res.rows} rows | Net $${res.netUsd} | Ready: ${res.readyForOfx} | Dupes: ${res.duplicateCandidates}`);
}
