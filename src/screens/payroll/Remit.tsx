/** Remittances by agency and period: amounts, what to enter on the voucher, due dates, payments recorded. */
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useApp } from '../../state/app';
import { usePayroll } from '../../state/payroll';
import { money } from '../../i18n';
import { Button, Card, Divider, NumberField, Note, Row, Screen, Sheet, Txt } from '../../ui/kit';
import { BackButton, Choice, DateField, ListRow, TextField, formatDate, todayISO } from '../../ui/fields';
import { usePay } from '../../payroll/i18n';
import { remittances, type RemitPeriod } from '../../payroll/remit';
import { provTaxLabel } from '../../payroll/provinces';
import type { Prov } from '../../tax/types';
import { newId } from '../../payroll/run';
import { formatMonth, monthlyReportHtml, reportMonths } from '../../payroll/stub';
import { printHtml, sharePdf } from '../../payroll/io';
import { useNav } from './nav';
import { SPACE } from '../../theme';

export function RemitScreen() {
  const { lang, c } = useApp();
  const t = usePay();
  const nav = useNav();
  const p = usePayroll();
  const today = todayISO();
  const list = useMemo(() => remittances(p.data).reverse(), [p.data]);
  const [open, setOpen] = useState<RemitPeriod | null>(null);
  const [pay, setPay] = useState({ amount: 0, paidOn: today, confirmation: '' });
  const m = (n: number) => money(n, lang);
  const months = useMemo(() => reportMonths(p.data), [p.data]);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const month = picked && months.includes(picked) ? picked : months[0];
  const report = () => monthlyReportHtml({ data: p.data, month: month!, lang, today });

  return (
    <Screen title={t.remitTitle} subtitle={t.myPayroll} right={<BackButton label={t.back} onPress={nav.pop} />}>
      {month ? (
        <Card title={t.monthlyReport} icon="document-text-outline">
          <Txt variant="small" dim>{t.monthlyReportLead}</Txt>
          <Choice label={t.month} value={month} options={months.map((x) => ({ value: x, label: formatMonth(x, lang) }))} onChange={setPicked} />
          <Button label={t.sharePdf} icon="share-outline" onPress={() => void sharePdf(report(), `payroll-${month}`, t.monthlyReport)} />
          <Button kind="secondary" label={t.print} icon="print-outline" onPress={() => void printHtml(report())} />
        </Card>
      ) : null}
      <Note>{t.remitLead}</Note>
      {list.length === 0 ? <Note>{t.remitNothing}</Note> : null}
      {list.map((r) => {
        const late = r.balance > 0.005 && r.due < today;
        const qc = r.agency === 'RQ';
        const b = r.breakdown;
        const payments = p.data.remittances.filter((x) => x.agency === r.agency && x.period === r.key);
        return (
          <Card key={`${r.agency}${r.key}`} title={`${qc ? t.rq : t.cra} · ${r.key}`} icon={late ? 'alert-circle' : r.balance <= 0.005 ? 'checkmark-circle' : 'calendar-outline'}>
            <Row label={t.due} value={formatDate(r.due, lang)} valueColor={late ? c.amber : undefined} />
            <Row label={t.amount} value={m(r.amount)} strong />
            <Txt variant="small" dim>{qc ? t.boxes : t.craContains}</Txt>
            {qc ? (
              <Row label={t.incomeTaxQc} value={m(b.incomeTax)} />
            ) : (
              <>
                <Row label={t.fedTax} value={m(b.federalTax)} />
                {(Object.entries(b.provincialTax) as [Prov, number][]).map(([prov, n]) => (
                  <Row key={prov} label={provTaxLabel(prov, lang)} value={m(n)} />
                ))}
              </>
            )}
            {b.pension ? <Row label={qc ? t.qppTotal : t.cppTotal} value={m(b.pension)} /> : null}
            {b.ei ? <Row label={t.eiTotal} value={m(b.ei)} /> : null}
            {b.qpip ? <Row label={t.qpipTotal} value={m(b.qpip)} /> : null}
            {b.hsf ? <Row label={t.hsf} value={m(b.hsf)} /> : null}
            {!qc ? (
              <>
                <Row label={t.grossPayroll} value={m(r.grossPayroll)} />
                <Row label={t.employeesLastPay} value={String(r.employeesLastPay)} />
                {Object.keys(b.provincialTax).length ? <Txt variant="small" dim>{t.craProvNote}</Txt> : null}
              </>
            ) : null}
            {payments.length ? (
              <>
                <Divider />
                <Txt variant="small" dim>{t.payments}</Txt>
                {payments.map((x) => (
                  <ListRow key={x.id} icon="checkmark-done-outline" tone="good" title={`${formatDate(x.paidOn, lang)}${x.confirmation ? ` · ${x.confirmation}` : ''}`} value={m(x.amount)} onPress={() => p.deletePayment(x.id)} />
                ))}
              </>
            ) : null}
            <Row label={t.balance} value={m(r.balance)} strong valueColor={r.balance > 0.005 ? (late ? c.amber : undefined) : c.good} />
            {r.balance > 0.005 ? (
              <Button
                kind="secondary"
                label={t.markPaid}
                icon="checkmark"
                onPress={() => {
                  setPay({ amount: r.balance, paidOn: today, confirmation: '' });
                  setOpen(r);
                }}
              />
            ) : null}
          </Card>
        );
      })}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={t.markPaid}>
        <View style={{ gap: SPACE.m }}>
          <NumberField label={t.amount} value={pay.amount} onChange={(v) => setPay({ ...pay, amount: v })} />
          <DateField label={t.paidOn} value={pay.paidOn} onChange={(d) => setPay({ ...pay, paidOn: d })} />
          <TextField label={t.confirmation} value={pay.confirmation} onChange={(v) => setPay({ ...pay, confirmation: v })} autoCapitalize="characters" />
          <Button
            label={t.save}
            icon="checkmark"
            disabled={!(pay.amount > 0) || !open}
            onPress={() => {
              if (!open) return;
              p.recordPayment({ id: newId('pay'), agency: open.agency, period: open.key, amount: pay.amount, paidOn: pay.paidOn, confirmation: pay.confirmation || undefined });
              setOpen(null);
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
