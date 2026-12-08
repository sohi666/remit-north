/** Helpers shared by the payroll screens. */
import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../state/app';
import { money, type Lang } from '../../i18n';
import { Txt, Note } from '../../ui/kit';
import { formatDate } from '../../ui/fields';
import { usePay as usePayT, type PayStrings } from '../../payroll/i18n';
import type { Issue } from '../../payroll/run';
import { nextPeriod, periodContaining, type Period } from '../../payroll/schedule';
import type { EarningLine, Employee, PayRun, PayrollData, Schedule } from '../../payroll/types';
import { SPACE } from '../../theme';

/** Earning line label in the app's language (the engine stores English labels with their multiplier or %). */
export function earningLabel(x: EarningLine, t: PayStrings): string {
  const extra = x.label.match(/(×[\d.]+|[\d.]+%)/)?.[1];
  const base = { salary: t.salary, regular: t.regularHours, overtime: t.overtime, vacation: t.vacation, holiday: t.holidayPay, unpaid: t.unpaidHours, other: x.label }[x.code];
  return x.code === 'other' ? x.label : extra ? `${base} ${extra}` : base;
}

export const fullName = (e: Pick<Employee, 'firstName' | 'lastName'>) => `${e.firstName} ${e.lastName}`.trim();

const MONEY_KEYS = new Set(['rate', 'minimum', 'amount', 'net']);
const DATE_KEYS = new Set(['date', 'payDate']);

export function issueText(i: Issue, t: PayStrings, lang: Lang): string {
  const m = t.issue[i.code];
  if (!m) return i.code;
  if (typeof m === 'string') return m;
  const v: Record<string, string | number> = {};
  for (const [k, x] of Object.entries(i.values ?? {})) {
    v[k] = MONEY_KEYS.has(k) && typeof x === 'number' ? money(x, lang) : DATE_KEYS.has(k) && typeof x === 'string' ? formatDate(x, lang) : x;
  }
  return m(v);
}

/** The next period of a schedule to pay: after the last final run, or the current one. */
export function nextPeriodFor(data: PayrollData, s: Schedule, today: string): Period {
  const finals = data.runs.filter((r) => r.scheduleId === s.id && r.status === 'final').sort((a, b) => (a.periodEnd < b.periodEnd ? -1 : 1));
  const last = finals[finals.length - 1];
  if (last) return nextPeriod(s, { start: last.periodStart, end: last.periodEnd, payDate: last.payDate });
  const cur = periodContaining(s, today);
  return cur;
}

export const draftFor = (data: PayrollData, s: Schedule, p: Period): PayRun | undefined =>
  data.runs.find((r) => r.scheduleId === s.id && r.status === 'draft' && r.periodEnd === p.end);

export function IssueList({ issues, names }: { issues: Issue[]; names: Record<string, string> }) {
  const { lang } = useApp();
  const t = usePayT();
  if (!issues.length) return null;
  return (
    <View style={{ gap: SPACE.s }}>
      {issues.map((i, k) => (
        <Note key={k} icon={i.level === 'error' ? 'alert-circle' : i.level === 'warning' ? 'warning-outline' : 'information-circle-outline'} tone={i.level === 'info' ? undefined : 'warn'}>
          {i.employeeId && names[i.employeeId] ? `${names[i.employeeId]}: ` : ''}
          {issueText(i, t, lang)}
        </Note>
      ))}
    </View>
  );
}

export function StatusBadge({ status }: { status: PayRun['status'] }) {
  const { c } = useApp();
  const t = usePayT();
  const color = status === 'final' ? c.good : status === 'void' ? c.faint : c.amber;
  const label = status === 'final' ? t.final : status === 'void' ? t.voided : t.draft;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Ionicons name={status === 'final' ? 'checkmark-circle' : status === 'void' ? 'close-circle' : 'create-outline'} size={14} color={color} />
      <Txt variant="small" color={color}>{label}</Txt>
    </View>
  );
}

