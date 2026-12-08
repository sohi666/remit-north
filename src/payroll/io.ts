/**
 * Device side effects for payroll: PDF pay stubs, encrypted backups (export / import) and local reminders.
 * The web preview has its own version (io.web.ts).
 */
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import * as Notifications from 'expo-notifications';
import { File, Paths } from 'expo-file-system';
import { getRandomBytes } from 'expo-crypto';
import { Platform } from 'react-native';
import { BACKUP_MIME, backupFileName, decryptBackup, encryptBackup } from './backup';
import type { PayrollData } from './types';

/** Renders HTML to a PDF and opens the share sheet (save to Files, email, print…). */
export async function sharePdf(html: string, fileName: string, dialogTitle: string): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html });
  const named = new File(Paths.cache, fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
  if (named.exists) named.delete();
  new File(uri).move(named);
  await Sharing.shareAsync(named.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle });
}

export async function printHtml(html: string): Promise<void> {
  await Print.printAsync({ html });
}

/** Encrypts the payroll with the password and opens the share sheet to save the file. */
export async function exportBackup(data: PayrollData, password: string, app: string, today: string, dialogTitle: string): Promise<void> {
  const bytes = await encryptBackup(data, password, { randomBytes: getRandomBytes, app });
  const file = new File(Paths.cache, backupFileName(today));
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  await Sharing.shareAsync(file.uri, { mimeType: BACKUP_MIME, dialogTitle });
}

/** Lets the user pick a backup file; returns its bytes (null when cancelled). */
export async function pickBackup(): Promise<Uint8Array | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.[0]) return null;
  return await new File(r.assets[0].uri).bytes();
}

export const openBackup = decryptBackup;

// Reminders ---------------------------------------------------------------------------------------------

export interface Reminder {
  id: string;
  /** Local date-time to fire. */
  at: Date;
  title: string;
  body: string;
}

const CHANNEL = 'payroll';
let handlerSet = false;

/** Asks for permission (once) and prepares the Android channel. Returns whether reminders can be shown. */
export async function enableReminders(channelName: string): Promise<boolean> {
  if (!handlerSet) {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
    });
    handlerSet = true;
  }
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: channelName, importance: Notifications.AndroidImportance.DEFAULT });
  }
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) return false;
  const r = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } });
  return r.granted;
}

/** Replaces every scheduled payroll reminder with `list` (past dates are skipped). */
export async function scheduleReminders(list: Reminder[]): Promise<void> {
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(existing.filter((n) => n.content.data?.payroll).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  const now = Date.now();
  for (const r of list.filter((x) => x.at.getTime() > now + 60000).slice(0, 48)) {
    await Notifications.scheduleNotificationAsync({
      identifier: `payroll-${r.id}`,
      content: { title: r.title, body: r.body, data: { payroll: true } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: CHANNEL },
    });
  }
}

export async function clearReminders(): Promise<void> {
  await scheduleReminders([]);
}
