import { describe, expect, it } from 'vitest';
import pack2026 from '../src/tax/packs/2026.json';
import type { TaxPack } from '../src/tax/types';
import { calcPeriod } from '../src/tax/engine/payroll';
import { easter, victoriaDay, weekday, workdaysBetween } from '../src/payroll/dates';
import { periodContaining, periodsForYear, periodsInYear } from '../src/payroll/schedule';
import { computeEarnings, holidayPay, periodSalary } from '../src/payroll/earnings';
import { computeRun, draftRun, finalizeRun, historyBefore, runTotals, type RunContext } from '../src/payroll/run';
import { nextBusinessDay, remitPeriod, remittances } from '../src/payroll/remit';
import { holidays, minimumWage, vacationStep } from '../src/payroll/standards';
import { emptyPayroll, type Employee, type PayrollData, type Schedule } from '../src/payroll/types';

const pack = pack2026 as unknown as TaxPack;
const packFor = (y: number) => (y === 2026 ? pack : undefined);

const monthly: Schedule = { id: 's-m', name: 'Monthly', frequency: 'monthly', payDelayDays: 0 };
const biweekly: Schedule = { id: 's-b', name: 'Biweekly', frequency: 'biweekly', anchorPeriodEnd: '2026-01-03', payDelayDays: 6 };
const semi: Schedule = { id: 's-s', name: 'Semi-monthly', frequency: 'semimonthly', payDelayDays: 0 };

const emp = (o: Partial<Employee>): Employee => ({
  id: 'e1',
  firstName: 'Ada',
  lastName: 'Test',
  prov: 'QC',
  scheduleId: monthly.id,
  hireDate: '2025-01-01',
  rates: [{ effective: '2025-01-01', type: 'salary', amount: 60000 }],
  vacationMode: 'time',
  ...o,
});

const dataWith = (employees: Employee[], extra: Partial<PayrollData> = {}): PayrollData => ({
  ...emptyPayroll(),
  company: { name: 'Test Inc.', craRemitter: 'regular', rqRemitter: 'monthly' },
  schedules: [monthly, biweekly, semi],
  employees,
  ...extra,
});

describe('calendar', () => {
  it('finds Easter, Victoria Day and weekdays', () => {
    expect(easter(2026)).toBe('2026-04-05');
    expect(easter(2027)).toBe('2027-03-28');
    expect(victoriaDay(2026)).toBe('2026-05-18');
    expect(victoriaDay(2027)).toBe('2027-05-24');
    expect(weekday('2027-02-15')).toBe(1);
    expect(workdaysBetween('2027-03-01', '2027-03-31')).toBe(23);
  });

  it('lists Quebec holidays with the Sunday rule', () => {
    const qc = holidays('QC', 2029).map((h) => h.date);
    expect(qc).toContain('2029-06-25'); // June 24, 2029 is a Sunday
    expect(qc).toContain('2029-07-02'); // July 1, 2029 is a Sunday
    expect(holidays('ON', 2027).map((h) => h.date)).toContain('2027-02-15'); // Family Day
  });
});

describe('schedules', () => {
  it('counts pay dates in the pay-date year', () => {
    expect(periodsInYear(monthly, 2027)).toBe(12);
    expect(periodsInYear(semi, 2027)).toBe(24);
    expect(periodsInYear({ ...biweekly, anchorPeriodEnd: '2027-01-02', payDelayDays: 6 }, 2027)).toBe(26); // pay dates from Jan 8
    expect(periodsInYear({ ...biweekly, anchorPeriodEnd: '2026-12-26', payDelayDays: 6 }, 2027)).toBe(27); // pay dates from Jan 1
    expect(periodsInYear({ id: 'w', name: 'w', frequency: 'weekly', anchorPeriodEnd: '2026-12-26', payDelayDays: 6 }, 2027)).toBe(53);
  });

  it('builds periods with pay dates', () => {
    expect(periodContaining(semi, '2027-02-20')).toEqual({ start: '2027-02-16', end: '2027-02-28', payDate: '2027-02-28' });
    expect(periodContaining(biweekly, '2026-01-10')).toEqual({ start: '2026-01-04', end: '2026-01-17', payDate: '2026-01-23' });
    const ps = periodsForYear({ ...monthly, payDelayDays: 5 }, 2027);
    expect(ps[0].start).toBe('2026-12-01'); // December's pay lands on Jan 5, 2027
    expect(ps).toHaveLength(12);
  });
});

describe('earnings', () => {
  it('prorates a mid-month raise by working days', () => {
    const e = emp({ rates: [{ effective: '2025-01-01', type: 'salary', amount: 78000 }, { effective: '2027-03-16', type: 'salary', amount: 90000 }] });
    expect(periodSalary(e, periodContaining(monthly, '2027-02-10'), 12).amount).toBe(6500);
    // 11 of 23 working days at 78,000, 12 at 90,000
    expect(periodSalary(e, periodContaining(monthly, '2027-03-10'), 12).amount).toBe(7021.74);
    expect(periodSalary(e, periodContaining(monthly, '2027-04-10'), 12).amount).toBe(7500);
  });

  it('prorates a hire in the middle of the period', () => {
    const e = emp({ hireDate: '2027-03-16', rates: [{ effective: '2027-03-16', type: 'salary', amount: 69000 }] });
    expect(periodSalary(e, periodContaining(monthly, '2027-03-10'), 12).amount).toBe(3000); // 5750 × 12/23
  });

  it('splits weekly overtime (Quebec, over 40 h) and pays 4% vacation on every cheque', () => {
    const e = emp({ scheduleId: biweekly.id, rates: [{ effective: '2025-01-01', type: 'hourly', amount: 25 }], vacationMode: 'perCheque' });
    const p = periodContaining(biweekly, '2026-03-02');
    const r = computeEarnings(e, { weekHours: [{ hours: 45 }, { hours: 38 }] }, { schedule: biweekly, period: p, periodsInYear: 26, vacationBank: 0 });
    expect(r.lines.find((l) => l.code === 'regular')).toMatchObject({ hours: 78, amount: 1950 });
    expect(r.lines.find((l) => l.code === 'overtime')).toMatchObject({ hours: 5, rate: 37.5, amount: 187.5 });
    expect(r.lines.find((l) => l.code === 'vacation')?.amount).toBe(85.5);
    expect(r.gross).toBe(2223);
  });

  it('uses 6% vacation in Quebec from 3 years of service', () => {
    expect(vacationStep('QC', '2027-01-31', 2).rate).toBe(0.04);
    expect(vacationStep('QC', '2027-01-31', 3).rate).toBe(0.06);
    expect(vacationStep('SK', '2027-01-31', 0).rate).toBeCloseTo(3 / 52, 10);
    expect(vacationStep('PE', '2026-07-01', 6).rate).toBe(0.06); // 5 years since June 30, 2026
    expect(vacationStep('PE', '2026-06-01', 6).rate).toBe(0.04);
  });

  it('does not double count daily overtime (Alberta: 4 × 10 h)', () => {
    const e = emp({ prov: 'AB', scheduleId: biweekly.id, rates: [{ effective: '2025-01-01', type: 'hourly', amount: 20 }] });
    const p = periodContaining(biweekly, '2026-03-02');
    const r = computeEarnings(e, { weekHours: [{ hours: 40, dailyOvertime: 8 }, { hours: 0 }] }, { schedule: biweekly, period: p, periodsInYear: 26, vacationBank: 0 });
    expect(r.lines.find((l) => l.code === 'regular')?.hours).toBe(32);
    expect(r.lines.find((l) => l.code === 'overtime')).toMatchObject({ hours: 8, amount: 240 });
  });

  it('pays BC double time and weekly overtime on straight time', () => {
    const e = emp({ prov: 'BC', scheduleId: biweekly.id, rates: [{ effective: '2025-01-01', type: 'hourly', amount: 30 }] });
    const p = periodContaining(biweekly, '2026-03-02');
    const r = computeEarnings(e, { weekHours: [{ hours: 50, dailyOvertime: 4, doubleTime: 2 }] }, { schedule: biweekly, period: p, periodsInYear: 26, vacationBank: 0 });
    // straight 44 → 40 regular + 4 weekly OT; 1.5×: 4 daily + 4 weekly; 2×: 2
    expect(r.lines.filter((l) => l.code === 'overtime').map((l) => [l.hours, l.amount])).toEqual([[8, 360], [2, 120]]);
    expect(r.gross).toBe(1200 + 360 + 120);
  });

  it('banks vacation pay and pays it out without going negative', () => {
    const e = emp({ scheduleId: biweekly.id, rates: [{ effective: '2025-01-01', type: 'hourly', amount: 20 }], vacationMode: 'accrue' });
    const p = periodContaining(biweekly, '2026-03-02');
    const r = computeEarnings(e, { regularHours: 80, vacationPayout: 500 }, { schedule: biweekly, period: p, periodsInYear: 26, vacationBank: 100 });
    expect(r.vacationAccrued).toBe(64);
    expect(r.vacationPaid).toBe(164);
    expect(r.vacationBank).toBe(0);
    expect(r.notes).toContain('vacationPayoutCapped');
  });

  it('computes 1/20 holiday pay from the four weeks before the holiday week', () => {
    // Weeks Sun–Sat; holiday Mon 2026-09-07 (Labour Day): window Aug 9 – Sep 5.
    const blocks = [
      { start: '2026-08-09', end: '2026-08-22', wages: 1600, vacation: 64 },
      { start: '2026-08-23', end: '2026-09-05', wages: 1400, vacation: 56 },
      { start: '2026-07-26', end: '2026-08-08', wages: 9999, vacation: 0 },
    ];
    expect(holidayPay('QC', '2026-09-07', blocks).amount).toBe(150);
    expect(holidayPay('ON', '2026-09-07', blocks).amount).toBe(156);
  });

  it('knows minimum wages by date', () => {
    expect(minimumWage('PE', '2027-03-31')).toBe(17.3);
    expect(minimumWage('PE', '2027-04-01')).toBe(17.6);
    expect(minimumWage('QC', '2026-12-31')).toBe(16.6);
  });
});

describe('pay runs', () => {
  const ctx = (data: PayrollData): RunContext => ({ data, packFor });

  it('matches the calculator for a plain salary run', () => {
    const e = emp({ prov: 'ON', rates: [{ effective: '2025-01-01', type: 'salary', amount: 60000 }] });
    const data = dataWith([e]);
    const { run, issues } = computeRun(ctx(data), draftRun(data, monthly.id, '2026-11-10'));
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    const r = run.lines[0].result!;
    const direct = calcPeriod(pack, { prov: 'ON', grossPerPeriod: 5000, periods: 12 }).result;
    expect(r.gross).toBe(5000);
    expect([r.pension, r.ei, r.federalTax, r.provincialTax, r.net]).toEqual([direct.pension, direct.ei, direct.federalTax, direct.provincialTax, direct.net]);
  });

  it('carries year-to-date between runs so CPP and EI stop at their maximums', () => {
    const e = emp({ prov: 'ON', rates: [{ effective: '2025-01-01', type: 'salary', amount: 120000 }] });
    const data = dataWith([e]);
    for (let m = 1; m <= 12; m++) {
      const d = `2026-${String(m).padStart(2, '0')}-10`;
      const f = finalizeRun(ctx(data), draftRun(data, monthly.id, d), `2026-${String(m).padStart(2, '0')}-28T12:00:00Z`);
      expect(f.run.status).toBe('final');
      data.runs.push(f.run);
    }
    const ytd = data.runs[11].lines[0].result!.ytd;
    expect(ytd.gross).toBe(120000);
    expect(ytd.pension).toBeCloseTo(4230.45, 2); // 2026 CPP maximum
    expect(ytd.pension2).toBeCloseTo(416, 2);
    expect(ytd.ei).toBeCloseTo(1123.07, 2);
    const h = historyBefore(data, e, { id: 'x', payDate: '2027-01-31' });
    expect(h.ytd.gross).toBe(0); // a new year starts from zero
  });

  it('uses opening balances for employees added mid-year', () => {
    const e = emp({ prov: 'ON', rates: [{ effective: '2025-01-01', type: 'salary', amount: 120000 }], opening: { year: 2026, gross: 70000, pension: 4100, pension2: 0, ei: 1100, qpip: 0, federalTax: 12000, provincialTax: 5000 } });
    const data = dataWith([e]);
    const { run } = computeRun(ctx(data), draftRun(data, monthly.id, '2026-12-10'));
    const r = run.lines[0].result!;
    expect(r.pension).toBe(130.45); // up to the 4,230.45 maximum
    expect(r.ei).toBe(23.07); // up to 1,123.07
    expect(r.pension2).toBe(216); // 4% of 80,000 − 74,600
    expect(r.ytd.gross).toBe(80000);
  });

  it('refuses to finalize with a negative net pay', () => {
    const e = emp({ prov: 'ON', rates: [{ effective: '2025-01-01', type: 'salary', amount: 12000 }] });
    const data = dataWith([e]);
    const d = draftRun(data, monthly.id, '2026-11-10');
    d.lines[0].inputs = { deductions: [{ label: 'Advance', amount: 5000 }] };
    const f = finalizeRun(ctx(data), d);
    expect(f.run.status).toBe('draft');
    expect(f.issues.some((i) => i.code === 'negativeNet')).toBe(true);
  });

  it('flags minimum wage, missing overtime and suggests holiday pay', () => {
    const e = emp({ scheduleId: biweekly.id, rates: [{ effective: '2025-01-01', type: 'hourly', amount: 15 }] });
    const data = dataWith([e]);
    const d = draftRun(data, biweekly.id, '2026-09-08'); // period Aug 30 – Sep 12 contains Labour Day
    d.lines[0].inputs = { regularHours: 90 };
    const codes = computeRun(ctx(data), d).issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['belowMinimumWage', 'overtimeNotEntered', 'holidayPaySuggested']));
  });

  it('adds up a run and its remittances (Quebec: CRA and Revenu Québec)', () => {
    const e1 = emp({ id: 'qc', prov: 'QC', rates: [{ effective: '2025-01-01', type: 'salary', amount: 60000 }] });
    const e2 = emp({ id: 'on', prov: 'ON', rates: [{ effective: '2025-01-01', type: 'salary', amount: 48000 }] });
    const data = dataWith([e1, e2]);
    const f = finalizeRun(ctx(data), draftRun(data, monthly.id, '2026-05-10'), '2026-05-31T12:00:00Z');
    data.runs.push(f.run);
    const t = runTotals(f.run);
    expect(t.gross).toBe(9000);
    const rs = remittances(data);
    const cra = rs.find((r) => r.agency === 'CRA')!;
    const rq = rs.find((r) => r.agency === 'RQ')!;
    expect(cra.key).toBe('2026-05');
    expect(cra.due).toBe('2026-06-15');
    expect(cra.amount).toBeCloseTo(t.cra, 2);
    expect(rq.amount).toBeCloseTo(t.rq, 2);
    expect(cra.grossPayroll).toBe(9000);
    expect(cra.employeesLastPay).toBe(2);
    expect(rq.breakdown.hsf).toBeGreaterThan(0);
    // CRA: federal tax for both, Ontario tax for the Ontario employee only; Revenu Québec: Quebec tax.
    const lq = f.run.lines.find((l) => l.employeeId === 'qc')!.result!;
    const lo = f.run.lines.find((l) => l.employeeId === 'on')!.result!;
    expect(cra.breakdown.federalTax).toBeCloseTo(lq.federalTax + lo.federalTax, 2);
    expect(Object.keys(cra.breakdown.provincialTax)).toEqual(['ON']);
    expect(cra.breakdown.provincialTax.ON).toBeCloseTo(lo.provincialTax, 2);
    expect(lo.provincialTax).toBeGreaterThan(0);
    expect(cra.breakdown.incomeTax).toBeCloseTo(cra.breakdown.federalTax + cra.breakdown.provincialTax.ON!, 2);
    expect(cra.amount).toBeCloseTo(cra.breakdown.incomeTax + cra.breakdown.pension + cra.breakdown.ei, 2);
    expect(rq.breakdown.incomeTax).toBeCloseTo(lq.provincialTax, 2);
    expect(rq.breakdown.provincialTax).toEqual({});
    // A later move to Ontario doesn't move May's Quebec deductions to the CRA.
    e1.prov = 'ON';
    const moved = remittances(data);
    expect(moved.find((r) => r.agency === 'RQ')!.amount).toBeCloseTo(rq.amount, 2);
    expect(moved.find((r) => r.agency === 'CRA')!.breakdown.provincialTax).toEqual(cra.breakdown.provincialTax);
    e1.prov = 'QC';
    data.remittances.push({ id: 'p1', agency: 'CRA', period: '2026-05', amount: cra.amount, paidOn: '2026-06-10' });
    expect(remittances(data).find((r) => r.agency === 'CRA')!.balance).toBe(0);
  });
});

describe('remittance due dates', () => {
  const data = (craRemitter: 'regular' | 'quarterly' | 'threshold1', rqRemitter: 'monthly' | 'quarterly' | 'annual') =>
    dataWith([], { company: { name: 'x', craRemitter, rqRemitter } });

  it('moves weekend and holiday due dates to the next business day', () => {
    expect(remitPeriod(data('regular', 'monthly'), 'CRA', '2027-04-30').due).toBe('2027-05-17'); // May 15, 2027 is a Saturday
    expect(nextBusinessDay('CRA', '2022-04-15')).toBe('2022-04-19'); // Good Friday, then Easter Monday
    expect(nextBusinessDay('RQ', '2027-06-24')).toBe('2027-06-25'); // Fête nationale
  });

  it('handles quarterly, annual and threshold 1 remitters', () => {
    expect(remitPeriod(data('quarterly', 'quarterly'), 'CRA', '2027-02-26')).toMatchObject({ key: '2027-Q1', due: '2027-04-15' });
    expect(remitPeriod(data('regular', 'annual'), 'RQ', '2027-06-30')).toMatchObject({ key: '2027', due: '2028-01-17' }); // Jan 15, 2028 is a Saturday
    expect(remitPeriod(data('threshold1', 'monthly'), 'CRA', '2027-03-12')).toMatchObject({ key: '2027-03a', due: '2027-03-25' });
    expect(remitPeriod(data('threshold1', 'monthly'), 'CRA', '2027-03-26')).toMatchObject({ key: '2027-03b', due: '2027-04-12' }); // Apr 10, 2027 is a Saturday
  });
});
