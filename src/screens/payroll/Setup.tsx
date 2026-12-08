/** Company and pay schedule: first-run setup, and editing later from the payroll settings. */
import React, { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../state/app';
import { usePayroll } from '../../state/payroll';
import { Button, Card, Hero, NumberField, Note, Screen, Txt } from '../../ui/kit';
import { BackButton, Choice, DateField, TextField, todayISO } from '../../ui/fields';
import { usePay } from '../../payroll/i18n';
import { newId } from '../../payroll/run';
import { addDays, weekday } from '../../payroll/dates';
import type { Company, CraRemitter, PayFrequency, RqRemitter, Schedule } from '../../payroll/types';
import { useNav } from './nav';
import { SPACE } from '../../theme';

/** The coming Friday (a common end of a pay period). */
const nextFriday = () => {
  const d = todayISO();
  return addDays(d, (5 - weekday(d) + 7) % 7);
};

export function SetupScreen({ switcher }: { switcher?: React.ReactNode }) {
  const { c } = useApp();
  const t = usePay();
  const nav = useNav();
  const p = usePayroll();
  const editing = !!p.data.company;
  const sched0 = p.data.schedules[0];
  const [intro, setIntro] = useState(!editing);
  const [co, setCo] = useState<Company>(p.data.company ?? { name: '', craRemitter: 'regular', rqRemitter: 'monthly' });
  const [sch, setSch] = useState<Schedule>(sched0 ?? { id: newId('sch'), name: t.defaultScheduleName, frequency: 'biweekly', anchorPeriodEnd: nextFriday(), payDelayDays: 6 });
  const weekly = sch.frequency === 'weekly' || sch.frequency === 'biweekly';
  const valid = co.name.trim().length > 1 && (!weekly || !!sch.anchorPeriodEnd);

  if (intro) {
    return (
      <Screen title={t.setupTitle} subtitle={t.myPayroll} top={switcher}>
        <Hero>
          <Txt variant="heading" color="#FFFFFF">{t.setupTitle}</Txt>
          <Txt color="rgba(255,255,255,0.85)">{t.setupLead}</Txt>
        </Hero>
        <Card>
          {t.setupPoints.map((x) => (
            <View key={x} style={{ flexDirection: 'row', gap: SPACE.s, alignItems: 'center' }}>
              <Ionicons name="checkmark-circle" size={18} color={c.good} />
              <Txt style={{ flex: 1 }}>{x}</Txt>
            </View>
          ))}
          <Button label={t.setupStart} icon="arrow-forward" onPress={() => setIntro(false)} />
        </Card>
        <Note icon="lock-closed-outline">{t.storageNote}</Note>
      </Screen>
    );
  }

  const save = () => {
    p.setCompany({ ...co, name: co.name.trim() });
    p.saveSchedule({ ...sch, name: sch.name.trim() || t.defaultScheduleName });
    if (editing) nav.pop();
    else nav.reset({ name: 'home' });
  };

  return (
    <Screen title={t.company} subtitle={t.myPayroll} top={switcher} right={editing ? <BackButton label={t.back} onPress={nav.pop} /> : undefined}>
      <Card title={t.company} icon="business-outline">
        <TextField label={t.companyName} value={co.name} onChange={(v) => setCo({ ...co, name: v })} />
        <Choice<CraRemitter>
          label={t.craRemitter}
          value={co.craRemitter}
          onChange={(v) => setCo({ ...co, craRemitter: v })}
          options={(['regular', 'quarterly', 'threshold1'] as const).map((v) => ({ value: v, label: t.craTypes[v] }))}
          hint={t.remitHint}
        />
        <Choice<RqRemitter>
          label={t.rqRemitter}
          value={co.rqRemitter}
          onChange={(v) => setCo({ ...co, rqRemitter: v })}
          options={(['monthly', 'quarterly', 'annual'] as const).map((v) => ({ value: v, label: t.rqTypes[v] }))}
        />
        <TextField label={t.craAccount} value={co.craAccount ?? ''} onChange={(v) => setCo({ ...co, craAccount: v.toUpperCase() || undefined })} autoCapitalize="characters" hint={t.craAccountHint} />
        <TextField label={t.rqAccount} value={co.rqAccount ?? ''} onChange={(v) => setCo({ ...co, rqAccount: v || undefined })} autoCapitalize="characters" />
        <NumberField label={t.wcbRate} value={(co.wcbRate ?? 0) * 100} onChange={(v) => setCo({ ...co, wcbRate: v ? v / 100 : undefined })} prefix="" suffix="%" hint={t.wcbHint} />
      </Card>
      <Card title={t.schedule} icon="calendar-outline">
        <Choice<PayFrequency>
          label={t.frequency}
          value={sch.frequency}
          onChange={(v) => setSch({ ...sch, frequency: v, anchorPeriodEnd: v === 'weekly' || v === 'biweekly' ? (sch.anchorPeriodEnd ?? nextFriday()) : undefined, payDelayDays: v === 'weekly' || v === 'biweekly' ? sch.payDelayDays : 0 })}
          options={(['weekly', 'biweekly', 'semimonthly', 'monthly'] as const).map((v) => ({ value: v, label: t.freq[v] }))}
        />
        {weekly ? <DateField label={t.periodEnd} value={sch.anchorPeriodEnd} onChange={(d) => setSch({ ...sch, anchorPeriodEnd: d })} hint={t.periodEndHint} /> : null}
        <NumberField label={t.payDelay} value={sch.payDelayDays} onChange={(v) => setSch({ ...sch, payDelayDays: Math.max(0, Math.min(31, Math.round(v))) })} prefix="" decimals={0} hint={t.payDelayHint} />
        <TextField label={t.scheduleName} value={sch.name} onChange={(v) => setSch({ ...sch, name: v })} />
      </Card>
      <Button label={editing ? t.save : t.next} icon="checkmark" disabled={!valid} onPress={save} />
    </Screen>
  );
}
