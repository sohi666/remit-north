#!/usr/bin/env node
// Downloads every CSV (and the PDF) the CRA publishes for a T4127 edition, so a new tax pack can be built
// from the exact government files instead of retyped numbers.
//
//   node scripts/tables-fetch.mjs <jan|jul> <outroot>      → files in <outroot>/<year>-<edition>/
//
// The links are read from the edition's landing page, so the script keeps working when the CRA renames
// files. Prints a JSON summary: { edition, year, files: [{ name, url, bytes }], errors: [...] }.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [edition = 'jan', outroot = 't4127'] = process.argv.slice(2);
const BASE = 'https://www.canada.ca';
export const editionPage = (ed) => `${BASE}/en/revenue-agency/services/forms-publications/payroll/t4127-payroll-deductions-formulas/t4127-${ed}.html`;

async function get(url, binary = false) {
  const res = await fetch(url, { headers: { 'user-agent': 'remit-north-tables-fetch' }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return binary ? Buffer.from(await res.arrayBuffer()) : res.text();
}

const page = await get(editionPage(edition));
const links = [...new Set([...page.matchAll(/href="([^"]+\.(?:csv|pdf))"/gi)].map((m) => new URL(m[1], BASE).href))];
const yy = links.map((l) => l.match(/-(?:01|07)-(\d\d)e\.(?:csv|pdf)$/)?.[1]).find(Boolean);
const out = { edition, year: yy ? 2000 + Number(yy) : null, files: [], errors: [] };

const outdir = join(outroot, `${out.year ?? 'unknown'}-${edition}`);
mkdirSync(outdir, { recursive: true });
for (const url of links) {
  const name = url.split('/').pop();
  try {
    const body = await get(url, true);
    writeFileSync(join(outdir, name), body);
    out.files.push({ name, url, bytes: body.length });
  } catch (e) {
    out.errors.push(e.message);
  }
}
writeFileSync(join(outdir, 'manifest.json'), JSON.stringify({ ...out, page: editionPage(edition), fetched: new Date().toISOString() }, null, 2));
console.log(JSON.stringify(out, null, 2));
