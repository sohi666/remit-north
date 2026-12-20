import { describe, expect, it } from 'vitest';
import pack2026 from '../src/tax/packs/2026.json';
import { calcPeriod } from '../src/tax/engine/payroll';
import { PROVINCES, type TaxPack } from '../src/tax/types';

const pack = pack2026 as unknown as TaxPack;
const r2 = (n: number) => Math.round(n * 100) / 100;

describe('what each remittance contains', () => {
  it('outside Quebec, the CRA payment includes the provincial income tax', () => {
    for (const prov of PROVINCES.filter((p) => p !== 'QC')) {
      const r = calcPeriod(pack, { prov, grossPerPeriod: 5000, periods: 12 }).result;
      expect(r.provincialTax, prov).toBeGreaterThan(0);
      expect(r.remit.rq, prov).toBe(0);
      expect(r.remit.cra, prov).toBeCloseTo(r2(r.federalTax + r.provincialTax + 2 * (r.pension + r.pension2) + r.ei + r.employer.ei), 2);
    }
  });

  it('in Quebec, Quebec tax, QPP, QPIP and HSF go to Revenu Québec; federal tax and EI to the CRA', () => {
    const r = calcPeriod(pack, { prov: 'QC', grossPerPeriod: 5000, periods: 12 }).result;
    expect(r.remit.cra).toBeCloseTo(r2(r.federalTax + r.ei + r.employer.ei), 2);
    expect(r.remit.rq).toBeCloseTo(r2(r.provincialTax + 2 * (r.pension + r.pension2) + r.qpip + r.employer.qpip + r.employer.hsf), 2);
  });
});
