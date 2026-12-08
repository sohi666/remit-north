/**
 * Saved payroll state: loads the on-device database the first time "My payroll" opens, applies every change
 * to memory and storage at once, keeps reminders in step and handles the app lock.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useApp } from './app';
import { openBackend, resetBackend } from '../payroll/backend';
import type { PayrollBackend } from '../payroll/persist';
import { computeRun, finalizeRun, type Issue, type RunContext } from '../payroll/run';
import { planReminders } from '../payroll/reminders';
import { enableReminders, scheduleReminders } from '../payroll/io';
import { authenticate } from '../payroll/lock';
import { emptyPayroll, type Company, type Employee, type PayRun, type PayrollData, type RemittancePayment, type Schedule } from '../payroll/types';
import { usePay } from '../payroll/i18n';
import { money } from '../i18n';
import { formatDate, todayISO } from '../ui/fields';

interface PayrollCtx {
  data: PayrollData;
  loaded: boolean;
  /** Opens storage (first visit to "My payroll"). */
  load: () => void;
  locked: boolean;
  unlock: () => Promise<boolean>;
  ctx: RunContext;
  setCompany: (c: Company) => void;
  saveSchedule: (s: Schedule) => void;
  saveEmployee: (e: Employee) => void;
  deleteEmployee: (id: string) => void;
  saveDraft: (run: PayRun) => void;
  deleteDraft: (id: string) => void;
  finalize: (run: PayRun) => { run: PayRun; issues: Issue[] };
  voidRun: (id: string) => void;
  recordPayment: (p: RemittancePayment) => void;
  deletePayment: (id: string) => void;
  replaceAll: (d: PayrollData) => void;
  eraseAll: () => void;
  /** Turns reminders on (asks for permission); false when the system refused. */
  turnOnReminders: () => Promise<boolean>;
}

const Ctx = createContext<PayrollCtx | null>(null);

const LOCK_AFTER_MS = 60_000;

export function PayrollProvider({ children }: { children: React.ReactNode }) {
  const { packFor, prefs, set, lang } = useApp();
  const t = usePay();
  const backend = useRef<PayrollBackend | null>(null);
  const [data, setData] = useState<PayrollData>(emptyPayroll);
  const [loaded, setLoaded] = useState(false);
  const [locked, setLocked] = useState(!!prefs.payrollLock);
  const background = useRef<number | null>(null);

  const load = useCallback(() => {
    if (backend.current) return;
    backend.current = openBackend();
    setData(backend.current.load());
    setLoaded(true);
  }, []);

  // Lock again after a minute in the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') background.current = Date.now();
      if (st === 'active' && background.current && Date.now() - background.current > LOCK_AFTER_MS && prefs.payrollLock) setLocked(true);
    });
    return () => sub.remove();
  }, [prefs.payrollLock]);

  const unlock = useCallback(async () => {
    const ok = await authenticate(t.unlockPrompt, t.cancel);
    if (ok) setLocked(false);
    return ok;
  }, [t]);

  const update = useCallback((fn: (d: PayrollData) => PayrollData, persist: (b: PayrollBackend, d: PayrollData) => void) => {
    setData((d) => {
      const next = fn(d);
      if (backend.current) persist(backend.current, next);
      return next;
    });
  }, []);

  const meta = (b: PayrollBackend, d: PayrollData) => b.saveMeta(d);
  const ctx = useMemo<RunContext>(() => ({ data, packFor }), [data, packFor]);

  // Reminders follow the data.
  useEffect(() => {
    if (!loaded || !prefs.payrollReminders) return;
    const timer = setTimeout(() => {
      const plans = planReminders(data, todayISO());
      void scheduleReminders(
        plans.map((p) => {
          const [y, m, d] = p.date.split('-').map(Number);
          const at = new Date(y, m - 1, d, p.hour, 0, 0);
          const amount = p.amount !== undefined ? money(p.amount, lang) : '';
          const due = p.due ? formatDate(p.due, lang, false) : '';
          if (p.kind === 'payday') return { id: p.id, at, title: t.remindPayTitle, body: t.remindPayBody(p.subject, formatDate(p.payDate, lang, false)) };
          const agency = p.subject === 'RQ' ? t.rq : t.cra;
          return p.kind === 'remitSoon'
            ? { id: p.id, at, title: t.remindRemitTitle(agency), body: t.remindRemitSoon(amount, due) }
            : { id: p.id, at, title: t.remindRemitTitle(agency), body: t.remindRemitToday(amount) };
        }),
      ).catch(() => undefined);
    }, 1500);
    return () => clearTimeout(timer);
  }, [data, loaded, prefs.payrollReminders, lang, t]);

  const value = useMemo<PayrollCtx>(
    () => ({
      data,
      loaded,
      load,
      locked: locked && !!prefs.payrollLock,
      unlock,
      ctx,
      setCompany: (c) => update((d) => ({ ...d, company: c }), meta),
      saveSchedule: (s) => update((d) => ({ ...d, schedules: upsert(d.schedules, s) }), meta),
      saveEmployee: (e) => update((d) => ({ ...d, employees: upsert(d.employees, e) }), meta),
      deleteEmployee: (id) => update((d) => ({ ...d, employees: d.employees.filter((e) => e.id !== id) }), meta),
      saveDraft: (run) => update((d) => ({ ...d, runs: upsert(d.runs, run) }), (b) => b.saveRun(run)),
      deleteDraft: (id) => update((d) => ({ ...d, runs: d.runs.filter((r) => r.id !== id || r.status !== 'draft') }), (b) => b.deleteRun(id)),
      finalize: (run) => {
        const r = finalizeRun({ data, packFor }, run);
        if (r.run.status === 'final') update((d) => ({ ...d, runs: upsert(d.runs, r.run) }), (b) => b.saveRun(r.run));
        else update((d) => ({ ...d, runs: upsert(d.runs, r.run) }), (b) => b.saveRun(r.run));
        return r;
      },
      voidRun: (id) =>
        update(
          (d) => ({ ...d, runs: d.runs.map((r) => (r.id === id ? { ...r, status: 'void' } : r)) }),
          (b, d) => {
            const r = d.runs.find((x) => x.id === id);
            if (r) b.saveRun(r);
          },
        ),
      recordPayment: (p) => update((d) => ({ ...d, remittances: upsert(d.remittances, p) }), meta),
      deletePayment: (id) => update((d) => ({ ...d, remittances: d.remittances.filter((x) => x.id !== id) }), meta),
      replaceAll: (d) => update(() => d, (b) => b.replaceAll(d)),
      eraseAll: () => {
        resetBackend();
        backend.current = null;
        setData(emptyPayroll());
        setLoaded(false);
        load();
      },
      turnOnReminders: async () => {
        const ok = await enableReminders(t.remindChannel);
        set('payrollReminders', ok);
        return ok;
      },
    }),
    [data, loaded, load, locked, prefs.payrollLock, unlock, ctx, update, packFor, set, t],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

export function usePayroll() {
  const v = useContext(Ctx);
  if (!v) throw new Error('PayrollProvider missing');
  return v;
}

export { computeRun };
