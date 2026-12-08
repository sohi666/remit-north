/**
 * Encrypted payroll backup (.rnbk). Pure TypeScript: no React, no Expo.
 *
 * File layout (all multi-byte integers big-endian):
 *   offset  size  field
 *   0       4     magic, ASCII "RNBK"
 *   4       1     format version (1)
 *   5       1     KDF id (1 = PBKDF2-HMAC-SHA256)
 *   6       4     KDF iterations (uint32)
 *   10      16    salt
 *   26      24    nonce (XChaCha20)
 *   50      ...   ciphertext + 16-byte Poly1305 tag (XChaCha20-Poly1305)
 *
 * The first 50 bytes (the header) are passed as associated data, so any change to them fails authentication.
 * Key = PBKDF2-HMAC-SHA256(NFKC(password) as UTF-8, salt, iterations, 32 bytes).
 * Plaintext = UTF-8 JSON { format: "remit-north-payroll", version: 1, exportedAt, app, data: PayrollData }.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { PayrollData } from './types';

export const BACKUP_MIME = 'application/octet-stream';
export const BACKUP_EXT = '.rnbk';

const MAGIC = [0x52, 0x4e, 0x42, 0x4b]; // "RNBK"
const FORMAT_VERSION = 1;
const KDF_PBKDF2_SHA256 = 1;
const DEFAULT_ITERATIONS = 310000;
const SALT_LEN = 16;
const NONCE_LEN = 24;
const TAG_LEN = 16;
const HEADER_LEN = 4 + 1 + 1 + 4 + SALT_LEN + NONCE_LEN; // 50
const MAX_ITERATIONS = 100_000_000;

export class BackupError extends Error {
  code: 'badPassword' | 'badFormat' | 'newerVersion';
  constructor(code: 'badPassword' | 'badFormat' | 'newerVersion', message?: string) {
    super(message ?? code);
    this.name = 'BackupError';
    this.code = code;
  }
}

export const backupFileName = (date: string): string => `remit-north-payroll-${date}${BACKUP_EXT}`;

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

const defaultRandom = (n: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(n));

const deriveKey = (password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> =>
  pbkdf2Async(sha256, enc.encode(password.normalize('NFKC')), salt, { c: iterations, dkLen: 32 });

export async function encryptBackup(
  data: PayrollData,
  password: string,
  opts: { iterations?: number; randomBytes?: (n: number) => Uint8Array; app?: string; now?: string } = {},
): Promise<Uint8Array> {
  if (!password) throw new Error('Password is required');
  const iterations = opts.iterations ?? DEFAULT_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) throw new Error('Invalid iteration count');
  const rnd = opts.randomBytes ?? defaultRandom;
  const salt = rnd(SALT_LEN);
  const nonce = rnd(NONCE_LEN);
  if (salt.length !== SALT_LEN || nonce.length !== NONCE_LEN) throw new Error('randomBytes returned the wrong length');

  const header = new Uint8Array(HEADER_LEN);
  header.set(MAGIC, 0);
  header[4] = FORMAT_VERSION;
  header[5] = KDF_PBKDF2_SHA256;
  new DataView(header.buffer).setUint32(6, iterations, false);
  header.set(salt, 10);
  header.set(nonce, 10 + SALT_LEN);

  const plaintext = enc.encode(
    JSON.stringify({
      format: 'remit-north-payroll',
      version: 1,
      exportedAt: opts.now ?? new Date().toISOString(),
      app: opts.app,
      data,
    }),
  );
  const key = await deriveKey(password, salt, iterations);
  const ct = xchacha20poly1305(key, nonce, header).encrypt(plaintext);
  const out = new Uint8Array(HEADER_LEN + ct.length);
  out.set(header, 0);
  out.set(ct, HEADER_LEN);
  return out;
}

const isArr = (v: unknown): boolean => Array.isArray(v);

export async function decryptBackup(
  bytes: Uint8Array,
  password: string,
): Promise<{ data: PayrollData; exportedAt: string; app?: string }> {
  if (bytes.length < HEADER_LEN + TAG_LEN) throw new BackupError('badFormat', 'File is too short');
  for (let i = 0; i < 4; i++) if (bytes[i] !== MAGIC[i]) throw new BackupError('badFormat', 'Not a Remit North backup');
  if (bytes[4] > FORMAT_VERSION) throw new BackupError('newerVersion');
  if (bytes[4] < 1 || bytes[5] !== KDF_PBKDF2_SHA256) throw new BackupError('badFormat', 'Unknown format or KDF');
  if (!password) throw new BackupError('badPassword');

  const header = bytes.slice(0, HEADER_LEN);
  const iterations = new DataView(header.buffer).getUint32(6, false);
  if (iterations < 1 || iterations > MAX_ITERATIONS) throw new BackupError('badFormat', 'Invalid iteration count');
  const salt = header.slice(10, 10 + SALT_LEN);
  const nonce = header.slice(10 + SALT_LEN, HEADER_LEN);

  const key = await deriveKey(password, salt, iterations);
  let plain: Uint8Array;
  try {
    plain = xchacha20poly1305(key, nonce, header).decrypt(bytes.slice(HEADER_LEN));
  } catch {
    throw new BackupError('badPassword');
  }

  let doc: any;
  try {
    doc = JSON.parse(dec.decode(plain));
  } catch {
    throw new BackupError('badFormat', 'Backup content is not valid JSON');
  }
  if (!doc || typeof doc !== 'object' || doc.format !== 'remit-north-payroll') throw new BackupError('badFormat');
  if (typeof doc.version === 'number' && doc.version > 1) throw new BackupError('newerVersion');
  if (doc.version !== 1) throw new BackupError('badFormat');
  const d = doc.data;
  if (!d || typeof d !== 'object' || d.version !== 1 || !isArr(d.schedules) || !isArr(d.employees) || !isArr(d.runs) || !isArr(d.remittances)) {
    throw new BackupError('badFormat', 'Backup data is not payroll data');
  }
  return {
    data: d as PayrollData,
    exportedAt: typeof doc.exportedAt === 'string' ? doc.exportedAt : '',
    app: typeof doc.app === 'string' ? doc.app : undefined,
  };
}
