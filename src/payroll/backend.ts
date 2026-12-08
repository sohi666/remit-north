/**
 * Device storage for payroll: its own SQLite database (payroll.db) in the app's private storage. At rest it
 * is protected by the operating system's encryption (iOS Data Protection, Android file-based encryption);
 * in the app, the optional app lock asks for Face ID / fingerprint / passcode, and backups the user exports
 * are encrypted with their password (backup.ts). Nothing leaves the device unless the user shares a file.
 */
import * as SQLite from 'expo-sqlite';
import { emptyPayroll, type PayRun, type PayrollData } from './types';
import { metaOf, type BackendInfo, type Meta, type PayrollBackend } from './persist';

const DB_NAME = 'payroll.db';
const SCHEMA = 1;

export function openBackend(): PayrollBackend {
  const db = SQLite.openDatabaseSync(DB_NAME);
  db.execSync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY NOT NULL, pay_date TEXT NOT NULL, status TEXT NOT NULL, json TEXT NOT NULL);
    PRAGMA user_version = ${SCHEMA};
  `);
  const info: BackendInfo = { encrypted: false };

  const saveMeta = (d: PayrollData) => {
    db.runSync('INSERT OR REPLACE INTO meta (id, json) VALUES (1, ?)', JSON.stringify(metaOf(d)));
  };
  const saveRun = (r: PayRun) => {
    db.runSync('INSERT OR REPLACE INTO runs (id, pay_date, status, json) VALUES (?, ?, ?, ?)', r.id, r.payDate, r.status, JSON.stringify(r));
  };

  return {
    load() {
      const m = db.getFirstSync<{ json: string }>('SELECT json FROM meta WHERE id = 1');
      const meta: Meta = m ? JSON.parse(m.json) : metaOf(emptyPayroll());
      const runs = db.getAllSync<{ json: string }>('SELECT json FROM runs ORDER BY pay_date').map((r) => JSON.parse(r.json) as PayRun);
      return { ...emptyPayroll(), ...meta, runs };
    },
    saveMeta,
    saveRun,
    deleteRun: (id) => {
      db.runSync('DELETE FROM runs WHERE id = ?', id);
    },
    replaceAll(d) {
      db.withTransactionSync(() => {
        db.runSync('DELETE FROM runs');
        saveMeta(d);
        for (const r of d.runs) saveRun(r);
      });
    },
    info: () => info,
  };
}

/** Deletes every saved payroll record (the user chose "erase payroll data"). */
export function resetBackend(): void {
  openBackend().replaceAll(emptyPayroll());
}
