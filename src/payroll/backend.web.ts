/** Web preview storage for payroll (QA and screenshots only): browser storage, not encrypted. */
import { kv } from '../state/kv';
import { emptyPayroll, type PayrollData } from './types';
import type { PayrollBackend } from './persist';

const KEY = 'payroll.web.v1';

export function openBackend(): PayrollBackend {
  const read = (): PayrollData => {
    try {
      const raw = kv.get(KEY);
      return raw ? { ...emptyPayroll(), ...JSON.parse(raw) } : emptyPayroll();
    } catch {
      return emptyPayroll();
    }
  };
  const write = (d: PayrollData) => kv.set(KEY, JSON.stringify(d));
  return {
    load: read,
    saveMeta: (d) => write({ ...read(), ...d, runs: read().runs }),
    saveRun: (r) => {
      const d = read();
      write({ ...d, runs: [...d.runs.filter((x) => x.id !== r.id), r] });
    },
    deleteRun: (id) => {
      const d = read();
      write({ ...d, runs: d.runs.filter((x) => x.id !== id) });
    },
    replaceAll: write,
    info: () => ({ encrypted: false }),
  };
}

export function resetBackend(): void {
  kv.set(KEY, JSON.stringify(emptyPayroll()));
}
