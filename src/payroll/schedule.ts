/**
 * Pay periods of a schedule. The tax year of a pay is the year of its pay date (CRA and Revenu Québec), so
 * "periods in the year" (P in the formulas) counts the pay dates that fall in that calendar year: 52 or 53
 * weekly, 26 or 27 biweekly, 24 semi-monthly, 12 monthly.
 */
import { addDays, daysInMonth, endOfMonth, iso, monthOf, toDays, fromDays, yearOf, dayOf, type ISODate } from './dates';
import type { Schedule } from './types';

export interface Period {
  start: ISODate;
  end: ISODate;
  payDate: ISODate;
}

const stepDays = (s: Schedule) => (s.frequency === 'weekly' ? 7 : 14);

/** The period that contains `date` (by work dates). */
export function periodContaining(s: Schedule, date: ISODate): Period {
  const delay = s.payDelayDays;
  if (s.frequency === 'weekly' || s.frequency === 'biweekly') {
    if (!s.anchorPeriodEnd) throw new Error('weekly and biweekly schedules need anchorPeriodEnd');
    const L = stepDays(s);
    const k = Math.ceil((toDays(date) - toDays(s.anchorPeriodEnd)) / L);
    const end = fromDays(toDays(s.anchorPeriodEnd) + k * L);
    return { start: addDays(end, -(L - 1)), end, payDate: addDays(end, delay) };
  }
  const y = yearOf(date);
  const m = monthOf(date);
  if (s.frequency === 'monthly') {
    const end = endOfMonth(y, m);
    return { start: iso(y, m, 1), end, payDate: addDays(end, delay) };
  }
  const first = dayOf(date) <= 15;
  const start = iso(y, m, first ? 1 : 16);
  const end = first ? iso(y, m, 15) : iso(y, m, daysInMonth(y, m));
  return { start, end, payDate: addDays(end, delay) };
}

export const nextPeriod = (s: Schedule, p: Period): Period => periodContaining(s, addDays(p.end, 1));
export const previousPeriod = (s: Schedule, p: Period): Period => periodContaining(s, addDays(p.start, -1));

/** Every period whose pay date falls in `year`, in order. */
export function periodsForYear(s: Schedule, year: number): Period[] {
  // Start a little before Jan 1 by work date: a pay date in early January can belong to a December period.
  let p = periodContaining(s, addDays(iso(year, 1, 1), -s.payDelayDays - 31));
  const out: Period[] = [];
  while (yearOf(p.payDate) <= year) {
    if (yearOf(p.payDate) === year) out.push(p);
    p = nextPeriod(s, p);
  }
  return out;
}

/** P for the CRA/RQ formulas: pay dates of this schedule in the pay-date year. */
export const periodsInYear = (s: Schedule, year: number): number => periodsForYear(s, year).length;

/** Position (1-based) of a period among the pay dates of its year. */
export function periodIndex(s: Schedule, p: Period): number {
  return periodsForYear(s, yearOf(p.payDate)).findIndex((x) => x.end === p.end) + 1;
}

/** The work weeks (7-day blocks) of a weekly or biweekly period, for weekly overtime. */
export function weeksOf(s: Schedule, p: Period): { start: ISODate; end: ISODate }[] {
  if (s.frequency !== 'weekly' && s.frequency !== 'biweekly') return [];
  const n = s.frequency === 'weekly' ? 1 : 2;
  return Array.from({ length: n }, (_, i) => ({ start: addDays(p.start, 7 * i), end: addDays(p.start, 7 * i + 6) }));
}
