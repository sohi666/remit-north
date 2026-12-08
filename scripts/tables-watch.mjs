#!/usr/bin/env node
// Watches government sources for new tax tables and checks the shipped pack against the CRA's own CSV.
//
// 1. Fingerprints the CRA T4127 page and Revenu Québec's "principal changes" page. A change means a new
//    edition may be out (January and July for the CRA, December for Revenu Québec).
// 2. Reads the CRA's January and July edition pages, finds the "Rates, income thresholds and constants"
//    CSV each one links to (the year comes from the file name, so a January 2027 edition published in
//    December 2026 is recognised), and checks that every bracket threshold and rate in the pack for that
//    year appears in it. The check only looks for the numbers, so it does not depend on the CSV's layout.
//    An edition for a year that has no pack yet is reported in `missing` (the workflow then downloads its
//    files with tables-fetch.mjs).
//
// Output: JSON on stdout { changed, missing, mismatches, errors, notes } and exit 0.
// State (previous fingerprints) is read from and written to .tables-watch/state.json.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const stateFile = join(root, '.tables-watch', 'state.json');
const year = Number(process.env.TAX_YEAR ?? new Date().getFullYear());
const month = new Date().getMonth() + 1;
const edition = month >= 7 ? 'jul' : 'jan';

const PAGES = {
  cra: 'https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/t4127-payroll-deductions-formulas.html',
  rq: `https://www.revenuquebec.ca/en/businesses/source-deductions-and-employer-contributions/employers-principal-changes-for-${year}/`,
  rqNext: `https://www.revenuquebec.ca/en/businesses/source-deductions-and-employer-contributions/employers-principal-changes-for-${year + 1}/`,
};
const EDITION_PAGE = (ed) => `https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/t4127-payroll-deductions-formulas/t4127-${ed}.html`;

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'remit-north-tables-watch' }, signal: AbortSignal.timeout(30000) });
  return { status: res.status, text: res.ok ? await res.text() : '' };
}

/** Strip scripts, tags and dates that change on every load, then hash the main content. */
function fingerprint(html) {
  const main = (html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/Date modified:[^<\n]*/gi, '')
    .replace(/\s+/g, ' ');
  return createHash('sha256').update(main).digest('hex').slice(0, 16);
}

const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
const result = { year, edition, changed: [], missing: [], mismatches: [], errors: [], notes: [] };

for (const [key, url] of Object.entries(PAGES)) {
  try {
    const r = await get(url);
    if (r.status === 404) {
      if (key === 'rqNext') continue; // next year's page not published yet
      result.errors.push(`${key}: HTTP 404 ${url}`);
      continue;
    }
    if (!r.text) {
      result.errors.push(`${key}: HTTP ${r.status}`);
      continue;
    }
    const fp = fingerprint(r.text);
    if (state[key] && state[key] !== fp) result.changed.push({ key, url });
    if (!state[key] && key === 'rqNext') result.changed.push({ key, url, note: 'next year published' });
    state[key] = fp;
  } catch (e) {
    result.errors.push(`${key}: ${e.message}`);
  }
}

const packFor = (y) => {
  const f = join(root, 'src', 'tax', 'packs', `${y}.json`);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
};

function checkPack(pack, csvText, url) {
  const nums = new Set((csvText.match(/-?\d[\d,]*\.?\d*/g) ?? []).map((s) => Number(s.replace(/,/g, ''))).filter(Number.isFinite));
  const has = (n) => nums.has(n) || nums.has(Math.round(n * 1e4) / 1e4) || [...nums].some((x) => Math.abs(x - n) < 1e-6 || Math.abs(x - n * 100) < 1e-6);
  const check = (label, brackets) => {
    for (const b of brackets) {
      if (b.from > 0 && !has(b.from)) result.mismatches.push(`${pack.year} ${label}: threshold ${b.from} not in CRA CSV`);
      if (!has(b.rate)) result.mismatches.push(`${pack.year} ${label}: rate ${b.rate} not in CRA CSV`);
    }
  };
  check('Federal', pack.federal.brackets);
  for (const [prov, j] of Object.entries(pack.jurisdictions)) {
    if (prov === 'QC') continue; // the CRA does not publish Quebec income tax
    check(prov, j.payroll?.brackets ?? j.brackets);
  }
  result.notes.push(`Pack ${pack.year} checked against ${url} (${nums.size} numbers).`);
}

// Newest edition first: July of a year supersedes its January edition.
const editions = [];
for (const ed of ['jan', 'jul']) {
  try {
    const r = await get(EDITION_PAGE(ed));
    if (!r.text) {
      result.notes.push(`CRA ${ed} edition page: HTTP ${r.status}.`);
      continue;
    }
    const href = r.text.match(/href="([^"]*rtsncmtrshldcnstnt-(0[17])-(\d\d)e\.csv)"/i);
    if (!href) {
      result.notes.push(`CRA ${ed} edition page has no rates CSV link.`);
      continue;
    }
    editions.push({ ed, year: 2000 + Number(href[3]), month: Number(href[2]), url: new URL(href[1], 'https://www.canada.ca').href });
  } catch (e) {
    result.errors.push(`CRA ${ed} edition page: ${e.message}`);
  }
}
editions.sort((a, b) => b.year - a.year || b.month - a.month);
const checked = new Set();
for (const e of editions) {
  const pack = packFor(e.year);
  if (!pack) {
    if (e.year < year) continue;
    // A pack being prepared on a tables-<year> branch is in progress, not missing.
    let branch = '';
    try {
      branch = execSync(`git ls-remote --heads origin tables-${e.year}`, { encoding: 'utf8', timeout: 20000 }).trim();
    } catch {}
    if (branch) result.notes.push(`Pack ${e.year} in progress on branch tables-${e.year}.`);
    else result.missing.push({ edition: e.ed, year: e.year, csv: e.url });
    continue;
  }
  if (checked.has(e.year)) continue; // an older edition of a year already checked
  checked.add(e.year);
  try {
    const r = await get(e.url);
    if (r.text) checkPack(pack, r.text, e.url);
    else result.notes.push(`CRA CSV ${e.url}: HTTP ${r.status}.`);
  } catch (err) {
    result.errors.push(`CRA CSV: ${err.message}`);
  }
}
if (!packFor(year)) result.mismatches.push(`No pack for ${year} (src/tax/packs/${year}.json)`);

mkdirSync(dirname(stateFile), { recursive: true });
writeFileSync(stateFile, JSON.stringify(state, null, 2));
console.log(JSON.stringify(result, null, 2));
