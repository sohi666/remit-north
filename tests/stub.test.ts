import { describe, expect, it } from 'vitest';
import pack2026 from '../src/tax/packs/2026.json';
import type { TaxPack } from '../src/tax/types';
import { draftRun, finalizeRun, runTotals } from '../src/payroll/run';
import { payRegisterHtml, payStubHtml, payStubsHtml, stubLang } from '../src/payroll/stub';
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
    expect(html).toContain(new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(r.net));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('O&#39;Neil &amp; &quot;Co&quot;');
    expect(html).toContain('Acme &lt;b&gt;Inc&lt;/b&gt;.');
    expect(html).toMatch(/[A-Z][a-z]{2} \d{1,2}, 2026/);
  });

  it('formats French dates', () => {
    expect(payStubHtml({ company, employee: on2, run, lang: 'fr' })).toMatch(/\d{1,2} (janv|févr|mars|avr)\.? 2026/);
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
