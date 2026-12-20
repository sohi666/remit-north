/**
 * Pay statements (stubs) and the pay register as self-contained HTML (inline CSS only), ready for
 * expo-print `printToFileAsync({ html })`. Pure TypeScript: no React/Expo imports.
 * Quebec employees get bilingual (French first) statements, as French is required there.
 */
import type { EarningLine } from './types';
import type { Company, Employee, PayResult, PayRun, PayrollData } from './types';
import { addDays, iso } from './dates';
import { remittances, type RemitPeriod } from './remit';
import { provTaxLabel } from './provinces';
import type { Prov } from '../tax/types';

export type StubLang = 'en' | 'fr' | 'fr-en';
type Lang = 'en' | 'fr';

export function stubLang(employee: Employee, appLang: Lang): StubLang {
  return employee.prov === 'QC' ? 'fr-en' : appLang;
}

// ---- labels: key -> [fr, en] ----
const L = {
  title: ['Relevé de paie', 'Pay statement'],
  register: ['Registre de paie', 'Pay register'],
  employer: ['Employeur', 'Employer'],
  employee: ['Employé', 'Employee'],
  empNo: ['No d’employé', 'Employee no.'],
  period: ['Période de paie', 'Pay period'],
  payDate: ['Date de paie', 'Pay date'],
  earnings: ['Revenus', 'Earnings'],
  description: ['Description', 'Description'],
  hours: ['Heures', 'Hours'],
  rate: ['Taux', 'Rate'],
  amount: ['Montant', 'Amount'],
  current: ['Période', 'Current'],
  ytd: ['Cumul annuel', 'Year to date'],
  gross: ['Salaire brut', 'Gross pay'],
  deductions: ['Retenues', 'Deductions'],
  cpp: ['RPC', 'CPP'],
  cpp2: ['RPC 2e cotisation (RPC2)', 'CPP2'],
  qpp: ['RRQ', 'QPP'],
  qpp2: ['RRQ 2e cotisation (RRQ2)', 'QPP2'],
  ei: ['Assurance-emploi (AE)', 'EI'],
  qpip: ['RQAP', 'QPIP'],
  fedTax: ['Impôt fédéral', 'Federal income tax'],
  provTax: ['Impôt provincial', 'Provincial income tax'],
  qcTax: ['Impôt du Québec', 'Quebec income tax'],
  otherDed: ['Autres retenues', 'Other deductions'],
  totalDed: ['Total des retenues', 'Total deductions'],
  reimb: ['Remboursements non imposables', 'Non-taxable reimbursements'],
  net: ['Paie nette', 'Net pay'],
  vacation: ['Vacances', 'Vacation'],
  vacAccrued: ['Accumulé cette paie', 'Accrued this pay'],
  vacBank: ['Solde de la banque de vacances', 'Vacation bank balance'],
  vacDays: ['Jours de vacances pris (cumul)', 'Vacation days taken (YTD)'],
  vacIncluded: ['Paie de vacances incluse dans les revenus', 'Vacation pay included in earnings'],
  note: ['Note', 'Note'],
  footer: ['Préparé avec Remit North', 'Prepared with Remit North'],
  salary: ['Salaire', 'Salary'],
  regular: ['Heures régulières', 'Regular hours'],
  overtime: ['Heures supplémentaires', 'Overtime'],
  vacationPay: ['Paie de vacances', 'Vacation pay'],
  holiday: ['Jour férié', 'Holiday pay'],
  unpaid: ['Absence non payée', 'Unpaid absence'],
  name: ['Employé', 'Employee'],
  deductionsShort: ['Retenues', 'Deductions'],
  erPension: ['RPC/RRQ employeur', 'Employer CPP/QPP'],
  erEi: ['AE employeur', 'Employer EI'],
  erQpip: ['RQAP employeur', 'Employer QPIP'],
  hsf: ['FSS', 'HSF'],
  cnt: ['CNT', 'CNT'],
  wcb: ['CNESST/CSST', 'WCB'],
  totals: ['Totaux', 'Totals'],
  remit: ['Remises à verser', 'Remittances due'],
  remitCra: ['ARC (PD7A, impôt provincial compris hors Québec)', 'CRA (PD7A, incl. provincial tax outside Quebec)'],
  remitRq: ['Revenu Québec', 'Revenu Québec'],
  fed: ['Impôt féd.', 'Fed. tax'],
  prov: ['Impôt prov.', 'Prov. tax'],
  pension: ['RPC/RRQ', 'CPP/QPP'],
  pension2: ['RPC2/RRQ2', 'CPP2/QPP2'],
  other: ['Autres ret.', 'Other ded.'],
  // Monthly report
  monthly: ['Rapport mensuel de paie', 'Monthly payroll report'],
  summary: ['Sommaire', 'Summary'],
  netToEmployees: ['Paie nette versée aux employés', 'Net pay to employees'],
  employerCosts: ['Cotisations de l’employeur', 'Employer contributions'],
  totalCost: ['Coût total de la paie', 'Total payroll cost'],
  sumCra: ['Retenues à remettre à l’ARC', 'Source deductions owed to the CRA'],
  sumRq: ['Retenues à remettre à Revenu Québec', 'Source deductions owed to Revenu Québec'],
  runsMonth: ['Paies du mois', 'Pay runs this month'],
  schedule: ['Calendrier', 'Schedule'],
  employeesPaid: ['Employés payés', 'Employees paid'],
  byEmployee: ['Paie du mois, par employé', 'Payroll for the month, by employee'],
  remitTitle: ['Retenues à la source à remettre', 'Source deductions to remit'],
  pd7a: ['ARC – retenues sur la paie (PD7A)', 'CRA – payroll deductions (PD7A)'],
  tpz: ['Revenu Québec – retenues à la source et cotisations', 'Revenu Québec – source deductions and contributions'],
  remitPeriod: ['Période de remise', 'Remitting period'],
  due: ['À payer au plus tard le', 'Due on or before'],
  craAccount: ['Numéro de compte de retenues (RP)', 'Payroll account number (RP)'],
  rqAccount: ['Numéro d’identification', 'Identification number'],
  incomeTax: ['Impôt sur le revenu', 'Income tax'],
  craProvNote: [
    'Hors Québec, l’ARC perçoit l’impôt provincial ou territorial avec l’impôt fédéral : il fait partie de ce paiement PD7A. Il n’y a pas de remise provinciale distincte.',
    'Outside Quebec, the CRA collects the provincial or territorial income tax with the federal tax: it is part of this PD7A payment. There is no separate provincial remittance.',
  ],
  cppBoth: ['RPC (employés et employeur)', 'CPP (employees and employer)'],
  eiBoth: ['AE (employés et employeur)', 'EI (employees and employer)'],
  grossPayroll: ['Rémunération brute de la période', 'Gross payroll for the period'],
  employeesLast: ['Employés dans la dernière paie de la période', 'Employees in the last pay of the period'],
  boxA: ['A – Impôt du Québec', 'A – Quebec income tax'],
  boxB: ['B – RRQ (employés et employeur)', 'B – QPP (employees and employer)'],
  boxC: ['C – Fonds des services de santé (FSS)', 'C – Health services fund (HSF)'],
  boxD: ['D – RQAP (employés et employeur)', 'D – QPIP (employees and employer)'],
  toRemit: ['Montant à remettre', 'Amount to remit'],
  paidAlready: ['Déjà payé', 'Already paid'],
  balance: ['Solde à payer', 'Balance to pay'],
  otherMonths: ['Cette période de remise couvre aussi d’autres mois.', 'This remitting period also covers other months.'],
  openPeriod: ['La période n’est pas terminée : montant à ce jour.', 'The period isn’t over yet: amount to date.'],
  cntNote: [
    'La cotisation relative aux normes du travail (CNT) se paie une fois par année, avec le sommaire 1.',
    'The labour standards contribution (CNT) is paid once a year, with the RL-1 summary.',
  ],
  boxFNote: ['La prime CNESST (case F), s’il y a lieu, n’est pas calculée ici.', 'The CNESST premium (box F), if any, isn’t calculated here.'],
  nothingToRemit: ['Aucune retenue à remettre pour ce mois.', 'Nothing to remit for this month.'],
  finalOnly: ['Seules les paies enregistrées sont incluses (pas les brouillons).', 'Only saved pay runs are included (not drafts).'],
  prepared: ['Préparé le', 'Prepared on'],
  disclaimer: [
    'Document de travail préparé avec Remit North. Ce n’est pas un formulaire gouvernemental : vérifiez les montants avant de payer.',
    'Working document prepared with Remit North. Not a government form: check the amounts before you pay.',
  ],
} as const;
type Key = keyof typeof L;

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Label in the requested language; bilingual is "Français / English" (one if both are identical). */
function t(lang: StubLang, k: Key): string {
  const [fr, en] = L[k];
  return tl(lang, fr, en);
}

/** Same as `t` for a label built at run time. */
function tl(lang: StubLang, fr: string, en: string): string {
  if (lang === 'fr') return esc(fr);
  if (lang === 'en') return esc(en);
  return fr === en ? esc(en) : `${esc(fr)} / <span class="en">${esc(en)}</span>`;
}

const baseLang = (l: StubLang): Lang => (l === 'en' ? 'en' : 'fr');
/** French puts a (no-break) space before a colon; English does not. */
const colon = (l: StubLang | Lang) => (l === 'en' ? ':' : '\u00a0:');

const moneyFmt: Record<Lang, Intl.NumberFormat> = {
  en: new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }),
  fr: new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' }),
};
const dateFmt: Record<Lang, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }),
  fr: new Intl.DateTimeFormat('fr-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }),
};
const numFmt: Record<Lang, Intl.NumberFormat> = {
  en: new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 }),
  fr: new Intl.NumberFormat('fr-CA', { maximumFractionDigits: 2 }),
};

export const formatMoney = (n: number, lang: Lang): string => moneyFmt[lang].format(n === 0 ? 0 : n);
function formatDate(iso: string, lang: Lang): string {
  const s = dateFmt[lang].format(new Date(`${iso}T00:00:00Z`));
  if (lang === 'en') return s.replace(/\./g, '').replace(/^(\w+) (\d+), (\d+)$/, '$1 $2, $3');
  return s;
}

const CSS = `
@page { margin: 12mm; }
* { box-sizing: border-box; }
body { font-family: Helvetica, Arial, sans-serif; color: #000; background: #fff; font-size: 10pt; line-height: 1.25; margin: 0; }
.page { page-break-after: always; break-after: page; }
.page:last-child { page-break-after: auto; break-after: auto; }
h1 { font-size: 15pt; margin: 0 0 2mm; }
h2 { font-size: 10pt; margin: 4mm 0 1mm; border-bottom: 1px solid #000; padding-bottom: 0.5mm; text-transform: uppercase; letter-spacing: 0.02em; }
.en { font-weight: normal; color: #222; }
.head { display: table; width: 100%; margin-bottom: 2mm; }
.head > div { display: table-cell; vertical-align: top; width: 50%; }
.head .r { text-align: right; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 0.8mm 1.5mm; text-align: left; vertical-align: top; }
th { border-bottom: 1px solid #000; font-size: 9pt; }
td.n, th.n { text-align: right; white-space: nowrap; }
tr.tot td { border-top: 1px solid #000; font-weight: bold; }
.net { border: 2px solid #000; margin-top: 4mm; padding: 2mm 3mm; display: table; width: 100%; }
.net > span { display: table-cell; font-size: 13pt; font-weight: bold; }
.net > span.n { text-align: right; font-size: 17pt; }
.small { font-size: 8.5pt; }
.foot { margin-top: 6mm; font-size: 8pt; text-align: center; }
.reg { font-size: 8pt; }
.reg th, .reg td { padding: 0.8mm 1mm; }
.reg th { border: 1px solid #000; background: #eee; text-align: center; }
.reg td { border-bottom: 1px solid #bbb; }
.sum { width: auto; margin: 1mm 0 2mm; }
.sum td { padding: 0.6mm 6mm 0.6mm 0; font-size: 10pt; }
.box { border: 1px solid #000; padding: 2mm 3mm; margin: 0 0 4mm; page-break-inside: avoid; break-inside: avoid; }
.box h3 { font-size: 11pt; margin: 0 0 1.5mm; }
.box table { width: 100%; }
.box td { padding: 0.7mm 1.5mm; font-size: 10pt; }
.due { font-size: 12pt; font-weight: bold; }
tr.pay td { border-top: 2px solid #000; font-size: 12pt; font-weight: bold; }
`;

const doc = (title: string, body: string, landscape = false) =>
  `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}${
    landscape ? '@page { size: landscape; }' : ''
  }</style></head><body>${body}</body></html>`;

function earningDesc(e: EarningLine, lang: StubLang): string {
  const mult = e.label.match(/×\s*\d+(?:\.\d+)?/)?.[0];
  const pct = e.label.match(/\d+(?:[.,]\d+)?\s*%/)?.[0];
  switch (e.code) {
    case 'salary': return t(lang, 'salary');
    case 'regular': return t(lang, 'regular');
    case 'overtime': return `${t(lang, 'overtime')}${mult ? ` ${esc(mult)}` : ''}`;
    case 'vacation': return `${t(lang, 'vacationPay')}${pct ? ` ${esc(pct)}` : ''}`;
    case 'holiday': return t(lang, 'holiday');
    case 'unpaid': return t(lang, 'unpaid');
    default: return esc(e.label);
  }
}

function resultFor(run: PayRun, employeeId: string): PayResult {
  const r = run.lines.find((l) => l.employeeId === employeeId)?.result;
  if (!r) throw new Error(`no pay result for employee ${employeeId} in run ${run.id}`);
  return r;
}

const fullName = (e: Employee) => `${e.firstName} ${e.lastName}`.trim();

function stubBody(company: Company, employee: Employee, run: PayRun, lang: StubLang): string {
  const r = resultFor(run, employee.id);
  const bl = baseLang(lang);
  const m = (n: number) => esc(formatMoney(n, bl));
  const prov = r.prov ?? employee.prov;
  const qc = prov === 'QC';
  const line = run.lines.find((l) => l.employeeId === employee.id);
  const y = r.ytd;

  const earnRows = r.earnings
    .map(
      (e) =>
        `<tr><td>${earningDesc(e, lang)}</td><td class="n">${e.hours !== undefined ? esc(numFmt[bl].format(e.hours)) : ''}</td><td class="n">${e.rate !== undefined ? m(e.rate) : ''}</td><td class="n">${m(e.amount)}</td><td class="n"></td></tr>`,
    )
    .join('');

  const ded: { label: string; cur: number; ytd?: number }[] = [];
  if (r.pension !== 0 || y.pension !== 0) ded.push({ label: t(lang, qc ? 'qpp' : 'cpp'), cur: r.pension, ytd: y.pension });
  if (r.pension2 !== 0) ded.push({ label: t(lang, qc ? 'qpp2' : 'cpp2'), cur: r.pension2, ytd: y.pension2 });
  ded.push({ label: t(lang, 'ei'), cur: r.ei, ytd: y.ei });
  if (qc) ded.push({ label: t(lang, 'qpip'), cur: r.qpip, ytd: y.qpip });
  ded.push({ label: t(lang, 'fedTax'), cur: r.federalTax, ytd: y.federalTax });
  ded.push({ label: tl(lang, provTaxLabel(prov, 'fr'), provTaxLabel(prov, 'en')), cur: r.provincialTax, ytd: y.provincialTax });
  for (const d of r.deductions) ded.push({ label: esc(d.label), cur: d.amount });
  const dedRows = ded.map((d) => `<tr><td>${d.label}</td><td class="n">${m(d.cur)}</td><td class="n">${d.ytd !== undefined ? m(d.ytd) : ''}</td></tr>`).join('');
  const totalDed = r.pension + r.pension2 + r.ei + r.qpip + r.federalTax + r.provincialTax + r.deductions.reduce((s, d) => s + d.amount, 0);

  const reimb = r.reimbursements.length
    ? `<h2>${t(lang, 'reimb')}</h2><table>${r.reimbursements.map((x) => `<tr><td>${esc(x.label)}</td><td class="n">${m(x.amount)}</td></tr>`).join('')}</table>`
    : '';

  let vac = '';
  if (employee.vacationMode === 'accrue') {
    vac = `<tr><td>${t(lang, 'vacAccrued')}</td><td class="n">${m(r.vacationAccrued)}</td></tr><tr><td>${t(lang, 'vacBank')}</td><td class="n">${m(r.vacationBank)}</td></tr>`;
  } else if (employee.vacationMode === 'perCheque') {
    vac = `<tr><td>${t(lang, 'vacIncluded')}</td><td class="n">${m(y.vacationPaid)} <span class="small">(${t(lang, 'ytd')})</span></td></tr>`;
  } else {
    vac = `<tr><td>${t(lang, 'vacDays')}</td><td class="n">${esc(numFmt[bl].format(y.vacationDaysTaken))}</td></tr>`;
  }

  const no = employee.employeeNo ? `<div>${t(lang, 'empNo')}${colon(lang)} ${esc(employee.employeeNo)}</div>` : '';
  const note = line?.inputs.note ? `<p class="small"><b>${t(lang, 'note')} :</b> ${esc(line.inputs.note)}</p>` : '';

  return `<div class="page">
<h1>${t(lang, 'title')}</h1>
<div class="head"><div><b>${t(lang, 'employer')}</b><br>${esc(company.name)}</div>
<div class="r"><b>${t(lang, 'employee')}</b><br>${esc(fullName(employee))}${no}</div></div>
<div class="head"><div>${t(lang, 'period')}${colon(lang)} ${esc(formatDate(run.periodStart, bl))} – ${esc(formatDate(run.periodEnd, bl))}</div>
<div class="r">${t(lang, 'payDate')}${colon(lang)} <b>${esc(formatDate(run.payDate, bl))}</b></div></div>
<h2>${t(lang, 'earnings')}</h2>
<table><tr><th>${t(lang, 'description')}</th><th class="n">${t(lang, 'hours')}</th><th class="n">${t(lang, 'rate')}</th><th class="n">${t(lang, 'amount')}</th><th class="n"></th></tr>${earnRows}
<tr class="tot"><td colspan="3">${t(lang, 'gross')}</td><td class="n">${m(r.gross)}</td><td class="n">${t(lang, 'ytd')}${colon(lang)} ${m(y.gross)}</td></tr></table>
<h2>${t(lang, 'deductions')}</h2>
<table><tr><th></th><th class="n">${t(lang, 'current')}</th><th class="n">${t(lang, 'ytd')}</th></tr>${dedRows}
<tr class="tot"><td>${t(lang, 'totalDed')}</td><td class="n">${m(totalDed)}</td><td class="n"></td></tr></table>
${reimb}
<div class="net"><span>${t(lang, 'net')}</span><span class="n">${m(r.net)}</span></div>
<p class="small" style="text-align:right;margin:1mm 0 0">${t(lang, 'ytd')}${colon(lang)} ${m(y.net)}</p>
<h2>${t(lang, 'vacation')}</h2><table>${vac}</table>
${note}
<div class="foot">${t(lang, 'footer')}</div></div>`;
}

export function payStubHtml(input: { company: Company; employee: Employee; run: PayRun; lang: StubLang }): string {
  const { company, employee, run, lang } = input;
  return doc(`${fullName(employee)} – ${run.payDate}`, stubBody(company, employee, run, lang));
}

export function payStubsHtml(input: { company: Company; employees: Employee[]; run: PayRun; appLang: Lang }): string {
  const { company, employees, run, appLang } = input;
  const paid = employees.filter((e) => run.lines.some((l) => l.employeeId === e.id && l.result));
  if (!paid.length) throw new Error('no paid employees in run');
  return doc(`${company.name} – ${run.payDate}`, paid.map((e) => stubBody(company, e, run, stubLang(e, appLang))).join('\n'));
}

/** Register columns (per employee), shared by the pay register and the monthly report. */
const REG_COLS: { k: Key; v: (r: PayResult) => number; employer?: true }[] = [
  { k: 'gross', v: (r) => r.gross },
  { k: 'pension', v: (r) => r.pension + r.pension2 },
  { k: 'ei', v: (r) => r.ei },
  { k: 'qpip', v: (r) => r.qpip },
  { k: 'fed', v: (r) => r.federalTax },
  { k: 'prov', v: (r) => r.provincialTax },
  { k: 'other', v: (r) => r.deductions.reduce((s, d) => s + d.amount, 0) },
  { k: 'reimb', v: (r) => r.reimbursements.reduce((s, d) => s + d.amount, 0) },
  { k: 'net', v: (r) => r.net },
  { k: 'erPension', v: (r) => r.employer.pension + r.employer.pension2, employer: true },
  { k: 'erEi', v: (r) => r.employer.ei, employer: true },
  { k: 'erQpip', v: (r) => r.employer.qpip, employer: true },
  { k: 'hsf', v: (r) => r.employer.hsf, employer: true },
  { k: 'cnt', v: (r) => r.employer.cnt, employer: true },
  { k: 'wcb', v: (r) => r.employer.wcb, employer: true },
];

const r2 = (n: number) => Math.round(n * 100) / 100;

export function payRegisterHtml(input: { company: Company; employees: Employee[]; run: PayRun; lang: Lang }): string {
  const { company, employees, run, lang } = input;
  const m = (n: number) => esc(formatMoney(n, lang));
  const rows = employees
    .map((e) => ({ e, r: run.lines.find((l) => l.employeeId === e.id)?.result }))
    .filter((x): x is { e: Employee; r: PayResult } => !!x.r && x.r.gross !== 0);
  const cols = REG_COLS;
  const head = `<tr><th>${t(lang, 'name')}</th>${cols.map((c) => `<th>${t(lang, c.k)}</th>`).join('')}</tr>`;
  const body = rows
    .map(({ e, r }) => `<tr><td>${esc(fullName(e))}${e.employeeNo ? ` (${esc(e.employeeNo)})` : ''}</td>${cols.map((c) => `<td class="n">${m(c.v(r))}</td>`).join('')}</tr>`)
    .join('');
  const totals = cols.map((c) => Math.round(rows.reduce((s, x) => s + c.v(x.r), 0) * 100) / 100);
  const cra = Math.round(rows.reduce((s, x) => s + x.r.remit.cra, 0) * 100) / 100;
  const rq = Math.round(rows.reduce((s, x) => s + x.r.remit.rq, 0) * 100) / 100;
  const html = `<div class="reg">
<h1>${t(lang, 'register')} – ${esc(company.name)}</h1>
<p>${t(lang, 'period')}${colon(lang)} ${esc(formatDate(run.periodStart, lang))} – ${esc(formatDate(run.periodEnd, lang))} &nbsp; ${t(lang, 'payDate')}${colon(lang)} <b>${esc(formatDate(run.payDate, lang))}</b></p>
<table>${head}${body}<tr class="tot"><td>${t(lang, 'totals')}</td>${totals.map((n) => `<td class="n">${m(n)}</td>`).join('')}</tr></table>
<h2>${t(lang, 'remit')}</h2>
<table style="width:auto"><tr><td>${t(lang, 'remitCra')}</td><td class="n">${m(cra)}</td></tr><tr><td>${t(lang, 'remitRq')}</td><td class="n">${m(rq)}</td></tr></table>
<div class="foot">${t(lang, 'footer')}</div></div>`;
  return doc(`${company.name} – ${run.payDate}`, html, true);
}

// ---- Monthly report: the month's payroll and the source deductions to remit ----

const monthFmt: Record<Lang, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: 'long', timeZone: 'UTC' }),
  fr: new Intl.DateTimeFormat('fr-CA', { year: 'numeric', month: 'long', timeZone: 'UTC' }),
};

/** "January 2027" / "janvier 2027" for a YYYY-MM month. */
export function formatMonth(month: string, lang: Lang): string {
  return monthFmt[lang].format(new Date(`${month}-01T00:00:00Z`));
}

/** Months (YYYY-MM) with at least one saved (final) pay run, newest first. */
export function reportMonths(data: PayrollData): string[] {
  return [...new Set(data.runs.filter((r) => r.status === 'final').map((r) => r.payDate.slice(0, 7)))].sort().reverse();
}

function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? iso(y + 1, 1, 1) : iso(y, m + 1, 1);
  return { from: iso(y, m, 1), to: addDays(next, -1) };
}

/** One remitting period as a box with what to pay, by when, and the voucher lines. */
function remitBox(p: RemitPeriod, company: Company, lang: Lang, from: string, to: string, today: string): string {
  const m = (n: number) => esc(formatMoney(n, lang));
  const d = (x: string) => esc(formatDate(x, lang));
  const qc = p.agency === 'RQ';
  const b = p.breakdown;
  const row = (k: Key, n: number) => `<tr><td>${t(lang, k)}</td><td class="n">${m(n)}</td></tr>`;
  const account = qc ? company.rqAccount : company.craAccount;
  const lines = qc
    ? [row('boxA', b.incomeTax), row('boxB', b.pension), row('boxC', b.hsf), row('boxD', b.qpip)]
    : [
        row('fedTax', b.federalTax),
        ...(Object.entries(b.provincialTax) as [Prov, number][]).map(([prov, n]) => `<tr><td>${esc(provTaxLabel(prov, lang))}</td><td class="n">${m(n)}</td></tr>`),
        ...(b.pension ? [row('cppBoth', b.pension)] : []),
        row('eiBoth', b.ei),
      ];
  const notes: string[] = [];
  if (p.from < from || p.to > to) notes.push(t(lang, 'otherMonths'));
  if (p.to >= today) notes.push(t(lang, 'openPeriod'));
  if (qc) notes.push(t(lang, 'cntNote'), t(lang, 'boxFNote'));
  else if (Object.keys(b.provincialTax).length) notes.push(t(lang, 'craProvNote'));
  const pd7a = qc
    ? ''
    : `<tr><td>${t(lang, 'grossPayroll')}</td><td class="n">${m(p.grossPayroll)}</td></tr><tr><td>${t(lang, 'employeesLast')}</td><td class="n">${p.employeesLastPay}</td></tr>`;
  return `<div class="box">
<h3>${t(lang, qc ? 'tpz' : 'pd7a')}</h3>
<table>
<tr><td>${t(lang, 'remitPeriod')}</td><td class="n">${d(p.from)} – ${d(p.to)}</td></tr>
<tr><td>${t(lang, 'due')}</td><td class="n due">${d(p.due)}</td></tr>
${account ? `<tr><td>${t(lang, qc ? 'rqAccount' : 'craAccount')}</td><td class="n">${esc(account)}</td></tr>` : ''}
${lines.join('')}
<tr class="tot"><td>${t(lang, 'toRemit')}</td><td class="n">${m(p.amount)}</td></tr>
${pd7a}
${p.paid ? `<tr><td>${t(lang, 'paidAlready')}</td><td class="n">${m(p.paid)}</td></tr>` : ''}
<tr class="pay"><td>${t(lang, 'balance')}</td><td class="n">${m(p.balance)}</td></tr>
</table>
${notes.map((n) => `<p class="small">${n}</p>`).join('')}
</div>`;
}

/**
 * Printable monthly report: page 1 is the month's payroll (summary, pay runs, totals by employee); page 2 is
 * what to remit to the CRA and Revenu Québec for the remitting periods that include the month, with due dates
 * and the voucher lines. Only final runs count; a month is by pay date.
 */
export function monthlyReportHtml(input: { data: PayrollData; month: string; lang: Lang; today: string }): string {
  const { data, month, lang, today } = input;
  const company: Company = data.company ?? { name: '', craRemitter: 'regular', rqRemitter: 'monthly' };
  const m = (n: number) => esc(formatMoney(n, lang));
  const d = (x: string) => esc(formatDate(x, lang));
  const c = colon(lang);
  const { from, to } = monthBounds(month);
  const runs = data.runs
    .filter((r) => r.status === 'final' && r.payDate >= from && r.payDate <= to)
    .sort((a, b) => (a.payDate < b.payDate ? -1 : a.payDate > b.payDate ? 1 : 0));

  const byEmp = new Map<string, number[]>();
  let craMonth = 0;
  let rqMonth = 0;
  for (const run of runs) {
    for (const l of run.lines) {
      const r = l.result;
      if (!r) continue;
      craMonth += r.remit.cra;
      rqMonth += r.remit.rq;
      if (r.gross === 0 && r.net === 0) continue;
      const cur = byEmp.get(l.employeeId) ?? REG_COLS.map(() => 0);
      REG_COLS.forEach((col, i) => (cur[i] += col.v(r)));
      byEmp.set(l.employeeId, cur);
    }
  }
  const nameOf = (id: string) => {
    const e = data.employees.find((x) => x.id === id);
    return e ? `${fullName(e)}${e.employeeNo ? ` (${e.employeeNo})` : ''}` : id;
  };
  const rows = [...byEmp.entries()]
    .map(([id, v]) => ({ name: nameOf(id), v: v.map(r2) }))
    .sort((a, b) => a.name.localeCompare(b.name, lang === 'fr' ? 'fr-CA' : 'en-CA'));
  const totals = REG_COLS.map((_, i) => r2(rows.reduce((s, x) => s + x.v[i], 0)));
  const at = (k: Key) => totals[REG_COLS.findIndex((col) => col.k === k)];
  const employer = r2(REG_COLS.reduce((s, col, i) => (col.employer ? s + totals[i] : s), 0));

  const summary = `<table class="sum">
<tr><td>${t(lang, 'gross')}</td><td class="n">${m(at('gross'))}</td></tr>
<tr><td>${t(lang, 'netToEmployees')}</td><td class="n">${m(at('net'))}</td></tr>
<tr><td>${t(lang, 'sumCra')}</td><td class="n">${m(r2(craMonth))}</td></tr>
${rqMonth ? `<tr><td>${t(lang, 'sumRq')}</td><td class="n">${m(r2(rqMonth))}</td></tr>` : ''}
<tr><td>${t(lang, 'employerCosts')}</td><td class="n">${m(employer)}</td></tr>
<tr class="tot"><td>${t(lang, 'totalCost')}</td><td class="n">${m(r2(at('gross') + employer))}</td></tr>
</table>`;

  const runRows = runs
    .map((run) => {
      const paid = run.lines.filter((l) => l.result && l.result.gross !== 0);
      const sum = (f: (r: PayResult) => number) => r2(paid.reduce((s, l) => s + f(l.result!), 0));
      const sched = data.schedules.find((s) => s.id === run.scheduleId)?.name ?? '';
      return `<tr><td>${d(run.payDate)}</td><td>${d(run.periodStart)} – ${d(run.periodEnd)}</td><td>${esc(sched)}</td><td class="n">${paid.length}</td><td class="n">${m(sum((r) => r.gross))}</td><td class="n">${m(sum((r) => r.net))}</td></tr>`;
    })
    .join('');
  const runsTable = `<table><tr><th>${t(lang, 'payDate')}</th><th>${t(lang, 'period')}</th><th>${t(lang, 'schedule')}</th><th class="n">${t(lang, 'employeesPaid')}</th><th class="n">${t(lang, 'gross')}</th><th class="n">${t(lang, 'net')}</th></tr>${runRows}</table>`;

  const head = `<tr><th>${t(lang, 'name')}</th>${REG_COLS.map((col) => `<th>${t(lang, col.k)}</th>`).join('')}</tr>`;
  const body = rows.map((x) => `<tr><td>${esc(x.name)}</td>${x.v.map((n) => `<td class="n">${m(n)}</td>`).join('')}</tr>`).join('');
  const register = `<table>${head}${body}<tr class="tot"><td>${t(lang, 'totals')}</td>${totals.map((n) => `<td class="n">${m(n)}</td>`).join('')}</tr></table>`;

  const periods = remittances(data)
    .filter((p) => p.from <= to && p.to >= from)
    .sort((a, b) => (a.agency === b.agency ? (a.from < b.from ? -1 : 1) : a.agency === 'CRA' ? -1 : 1));
  const boxes = periods.length ? periods.map((p) => remitBox(p, company, lang, from, to, today)).join('\n') : `<p>${t(lang, 'nothingToRemit')}</p>`;

  const title = `${t(lang, 'monthly')} – ${esc(company.name)}`;
  const sub = `<p><b>${esc(formatMonth(month, lang))}</b> &nbsp; ${t(lang, 'prepared')}${c} ${d(today)}</p>`;
  const foot = `<div class="foot">${t(lang, 'finalOnly')}<br>${t(lang, 'disclaimer')}</div>`;
  const page1 = `<div class="page reg"><h1>${title}</h1>${sub}
<h2>${t(lang, 'summary')}</h2>${summary}
<h2>${t(lang, 'runsMonth')}</h2>${runsTable}
<h2>${t(lang, 'byEmployee')}</h2>${register}</div>`;
  const page2 = `<div class="page"><h1>${t(lang, 'remitTitle')}</h1>${sub}${boxes}${foot}</div>`;
  return doc(`${company.name} – ${month}`, `${page1}\n${page2}`, true);
}
