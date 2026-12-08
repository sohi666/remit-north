/**
 * Calendar helpers for payroll. Dates are ISO strings (YYYY-MM-DD) and all arithmetic is done on UTC day
 * numbers, so time zones and daylight saving never shift a pay date.
 */
export type ISODate = string;

const DAY = 86400000;

export function toDays(d: ISODate): number {
  const [y, m, dd] = d.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, dd) / DAY);
}

export function fromDays(n: number): ISODate {
  return new Date(n * DAY).toISOString().slice(0, 10);
}

export const iso = (y: number, m: number, d: number): ISODate => fromDays(Math.floor(Date.UTC(y, m - 1, d) / DAY));
export const addDays = (d: ISODate, n: number): ISODate => fromDays(toDays(d) + n);
export const daysBetween = (a: ISODate, b: ISODate): number => toDays(b) - toDays(a);
export const yearOf = (d: ISODate): number => Number(d.slice(0, 4));
export const monthOf = (d: ISODate): number => Number(d.slice(5, 7));
export const dayOf = (d: ISODate): number => Number(d.slice(8, 10));
/** 0 = Sunday … 6 = Saturday. */
export const weekday = (d: ISODate): number => (((toDays(d) + 4) % 7) + 7) % 7;
export const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const endOfMonth = (y: number, m: number): ISODate => iso(y, m, daysInMonth(y, m));
export const isWeekend = (d: ISODate): boolean => weekday(d) === 0 || weekday(d) === 6;
export const minDate = (a: ISODate, b: ISODate): ISODate => (a < b ? a : b);
export const maxDate = (a: ISODate, b: ISODate): ISODate => (a > b ? a : b);

/** Inclusive day count of the overlap of [a1, a2] and [b1, b2] (0 when they don't meet). */
export function overlapDays(a1: ISODate, a2: ISODate, b1: ISODate, b2: ISODate): number {
  return Math.max(0, toDays(minDate(a2, b2)) - toDays(maxDate(a1, b1)) + 1);
}

/** Monday–Friday days in [from, to], inclusive. */
export function workdaysBetween(from: ISODate, to: ISODate): number {
  let n = 0;
  for (let d = toDays(from); d <= toDays(to); d++) if (!isWeekend(fromDays(d))) n++;
  return n;
}

/** Whole years of service on `at` since `start` (anniversary based). */
export function serviceYears(start: ISODate, at: ISODate): number {
  let y = yearOf(at) - yearOf(start);
  if (at.slice(5) < start.slice(5)) y--;
  return Math.max(0, y);
}

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easter(year: number): ISODate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

/** The n-th given weekday of a month (n = 1…5), or the last one when n = -1. */
export function nthWeekday(year: number, month: number, dow: number, n: number): ISODate {
  if (n === -1) {
    const last = endOfMonth(year, month);
    return addDays(last, -((weekday(last) - dow + 7) % 7));
  }
  const first = iso(year, month, 1);
  return addDays(first, ((dow - weekday(first) + 7) % 7) + 7 * (n - 1));
}

/** The Monday before May 25 (Victoria Day / Journée nationale des patriotes): May 18–24. */
export function victoriaDay(year: number): ISODate {
  const may24 = iso(year, 5, 24);
  return addDays(may24, -((weekday(may24) + 6) % 7));
}
