import { query } from '../db/pool';
import { Tx, txQuery } from '../seller/db';

export function canonicalPhone(raw: string): string {
  if (raw.startsWith('deleted-')) return raw;
  const digits = raw.replace(/[^0-9]/g, '').replace(/^00/, '');
  if (/^2560?[0-9]{9}$/.test(digits) || /^0[0-9]{9}$/.test(digits)) return `256${digits.slice(-9)}`;
  if (/^[37][0-9]{8}$/.test(digits)) return `256${digits}`;
  return digits;
}

export function canReceiveCodes(raw: string): boolean {
  return /^256[37][0-9]{8}$/.test(canonicalPhone(raw));
}

export async function samePerson(first: string, second: string, tx?: Tx): Promise<boolean> {
  if (first === second) return true;
  const sql = `SELECT 1 FROM users a JOIN users b ON b.id = $2
      WHERE a.id = $1 AND (duka_phone(a.phone) = duka_phone(b.phone) OR LOWER(a.email) = LOWER(b.email))`;
  const rows = tx ? await txQuery(tx, sql, [first, second]) : await query(sql, [first, second]);
  return rows.length > 0;
}
