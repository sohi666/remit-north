import { describe, expect, it } from 'vitest';
import { calcPeriod, emptyYtd } from '../src/tax/engine/payroll';
import type { TaxPack } from '../src/tax/types';
import pack2027 from '../src/tax/packs/2027.json';

const pack = pack2027 as unknown as TaxPack;

describe('2027 pack (T4127 124th edition)', () => {
  it('matches the CRA CPP/CPP2 worked example (Appendix 1, scenario 1: 24 pays of $4,200)', () => {
    // Table 1 of the guide: C and C2 for each pay period.
    const C = [...Array(18).fill(233.11), 13.02, 0, 0, 0, 0, 0];
    const C2 = [...Array(18).fill(0), 124.0, 168.0, 136.0, 0, 0, 0];
    let ytd = emptyYtd();
    for (let i = 0; i < 24; i++) {
      const r = calcPeriod(pack, { prov: 'ON', grossPerPeriod: 4200, periods: 24 }, ytd);
      expect(r.result.pension, `period ${i + 1} CPP`).toBeCloseTo(C[i], 2);
      expect(r.result.pension2, `period ${i + 1} CPP2`).toBeCloseTo(C2[i], 2);
      ytd = r.ytd;
    }
    expect(ytd.pension).toBeCloseTo(4209, 2);
    expect(ytd.pension2).toBeCloseTo(428, 2);
  });

  it('uses the 2027 maximums', () => {
    expect(pack.cpp.rate).toBe(0.0575);
    expect(pack.ei.mie).toBe(70800);
    expect(pack.qpip.mie).toBe(106000);
  });
});
