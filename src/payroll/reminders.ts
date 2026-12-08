/** Which local reminders to schedule: upcoming pay days without a final run, and unpaid remittances. */
import { addDays, type ISODate } from './dates';
import { remittances } from './remit';
import { nextPeriod, periodContaining } from './schedule';
import type { PayrollData } from './types';

export interface ReminderPlan {
  id: string;
  /** Local date (YYYY-MM-DD) and hour to fire. */
  date: ISODate;
  hour: number;
  kind: 'payday' | 'remitSoon' | 'remitToday';
  /** Schedule name, or agency + amount for remittances. */
  subject: string;
  payDate?: ISODate;
  amount?: number;
  due?: ISODate;
}

/** Reminders from `today` on: 2 days before each of the next pay dates, 3 days before and on each due date. */
export function planReminders(data: PayrollData, today: ISODate, horizonDays = 70): ReminderPlan[] {
  const out: ReminderPlan[] = [];
  const until = addDays(today, horizonDays);
  for (const s of data.schedules) {
    if (!data.employees.some((e) => e.scheduleId === s.id && (!e.endDate || e.endDate >= today))) continue;
    let p = periodContaining(s, addDays(today, -s.payDelayDays));
    for (let i = 0; i < 12 && p.payDate <= until; i++, p = nextPeriod(s, p)) {
      if (p.payDate < today) continue;
      const done = data.runs.some((r) => r.scheduleId === s.id && r.periodEnd === p.end && r.status === 'final');
      if (done) continue;
      const at = addDays(p.payDate, -2);
      out.push({ id: `pay-${s.id}-${p.payDate}`, date: at < today ? today : at, hour: 9, kind: 'payday', subject: s.name, payDate: p.payDate });
    }
  }
  for (const r of remittances(data)) {
    if (r.balance <= 0.005 || r.due < today || r.due > until) continue;
    const soon = addDays(r.due, -3);
    const subject = r.agency;
    if (soon >= today) out.push({ id: `remit-${r.agency}-${r.key}-soon`, date: soon, hour: 9, kind: 'remitSoon', subject, amount: r.balance, due: r.due });
    out.push({ id: `remit-${r.agency}-${r.key}-due`, date: r.due, hour: 8, kind: 'remitToday', subject, amount: r.balance, due: r.due });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.hour - b.hour));
}
