/**
 * Payroll Lite domain: the company, its pay schedules, employees with effective-dated rates, pay runs and
 * remittances. Everything here is plain data (JSON-safe) so it can be stored on the device, exported and
 * re-imported; all calculations live in the other modules and take this data as input.
 */
import type { Prov } from '../tax/types';
import type { ISODate } from './dates';

export type PayFrequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';

/** How often source deductions are remitted (Phase 1: the common types). */
export type CraRemitter = 'quarterly' | 'regular' | 'threshold1';
export type RqRemitter = 'annual' | 'quarterly' | 'monthly';

export interface Company {
  name: string;
  /** CRA payroll program account (e.g. 123456789RP0001); shown on remittance slips only. */
  craAccount?: string;
  /** Revenu Québec identification and file number (Quebec employers). */
  rqAccount?: string;
  craRemitter: CraRemitter;
  rqRemitter: RqRemitter;
  /** Workers' compensation premium (CNESST, WSIB, WorkSafeBC…), share of insurable gross. */
  wcbRate?: number;
  /** Quebec health services fund rate (default: the pack's services rate). */
  hsfRate?: number;
}

export interface Schedule {
  id: string;
  name: string;
  frequency: PayFrequency;
  /**
   * Weekly/biweekly: the last day of one pay period (all others follow every 7 or 14 days).
   * Semi-monthly periods are the 1st–15th and 16th–end; monthly periods are calendar months.
   */
  anchorPeriodEnd?: ISODate;
  /** Days from the end of a period to its pay date (0 = paid on the last day). */
  payDelayDays: number;
}

export type PayType = 'salary' | 'hourly';

/** A pay rate that applies from `effective` until the next change. */
export interface RateChange {
  effective: ISODate;
  type: PayType;
  /** Salary: annual amount. Hourly: dollars per hour. */
  amount: number;
  /** Normal hours per week (salaried: converts salary to an hourly rate for overtime and checks). */
  hoursPerWeek?: number;
}

export type VacationMode = 'perCheque' | 'accrue' | 'time';

export interface Employee {
  id: string;
  firstName: string;
  lastName: string;
  employeeNo?: string;
  /** Province of employment (where the employee reports for work). */
  prov: Prov;
  /** Federally regulated employer (banks, telecom, transport…): Canada Labour Code standards apply. */
  federal?: boolean;
  scheduleId: string;
  hireDate: ISODate;
  /** Last day worked; no pay runs after it. */
  endDate?: ISODate;
  rates: RateChange[];
  /** Total claim amounts from the TD1 forms (default: basic personal amounts). */
  federalClaim?: number;
  provincialClaim?: number;
  /** Extra income tax the employee asked to withhold each pay. */
  extraTax?: number;
  /** Ontario tax reduction dependants (TD1ON). */
  dependants?: number;
  /** Owner-manager or related person with > 40% of the voting shares: no EI. */
  eiExempt?: boolean;
  /** CPP/QPP not payable (under 18, over 70, or CPP election to stop). */
  pensionExempt?: boolean;
  /**
   * Vacation: `perCheque` pays the percentage on every cheque, `accrue` banks it in dollars until paid out,
   * `time` (salaried) keeps the salary during vacation and tracks days.
   */
  vacationMode: VacationMode;
  /** Vacation pay rate override (default: the province's minimum for the years of service). */
  vacationRate?: number;
  /** The company owner (owner-manager mode). */
  owner?: boolean;
  /** Year-to-date totals from another payroll system, for employees added mid-year. */
  opening?: OpeningBalance;
}

/** Year-to-date amounts already paid in the year before the first pay run in this app. */
export interface OpeningBalance {
  year: number;
  gross: number;
  pension: number;
  pension2: number;
  ei: number;
  qpip: number;
  federalTax: number;
  provincialTax: number;
  vacationBank?: number;
}

/**
 * Hours worked in one work week of a weekly or biweekly period (work weeks follow the pay periods).
 * `hours` is the total, including any daily overtime and double time entered next to it; whatever
 * straight time is left above the weekly threshold becomes overtime automatically.
 */
export interface WeekHours {
  hours: number;
  /** Daily overtime hours at 1.5× included in `hours` (provinces with a daily threshold). */
  dailyOvertime?: number;
  /** Double-time hours included in `hours` (BC: over 12 hours in a day). */
  doubleTime?: number;
}

export interface OvertimeLine {
  hours: number;
  /** 1.5 for time and a half, 2 for double time. */
  multiplier: number;
  label?: string;
}

export interface ExtraLine {
  label: string;
  amount: number;
}

/** What the employer enters for one employee in one pay run. */
export interface PayInputs {
  /** Hourly (weekly/biweekly schedules): hours worked in each work week of the period. */
  weekHours?: WeekHours[];
  /** Hourly: regular hours, when not using weekHours. */
  regularHours?: number;
  /** Overtime entered by hand (daily overtime, double time, …). */
  overtime?: OvertimeLine[];
  /** Salaried: unpaid absence in hours (deducted at the hourly equivalent). */
  unpaidHours?: number;
  /** Salaried: replaces the calculated salary for the period. */
  salaryOverride?: number;
  /** Public holiday pay (from the helper or entered). */
  holidayPay?: number;
  /** Vacation pay paid out of the bank (accrue mode). */
  vacationPayout?: number;
  /** Vacation days taken (time mode, for the balance). */
  vacationDays?: number;
  /** Other taxable earnings paid with the regular pay (commission, shift premium…). */
  otherEarnings?: ExtraLine[];
  /** Non-taxable reimbursements (expenses), added to net pay. */
  reimbursements?: ExtraLine[];
  /** After-tax deductions (advances, garnishments, employee share of benefits). */
  deductions?: ExtraLine[];
  note?: string;
}

export interface EarningLine {
  code: 'salary' | 'regular' | 'overtime' | 'vacation' | 'holiday' | 'other' | 'unpaid';
  label: string;
  hours?: number;
  rate?: number;
  amount: number;
}

/** Calculated result for one employee in one pay run (kept with the run, so history never changes). */
export interface PayResult {
  /** Province of employment used for this run (absent in runs saved before Dec 2026: use the employee's). */
  prov?: Prov;
  earnings: EarningLine[];
  gross: number;
  pension: number;
  pension2: number;
  ei: number;
  qpip: number;
  federalTax: number;
  provincialTax: number;
  deductions: ExtraLine[];
  reimbursements: ExtraLine[];
  net: number;
  employer: { pension: number; pension2: number; ei: number; qpip: number; hsf: number; cnt: number; wcb: number; total: number };
  remit: { cra: number; rq: number };
  /** Vacation pay added to the bank this run (accrue mode) and the bank after the run. */
  vacationAccrued: number;
  vacationBank: number;
  /** Straight-time wages by work week (or for the whole period), for the 1/20 holiday pay formula. */
  wageBlocks: WageBlock[];
  /** Year-to-date after this run (pay-date year). */
  ytd: YtdTotals;
}

export interface WageBlock {
  start: ISODate;
  end: ISODate;
  /** Wages without overtime, holiday pay or vacation pay. */
  wages: number;
  /** Vacation pay paid or accrued on those wages. */
  vacation: number;
}

export interface YtdTotals {
  gross: number;
  pensionable: number;
  pension: number;
  pension2: number;
  ei: number;
  qpip: number;
  federalTax: number;
  provincialTax: number;
  net: number;
  vacationPaid: number;
  vacationDaysTaken: number;
}

export interface PayLine {
  employeeId: string;
  inputs: PayInputs;
  result?: PayResult;
}

export type RunStatus = 'draft' | 'final' | 'void';

export interface PayRun {
  id: string;
  scheduleId: string;
  periodStart: ISODate;
  periodEnd: ISODate;
  payDate: ISODate;
  /** Pay periods in the pay-date year for this schedule (P in the CRA formulas: 52, 53, 26, 27, 24, 12). */
  periodsInYear: number;
  status: RunStatus;
  lines: PayLine[];
  /** Tax tables used (e.g. 2027.01.1). */
  packVersion?: string;
  createdAt: string;
  finalizedAt?: string;
}

/** A remittance the employer made (recorded by hand). */
export interface RemittancePayment {
  id: string;
  agency: 'CRA' | 'RQ';
  /** Remitting period key, e.g. 2027-01 (monthly), 2027-Q1, 2027 (annual), 2027-01a/b (threshold 1). */
  period: string;
  amount: number;
  paidOn: ISODate;
  confirmation?: string;
}

export interface PayrollData {
  version: 1;
  company?: Company;
  schedules: Schedule[];
  employees: Employee[];
  runs: PayRun[];
  remittances: RemittancePayment[];
}

export const emptyPayroll = (): PayrollData => ({ version: 1, schedules: [], employees: [], runs: [], remittances: [] });
