/** Employee list and the employee form (identity, pay history, tax forms, exemptions, vacation, opening balances). */
import React, { useMemo, useState } from 'react';
import { Alert, Platform, View } from 'react-native';
import { useApp } from '../../state/app';
import { usePayroll } from '../../state/payroll';
import { money } from '../../i18n';
import { Button, Card, Collapsible, Divider, NumberField, Note, Row, Screen, Segmented, Sheet, ToggleRow, Txt } from '../../ui/kit';
import { BackButton, Choice, DateField, ListRow, TextField, formatDate, todayISO } from '../../ui/fields';
import { usePay } from '../../payroll/i18n';
import { newId } from '../../payroll/run';
import { serviceYears, yearOf } from '../../payroll/dates';
import { vacationStep } from '../../payroll/standards';
import { jurisdictionOf, rateOn } from '../../payroll/earnings';
import { PROVINCES, type Prov } from '../../tax/types';
import type { Employee, PayType, RateChange, VacationMode } from '../../payroll/types';
import { useNav } from './nav';
import { fullName } from './common';
import { SPACE } from '../../theme';

export function EmployeeList() {
  const { lang, pack } = useApp();
  const t = usePay();
  const nav = useNav();
  const { data } = usePayroll();
  const today = todayISO();
  const sorted = useMemo(() => [...data.employees].sort((a, b) => fullName(a).localeCompare(fullName(b))), [data.employees]);
  return (
    <Screen title={t.employees} subtitle={t.myPayroll} right={<BackButton label={t.back} onPress={nav.pop} />}>
      <Card>
        {sorted.map((e) => {
          const r = rateOn(e, today);
          const gone = e.endDate && e.endDate < today;
          return (
            <ListRow
              key={e.id}
              icon={e.owner ? 'star-outline' : 'person-outline'}
              title={fullName(e)}
              sub={gone ? `${t.endDate}: ${formatDate(e.endDate, lang)}` : pack.jurisdictions[e.prov].name[lang]}
              value={r ? (r.type === 'hourly' ? `${money(r.amount, lang)}/h` : money(r.amount, lang, false)) : undefined}
              onPress={() => nav.push({ name: 'employee', id: e.id })}
            />
          );
        })}
        <Button kind="secondary" label={t.addEmployee} icon="person-add-outline" onPress={() => nav.push({ name: 'employee' })} />
      </Card>
    </Screen>
  );
}

const confirm = (title: string, ok: string, cancel: string, onOk: () => void) => {
  if (Platform.OS === 'web') {
    if (window.confirm(title)) onOk();
    return;
  }
  Alert.alert(title, undefined, [
    { text: cancel, style: 'cancel' },
    { text: ok, style: 'destructive', onPress: onOk },
  ]);
};

export function EmployeeEdit({ id }: { id?: string }) {
  const { lang, pack, c } = useApp();
  const t = usePay();
  const nav = useNav();
  const p = usePayroll();
  const today = todayISO();
  const existing = id ? p.data.employees.find((e) => e.id === id) : undefined;
  const schedules = p.data.schedules;
  const [e, setE] = useState<Employee>(
    existing ?? {
      id: newId('emp'),
      firstName: '',
      lastName: '',
      prov: 'QC',
      scheduleId: schedules[0]?.id ?? '',
      hireDate: today,
      rates: [{ effective: today, type: 'salary', amount: 0, hoursPerWeek: 40 }],
      vacationMode: 'time',
    },
  );
  const [rateSheet, setRateSheet] = useState(false);
  const [newRate, setNewRate] = useState<RateChange>({ effective: today, type: 'salary', amount: 0, hoursPerWeek: 40 });
  const upd = (patch: Partial<Employee>) => setE((x) => ({ ...x, ...patch }));
  const current = rateOn(e, today) ?? e.rates[0];
  const isNew = !existing;
  const j = jurisdictionOf(e);
  const minVac = vacationStep(j, today, serviceYears(e.hireDate, today));
  const hasRuns = p.data.runs.some((r) => r.status !== 'void' && r.lines.some((l) => l.employeeId === e.id && l.result));
  const valid = e.firstName.trim() && e.lastName.trim() && e.rates.length > 0 && e.rates.every((r) => r.amount > 0) && e.scheduleId;

  const setFirstRate = (patch: Partial<RateChange>) => {
    const rates = [...e.rates];
    rates[0] = { ...rates[0], ...patch };
    const type = rates[0].type;
    upd({ rates, vacationMode: type === 'hourly' && e.vacationMode === 'time' ? 'perCheque' : type === 'salary' && isNew ? 'time' : e.vacationMode });
  };

  const save = () => {
    const rates = [...e.rates].sort((a, b) => (a.effective < b.effective ? -1 : 1));
    if (isNew) rates[0] = { ...rates[0], effective: e.hireDate < rates[0].effective ? e.hireDate : rates[0].effective };
    p.saveEmployee({ ...e, firstName: e.firstName.trim(), lastName: e.lastName.trim(), rates });
    nav.pop();
  };

  const vacModes: VacationMode[] = current?.type === 'salary' ? ['time', 'perCheque', 'accrue'] : ['perCheque', 'accrue'];
  const o = e.opening ?? { year: yearOf(today), gross: 0, pension: 0, pension2: 0, ei: 0, qpip: 0, federalTax: 0, provincialTax: 0, vacationBank: 0 };
  const setO = (patch: Partial<typeof o>) => upd({ opening: { ...o, ...patch, year: yearOf(today) } });

  return (
    <Screen title={isNew ? t.addEmployee : fullName(e)} subtitle={t.employee} right={<BackButton label={t.back} onPress={nav.pop} />}>
      <Card title={t.employee} icon="person-outline">
        <TextField label={t.firstName} value={e.firstName} onChange={(v) => upd({ firstName: v })} />
        <TextField label={t.lastName} value={e.lastName} onChange={(v) => upd({ lastName: v })} />
        <TextField label={t.employeeNo} value={e.employeeNo ?? ''} onChange={(v) => upd({ employeeNo: v || undefined })} autoCapitalize="characters" />
        <Choice<Prov> label={t.provinceOfWork} value={e.prov} onChange={(v) => upd({ prov: v })} options={PROVINCES.map((x) => ({ value: x, label: pack.jurisdictions[x].name[lang] }))} />
        <ToggleRow label={t.federalReg} hint={t.federalRegHint} value={!!e.federal} onChange={(v) => upd({ federal: v || undefined })} />
        {schedules.length > 1 ? <Choice label={t.schedule} value={e.scheduleId} onChange={(v) => upd({ scheduleId: v })} options={schedules.map((s) => ({ value: s.id, label: s.name }))} /> : null}
        <DateField label={t.hireDate} value={e.hireDate} onChange={(d) => upd({ hireDate: d })} />
        <ToggleRow label={t.stillEmployed} value={!e.endDate} onChange={(v) => upd({ endDate: v ? undefined : today })} />
        {e.endDate ? <DateField label={t.endDate} value={e.endDate} onChange={(d) => upd({ endDate: d })} min={e.hireDate} /> : null}
      </Card>

      <Card title={t.pay} icon="cash-outline">
        {isNew ? (
          <>
            <Segmented<PayType>
              options={[
                { value: 'salary', label: t.salary },
                { value: 'hourly', label: t.hourly },
              ]}
              value={e.rates[0].type}
              onChange={(v) => setFirstRate({ type: v, amount: 0 })}
            />
            <NumberField label={e.rates[0].type === 'salary' ? t.annualSalary : t.hourlyRate} value={e.rates[0].amount} onChange={(v) => setFirstRate({ amount: v })} />
            {e.rates[0].type === 'salary' ? <NumberField label={t.hoursPerWeek} value={e.rates[0].hoursPerWeek ?? 40} onChange={(v) => setFirstRate({ hoursPerWeek: v || undefined })} prefix="" suffix="h" hint={t.hoursPerWeekHint} /> : null}
          </>
        ) : (
          <>
            <Txt variant="small" dim>{t.rateHistory}</Txt>
            {[...e.rates].sort((a, b) => (a.effective < b.effective ? 1 : -1)).map((r) => (
              <Row key={r.effective + r.amount} label={`${t.effective} ${formatDate(r.effective, lang)}`} value={r.type === 'hourly' ? `${money(r.amount, lang)}/h` : money(r.amount, lang, false)} sub={r.type === 'salary' ? t.salary : t.hourly} />
            ))}
            <Button kind="secondary" label={t.newRate} icon="trending-up" onPress={() => {
              setNewRate({ effective: today, type: current?.type ?? 'salary', amount: current?.amount ?? 0, hoursPerWeek: current?.hoursPerWeek });
              setRateSheet(true);
            }} />
          </>
        )}
      </Card>

      <Card title={t.taxCredits} icon="document-text-outline">
        <NumberField label={t.federalClaim} value={e.federalClaim ?? 0} onChange={(v) => upd({ federalClaim: v || undefined })} hint={t.claimHint} />
        <NumberField label={e.prov === 'QC' ? t.provincialClaimQc : t.provincialClaim} value={e.provincialClaim ?? 0} onChange={(v) => upd({ provincialClaim: v || undefined })} hint={t.claimHint} />
        <NumberField label={t.extraTax} value={e.extraTax ?? 0} onChange={(v) => upd({ extraTax: v || undefined })} />
        {e.prov === 'ON' ? <NumberField label={t.dependants} value={e.dependants ?? 0} onChange={(v) => upd({ dependants: Math.round(v) || undefined })} prefix="" decimals={0} /> : null}
      </Card>

      <Card title={t.exemptions} icon="shield-checkmark-outline">
        <ToggleRow label={t.owner} hint={t.ownerHint} value={!!e.owner} onChange={(v) => upd({ owner: v || undefined, eiExempt: v ? true : e.eiExempt })} />
        <ToggleRow label={t.eiExempt} hint={t.eiExemptHint} value={!!e.eiExempt} onChange={(v) => upd({ eiExempt: v || undefined })} />
        <ToggleRow label={t.pensionExempt} hint={t.pensionExemptHint} value={!!e.pensionExempt} onChange={(v) => upd({ pensionExempt: v || undefined })} />
      </Card>

      <Card title={t.vacation} icon="sunny-outline">
        <Choice<VacationMode> label={t.vacationMode} value={vacModes.includes(e.vacationMode) ? e.vacationMode : vacModes[0]} onChange={(v) => upd({ vacationMode: v })} options={vacModes.map((v) => ({ value: v, label: t.vacModes[v] }))} />
        {e.vacationMode !== 'time' ? (
          <NumberField
            label={t.vacationRate}
            value={Math.round((e.vacationRate ?? minVac.rate) * 10000) / 100}
            onChange={(v) => upd({ vacationRate: v ? v / 100 : undefined })}
            prefix=""
            suffix="%"
            hint={t.vacationRateHint(`${Math.round(minVac.rate * 10000) / 100}%`, minVac.weeks)}
          />
        ) : (
          <Note>{t.vacationRateHint(`${Math.round(minVac.rate * 10000) / 100}%`, minVac.weeks)}</Note>
        )}
      </Card>

      <Card>
        <Collapsible title={t.opening} initiallyOpen={!!e.opening}>
          <Note>{t.openingHint}</Note>
          <NumberField label={t.openingGross} value={o.gross} onChange={(v) => setO({ gross: v })} />
          <NumberField label={t.openingPension} value={o.pension} onChange={(v) => setO({ pension: v })} />
          <NumberField label={t.openingPension2} value={o.pension2} onChange={(v) => setO({ pension2: v })} />
          {!e.eiExempt ? <NumberField label={t.openingEi} value={o.ei} onChange={(v) => setO({ ei: v })} /> : null}
          {e.prov === 'QC' ? <NumberField label={t.openingQpip} value={o.qpip} onChange={(v) => setO({ qpip: v })} /> : null}
          <NumberField label={t.openingFed} value={o.federalTax} onChange={(v) => setO({ federalTax: v })} />
          <NumberField label={t.openingProv} value={o.provincialTax} onChange={(v) => setO({ provincialTax: v })} />
          {e.vacationMode === 'accrue' ? <NumberField label={t.openingVacation} value={o.vacationBank ?? 0} onChange={(v) => setO({ vacationBank: v })} /> : null}
        </Collapsible>
      </Card>

      <Button label={t.save} icon="checkmark" disabled={!valid} onPress={save} />
      {!isNew ? (
        <>
          <Divider />
          {hasRuns ? (
            <Note>{t.deleteEmployeeBlocked}</Note>
          ) : (
            <Button kind="secondary" label={t.deleteEmployee} icon="trash-outline" onPress={() => confirm(t.confirmDelete, t.delete, t.cancel, () => {
              p.deleteEmployee(e.id);
              nav.pop();
            })} />
          )}
        </>
      ) : null}

      <Sheet visible={rateSheet} onClose={() => setRateSheet(false)} title={t.changeRate}>
        <View style={{ gap: SPACE.m }}>
          <Segmented<PayType>
            options={[
              { value: 'salary', label: t.salary },
              { value: 'hourly', label: t.hourly },
            ]}
            value={newRate.type}
            onChange={(v) => setNewRate({ ...newRate, type: v })}
          />
          <NumberField label={newRate.type === 'salary' ? t.annualSalary : t.hourlyRate} value={newRate.amount} onChange={(v) => setNewRate({ ...newRate, amount: v })} />
          {newRate.type === 'salary' ? <NumberField label={t.hoursPerWeek} value={newRate.hoursPerWeek ?? 40} onChange={(v) => setNewRate({ ...newRate, hoursPerWeek: v || undefined })} prefix="" suffix="h" /> : null}
          <DateField label={t.effective} value={newRate.effective} onChange={(d) => setNewRate({ ...newRate, effective: d })} min={e.hireDate} />
          <Button
            label={t.save}
            icon="checkmark"
            disabled={!(newRate.amount > 0)}
            onPress={() => {
              upd({ rates: [...e.rates.filter((r) => r.effective !== newRate.effective), newRate] });
              setRateSheet(false);
            }}
          />
          <Txt variant="small" color={c.faint}>{' '}</Txt>
        </View>
      </Sheet>
    </Screen>
  );
}
