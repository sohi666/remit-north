/** Payroll settings: company and schedule, app lock, reminders, encrypted backup and restore, erase. */
import React, { useState } from 'react';
import { Alert, Platform, View } from 'react-native';
import Constants from 'expo-constants';
import { useApp } from '../../state/app';
import { usePayroll } from '../../state/payroll';
import { Button, Card, Divider, Note, Screen, Sheet, ToggleRow, Txt } from '../../ui/kit';
import { BackButton, ListRow, TextField, formatDate, todayISO } from '../../ui/fields';
import { usePay } from '../../payroll/i18n';
import { BackupError } from '../../payroll/backup';
import { exportBackup, openBackup, pickBackup } from '../../payroll/io';
import { canLock } from '../../payroll/lock';
import { kv } from '../../state/kv';
import type { PayrollData } from '../../payroll/types';
import { useNav } from './nav';
import { SPACE } from '../../theme';

const LAST_BACKUP = 'payroll.lastBackup';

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

export function PayrollSettings() {
  const { prefs, set, lang, c } = useApp();
  const t = usePay();
  const nav = useNav();
  const p = usePayroll();
  const [msg, setMsg] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'export' | 'import' | null>(null);
  const [pw, setPw] = useState({ a: '', b: '' });
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Uint8Array | null>(null);
  const last = kv.get(LAST_BACKUP);

  const toggleLock = async (v: boolean) => {
    if (v && !(await canLock())) {
      setMsg(t.lockUnavailable);
      return;
    }
    set('payrollLock', v);
  };

  const toggleReminders = async (v: boolean) => {
    if (!v) return set('payrollReminders', false);
    const ok = await p.turnOnReminders();
    if (!ok) setMsg(t.remindersRefused);
  };

  const doExport = async () => {
    if (pw.a.length < 8) return setMsg(t.passwordShort);
    if (pw.a !== pw.b) return setMsg(t.passwordMismatch);
    setBusy(true);
    try {
      await exportBackup(p.data, pw.a, `Remit North ${Constants.expoConfig?.version ?? ''}`, todayISO(), t.backupExport);
      kv.set(LAST_BACKUP, todayISO());
      setSheet(null);
      setPw({ a: '', b: '' });
    } catch (e) {
      setMsg(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const startImport = async () => {
    const bytes = await pickBackup();
    if (!bytes) return;
    setPicked(bytes);
    setPw({ a: '', b: '' });
    setSheet('import');
  };

  const doImport = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const r = await openBackup(picked, pw.a);
      const restore = (d: PayrollData) => {
        p.replaceAll(d);
        setSheet(null);
        setPicked(null);
        setMsg(t.restored);
      };
      ask(t.restoreConfirm(r.data.runs.length, formatDate(r.exportedAt.slice(0, 10), lang)), t.backupImport, t.cancel, () => restore(r.data));
    } catch (e) {
      const code = e instanceof BackupError ? e.code : 'badFormat';
      setMsg(code === 'badPassword' ? t.badPassword : code === 'newerVersion' ? t.newerFile : t.badFile);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={t.settings} subtitle={t.myPayroll} right={<BackButton label={t.back} onPress={nav.pop} />}>
      <Card title={t.company} icon="business-outline">
        <ListRow icon="create-outline" title={p.data.company?.name ?? ''} sub={p.data.schedules.map((s) => `${s.name} · ${t.freq[s.frequency]}`).join('\n')} onPress={() => nav.push({ name: 'setup' })} />
      </Card>

      <Card title={t.security} icon="lock-closed-outline">
        <ToggleRow label={t.lockApp} hint={t.lockHint} value={!!prefs.payrollLock} onChange={(v) => void toggleLock(v)} />
        <Divider />
        <ToggleRow label={t.reminders} hint={t.remindersHint} value={!!prefs.payrollReminders} onChange={(v) => void toggleReminders(v)} />
        <Note icon="phone-portrait-outline">{t.storageNote}</Note>
      </Card>

      <Card title={t.backup} icon="cloud-upload-outline">
        <Note>{t.backupLead}</Note>
        <Txt variant="small" color={last ? c.dim : c.amber}>{last ? t.lastBackup(formatDate(last, lang)) : t.neverBackedUp}</Txt>
        <Button label={t.backupExport} icon="download-outline" onPress={() => {
          setPw({ a: '', b: '' });
          setSheet('export');
        }} />
        <Button kind="secondary" label={t.backupImport} icon="folder-open-outline" onPress={() => void startImport()} />
      </Card>

      {msg ? <Note tone="warn">{msg}</Note> : null}

      <Button kind="secondary" label={t.erase} icon="trash-outline" onPress={() => ask(t.eraseConfirm, t.delete, t.cancel, () => {
        p.eraseAll();
        nav.reset({ name: 'home' });
      })} />

      <Sheet visible={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'export' ? t.backupExport : t.backupImport}>
        <View style={{ gap: SPACE.m }}>
          <TextField label={t.password} value={pw.a} onChange={(v) => setPw({ ...pw, a: v })} secure autoCapitalize="none" hint={sheet === 'export' ? t.passwordHint : undefined} />
          {sheet === 'export' ? <TextField label={t.passwordAgain} value={pw.b} onChange={(v) => setPw({ ...pw, b: v })} secure autoCapitalize="none" /> : null}
          {msg && sheet ? <Note tone="warn">{msg}</Note> : null}
          <Button label={sheet === 'export' ? t.backupExport : t.backupImport} icon="checkmark" disabled={busy || !pw.a} onPress={() => void (sheet === 'export' ? doExport() : doImport())} />
        </View>
      </Sheet>
    </Screen>
  );
}
