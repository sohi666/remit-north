/** Web preview versions of the payroll side effects: browser print, file download/upload, no reminders. */
import { BACKUP_MIME, backupFileName, decryptBackup, encryptBackup } from './backup';
import type { PayrollData } from './types';

function printInFrame(html: string) {
  const frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  document.body.appendChild(frame);
  const doc = frame.contentWindow!.document;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 1000);
  }, 250);
}

export async function sharePdf(html: string): Promise<void> {
  printInFrame(html);
}

export async function printHtml(html: string): Promise<void> {
  printInFrame(html);
}

export async function exportBackup(data: PayrollData, password: string, app: string, today: string): Promise<void> {
  const bytes = await encryptBackup(data, password, { app });
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: BACKUP_MIME }));
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName(today);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function pickBackup(): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? new Uint8Array(await f.arrayBuffer()) : null);
    };
    input.click();
  });
}

export const openBackup = decryptBackup;

export interface Reminder {
  id: string;
  at: Date;
  title: string;
  body: string;
}

export async function enableReminders(): Promise<boolean> {
  return false;
}
export async function scheduleReminders(_list: Reminder[]): Promise<void> {}
export async function clearReminders(): Promise<void> {}
