/** A pay run: enter hours and extras per employee, see every deduction live, approve, then share stubs. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../state/app';
import { usePayroll } from '../../state/payroll';
import { money } from '../../i18n';
import { Button, Card, Collapsible, Divider, Hero, NumberField, Note, Row, Screen, Txt } from '../../ui/kit';
import { BackButton, MiniNumber, TextField, formatDate } from '../../ui/fields';
import { usePay } from '../../payroll/i18n';
import { computeRun, runTotals, type Issue } from '../../payroll/run';
import { weeksOf } from '../../payroll/schedule';
import { overtimeRule } from '../../payroll/standards';
import { jurisdictionOf, rateOn } from '../../payroll/earnings';
import { payRegisterHtml, payStubsHtml } from '../../payroll/stub';
import { provTaxLabel } from '../../payroll/provinces';
import { sharePdf } from '../../payroll/io';
import type { Employee, ExtraLine, OvertimeLine, PayInputs, PayLine, PayRun, WeekHours } from '../../payroll/types';
import { useNav } from './nav';
import { IssueList, StatusBadge, earningLabel, fullName } from './common';
import { SPACE } from '../../theme';

export function RunList() {
  const { lang, c } = useApp();
  const t = usePay();
  const nav = useNav();
  const { data } = usePayroll();
  const runs = useMemo(() => [...data.runs].sort((a, b) => (a.payDate < b.payDate ? 1 : -1)), [data.runs]);
  return (
    <Screen title={t.runs} subtitle={t.myPayroll} right={<BackButton label={t.back} onPress={nav.pop} />}>
      <Card>
        {runs.length === 0 ? <Note>{t.noRuns}</Note> : null}
        {runs.map((r) => (
          <Pressable key={r.id} onPress={() => nav.push({ name: 'run', id: r.id })} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m, paddingVertical: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt variant="label">{formatDate(r.payDate, lang)}</Txt>
              <StatusBadge status={r.status} />
            </View>
            <Txt variant="num">{money(runTotals(r).net, lang)}</Txt>
            <Ionicons name="chevron-forward" size={18} color={c.faint} />
          </Pressable>
        ))}
      </Card>
    </Screen>
  );
}

const ask = (title: string, ok: string, cancel: string, onOk: () => void) => {
  if (Platform.OS === 'web') {
    if (window.confirm(title)) onOk();
    return;
  }
  Alert.alert(title, undefined, [
    { text: cancel, style: 'cancel' },
    { text: ok, style: 'destructive', onPress: onOk },
  ]);
};

export function RunScreen({ id }: { id: string }) {
  const { lang } = useApp();
  const t = usePay();
  const nav = useNav();
  const p = usePayroll();
  const stored = p.data.runs.find((r) => r.id === id);
  const [run, setRun] = useState<PayRun | undefined>(stored);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [busy, setBusy] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Draft: recompute on every change and save shortly after.
  const computed = useMemo(() => (run && run.status === 'draft' ? computeRun(p.ctx, run) : null), [run, p.ctx]);
  useEffect(() => {
    if (!computed) return;
    setIssues(computed.issues);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => p.saveDraft(computed.run), 500);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computed]);

  if (!run) return null;
  const shown = computed?.run ?? stored ?? run;
  const draft = shown.status === 'draft';
  const schedule = p.data.schedules.find((s) => s.id === shown.scheduleId);
  const names = Object.fromEntries(p.data.employees.map((e) => [e.id, fullName(e)]));
  const tot = runTotals(shown);
  const errors = issues.filter((i) => i.level === 'error');

  const setInputs = (employeeId: string, inputs: PayInputs) =>
    setRun((r) => (r ? { ...r, lines: r.lines.map((l) => (l.employeeId === employeeId ? { ...l, inputs } : l)) } : r));

  const approve = () => {
    setBusy(true);
    const r = p.finalize({ ...shown, lines: run.lines });
    setIssues(r.issues);
    setRun(r.run);
    setBusy(false);
  };

  const employeesOf = (r: PayRun) => r.lines.map((l) => p.data.employees.find((e) => e.id === l.employeeId)).filter((e): e is Employee => !!e);
  const company = p.data.company!;

  return (
    <Screen title={formatDate(shown.payDate, lang)} subtitle={`${t.run} · ${schedule?.name ?? ''}`} right={<BackButton label={t.back} onPress={nav.pop} />}>
      <Hero>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Txt variant="tiny" color="rgba(255,255,255,0.8)">{`${t.period} ${formatDate(shown.periodStart, lang, false)} – ${formatDate(shown.periodEnd, lang)}`}</Txt>
          <StatusBadge status={shown.status} />
        </View>
        <Txt variant="hero" color="#FFFFFF">{money(tot.net, lang)}</Txt>
        <Txt variant="small" color="rgba(255,255,255,0.85)">{`${t.net} · ${t.gross} ${money(tot.gross, lang)} · ${t.totalCost} ${money(tot.employerCost, lang)}`}</Txt>
      </Hero>

      {shown.lines.map((l) => {
        const e = p.data.employees.find((x) => x.id === l.employeeId);
        if (!e) return null;
        return <LineCard key={l.employeeId} e={e} line={l} run={shown} editable={draft} issues={issues.filter((i) => i.employeeId === e.id)} onChange={(inputs) => setInputs(e.id, inputs)} />;
      })}

      <Card title={t.remittances} icon="business-outline">
        <Row label={t.toCra} value={money(tot.cra, lang)} />
        {tot.rq ? <Row label={t.toRq} value={money(tot.rq, lang)} /> : null}
        <Row label={t.employerCost} value={money(tot.employerCost - tot.gross, lang)} />
        {shown.packVersion ? <Txt variant="small" dim>{t.tables(shown.packVersion)}</Txt> : null}
      </Card>

      {draft ? (
        <>
          <Card title={t.checks} icon="checkmark-done-outline">
            {issues.filter((i) => !i.employeeId).length || errors.length ? <IssueList issues={issues.filter((i) => !i.employeeId || i.level === 'error')} names={names} /> : <Note icon="checkmark-circle" tone="good">{t.readyToPay}</Note>}
            <Note>{t.approveHint}</Note>
            <Button label={t.approve} icon="lock-closed" disabled={busy || errors.length > 0 || tot.employees === 0} onPress={approve} />
          </Card>
          <Button kind="secondary" label={t.deleteDraft} icon="trash-outline" onPress={() => ask(t.deleteDraft, t.delete, t.cancel, () => {
            p.deleteDraft(shown.id);
            nav.pop();
          })} />
        </>
      ) : null}

      {shown.status === 'final' ? (
        <Card title={t.stubs} icon="document-attach-outline">
          <Note icon="checkmark-circle" tone="good">{t.approved}</Note>
          <Button label={t.shareStubs} icon="share-outline" onPress={() => void sharePdf(payStubsHtml({ company, employees: employeesOf(shown), run: shown, appLang: lang }), `pay-stubs-${shown.payDate}`, t.shareStubs)} />
          <Button kind="secondary" label={t.register} icon="grid-outline" onPress={() => void sharePdf(payRegisterHtml({ company, employees: employeesOf(shown), run: shown, lang }), `pay-register-${shown.payDate}`, t.register)} />
          <Divider />
          <Note>{t.voidHint}</Note>
          <Button kind="secondary" label={t.voidRun} icon="close-circle-outline" onPress={() => ask(t.confirmVoid, t.voidRun, t.cancel, () => {
            p.voidRun(shown.id);
            nav.pop();
          })} />
        </Card>
      ) : null}
    </Screen>
  );
}

function LineCard({ e, line, run, editable, issues, onChange }: { e: Employee; line: PayLine; run: PayRun; editable: boolean; issues: Issue[]; onChange: (i: PayInputs) => void }) {
  const { lang, c } = useApp();
  const t = usePay();
  const p = usePayroll();
  const [open, setOpen] = useState(editable);
  const r = line.result;
  const inp = line.inputs;
  const qc = e.prov === 'QC';
  const rate = rateOn(e, run.periodEnd);
  const hourly = rate?.type === 'hourly';
  const schedule = p.data.schedules.find((s) => s.id === run.scheduleId);
  const weeks = schedule ? weeksOf(schedule, { start: run.periodStart, end: run.periodEnd, payDate: run.payDate }) : [];
  const rule = overtimeRule(jurisdictionOf(e), run.periodEnd);
  const set = (patch: Partial<PayInputs>) => onChange({ ...inp, ...patch });
  const suggestion = issues.find((i) => i.code === 'holidayPaySuggested')?.values?.amount;
  const m = (n: number) => money(n, lang);

  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View style={{ flex: 1 }}>
          <Txt variant="heading">{fullName(e)}</Txt>
          <Txt variant="small" dim>{r && r.gross > 0 ? `${t.gross} ${m(r.gross)}` : t.noPay}</Txt>
        </View>
        <Txt variant="numLg" style={{ fontSize: 18 }}>{r ? m(r.net) : '—'}</Txt>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.dim} />
      </Pressable>
      {issues.length ? <IssueList issues={issues} names={{}} /> : null}
      {open ? (
        <View style={{ gap: SPACE.m }}>
          {editable ? (
            <>
              {hourly && weeks.length ? (
                weeks.map((w, i) => {
                  const wh: WeekHours = inp.weekHours?.[i] ?? { hours: 0 };
                  const setW = (patch: Partial<WeekHours>) => {
                    const list = weeks.map((_, k) => inp.weekHours?.[k] ?? { hours: 0 });
                    list[i] = { ...wh, ...patch };
                    set({ weekHours: list });
                  };
                  return (
                    <View key={w.start} style={{ gap: SPACE.s }}>
                      <Txt variant="small" dim>{`${t.weekN(i + 1)} · ${formatDate(w.start, lang, false)} – ${formatDate(w.end, lang, false)}`}</Txt>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
                        <Txt style={{ flex: 1 }}>{t.weekHours}</Txt>
                        <MiniNumber label={t.weekHours} value={wh.hours} onChange={(v) => setW({ hours: v })} />
                      </View>
                      {rule.daily ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
                          <Txt variant="small" dim style={{ flex: 1 }}>{`${t.dailyOt} (> ${rule.daily} h)`}</Txt>
                          <MiniNumber label={t.dailyOt} value={wh.dailyOvertime ?? 0} onChange={(v) => setW({ dailyOvertime: v || undefined })} />
                        </View>
                      ) : null}
                      {rule.doubleAfter ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
                          <Txt variant="small" dim style={{ flex: 1 }}>{`${t.doubleTime} (> ${rule.doubleAfter} h)`}</Txt>
                          <MiniNumber label={t.doubleTime} value={wh.doubleTime ?? 0} onChange={(v) => setW({ doubleTime: v || undefined })} />
                        </View>
                      ) : null}
                    </View>
                  );
                })
              ) : hourly ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
                  <Txt style={{ flex: 1 }}>{t.regularHours}</Txt>
                  <MiniNumber label={t.regularHours} value={inp.regularHours ?? 0} onChange={(v) => set({ regularHours: v })} />
                </View>
              ) : null}

              <OvertimeEditor lines={inp.overtime ?? []} onChange={(overtime) => set({ overtime })} />

              <NumberField label={t.holidayPay} value={inp.holidayPay ?? 0} onChange={(v) => set({ holidayPay: v || undefined })} />
              {typeof suggestion === 'number' && suggestion > 0 ? <Button kind="secondary" label={t.useSuggested(m(suggestion))} icon="sparkles-outline" onPress={() => set({ holidayPay: suggestion })} /> : null}

              {e.vacationMode === 'accrue' ? (
                <NumberField label={t.vacationPayout} value={inp.vacationPayout ?? 0} onChange={(v) => set({ vacationPayout: v || undefined })} hint={r ? t.vacationBank(m(r.vacationBank + (r.earnings.find((x) => x.code === 'vacation')?.amount ?? 0))) : undefined} />
              ) : null}
              {e.vacationMode === 'time' ? <NumberField label={t.vacationDays} value={inp.vacationDays ?? 0} onChange={(v) => set({ vacationDays: v || undefined })} prefix="" decimals={1} /> : null}

              <Collapsible title={t.otherEarnings} initiallyOpen={!!inp.otherEarnings?.length}>
                <LinesEditor lines={inp.otherEarnings ?? []} onChange={(otherEarnings) => set({ otherEarnings })} />
              </Collapsible>
              <Collapsible title={t.reimbursements} initiallyOpen={!!inp.reimbursements?.length}>
                <LinesEditor lines={inp.reimbursements ?? []} onChange={(reimbursements) => set({ reimbursements })} />
              </Collapsible>
              <Collapsible title={t.deductions} initiallyOpen={!!inp.deductions?.length}>
                <LinesEditor lines={inp.deductions ?? []} onChange={(deductions) => set({ deductions })} />
              </Collapsible>
              {!hourly ? (
                <Collapsible title={t.salaryOverride} initiallyOpen={inp.salaryOverride !== undefined || !!inp.unpaidHours}>
                  <NumberField label={t.unpaidHours} value={inp.unpaidHours ?? 0} onChange={(v) => set({ unpaidHours: v || undefined })} prefix="" suffix="h" />
                  <NumberField label={t.salaryOverride} value={inp.salaryOverride ?? 0} onChange={(v) => set({ salaryOverride: v || undefined })} />
                </Collapsible>
              ) : null}
              <TextField label={t.note} value={inp.note ?? ''} onChange={(v) => set({ note: v || undefined })} autoCapitalize="sentences" />
            </>
          ) : null}

          {r ? (
            <View style={{ gap: 6 }}>
              <Divider />
              {r.earnings.map((x, i) => (
                <Row key={i} label={earningLabel(x, t)} sub={x.hours !== undefined && x.rate !== undefined ? `${x.hours} h × ${m(x.rate)}` : undefined} value={m(x.amount)} />
              ))}
              <Row label={t.gross} value={m(r.gross)} strong />
              <Row label={qc ? t.pensionQc : t.pension} value={`−${m(r.pension)}`} />
              {r.pension2 ? <Row label={qc ? t.pension2Qc : t.pension2} value={`−${m(r.pension2)}`} /> : null}
              {r.ei ? <Row label={t.ei} value={`−${m(r.ei)}`} /> : null}
              {qc ? <Row label={t.qpip} value={`−${m(r.qpip)}`} /> : null}
              <Row label={t.fedTax} value={`−${m(r.federalTax)}`} />
              <Row label={provTaxLabel(r.prov ?? e.prov, lang)} value={`−${m(r.provincialTax)}`} />
              {r.deductions.map((d, i) => <Row key={`d${i}`} label={d.label} value={`−${m(d.amount)}`} />)}
              {r.reimbursements.map((d, i) => <Row key={`r${i}`} label={d.label} value={`+${m(d.amount)}`} />)}
              <Row label={t.net} value={m(r.net)} strong />
            </View>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

function OvertimeEditor({ lines, onChange }: { lines: OvertimeLine[]; onChange: (l: OvertimeLine[]) => void }) {
  const t = usePay();
  return (
    <View style={{ gap: SPACE.s }}>
      {lines.map((o, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.s }}>
          <Txt style={{ flex: 1 }}>{t.overtime}</Txt>
          <MiniNumber label={t.hours} value={o.hours} onChange={(v) => onChange(lines.map((x, k) => (k === i ? { ...x, hours: v } : x)))} width={70} />
          <Txt variant="small" dim>{t.multiplier}</Txt>
          <MiniNumber label={t.multiplier} value={o.multiplier} onChange={(v) => onChange(lines.map((x, k) => (k === i ? { ...x, multiplier: v || 1.5 } : x)))} width={58} />
          <Pressable onPress={() => onChange(lines.filter((_, k) => k !== i))} hitSlop={10} accessibilityLabel={t.delete}>
            <Ionicons name="close-circle" size={22} color="#999" />
          </Pressable>
        </View>
      ))}
      <Button kind="secondary" label={t.addOvertime} icon="add" onPress={() => onChange([...lines, { hours: 0, multiplier: 1.5 }])} />
    </View>
  );
}

function LinesEditor({ lines, onChange }: { lines: ExtraLine[]; onChange: (l: ExtraLine[]) => void }) {
  const t = usePay();
  return (
    <View style={{ gap: SPACE.s }}>
      {lines.map((x, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: SPACE.s }}>
          <View style={{ flex: 1 }}>
            <TextField label={t.description} value={x.label} onChange={(v) => onChange(lines.map((y, k) => (k === i ? { ...y, label: v } : y)))} autoCapitalize="sentences" />
          </View>
          <MiniNumber label={t.amount} value={x.amount} onChange={(v) => onChange(lines.map((y, k) => (k === i ? { ...y, amount: v } : y)))} width={96} />
          <Pressable onPress={() => onChange(lines.filter((_, k) => k !== i))} hitSlop={10} accessibilityLabel={t.delete} style={{ paddingBottom: 10 }}>
            <Ionicons name="close-circle" size={22} color="#999" />
          </Pressable>
        </View>
      ))}
      <Button kind="secondary" label={t.addLine} icon="add" onPress={() => onChange([...lines, { label: '', amount: 0 }])} />
    </View>
  );
}
