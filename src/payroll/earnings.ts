/**
 * Earnings for one employee in one pay period: prorated salary, hours with the weekly overtime split,
 * hand-entered overtime, holiday pay, vacation pay (each cheque or banked) and other taxable earnings.
 * Source deductions are applied afterwards (run.ts) on the gross this returns.
 */
import { round2 } from '../tax/engine/common';
import { addDays, maxDate, minDate, overlapDays, serviceYears, toDays, weekday, workdaysBetween, type ISODate } from './dates';
import { weeksOf, type Period } from './schedule';
import { holidayPayIncludesVacation, holidays, overtimeRule, vacationExcludesOvertime, vacationStep, type Holiday, type Jurisdiction } from './standards';
import type { EarningLine, Employee, PayInputs, RateChange, Schedule, WageBlock } from './types';

export const jurisdictionOf = (e: Employee): Jurisdiction => (e.federal ? 'FED' : e.prov);

const byDate = (a: RateChange, b: RateChange) => (a.effective < b.effective ? -1 : a.effective > b.effective ? 1 : 0);

/** The rate in effect on `date` (the first rate also covers days before it, e.g. a hire date set earlier). */
export function rateOn(e: Employee, date: ISODate): RateChange | undefined {
  const rates = [...e.rates].sort(byDate);
  let r = rates[0];
  for (const x of rates) if (x.effective <= date) r = x;
  return r;
}

/** Hourly rate of a rate: hourly as is, salary ÷ (hours per week × 52). */
export const hourlyRate = (r: RateChange): number => (r.type === 'hourly' ? r.amount : r.amount / ((r.hoursPerWeek ?? 40) * 52));

/** Days of the period the employee is employed: [from, to], or null when none. */
export function employedSpan(e: Employee, p: Period): { from: ISODate; to: ISODate } | null {
  const from = maxDate(p.start, e.hireDate);
  const to = e.endDate ? minDate(p.end, e.endDate) : p.end;
  return from <= to ? { from, to } : null;
}

/**
 * Salary for the period: annual ÷ P when one rate covers the whole period, otherwise each rate's share of
 * the period's working days (Monday–Friday), which handles mid-period raises, hires and departures.
 */
export function periodSalary(e: Employee, p: Period, P: number): { amount: number; rates: number[] } {
  const span = employedSpan(e, p);
  if (!span) return { amount: 0, rates: [] };
  const rates = [...e.rates].sort(byDate);
  // Boundaries where a new rate starts inside the span.
  const cuts = rates.filter((r) => r.effective > span.from && r.effective <= span.to).map((r) => r.effective);
  const starts = [span.from, ...cuts];
  const segments = starts.map((s, i) => ({ from: s, to: i + 1 < starts.length ? addDays(starts[i + 1], -1) : span.to }));
  const salaryOn = (d: ISODate) => {
    const r = rateOn(e, d);
    return r && r.type === 'salary' ? r.amount : 0;
  };
  if (segments.length === 1 && span.from === p.start && span.to === p.end) {
    const annual = salaryOn(p.start);
    return { amount: round2(annual / P), rates: [annual] };
  }
  const total = workdaysBetween(p.start, p.end) || 1;
  let amount = 0;
  for (const s of segments) amount += (salaryOn(s.from) / P) * (workdaysBetween(s.from, s.to) / total);
  return { amount: round2(amount), rates: segments.map((s) => salaryOn(s.from)) };
}

export interface EarningsContext {
  schedule: Schedule;
  period: Period;
  periodsInYear: number;
  /** Vacation bank (accrue mode) before this run. */
  vacationBank: number;
}

export interface Earnings {
  lines: EarningLine[];
  gross: number;
  vacationRate: number;
  vacationAccrued: number;
  vacationBank: number;
  vacationPaid: number;
  wageBlocks: WageBlock[];
  /** Codes for the ready-to-pay checks. */
  notes: string[];
}

const line = (code: EarningLine['code'], label: string, amount: number, hours?: number, rate?: number): EarningLine => ({
  code,
  label,
  amount: round2(amount),
  ...(hours !== undefined ? { hours: round2(hours) } : {}),
  ...(rate !== undefined ? { rate: round2(rate) } : {}),
});

export function computeEarnings(e: Employee, inputs: PayInputs, ctx: EarningsContext): Earnings {
  const { period: p, schedule, periodsInYear: P } = ctx;
  const j = jurisdictionOf(e);
  const lines: EarningLine[] = [];
  const notes: string[] = [];
  const blocks: WageBlock[] = [];
  const endRate = rateOn(e, p.end);
  const span = employedSpan(e, p);
  if (!endRate || !span) {
    return { lines, gross: 0, vacationRate: 0, vacationAccrued: 0, vacationBank: ctx.vacationBank, vacationPaid: 0, wageBlocks: blocks, notes: span ? ['noRate'] : ['notEmployed'] };
  }
  const salaried = endRate.type === 'salary';

  // Straight-time pay
  if (salaried) {
    const s = periodSalary(e, p, P);
    const amount = inputs.salaryOverride ?? s.amount;
    lines.push(line('salary', 'Salary', amount));
    if (inputs.unpaidHours) {
      const rate = hourlyRate(endRate);
      lines.push(line('unpaid', 'Unpaid absence', -inputs.unpaidHours * rate, -inputs.unpaidHours, rate));
    }
    blocks.push({ start: span.from, end: span.to, wages: round2(amount - (inputs.unpaidHours ?? 0) * hourlyRate(endRate)), vacation: 0 });
  } else if (inputs.weekHours?.length) {
    const weeks = weeksOf(schedule, p);
    if (!weeks.length) notes.push('weekHoursNeedWeeklySchedule');
    const regular = new Map<number, number>(); // rate → hours
    const overtime = new Map<string, { hours: number; rate: number; mult: number }>();
    const addOt = (hours: number, rate: number, mult: number) => {
      if (hours <= 0) return;
      const k = `${mult}@${rate}`;
      const o = overtime.get(k) ?? { hours: 0, rate, mult };
      o.hours += hours;
      overtime.set(k, o);
    };
    inputs.weekHours.forEach((w, i) => {
      const wk = weeks[i];
      if (!wk) return;
      const r = rateOn(e, wk.end);
      const rate = r ? hourlyRate(r) : 0;
      const daily = w.dailyOvertime ?? 0;
      const dbl = w.doubleTime ?? 0;
      const straight = Math.max(0, w.hours - daily - dbl);
      const weeklyOt = Math.max(0, straight - overtimeRule(j, wk.end).weekly);
      const reg = straight - weeklyOt;
      regular.set(rate, (regular.get(rate) ?? 0) + reg);
      addOt(daily + weeklyOt, rate, 1.5);
      addOt(dbl, rate, 2);
      blocks.push({ start: wk.start, end: wk.end, wages: round2(reg * rate), vacation: 0 });
    });
    for (const [rate, hours] of regular) if (hours > 0) lines.push(line('regular', 'Regular', hours * rate, hours, rate));
    for (const o of overtime.values()) lines.push(line('overtime', `Overtime ×${o.mult}`, o.hours * o.rate * o.mult, o.hours, o.rate * o.mult));
  } else {
    const rate = hourlyRate(endRate);
    const hours = inputs.regularHours ?? 0;
    if (hours > 0) lines.push(line('regular', 'Regular', hours * rate, hours, rate));
    blocks.push({ start: span.from, end: span.to, wages: round2(hours * rate), vacation: 0 });
  }

  // Overtime entered by hand
  for (const o of inputs.overtime ?? []) {
    if (!o.hours) continue;
    const rate = hourlyRate(endRate) * o.multiplier;
    lines.push(line('overtime', o.label ?? `Overtime ×${o.multiplier}`, o.hours * rate, o.hours, rate));
  }
  if (inputs.holidayPay) lines.push(line('holiday', 'Holiday pay', inputs.holidayPay));
  for (const x of inputs.otherEarnings ?? []) if (x.amount) lines.push(line('other', x.label, x.amount));

  // Vacation pay
  const years = serviceYears(e.hireDate, p.end);
  const vacationRate = e.vacationRate ?? vacationStep(j, p.end, years).rate;
  const excludesOt = vacationExcludesOvertime(j);
  const vacationable = lines
    .filter((l) => (excludesOt ? l.code !== 'overtime' && l.code !== 'holiday' : true))
    .reduce((s, l) => s + l.amount, 0);
  let vacationAccrued = 0;
  let vacationPaid = 0;
  let bank = ctx.vacationBank;
  if (e.vacationMode === 'perCheque') {
    vacationPaid = round2(vacationRate * vacationable);
    if (vacationPaid) lines.push(line('vacation', `Vacation pay ${pct(vacationRate)}`, vacationPaid));
  } else if (e.vacationMode === 'accrue') {
    vacationAccrued = round2(vacationRate * vacationable);
    bank = round2(bank + vacationAccrued);
    const want = inputs.vacationPayout ?? 0;
    vacationPaid = round2(Math.min(want, bank));
    if (want > bank + 0.005) notes.push('vacationPayoutCapped');
    if (vacationPaid) lines.push(line('vacation', 'Vacation pay', vacationPaid));
    bank = round2(bank - vacationPaid);
  }
  // Vacation pay that belongs to each block's wages (Ontario's holiday formula counts it).
  for (const b of blocks) b.vacation = e.vacationMode === 'time' ? 0 : round2(vacationRate * b.wages);

  const gross = round2(lines.reduce((s, l) => s + l.amount, 0));
  if (gross < 0) notes.push('negativeGross');
  return { lines, gross, vacationRate, vacationAccrued, vacationBank: bank, vacationPaid, wageBlocks: blocks, notes };
}

const pct = (r: number) => `${Math.round(r * 10000) / 100}%`;

/** Holidays of the employee's jurisdiction that fall in the period (only where the app knows the formula). */
export function holidaysInPeriod(e: Employee, p: Period): Holiday[] {
  const j = jurisdictionOf(e);
  const years = new Set([Number(p.start.slice(0, 4)), Number(p.end.slice(0, 4))]);
  return [...years].flatMap((y) => holidays(j, y)).filter((h) => h.date >= p.start && h.date <= p.end);
}

/**
 * Holiday pay as 1/20 of the wages (without overtime) earned in the four complete work weeks before the
 * week of the holiday — Canada Labour Code and Quebec; Ontario adds the vacation pay on those wages.
 * `weekStart` is the first day of the work week (0 = Sunday). Wages are taken from past pay runs; a
 * block that straddles the window counts in proportion to its days.
 */
export function holidayPay(j: Jurisdiction, holiday: ISODate, blocks: WageBlock[], weekStart = 0): { amount: number; weeksCovered: number } {
  const holidayWeekStart = addDays(holiday, -((weekday(holiday) - weekStart + 7) % 7));
  const from = addDays(holidayWeekStart, -28);
  const to = addDays(holidayWeekStart, -1);
  let wages = 0;
  let days = 0;
  for (const b of blocks) {
    const d = overlapDays(b.start, b.end, from, to);
    if (!d) continue;
    const len = toDays(b.end) - toDays(b.start) + 1;
    const share = d / len;
    wages += share * (b.wages + (holidayPayIncludesVacation(j) ? b.vacation : 0));
    days += d;
  }
  return { amount: round2(wages / 20), weeksCovered: Math.min(4, Math.round((days / 7) * 10) / 10) };
}
