/**
 * Remittances: what each final run owes the CRA and Revenu Québec, grouped by remitting period with the due
 * date for the employer's remitter type, and what has been recorded as paid.
 *
 * CRA (canada.ca, "Due dates for remitting source deductions"): quarterly → the 15th after the quarter;
 * regular → the 15th of the next month; threshold 1 → pay days 1–15 by the 25th, 16–end by the 10th of the
 * next month. Revenu Québec: monthly → the 15th of the next month; quarterly → the 15th after the quarter
 * (to confirm on Revenu Québec's remittance schedule); annual → January 15. A due date on a weekend or a
 * public holiday moves to the next business day.
 */
import { round2 } from '../tax/engine/common';
import { addDays, dayOf, easter, iso, isWeekend, monthOf, yearOf, type ISODate } from './dates';
import { holidays } from './standards';
import type { Prov } from '../tax/types';
import type { PayResult, PayrollData } from './types';

export type Agency = 'CRA' | 'RQ';

export interface RemitBreakdown {
  /**
   * Income tax remitted to this agency. CRA: federal tax plus, outside Quebec, the provincial or territorial
   * income tax, which the CRA collects in the same PD7A payment. Revenu Québec: Quebec income tax.
   */
  incomeTax: number;
  /** CRA: the federal part of `incomeTax`. */
  federalTax: number;
  /** CRA: the provincial or territorial part of `incomeTax`, by province of employment (never Quebec). */
  provincialTax: Partial<Record<Prov, number>>;
  /** CPP (CRA) or QPP (Revenu Québec), employee and employer, base + additional. */
  pension: number;
  /** CRA: EI, employee and employer. */
  ei: number;
  /** Revenu Québec: QPIP, employee and employer. */
  qpip: number;
  /** Revenu Québec: health services fund. */
  hsf: number;
}

export interface RemitPeriod {
  agency: Agency;
  key: string;
  from: ISODate;
  to: ISODate;
  due: ISODate;
  amount: number;
  breakdown: RemitBreakdown;
  /** PD7A: gross payroll of the remitting period and employees paid in its last pay. */
  grossPayroll: number;
  employeesLastPay: number;
  paid: number;
  balance: number;
  runIds: string[];
}

const pad = (n: number) => String(n).padStart(2, '0');

function isHoliday(agency: Agency, d: ISODate): boolean {
  const y = yearOf(d);
  if (agency === 'CRA' && d === addDays(easter(y), 1)) return true; // Easter Monday
  return holidays(agency === 'CRA' ? 'FED' : 'QC', y).some((h) => h.date === d);
}

export function nextBusinessDay(agency: Agency, d: ISODate): ISODate {
  let x = d;
  while (isWeekend(x) || isHoliday(agency, x)) x = addDays(x, 1);
  return x;
}

const nextMonth = (y: number, m: number) => (m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 });

/** Remitting period that contains a pay date, for the agency's remitter type. */
export function remitPeriod(data: PayrollData, agency: Agency, payDate: ISODate): { key: string; from: ISODate; to: ISODate; due: ISODate } {
  const c = data.company;
  const type = agency === 'CRA' ? (c?.craRemitter ?? 'regular') : (c?.rqRemitter ?? 'monthly');
  const y = yearOf(payDate);
  const m = monthOf(payDate);
  const end = (yy: number, mm: number) => addDays(iso(nextMonth(yy, mm).y, nextMonth(yy, mm).m, 1), -1);
  if (type === 'annual') return { key: `${y}`, from: iso(y, 1, 1), to: iso(y, 12, 31), due: nextBusinessDay(agency, iso(y + 1, 1, 15)) };
  if (type === 'quarterly') {
    const q = Math.ceil(m / 3);
    const n = nextMonth(y, q * 3);
    return { key: `${y}-Q${q}`, from: iso(y, q * 3 - 2, 1), to: end(y, q * 3), due: nextBusinessDay(agency, iso(n.y, n.m, 15)) };
  }
  if (type === 'threshold1') {
    const first = dayOf(payDate) <= 15;
    const n = nextMonth(y, m);
    return first
      ? { key: `${y}-${pad(m)}a`, from: iso(y, m, 1), to: iso(y, m, 15), due: nextBusinessDay(agency, iso(y, m, 25)) }
      : { key: `${y}-${pad(m)}b`, from: iso(y, m, 16), to: end(y, m), due: nextBusinessDay(agency, iso(n.y, n.m, 10)) };
  }
  const n = nextMonth(y, m);
  return { key: `${y}-${pad(m)}`, from: iso(y, m, 1), to: end(y, m), due: nextBusinessDay(agency, iso(n.y, n.m, 15)) };
}

const zero = (): RemitBreakdown => ({ incomeTax: 0, federalTax: 0, provincialTax: {}, pension: 0, ei: 0, qpip: 0, hsf: 0 });

/** The amounts that add up to a remittance (`federalTax` and `provincialTax` are parts of `incomeTax`). */
const SUMMED = ['incomeTax', 'pension', 'ei', 'qpip', 'hsf'] as const;
const AMOUNTS = [...SUMMED, 'federalTax'] as const;

function add(into: RemitBreakdown, part: RemitBreakdown): void {
  for (const k of AMOUNTS) into[k] += part[k];
  for (const [prov, n] of Object.entries(part.provincialTax) as [Prov, number][]) into.provincialTax[prov] = (into.provincialTax[prov] ?? 0) + n;
}

/** Splits one pay result into what goes to each agency (matches the engine's remit totals). */
function split(r: PayResult, prov: Prov | undefined): Record<Agency, RemitBreakdown> {
  const qc = prov === 'QC';
  const cra = zero();
  const rq = zero();
  cra.incomeTax = r.federalTax + (qc ? 0 : r.provincialTax);
  cra.federalTax = r.federalTax;
  if (!qc && prov && r.provincialTax !== 0) cra.provincialTax[prov] = r.provincialTax;
  cra.ei = r.ei + r.employer.ei;
  if (qc) {
    rq.incomeTax = r.provincialTax;
    rq.pension = r.pension + r.pension2 + r.employer.pension + r.employer.pension2;
    rq.qpip = r.qpip + r.employer.qpip;
    rq.hsf = r.employer.hsf;
  } else {
    cra.pension = r.pension + r.pension2 + r.employer.pension + r.employer.pension2;
  }
  return { CRA: cra, RQ: rq };
}

/** Remittances owed by final runs (optionally one year of pay dates), oldest first, with payments applied. */
export function remittances(data: PayrollData, year?: number): RemitPeriod[] {
  const map = new Map<string, RemitPeriod & { lastPayDate: ISODate }>();
  const runs = data.runs.filter((r) => r.status === 'final' && (year === undefined || yearOf(r.payDate) === year));
  for (const run of runs) {
    for (const agency of ['CRA', 'RQ'] as Agency[]) {
      let amount = 0;
      let gross = 0;
      let employees = 0;
      const b = zero();
      for (const l of run.lines) {
        const r = l.result;
        if (!r) continue;
        const e = data.employees.find((x) => x.id === l.employeeId);
        const part = split(r, r.prov ?? e?.prov)[agency];
        const total = SUMMED.reduce((sum, k) => sum + part[k], 0);
        if (total === 0 && !(agency === 'CRA' && r.gross > 0)) continue;
        add(b, part);
        amount += total;
        gross += r.gross;
        if (r.gross > 0) employees++;
      }
      if (amount === 0 && gross === 0) continue;
      const p = remitPeriod(data, agency, run.payDate);
      const k = `${agency}|${p.key}`;
      const cur = map.get(k) ?? { agency, ...p, amount: 0, breakdown: zero(), grossPayroll: 0, employeesLastPay: 0, paid: 0, balance: 0, runIds: [], lastPayDate: '' };
      cur.amount += amount;
      cur.grossPayroll += gross;
      add(cur.breakdown, b);
      if (run.payDate >= cur.lastPayDate) {
        cur.employeesLastPay = run.payDate === cur.lastPayDate ? cur.employeesLastPay + employees : employees;
        cur.lastPayDate = run.payDate;
      }
      cur.runIds.push(run.id);
      map.set(k, cur);
    }
  }
  const out: RemitPeriod[] = [];
  for (const { lastPayDate: _, ...p } of map.values()) {
    p.amount = round2(p.amount);
    p.grossPayroll = round2(p.grossPayroll);
    for (const x of AMOUNTS) p.breakdown[x] = round2(p.breakdown[x]);
    for (const prov of Object.keys(p.breakdown.provincialTax) as Prov[]) p.breakdown.provincialTax[prov] = round2(p.breakdown.provincialTax[prov]!);
    p.paid = round2(data.remittances.filter((x) => x.agency === p.agency && x.period === p.key).reduce((s, x) => s + x.amount, 0));
    p.balance = round2(p.amount - p.paid);
    out.push(p);
  }
  return out.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.agency < b.agency ? -1 : 1));
}

/** Unpaid remittances due on or before `by` (for reminders and the home screen). */
export const dueBy = (data: PayrollData, by: ISODate): RemitPeriod[] => remittances(data).filter((p) => p.balance > 0.005 && p.due <= by);
