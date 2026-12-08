/**
 * Employment standards used for checks and helpers: minimum wage, overtime thresholds, vacation pay and,
 * for the federal, Quebec and Ontario rules, public holidays and the 1/20 holiday pay formula.
 *
 * Status December 2026, from the research notes of Dec 7, 2026 (many rows from secondary sources such as
 * CFIB and Littler; each must be checked on the government site before a release depends on it). Rates
 * change during the year, so every value is effective-dated.
 */
import type { Prov } from '../tax/types';
import { addDays, easter, iso, nthWeekday, victoriaDay, weekday, type ISODate } from './dates';

export type Jurisdiction = Prov | 'FED';

interface Dated<T> {
  from: ISODate;
  value: T;
}

const at = <T>(list: Dated<T>[], date: ISODate): T | undefined => {
  let v: T | undefined;
  for (const d of list) if (d.from <= date) v = d.value;
  return v;
};

/** General minimum wage per hour. */
const MIN_WAGE: Record<Jurisdiction, Dated<number>[]> = {
  FED: [{ from: '2026-04-01', value: 18.15 }],
  AB: [{ from: '2018-10-01', value: 15.0 }],
  BC: [{ from: '2026-06-01', value: 18.25 }],
  MB: [{ from: '2026-10-01', value: 16.4 }],
  NB: [{ from: '2026-04-01', value: 15.9 }],
  NL: [{ from: '2026-04-01', value: 16.35 }],
  NS: [{ from: '2026-04-01', value: 16.75 }, { from: '2026-10-01', value: 17.0 }],
  NT: [{ from: '2026-09-01', value: 17.2 }],
  NU: [{ from: '2026-09-01', value: 20.17 }],
  ON: [{ from: '2026-10-01', value: 17.95 }],
  PE: [{ from: '2026-10-01', value: 17.3 }, { from: '2027-04-01', value: 17.6 }],
  QC: [{ from: '2026-05-01', value: 16.6 }],
  SK: [{ from: '2026-10-01', value: 15.7 }],
  YT: [{ from: '2026-04-01', value: 18.51 }],
};

/** Minimum wage in force on `date`, or undefined when the table has no rate that early. */
export const minimumWage = (j: Jurisdiction, date: ISODate): number | undefined => at(MIN_WAGE[j], date);

export interface OvertimeRule {
  /** Hours per day after which overtime is due (none for weekly-only provinces). */
  daily?: number;
  /** Hours per work week after which overtime is due. */
  weekly: number;
  /** BC: double time after this many hours in a day. */
  doubleAfter?: number;
  /** NB and NL pay overtime at 1.5 × the minimum wage, everyone else at 1.5 × the regular rate. */
  basis: 'regular' | 'minimumWage';
}

const OVERTIME: Record<Jurisdiction, Dated<OvertimeRule>[]> = {
  FED: [{ from: '2000-01-01', value: { daily: 8, weekly: 40, basis: 'regular' } }],
  AB: [{ from: '2000-01-01', value: { daily: 8, weekly: 44, basis: 'regular' } }],
  BC: [{ from: '2000-01-01', value: { daily: 8, weekly: 40, doubleAfter: 12, basis: 'regular' } }],
  MB: [{ from: '2000-01-01', value: { daily: 8, weekly: 40, basis: 'regular' } }],
  NB: [{ from: '2000-01-01', value: { weekly: 44, basis: 'minimumWage' } }],
  NL: [{ from: '2000-01-01', value: { weekly: 40, basis: 'minimumWage' } }],
  NS: [{ from: '2000-01-01', value: { weekly: 48, basis: 'regular' } }],
  NT: [{ from: '2000-01-01', value: { daily: 8, weekly: 40, basis: 'regular' } }],
  NU: [{ from: '2000-01-01', value: { daily: 8, weekly: 40, basis: 'regular' } }],
  ON: [{ from: '2000-01-01', value: { weekly: 44, basis: 'regular' } }],
  PE: [
    { from: '2000-01-01', value: { weekly: 48, basis: 'regular' } },
    { from: '2026-06-30', value: { weekly: 44, basis: 'regular' } },
  ],
  QC: [{ from: '2000-01-01', value: { weekly: 40, basis: 'regular' } }],
  SK: [{ from: '2000-01-01', value: { daily: 8, weekly: 40, basis: 'regular' } }],
  YT: [{ from: '2000-01-01', value: { daily: 8, weekly: 40, basis: 'regular' } }],
};

export const overtimeRule = (j: Jurisdiction, date: ISODate): OvertimeRule => at(OVERTIME[j], date)!;

/** Overtime hourly rate for a given regular rate and multiplier. */
export function overtimeRate(j: Jurisdiction, date: ISODate, regularRate: number, multiplier: number): number {
  const rule = overtimeRule(j, date);
  const base = rule.basis === 'minimumWage' ? (minimumWage(j, date) ?? regularRate) : regularRate;
  return Math.round(base * multiplier * 10000) / 10000;
}

export interface VacationStep {
  /** Completed years of service from which the step applies. */
  years: number;
  weeks: number;
  rate: number;
}

const V4 = { years: 0, weeks: 2, rate: 0.04 };
const step6 = (years: number): VacationStep => ({ years, weeks: 3, rate: 0.06 });

const VACATION: Record<Jurisdiction, Dated<VacationStep[]>[]> = {
  FED: [{ from: '2000-01-01', value: [V4, step6(5), { years: 10, weeks: 4, rate: 0.08 }] }],
  AB: [{ from: '2000-01-01', value: [V4, step6(5)] }],
  BC: [{ from: '2000-01-01', value: [V4, step6(5)] }],
  MB: [{ from: '2000-01-01', value: [V4, step6(5)] }],
  NB: [{ from: '2000-01-01', value: [V4, step6(8)] }],
  NL: [{ from: '2000-01-01', value: [V4, step6(15)] }],
  NS: [{ from: '2000-01-01', value: [V4, step6(8)] }],
  NT: [{ from: '2000-01-01', value: [V4, step6(6)] }],
  NU: [{ from: '2000-01-01', value: [V4, step6(6)] }],
  ON: [{ from: '2000-01-01', value: [V4, step6(5)] }],
  PE: [
    { from: '2000-01-01', value: [V4, step6(8)] },
    { from: '2026-06-30', value: [V4, step6(5)] },
  ],
  QC: [{ from: '2000-01-01', value: [V4, step6(3)] }],
  SK: [{ from: '2000-01-01', value: [{ years: 0, weeks: 3, rate: 3 / 52 }, { years: 10, weeks: 4, rate: 4 / 52 }] }],
  YT: [{ from: '2000-01-01', value: [V4] }],
};

/** Minimum vacation for the years of service: weeks and vacation pay rate. */
export function vacationStep(j: Jurisdiction, date: ISODate, years: number): VacationStep {
  const steps = at(VACATION[j], date)!;
  let s = steps[0];
  for (const x of steps) if (years >= x.years) s = x;
  return s;
}

/** Alberta excludes overtime and general holiday pay from vacation pay; the others use all wages. */
export const vacationExcludesOvertime = (j: Jurisdiction): boolean => j === 'AB';

export interface Holiday {
  date: ISODate;
  name: { en: string; fr: string };
}

const h = (date: ISODate, en: string, fr: string): Holiday => ({ date, name: { en, fr } });

/**
 * Public holidays whose pay the app can calculate (1/20 formula): Canada Labour Code, Quebec and Ontario.
 * Quebec moves June 24 and July 1 to the next day when they fall on a Sunday. Other provinces: none yet
 * (the employer enters holiday pay).
 */
export function holidays(j: Jurisdiction, year: number): Holiday[] {
  const goodFriday = addDays(easter(year), -2);
  const newYear = h(iso(year, 1, 1), "New Year's Day", 'Jour de l’An');
  const gf = h(goodFriday, 'Good Friday', 'Vendredi saint');
  const canadaDay = h(iso(year, 7, 1), 'Canada Day', 'Fête du Canada');
  const labour = h(nthWeekday(year, 9, 1, 1), 'Labour Day', 'Fête du Travail');
  const thanks = h(nthWeekday(year, 10, 1, 2), 'Thanksgiving', 'Action de grâce');
  const xmas = h(iso(year, 12, 25), 'Christmas Day', 'Noël');
  const boxing = h(iso(year, 12, 26), 'Boxing Day', 'Lendemain de Noël');
  const sundayToMonday = (d: ISODate) => (weekday(d) === 0 ? addDays(d, 1) : d);
  if (j === 'QC') {
    return [
      newYear,
      gf,
      h(victoriaDay(year), "National Patriots' Day", 'Journée nationale des patriotes'),
      h(sundayToMonday(iso(year, 6, 24)), 'Fête nationale du Québec', 'Fête nationale du Québec'),
      h(sundayToMonday(iso(year, 7, 1)), 'Canada Day', 'Fête du Canada'),
      labour,
      thanks,
      xmas,
    ];
  }
  if (j === 'ON') {
    return [newYear, h(nthWeekday(year, 2, 1, 3), 'Family Day', 'Jour de la Famille'), gf, h(victoriaDay(year), 'Victoria Day', 'Fête de la Reine'), canadaDay, labour, thanks, xmas, boxing];
  }
  if (j === 'FED') {
    return [
      newYear,
      gf,
      h(victoriaDay(year), 'Victoria Day', 'Fête de la Reine'),
      canadaDay,
      labour,
      h(iso(year, 9, 30), 'National Day for Truth and Reconciliation', 'Journée nationale de la vérité et de la réconciliation'),
      thanks,
      h(iso(year, 11, 11), 'Remembrance Day', 'Jour du Souvenir'),
      xmas,
      boxing,
    ];
  }
  return [];
}

/** Jurisdictions where the app calculates holiday pay as 1/20 of the four weeks of wages before the holiday's week. */
export const holidayPayOneTwentieth = (j: Jurisdiction): boolean => j === 'QC' || j === 'ON' || j === 'FED';

/** Ontario adds the vacation pay payable in those four weeks to the wages (Quebec and the Code do not). */
export const holidayPayIncludesVacation = (j: Jurisdiction): boolean => j === 'ON';
