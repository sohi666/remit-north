/** Where payroll data is kept: an encrypted database on devices, browser storage in the web preview. */
import { emptyPayroll, type PayRun, type PayrollData } from './types';

export interface BackendInfo {
  /** Encrypted by the app itself (false: protected by the device's own encryption). */
  encrypted: boolean;
}

export interface PayrollBackend {
  load(): PayrollData;
  /** Company, schedules, employees and remittances (everything except runs). */
  saveMeta(data: PayrollData): void;
  saveRun(run: PayRun): void;
  deleteRun(id: string): void;
  /** Replaces everything (backup restore). */
  replaceAll(data: PayrollData): void;
  info(): BackendInfo;
}

export type Meta = Omit<PayrollData, 'runs'>;

export const metaOf = (d: PayrollData): Meta => ({ version: d.version, company: d.company, schedules: d.schedules, employees: d.employees, remittances: d.remittances });

/** In-memory backend for tests. */
export function memoryBackend(initial: PayrollData = emptyPayroll()): PayrollBackend & { data: PayrollData } {
  const state = { data: JSON.parse(JSON.stringify(initial)) as PayrollData };
  return {
    get data() {
      return state.data;
    },
    load: () => JSON.parse(JSON.stringify(state.data)),
    saveMeta: (d) => {
      state.data = { ...state.data, ...JSON.parse(JSON.stringify(metaOf(d))) };
    },
    saveRun: (run) => {
      const runs = state.data.runs.filter((r) => r.id !== run.id);
      state.data = { ...state.data, runs: [...runs, JSON.parse(JSON.stringify(run))] };
    },
    deleteRun: (id) => {
      state.data = { ...state.data, runs: state.data.runs.filter((r) => r.id !== id) };
    },
    replaceAll: (d) => {
      state.data = JSON.parse(JSON.stringify(d));
    },
    info: () => ({ encrypted: false }),
  };
}
