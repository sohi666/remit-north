import { describe, expect, it } from 'vitest';
import pack2026 from '../src/tax/packs/2026.json';
import type { TaxPack } from '../src/tax/types';
import { draftRun, finalizeRun, runTotals } from '../src/payroll/run';
import { formatMonth, monthlyReportHtml, payRegisterHtml, payStubHtml, payStubsHtml, reportMonths, stubLang } from '../src/payroll/stub';
import { remittances } from '../src/payroll/remit';
import { emptyPayroll, type Employee, type PayrollData, type Schedule } from '../src/payroll/types';

const pack = pack2026 as unknown as TaxPack;
const packFor = (y: number) => (y === 2026 ? pack : undefined);
const biweekly: Schedule = { id: 's-b', name: 'Biweekly', frequency: 'biweekly', anchorPeriodEnd: '2026-01-03', payDelayDays: 6 };
const monthly: Schedule = { id: 's-m', name: 'Monthly', frequency: 'monthly', payDelayDays: 0 };

const qc: Employee = {
  id: 'q1', firstName: 'Léa', lastName: 'Tremblay', employeeNo: 'A-17', prov: 'QC', scheduleId: biweekly.id, hireDate: '2025-01-01',
  rates: [{ effective: '2025-01-01', type: 'hourly', amount: 25 }], vacationMode: 'perCheque',
};
const on: Employee = {
  id: 'o1', firstName: '<script>alert(1)</script>', lastName: 'O\'Neil & "Co"', prov: 'ON', scheduleId: monthly.id, hireDate: '2025-01-01',
  rates: [{ effective: '2025-01-01', type: 'salary', amount: 60000 }], vacationMode: 'accrue',
};
// Both on one biweekly run for the multi-employee tests.
const on2: Employee = { ...on, id: 'o2', scheduleId: biweekly.id, rates: [{ effective: '2025-01-01', type: 'salary', amount: 78000, hoursPerWeek: 40 }] };

const data: PayrollData = {
  ...emptyPayroll(),
  company: { name: 'Acme <b>Inc</b>.', craRemitter: 'regular', rqRemitter: 'monthly' },
  schedules: [biweekly, monthly],
  employees: [qc, on2],
};
const company = data.company!;
const draft = draftRun(data, biweekly.id, '2026-03-02');
draft.lines[0].inputs = { weekHours: [{ hours: 45 }, { hours: 38 }], deductions: [{ label: 'Avance <i>x</i>', amount: 20 }], reimbursements: [{ label: 'Parking', amount: 12.5 }], note: 'Hi <b>' };
const { run } = finalizeRun({ data, packFor }, draft);

describe('pay stubs', () => {
  it('picks the language', () => {
    expect(stubLang(qc, 'en')).toBe('fr-en');
    expect(stubLang(qc, 'fr')).toBe('fr-en');
    expect(stubLang(on2, 'en')).toBe('en');
    expect(stubLang(on2, 'fr')).toBe('fr');
  });

  it('builds a bilingual Quebec stub', () => {
    expect(run.status).toBe('final');
    const r = run.lines.find((l) => l.employeeId === 'q1')!.result!;
    const html = payStubHtml({ company, employee: qc, run, lang: 'fr-en' });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toMatch(/RRQ \/ <span class="en">QPP/);
    expect(html).toMatch(/RQAP \/ <span class="en">QPIP/);
    expect(html).toContain('Salaire brut / <span class="en">Gross pay');
    expect(html).toContain('Impôt du Québec');
    expect(html).toContain('Heures supplémentaires / <span class="en">Overtime</span> ×1.5');
    expect(html).toContain('Vacation pay</span> 4%');
    expect(html).toContain(new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' }).format(r.net));
    expect(html).toContain('Avance &lt;i&gt;x&lt;/i&gt;');
    expect(html).toContain('Parking');
    expect(html).toContain('Prepared with Remit North');
    expect(html).not.toMatch(/https?:/);
  });

  it('builds an English stub for Ontario with escaping', () => {
    const r = run.lines.find((l) => l.employeeId === 'o2')!.result!;
    const html = payStubHtml({ company, employee: on2, run, lang: 'en' });
    expect(html).toContain('CPP');
    expect(html).not.toContain('QPIP');
    expect(html).not.toContain('QPP');
    expect(html).toContain('Vacation bank balance');
    expect(html).toContain('Ontario income tax');
    expect(html).not.toContain('Provincial income tax');
    expect(html).toContain(new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(r.net));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('O&#39;Neil &amp; &quot;Co&quot;');
    expect(html).toContain('Acme &lt;b&gt;Inc&lt;/b&gt;.');
    expect(html).toMatch(/[A-Z][a-z]{2} \d{1,2}, 2026/);
  });

  it('formats French dates', () => {
    expect(payStubHtml({ company, employee: on2, run, lang: 'fr' })).toMatch(/\d{1,2} (janv|févr|mars|avr)\.? 2026/);
    expect(payStubHtml({ company, employee: on2, run, lang: 'fr' })).toContain('Impôt sur le revenu – Ontario');
  });

  it('puts one page per employee', () => {
    const html = payStubsHtml({ company, employees: [qc, on2], run, appLang: 'en' });
    expect(html.match(/class="page"/g)).toHaveLength(2);
    expect(html).toContain('page-break-after: always');
    expect(html).toContain('RQAP');
    expect(html).toContain('Federal income tax');
  });

  it('registers totals matching the run', () => {
    const html = payRegisterHtml({ company, employees: [qc, on2], run, lang: 'en' });
    const t = runTotals(run);
    const f = (n: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
    const totalRow = html.match(/<tr class="tot">.*?<\/tr>/s)![0];
    expect(totalRow).toContain(f(t.gross));
    expect(totalRow).toContain(f(t.net));
    expect(html).toContain(f(t.cra));
    expect(html).toContain(f(t.rq));
    expect(html).toContain('size: landscape');
  });

  it('throws for an employee not in the run', () => {
    expect(() => payStubHtml({ company, employee: { ...qc, id: 'zzz' }, run, lang: 'en' })).toThrow();
  });
});

describe('monthly report', () => {
  const fin = (d: PayrollData, date: string) => {
    const dr = draftRun(d, biweekly.id, date);
    dr.lines.find((l) => l.employeeId === 'q1')!.inputs = { weekHours: [{ hours: 40 }, { hours: 40 }] };
    const { run: r } = finalizeRun({ data: d, packFor }, dr);
    expect(r.status).toBe('final');
    return r;
  };
  const base: PayrollData = { ...data, company: { ...company, craAccount: '123456789RP0001', rqAccount: '1234567890RS0001' }, runs: [] };
  const r1 = fin(base, '2026-02-20'); // pays Mar 6
  const r2 = fin({ ...base, runs: [r1] }, '2026-03-02'); // pays Mar 20
  const r3 = fin({ ...base, runs: [r1, r2] }, '2026-03-20'); // pays Apr 3
  const all: PayrollData = { ...base, runs: [r1, r2, r3, { ...r3, id: 'void-1', status: 'void', payDate: '2026-05-01' }] };
  const f = (n: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
  const sum = (k: 'gross' | 'net' | 'cra' | 'rq', runs = [r1, r2]) => Math.round(runs.reduce((s, r) => s + runTotals(r)[k], 0) * 100) / 100;

  it('lists months with saved runs, newest first', () => {
    expect([r1.payDate, r2.payDate, r3.payDate]).toEqual(['2026-03-06', '2026-03-20', '2026-04-03']);
    expect(reportMonths(all)).toEqual(['2026-04', '2026-03']);
    expect(formatMonth('2026-03', 'en')).toBe('March 2026');
    expect(formatMonth('2026-03', 'fr')).toBe('mars 2026');
  });

  it('adds up the month and shows what to remit', () => {
    const html = monthlyReportHtml({ data: all, month: '2026-03', lang: 'en', today: '2026-04-02' });
    expect(html).toContain('Monthly payroll report – Acme &lt;b&gt;Inc&lt;/b&gt;.');
    expect(html).toContain('March 2026');
    expect(html).toContain('size: landscape');
    // Two runs in March, the April one left out.
    expect(html).toContain('Mar 6, 2026');
    expect(html).toContain('Mar 20, 2026');
    expect(html).not.toContain('Apr 3, 2026</td>');
    const summary = html.match(/<table class="sum">.*?<\/table>/s)![0];
    expect(summary).toContain(f(sum('gross')));
    expect(summary).toContain(f(sum('net')));
    expect(summary).toContain(f(sum('cra')));
    expect(summary).toContain(f(sum('rq')));
    // Remittance boxes match the remittance periods for March (regular CRA, monthly Revenu Québec).
    const periods = remittances(all).filter((p) => p.key === '2026-03');
    expect(periods.map((p) => p.agency).sort()).toEqual(['CRA', 'RQ']);
    const cra = periods.find((p) => p.agency === 'CRA')!;
    const rq = periods.find((p) => p.agency === 'RQ')!;
    expect(cra.amount).toBeCloseTo(sum('cra'), 2);
    expect(rq.amount).toBeCloseTo(sum('rq'), 2);
    expect(html).toContain('CRA – payroll deductions (PD7A)');
    expect(html).toContain('Payroll account number (RP)');
    expect(html).toContain('123456789RP0001');
    expect(html).toContain('A – Quebec income tax');
    expect(html).toContain('D – QPIP (employees and employer)');
    expect(html).toContain('1234567890RS0001');
    expect(html).toContain('Apr 15, 2026'); // both due on the 15th of the next month
    expect(html).toContain(f(rq.breakdown.incomeTax));
    // The CRA box lists the federal tax and the Ontario tax it collects in the same payment.
    expect(cra.breakdown.provincialTax.ON).toBeGreaterThan(0);
    expect(html).toContain(`<td>Federal income tax</td><td class="n">${f(cra.breakdown.federalTax)}</td>`);
    expect(html).toContain(`<td>Ontario income tax</td><td class="n">${f(cra.breakdown.provincialTax.ON!)}</td>`);
    expect(html).toContain('Outside Quebec, the CRA collects the provincial or territorial income tax');
    expect(html).not.toContain('CRA (federal)');
    expect(html).toContain(f(cra.grossPayroll));
    expect(html).toContain('Balance to pay');
    expect(html).not.toContain('The period isn’t over yet'); // March is over on Apr 2
    expect(html).toContain('labour standards contribution (CNT)');
    expect(html).not.toContain('<b>Inc</b>');
  });

  it('shows payments, open periods and French labels', () => {
    const paid: PayrollData = { ...all, remittances: [{ id: 'p1', agency: 'CRA', period: '2026-03', amount: 100, paidOn: '2026-04-10' }] };
    const html = monthlyReportHtml({ data: paid, month: '2026-03', lang: 'fr', today: '2026-03-25' });
    expect(html).toContain('Rapport mensuel de paie');
    expect(html).toContain('mars 2026');
    expect(html).toContain('À payer au plus tard le');
    expect(html).toContain('Déjà payé');
    expect(html).toContain('La période n’est pas terminée');
    expect(html).toContain('A – Impôt du Québec');
  });

  it('handles a month without runs', () => {
    const html = monthlyReportHtml({ data: all, month: '2026-07', lang: 'en', today: '2026-08-01' });
    expect(html).toContain('Nothing to remit for this month.');
  });
});
