/**
 * Pay runs: earnings → source deductions (the same engine as the calculators, with year-to-date caps from
 * earlier runs) → net pay, employer costs and remittances, plus the "ready to pay" checks. A final run is
 * never recalculated: its results are kept so history and year-to-date totals stay exactly as paid.
 */
import { round2 } from '../tax/engine/common';
import { calcPeriod, emptyYtd, maxEi, maxPension, maxQpip, type Ytd } from '../tax/engine/payroll';
import type { TaxPack } from '../tax/types';
import { daysBetween, weekday, yearOf, type ISODate } from './dates';
import { computeEarnings, employedSpan, holidayPay, holidaysInPeriod, hourlyRate, jurisdictionOf, rateOn } from './earnings';
import { periodContaining, periodsInYear, type Period } from './schedule';
import { holidayPayOneTwentieth, minimumWage, overtimeRule } from './standards';
import type { Employee, PayInputs, PayLine, PayResult, PayRun, PayrollData, WageBlock, YtdTotals } from './types';

export interface Issue {
  level: 'error' | 'warning' | 'info';
  code: string;
  employeeId?: string;
  values?: Record<string, string | number>;
}

export type PackFor = (year: number) => TaxPack | undefined;

const ZERO_YTD: YtdTotals = { gross: 0, pensionable: 0, pension: 0, pension2: 0, ei: 0, qpip: 0, federalTax: 0, provincialTax: 0, net: 0, vacationPaid: 0, vacationDaysTaken: 0 };

/** Final runs that count before `run` (same pay date: those finalized earlier, or all of them for a draft). */
function priorRuns(data: PayrollData, run: Pick<PayRun, 'id' | 'payDate' | 'finalizedAt'>): PayRun[] {
  return data.runs.filter(
    (r) =>
      r.status === 'final' &&
      r.id !== run.id &&
      (r.payDate < run.payDate || (r.payDate === run.payDate && (!run.finalizedAt || (r.finalizedAt ?? '') < run.finalizedAt))),
  );
}

export interface EmployeeHistory {
  ytd: YtdTotals;
  engine: Ytd;
  vacationBank: number;
  wageBlocks: WageBlock[];
}

/** Year-to-date (pay-date year) and the vacation bank for one employee before a run. */
export function historyBefore(data: PayrollData, employee: Employee, run: Pick<PayRun, 'id' | 'payDate' | 'finalizedAt'>): EmployeeHistory {
  const year = yearOf(run.payDate);
  const ytd: YtdTotals = { ...ZERO_YTD };
  const engine = emptyYtd();
  const o = employee.opening;
  let vacationBank = o?.vacationBank ?? 0;
  if (o && o.year === year) {
    ytd.gross = o.gross;
    ytd.pensionable = employee.pensionExempt ? 0 : o.gross;
    ytd.pension = o.pension;
    ytd.pension2 = o.pension2;
    ytd.ei = o.ei;
    ytd.qpip = o.qpip;
    ytd.federalTax = o.federalTax;
    ytd.provincialTax = o.provincialTax;
    Object.assign(engine, { pension: o.pension, pension2: o.pension2, pensionable: ytd.pensionable, ei: o.ei, qpip: o.qpip });
  }
  const wageBlocks: WageBlock[] = [];
  for (const r of priorRuns(data, run).sort((a, b) => (a.payDate < b.payDate ? -1 : 1))) {
    const l = r.lines.find((x) => x.employeeId === employee.id)?.result;
    if (!l) continue;
    vacationBank = l.vacationBank;
    wageBlocks.push(...l.wageBlocks);
    if (yearOf(r.payDate) !== year) continue;
    ytd.gross += l.gross;
    ytd.pensionable += employee.pensionExempt ? 0 : l.gross;
    ytd.pension += l.pension;
    ytd.pension2 += l.pension2;
    ytd.ei += l.ei;
    ytd.qpip += l.qpip;
    ytd.federalTax += l.federalTax;
    ytd.provincialTax += l.provincialTax;
    ytd.net += l.net;
    ytd.vacationPaid += paidVacation(l);
    engine.pension += l.pension;
    engine.pension2 += l.pension2;
    engine.pensionable += employee.pensionExempt ? 0 : l.gross;
    engine.ei += l.ei;
    engine.qpip += l.qpip;
  }
  for (const k of Object.keys(ytd) as (keyof YtdTotals)[]) ytd[k] = round2(ytd[k]);
  return { ytd, engine, vacationBank, wageBlocks };
}

const paidVacation = (l: PayResult) => l.earnings.filter((x) => x.code === 'vacation').reduce((s, x) => s + x.amount, 0);
const sum = (xs: { amount: number }[] = []) => round2(xs.reduce((s, x) => s + (x.amount || 0), 0));

export interface RunContext {
  data: PayrollData;
  packFor: PackFor;
}

/** Pay result for one employee in a (draft) run. */
export function computeLine(ctx: RunContext, run: PayRun, employee: Employee, inputs: PayInputs): { result: PayResult | undefined; issues: Issue[] } {
  const issues: Issue[] = [];
  const id = employee.id;
  const schedule = ctx.data.schedules.find((s) => s.id === run.scheduleId);
  const pack = ctx.packFor(yearOf(run.payDate));
  if (!schedule) return { result: undefined, issues: [{ level: 'error', code: 'noSchedule', employeeId: id }] };
  if (!pack) return { result: undefined, issues: [{ level: 'error', code: 'noTables', values: { year: yearOf(run.payDate) } }] };
  const period: Period = { start: run.periodStart, end: run.periodEnd, payDate: run.payDate };
  const before = historyBefore(ctx.data, employee, run);
  const earn = computeEarnings(employee, inputs, { schedule, period, periodsInYear: run.periodsInYear, vacationBank: before.vacationBank });
  for (const n of earn.notes) issues.push({ level: n === 'notEmployed' ? 'info' : n === 'vacationPayoutCapped' ? 'warning' : 'error', code: n, employeeId: id });

  const gross = earn.gross;
  const company = ctx.data.company;
  const tax = calcPeriod(
    pack,
    {
      prov: employee.prov,
      grossPerPeriod: Math.max(0, gross),
      periods: run.periodsInYear,
      eiExempt: employee.eiExempt,
      pensionExempt: employee.pensionExempt,
      federalClaim: employee.federalClaim,
      provincialClaim: employee.provincialClaim,
      extraTax: gross > 0 ? employee.extraTax : 0,
      dependants: employee.dependants,
      wcbRate: company?.wcbRate,
      hsfRate: company?.hsfRate,
    },
    before.engine,
  ).result;

  const deductions = (inputs.deductions ?? []).filter((d) => d.amount);
  const reimbursements = (inputs.reimbursements ?? []).filter((d) => d.amount);
  const net = round2(tax.net - sum(deductions) + sum(reimbursements));
  const er = tax.employer;
  const employer = { pension: er.pension, pension2: er.pension2, ei: er.ei, qpip: er.qpip, hsf: er.hsf, cnt: er.cnt, wcb: er.wcb, total: round2(er.pension + er.pension2 + er.ei + er.qpip + er.hsf + er.cnt + er.wcb) };
  const ytd: YtdTotals = {
    gross: round2(before.ytd.gross + tax.gross),
    pensionable: round2(before.ytd.pensionable + (employee.pensionExempt ? 0 : tax.gross)),
    pension: round2(before.ytd.pension + tax.pension),
    pension2: round2(before.ytd.pension2 + tax.pension2),
    ei: round2(before.ytd.ei + tax.ei),
    qpip: round2(before.ytd.qpip + tax.qpip),
    federalTax: round2(before.ytd.federalTax + tax.federalTax),
    provincialTax: round2(before.ytd.provincialTax + tax.provincialTax),
    net: round2(before.ytd.net + net),
    vacationPaid: round2(before.ytd.vacationPaid + earn.vacationPaid),
    vacationDaysTaken: round2(before.ytd.vacationDaysTaken + (inputs.vacationDays ?? 0)),
  };
  const result: PayResult = {
    prov: employee.prov,
    earnings: earn.lines,
    gross: tax.gross,
    pension: tax.pension,
    pension2: tax.pension2,
    ei: tax.ei,
    qpip: tax.qpip,
    federalTax: tax.federalTax,
    provincialTax: tax.provincialTax,
    deductions,
    reimbursements,
    net,
    employer,
    remit: tax.remit,
    vacationAccrued: earn.vacationAccrued,
    vacationBank: earn.vacationBank,
    wageBlocks: earn.wageBlocks,
    ytd,
  };

  // Ready-to-pay checks for this employee
  const j = jurisdictionOf(employee);
  const rate = rateOn(employee, run.periodEnd);
  const span = employedSpan(employee, period);
  if (net < 0) issues.push({ level: 'error', code: 'negativeNet', employeeId: id, values: { net } });
  const min = minimumWage(j, run.periodEnd);
  if (rate && min !== undefined) {
    const hourly = hourlyRate(rate);
    const check = rate.type === 'hourly' || rate.hoursPerWeek !== undefined;
    if (check && hourly + 0.005 < min) issues.push({ level: 'warning', code: 'belowMinimumWage', employeeId: id, values: { rate: round2(hourly), minimum: min } });
  }
  if (rate?.type === 'hourly' && !inputs.weekHours?.length && inputs.regularHours) {
    const weeks = Math.max(1, (daysBetween(run.periodStart, run.periodEnd) + 1) / 7);
    const threshold = overtimeRule(j, run.periodEnd).weekly;
    if (inputs.regularHours / weeks > threshold + 0.01 && !(inputs.overtime ?? []).some((o) => o.hours > 0)) {
      issues.push({ level: 'warning', code: 'overtimeNotEntered', employeeId: id, values: { threshold } });
    }
  }
  if (rate?.type === 'hourly' && span && holidayPayOneTwentieth(j) && !inputs.holidayPay) {
    for (const h of holidaysInPeriod(employee, period)) {
      const weekStart = schedule.frequency === 'weekly' || schedule.frequency === 'biweekly' ? weekday(run.periodStart) : 0;
      const hp = holidayPay(j, h.date, before.wageBlocks, weekStart);
      issues.push({ level: 'info', code: 'holidayPaySuggested', employeeId: id, values: { date: h.date, amount: hp.amount, weeks: hp.weeksCovered } });
    }
  }
  if (!employee.pensionExempt && tax.pension > 0 && before.engine.pension + tax.pension >= maxPension(pack, employee.prov).total - 0.005) {
    issues.push({ level: 'info', code: 'pensionMaxReached', employeeId: id });
  }
  if (!employee.eiExempt && tax.ei > 0 && before.engine.ei + tax.ei >= maxEi(pack, employee.prov) - 0.005) issues.push({ level: 'info', code: 'eiMaxReached', employeeId: id });
  if (employee.prov === 'QC' && tax.qpip > 0 && before.engine.qpip + tax.qpip >= maxQpip(pack) - 0.005) issues.push({ level: 'info', code: 'qpipMaxReached', employeeId: id });
  return { result, issues };
}

/** Employees paid on a schedule who are employed during the period. */
export function employeesFor(data: PayrollData, scheduleId: string, p: Period): Employee[] {
  return data.employees.filter((e) => e.scheduleId === scheduleId && employedSpan(e, p) !== null);
}

let seq = 0;
export const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(seq++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 6)}`;

/** A new draft run for the schedule's period that contains `date`, with one empty line per employee. */
export function draftRun(data: PayrollData, scheduleId: string, date: ISODate, now = new Date().toISOString()): PayRun {
  const s = data.schedules.find((x) => x.id === scheduleId);
  if (!s) throw new Error(`unknown schedule ${scheduleId}`);
  const p = periodContaining(s, date);
  return {
    id: newId('run'),
    scheduleId,
    periodStart: p.start,
    periodEnd: p.end,
    payDate: p.payDate,
    periodsInYear: periodsInYear(s, yearOf(p.payDate)),
    status: 'draft',
    lines: employeesFor(data, scheduleId, p).map((e) => ({ employeeId: e.id, inputs: {} })),
    createdAt: now,
  };
}

/** Recalculates every line of a draft run; returns the updated run and all issues (run-level first). */
export function computeRun(ctx: RunContext, run: PayRun): { run: PayRun; issues: Issue[] } {
  if (run.status !== 'draft') return { run, issues: [] };
  const issues: Issue[] = [];
  const dup = ctx.data.runs.find((r) => r.status === 'final' && r.id !== run.id && r.scheduleId === run.scheduleId && r.periodEnd === run.periodEnd);
  if (dup) issues.push({ level: 'warning', code: 'periodAlreadyPaid', values: { payDate: dup.payDate } });
  if (yearOf(run.payDate) !== yearOf(run.periodEnd)) issues.push({ level: 'info', code: 'payDateNextYear', values: { year: yearOf(run.payDate) } });
  const lines: PayLine[] = run.lines.map((l) => {
    const e = ctx.data.employees.find((x) => x.id === l.employeeId);
    if (!e) {
      issues.push({ level: 'error', code: 'unknownEmployee', employeeId: l.employeeId });
      return { ...l, result: undefined };
    }
    const r = computeLine(ctx, run, e, l.inputs);
    issues.push(...r.issues);
    return { ...l, result: r.result };
  });
  const pack = ctx.packFor(yearOf(run.payDate));
  return { run: { ...run, lines, packVersion: pack?.version }, issues: dedupe(issues) };
}

const dedupe = (xs: Issue[]) => {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = `${x.level}|${x.code}|${x.employeeId ?? ''}|${JSON.stringify(x.values ?? {})}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** Final run: recalculated one last time, then frozen. Refused while any error remains. */
export function finalizeRun(ctx: RunContext, run: PayRun, now = new Date().toISOString()): { run: PayRun; issues: Issue[] } {
  const r = computeRun(ctx, run);
  if (r.issues.some((i) => i.level === 'error')) return r;
  return { run: { ...r.run, status: 'final', finalizedAt: now }, issues: r.issues };
}

/** Totals of a run, for the summary screen and the pay register. */
export function runTotals(run: PayRun) {
  const t = { gross: 0, net: 0, deductions: 0, employerCost: 0, cra: 0, rq: 0, employees: 0 };
  for (const l of run.lines) {
    const r = l.result;
    if (!r || r.gross === 0) continue;
    t.employees++;
    t.gross += r.gross;
    t.net += r.net;
    t.deductions += r.pension + r.pension2 + r.ei + r.qpip + r.federalTax + r.provincialTax + sum(r.deductions);
    t.employerCost += r.gross + r.employer.total + sum(r.reimbursements);
    t.cra += r.remit.cra;
    t.rq += r.remit.rq;
  }
  for (const k of Object.keys(t) as (keyof typeof t)[]) if (k !== 'employees') t[k] = round2(t[k]);
  return t;
}
