import { describe, expect, it } from 'vitest';
import { BACKUP_EXT, BACKUP_MIME, BackupError, backupFileName, decryptBackup, encryptBackup } from '../src/payroll/backup';
import { emptyPayroll, type PayrollData } from '../src/payroll/types';

const sample = (): PayrollData => ({
  ...emptyPayroll(),
  company: { name: 'Café Été Inc.', craRemitter: 'regular', rqRemitter: 'monthly', wcbRate: 0.0123 },
  schedules: [{ id: 's1', name: 'Biweekly', frequency: 'biweekly', anchorPeriodEnd: '2026-01-03', payDelayDays: 6 }],
  employees: [
    {
      id: 'e1', firstName: 'Zoë', lastName: 'Tremblay', prov: 'QC', scheduleId: 's1', hireDate: '2025-01-01',
      rates: [{ effective: '2025-01-01', type: 'hourly', amount: 25.5 }], vacationMode: 'perCheque',
    },
  ],
  runs: [
    {
      id: 'r1', scheduleId: 's1', periodStart: '2026-01-04', periodEnd: '2026-01-17', payDate: '2026-01-23',
      periodsInYear: 26, status: 'draft', createdAt: '2026-01-18T00:00:00.000Z',
      lines: [{ employeeId: 'e1', inputs: { regularHours: 80 } }],
    },
  ],
});

const opts = { iterations: 1000 };
const pw = 'correct horse battery';
const fail = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return e as BackupError; }
  throw new Error('expected rejection');
};

describe('backup', () => {
  it('round trips', async () => {
    const data = sample();
    const bytes = await encryptBackup(data, pw, { ...opts, app: 'remit-north@1.0', now: '2026-02-01T00:00:00.000Z' });
    const out = await decryptBackup(bytes, pw);
    expect(out.data).toEqual(data);
    expect(out.exportedAt).toBe('2026-02-01T00:00:00.000Z');
    expect(out.app).toBe('remit-north@1.0');
  });

  it('normalizes the password (NFKC)', async () => {
    const bytes = await encryptBackup(sample(), 'ﬁx', opts);
    expect((await decryptBackup(bytes, 'fix')).data.employees).toHaveLength(1);
  });

  it('refuses an empty password', async () => {
    await expect(encryptBackup(sample(), '', opts)).rejects.toThrow();
  });

  it('wrong password -> badPassword', async () => {
    const bytes = await encryptBackup(sample(), pw, opts);
    expect((await fail(decryptBackup(bytes, 'nope'))).code).toBe('badPassword');
  });

  it('flipped ciphertext byte -> badPassword', async () => {
    const bytes = await encryptBackup(sample(), pw, opts);
    bytes[bytes.length - 20] ^= 1;
    expect((await fail(decryptBackup(bytes, pw))).code).toBe('badPassword');
  });

  it('flipped header byte fails with BackupError', async () => {
    for (const i of [9, 12, 30]) {
      const bytes = await encryptBackup(sample(), pw, opts);
      bytes[i] ^= 1;
      const e = await fail(decryptBackup(bytes, pw));
      expect(e).toBeInstanceOf(BackupError);
      expect(['badPassword', 'badFormat']).toContain(e.code);
    }
  });

  it('bad magic / truncated -> badFormat', async () => {
    const bytes = await encryptBackup(sample(), pw, opts);
    const bad = bytes.slice();
    bad[0] = 0x58;
    expect((await fail(decryptBackup(bad, pw))).code).toBe('badFormat');
    expect((await fail(decryptBackup(bytes.slice(0, 40), pw))).code).toBe('badFormat');
  });

  it('version byte 2 -> newerVersion', async () => {
    const bytes = await encryptBackup(sample(), pw, opts);
    bytes[4] = 2;
    expect((await fail(decryptBackup(bytes, pw))).code).toBe('newerVersion');
  });

  it('two encryptions differ', async () => {
    const a = await encryptBackup(sample(), pw, opts);
    const b = await encryptBackup(sample(), pw, opts);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it('uses 310000 iterations by default', async () => {
    const bytes = await encryptBackup(emptyPayroll(), pw);
    expect(new DataView(bytes.buffer, bytes.byteOffset).getUint32(6, false)).toBe(310000);
  });

  it('file name and constants', () => {
    expect(backupFileName('2026-03-09')).toBe('remit-north-payroll-2026-03-09.rnbk');
    expect(BACKUP_EXT).toBe('.rnbk');
    expect(BACKUP_MIME).toBe('application/octet-stream');
  });
});
