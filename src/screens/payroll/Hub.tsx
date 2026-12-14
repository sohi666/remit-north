/** Payroll tab: "My payroll" (saved payroll) or the quick calculator, plus the payroll home screen. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../state/app';
import { usePayroll } from '../../state/payroll';
import { money } from '../../i18n';
import { Button, Card, Divider, Hero, Note, Screen, Segmented, Txt } from '../../ui/kit';
import { ListRow, formatDate, todayISO } from '../../ui/fields';
import { PayrollScreen } from '../PayrollScreen';
import { usePay } from '../../payroll/i18n';
import { draftRun, runTotals } from '../../payroll/run';
import { remittances } from '../../payroll/remit';
import { employedSpan } from '../../payroll/earnings';
import { addDays } from '../../payroll/dates';
import { NavProvider, useNav, type Route } from './nav';
import { draftFor, fullName, nextPeriodFor, StatusBadge } from './common';
import { SetupScreen } from './Setup';
import { EmployeeEdit, EmployeeList } from './Employees';
import { RunList, RunScreen } from './RunScreen';
import { RemitScreen } from './Remit';
import { PayrollSettings } from './Settings';
import { SPACE } from '../../theme';

export function PayrollHub() {
  const { prefs, set } = useApp();
  const t = usePay();
  const view = prefs.payrollView ?? 'calc';
  const switcher = (
    <View style={{ marginBottom: SPACE.xs }}>
      <Segmented
        small
        options={[
          { value: 'mine' as const, label: t.myPayroll },
          { value: 'calc' as const, label: t.calculator },
        ]}
        value={view}
        onChange={(v) => set('payrollView', v)}
      />
    </View>
  );
  return view === 'calc' ? <PayrollScreen top={switcher} /> : <MyPayroll switcher={switcher} />;
}

function MyPayroll({ switcher }: { switcher: React.ReactNode }) {
  const p = usePayroll();
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  useEffect(() => p.load(), [p]);
  const nav = useMemo(
    () => ({
      push: (r: Route) => setStack((s) => [...s, r]),
      pop: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
      reset: (r: Route) => setStack([r]),
    }),
    [],
  );
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 1) {
        nav.pop();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [stack.length, nav]);

  if (!p.loaded) return null;
  if (p.locked) return <LockScreen switcher={switcher} />;
  const route = stack[stack.length - 1];
  const noCompany = !p.data.company;
  return (
    <NavProvider value={nav}>
      {noCompany && route.name === 'home' ? <SetupScreen switcher={switcher} /> : null}
      {!noCompany && route.name === 'home' ? <Home switcher={switcher} /> : null}
      {route.name === 'setup' ? <SetupScreen /> : null}
      {route.name === 'employees' ? <EmployeeList /> : null}
      {route.name === 'employee' ? <EmployeeEdit id={route.id} /> : null}
      {route.name === 'run' ? <RunScreen id={route.id} /> : null}
      {route.name === 'runs' ? <RunList /> : null}
      {route.name === 'remit' ? <RemitScreen /> : null}
      {route.name === 'settings' ? <PayrollSettings /> : null}
    </NavProvider>
  );
}

function LockScreen({ switcher }: { switcher: React.ReactNode }) {
  const { c } = useApp();
  const t = usePay();
  const p = usePayroll();
  useEffect(() => {
    void p.unlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Screen title={t.lockedTitle} subtitle={t.myPayroll} top={switcher}>
      <Card>
        <View style={{ alignItems: 'center', gap: SPACE.m, paddingVertical: SPACE.l }}>
          <Ionicons name="lock-closed" size={44} color={c.accent} />
          <Button label={t.unlock} icon="finger-print" onPress={() => void p.unlock()} />
        </View>
      </Card>
    </Screen>
  );
}

function Home({ switcher }: { switcher: React.ReactNode }) {
  const { c, lang, pack } = useApp();
  const t = usePay();
  const nav = useNav();
  const p = usePayroll();
  const { data } = p;
  const today = todayISO();

  const start = useCallback(
    (scheduleId: string, date: string) => {
      const schedule = data.schedules.find((x) => x.id === scheduleId)!;
      const period = nextPeriodFor(data, schedule, today);
      const existing = draftFor(data, schedule, period);
      if (existing) return nav.push({ name: 'run', id: existing.id });
      const run = draftRun(data, scheduleId, date);
      p.saveDraft(run);
      nav.push({ name: 'run', id: run.id });
    },
    [data, nav, p, today],
  );

  const remits = useMemo(() => remittances(data).filter((r) => r.balance > 0.005), [data]);
  const hasFinal = data.runs.some((r) => r.status === 'final');
  const recent = useMemo(() => [...data.runs].filter((r) => r.status !== 'void').sort((a, b) => (a.payDate < b.payDate ? 1 : -1)).slice(0, 4), [data.runs]);

  return (
    <Screen title={data.company?.name ?? t.myPayroll} subtitle={t.myPayroll} top={switcher} right={
      <Pressable onPress={() => nav.push({ name: 'settings' })} hitSlop={12} accessibilityRole="button" accessibilityLabel={t.settings}>
        <Ionicons name="settings-outline" size={24} color={c.text} />
      </Pressable>
    }>
      {data.schedules.map((sch) => {
        const period = nextPeriodFor(data, sch, today);
        const people = data.employees.filter((e) => e.scheduleId === sch.id && employedSpan(e, period));
        const draft = draftFor(data, sch, period);
        return (
          <Hero key={sch.id}>
            <Txt variant="tiny" color={'rgba(255,255,255,0.8)'}>{`${t.nextRun} · ${sch.name}`}</Txt>
            <Txt variant="hero" color={'#FFFFFF'}>{formatDate(period.payDate, lang)}</Txt>
            <Txt variant="small" color={'rgba(255,255,255,0.8)'}>{`${t.period} ${formatDate(period.start, lang, false)} – ${formatDate(period.end, lang)} · ${t.employeesCount(people.length)}`}</Txt>
            {people.length ? (
              <Button label={draft ? t.continueRun : t.startRun} icon="play" onPress={() => start(sch.id, period.end)} />
            ) : (
              <Button label={t.addEmployee} icon="person-add" onPress={() => nav.push({ name: 'employee' })} />
            )}
          </Hero>
        );
      })}

      <Card title={t.remittances} icon="business-outline" right={hasFinal ? <Pressable onPress={() => nav.push({ name: 'remit' })}><Txt variant="label" color={c.accent}>{t.all}</Txt></Pressable> : undefined}>
        {remits.length === 0 ? <Note>{t.remitNothing}</Note> : null}
        {remits.slice(0, 4).map((r) => {
          const late = r.due < today;
          const soon = !late && r.due <= addDays(today, 7);
          return (
            <ListRow
              key={`${r.agency}${r.key}`}
              icon={late ? 'alert-circle' : 'calendar-outline'}
              tone={late || soon ? 'warn' : undefined}
              title={t.remitDue(r.agency === 'RQ' ? t.rq : t.cra, formatDate(r.due, lang))}
              sub={late ? t.overdue : undefined}
              value={money(r.balance, lang)}
              onPress={() => nav.push({ name: 'remit' })}
            />
          );
        })}
        {hasFinal ? <ListRow icon="document-text-outline" title={t.monthlyReport} onPress={() => nav.push({ name: 'remit' })} /> : null}
      </Card>

      <Card title={t.employees} icon="people-outline" right={<Txt variant="small" dim>{String(data.employees.filter((e) => !e.endDate || e.endDate >= today).length)}</Txt>}>
        {data.employees.length === 0 ? <Note>{t.noEmployees}</Note> : null}
        {data.employees.slice(0, 5).map((e) => (
          <ListRow key={e.id} icon={e.owner ? 'star-outline' : 'person-outline'} title={fullName(e)} sub={e.endDate && e.endDate < today ? `${t.endDate}: ${formatDate(e.endDate, lang)}` : pack.jurisdictions[e.prov].name[lang]} onPress={() => nav.push({ name: 'employee', id: e.id })} />
        ))}
        <Divider />
        <View style={{ flexDirection: 'row', gap: SPACE.s }}>
          <View style={{ flex: 1 }}>
            <Button kind="secondary" label={t.addEmployee} icon="person-add-outline" onPress={() => nav.push({ name: 'employee' })} />
          </View>
          {data.employees.length > 5 ? (
            <View style={{ flex: 1 }}>
              <Button kind="secondary" label={t.employees} icon="list" onPress={() => nav.push({ name: 'employees' })} />
            </View>
          ) : null}
        </View>
      </Card>

      <Card title={t.runs} icon="documents-outline" right={data.runs.length > 4 ? <Pressable onPress={() => nav.push({ name: 'runs' })}><Txt variant="label" color={c.accent}>{t.all}</Txt></Pressable> : undefined}>
        {recent.length === 0 ? <Note>{t.noRuns}</Note> : null}
        {recent.map((r) => {
          const tot = runTotals(r);
          return (
            <Pressable key={r.id} onPress={() => nav.push({ name: 'run', id: r.id })} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m, paddingVertical: 8 }}>
              <View style={{ flex: 1 }}>
                <Txt variant="label">{formatDate(r.payDate, lang)}</Txt>
                <StatusBadge status={r.status} />
              </View>
              <Txt variant="num">{money(tot.net, lang)}</Txt>
              <Ionicons name="chevron-forward" size={18} color={c.faint} />
            </Pressable>
          );
        })}
      </Card>
      <Note icon="lock-closed-outline">{t.storageNote}</Note>
    </Screen>
  );
}
