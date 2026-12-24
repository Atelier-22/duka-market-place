import { createHash, randomUUID } from 'crypto';
import { Request } from 'express';
import { query, queryOne } from '../db/pool';
import { UserRow, findUserById } from '../models/user.model';
import { JwtPayload, UserRole } from '../types';
import { signAccessToken, signRefreshToken, verifyAccessToken } from '../utils/auth';
import { Tx, txOne } from '../seller/db';
import { codesAvailable } from './codes';

export type Mode = 'customer' | 'seller' | 'shopper';

export interface Access {
  id: string;
  role: UserRole;
  active: boolean;
  seller: boolean;
  shopper: boolean;
  shopperStatus: string | null;
}

interface AccessRow {
  id: string;
  role: UserRole;
  is_active: boolean;
  merged_into: string | null;
  signed_out_before: number | null;
  seller: boolean;
  shopper_status: string | null;
  session_open: boolean;
}

function uuidFrom(text: string): string {
  const hex = createHash('sha256').update(text).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function modeId(userId: string, mode: Mode): string {
  return uuidFrom(`duka-mode:${userId}:${mode}`);
}

async function accessRow(id: string, sid: string | null): Promise<AccessRow | null> {
  return queryOne<AccessRow>(
    `SELECT u.id, u.role, u.is_active, u.merged_into, EXTRACT(EPOCH FROM u.sessions_valid_from)::float8 AS signed_out_before,
            sp.user_id IS NOT NULL AS seller, sh.verification_status::text AS shopper_status,
            EXISTS (SELECT 1 FROM account_sessions s WHERE s.id = $2 AND s.ended_at IS NULL AND s.user_id = COALESCE(u.merged_into, u.id)) AS session_open
       FROM users u
       LEFT JOIN seller_profiles sp ON sp.user_id = u.id
       LEFT JOIN shopper_profiles sh ON sh.user_id = u.id
      WHERE u.id = $1`,
    [id, sid]
  );
}

export async function loadAccess(payload: JwtPayload & { iat?: number }): Promise<Access | null> {
  let row = await accessRow(payload.sub, payload.sid ?? null);
  if (row?.merged_into) row = await accessRow(row.merged_into, payload.sid ?? null);
  if (!row || row.merged_into) return null;
  if (payload.sid ? !row.session_open : row.signed_out_before !== null && (payload.iat ?? 0) < row.signed_out_before) return null;
  const access: Access = {
    id: row.id, role: row.role, active: row.is_active, seller: row.seller,
    shopper: row.shopper_status !== null, shopperStatus: row.shopper_status,
  };
  if (row.role !== 'admin' && payload.role !== 'super_admin' && holds(access, payload.role)) access.role = payload.role;
  return access;
}

export function holds(access: Pick<Access, 'seller' | 'shopper'>, role: string): boolean {
  if (role === 'customer') return true;
  if (role === 'seller') return access.seller;
  if (role === 'shopper') return access.shopper;
  return false;
}

export async function viewer(req: Request): Promise<{ id: string; role: string } | null> {
  if (req.user) return { id: req.user.id, role: req.user.role };
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  let payload: JwtPayload;
  try {
    payload = verifyAccessToken(header.slice(7));
  } catch {
    return null;
  }
  if (payload.kind === 'staff') return { id: payload.sub, role: payload.role };
  const access = await loadAccess(payload);
  return access?.active ? { id: access.id, role: access.role } : null;
}

export async function capabilities(userId: string, tx?: Tx): Promise<{ customer: boolean; seller: boolean; shopper: boolean; shopperStatus: string | null }> {
  const sql = `SELECT EXISTS (SELECT 1 FROM customer_profiles WHERE user_id = $1) AS customer,
            EXISTS (SELECT 1 FROM seller_profiles WHERE user_id = $1) AS seller,
            (SELECT verification_status::text FROM shopper_profiles WHERE user_id = $1) AS status`;
  type Row = { customer: boolean; seller: boolean; status: string | null };
  const row = tx ? await txOne<Row>(tx, sql, [userId]) : await queryOne<Row>(sql, [userId]);
  return { customer: !!row?.customer, seller: !!row?.seller, shopper: row?.status != null, shopperStatus: row?.status ?? null };
}

export async function resolveUser(id: string): Promise<{ user: UserRow; joinedFrom: UserRow | null } | null> {
  const row = await findUserById(id);
  if (!row) return null;
  if (!row.merged_into) return { user: row, joinedFrom: null };
  const main = await findUserById(row.merged_into);
  return main ? { user: main, joinedFrom: row } : null;
}

export function stillProven(user: UserRow, issuedAt: number): boolean {
  return !user.sessions_valid_from || issuedAt * 1000 >= new Date(user.sessions_valid_from).getTime();
}

export async function linkedRows(ids: string[], me: string, issuedAt: number): Promise<UserRow[]> {
  const found = await Promise.all([...new Set(ids)].map(resolveUser));
  const rows = new Map<string, UserRow>();
  for (const item of found) {
    if (item && item.user.id !== me && item.user.is_active && stillProven(item.user, issuedAt)) rows.set(item.user.id, item.user);
  }
  return [...rows.values()];
}

const DEVICES: [RegExp, string][] = [[/iPhone/i, 'iPhone'], [/iPad/i, 'iPad'], [/Android/i, 'Android phone'], [/Windows/i, 'Windows'], [/Macintosh|Mac OS/i, 'Mac'], [/Linux/i, 'Linux']];
const BROWSERS: [RegExp, string][] = [[/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Chrome|CriOS/, 'Chrome'], [/Firefox|FxiOS/, 'Firefox'], [/Safari/, 'Safari']];

export function deviceName(req: Request): string {
  const agent = req.get('user-agent') ?? '';
  const device = DEVICES.find(([pattern]) => pattern.test(agent))?.[1] ?? 'Unknown device';
  if ((req.get('origin') ?? '').startsWith('capacitor://')) return `Duka app on ${device}`;
  const browser = BROWSERS.find(([pattern]) => pattern.test(agent))?.[1];
  return browser ? `${browser} on ${device}` : device;
}

async function sessionFor(req: Request, userId: string): Promise<string> {
  const current = req.user?.sid ?? null;
  if (current) {
    const kept = await queryOne<{ id: string }>(
      `UPDATE account_sessions SET last_used_at = now()
        WHERE id = (SELECT s.id FROM account_sessions s JOIN account_sessions mine ON mine.id = $1 AND mine.device_id = s.device_id
                     WHERE s.user_id = $2 AND s.ended_at IS NULL ORDER BY s.id = $1 DESC, s.last_used_at DESC LIMIT 1)
        RETURNING id`,
      [current, userId]
    );
    if (kept) return kept.id;
  }
  const id = randomUUID();
  await query(
    `INSERT INTO account_sessions (id, user_id, device_id, device)
     VALUES ($1, $2, COALESCE((SELECT device_id FROM account_sessions WHERE id = $3), $1), $4)`,
    [id, userId, current, deviceName(req)]
  );
  return id;
}

export async function olderSession(req: Request, refreshToken: string, user: UserRow, issuedAt: number): Promise<string | null> {
  const id = uuidFrom(`duka-refresh:${refreshToken}`);
  const known = await queryOne<{ ended_at: string | null }>('UPDATE account_sessions SET last_used_at = now() WHERE id = $1 RETURNING ended_at', [id]);
  if (known) return known.ended_at ? null : id;
  if (!stillProven(user, issuedAt)) return null;
  await query(
    'INSERT INTO account_sessions (id, user_id, device_id, device) VALUES ($1, $2, $1, $3) ON CONFLICT (id) DO NOTHING',
    [id, user.id, deviceName(req)]
  );
  return id;
}

export async function endSessions(userId: string, keep: string | null = null): Promise<void> {
  await query('UPDATE account_sessions SET ended_at = now() WHERE user_id = $1 AND ended_at IS NULL AND ($2::uuid IS NULL OR id <> $2)', [userId, keep]);
  await query('UPDATE users SET sessions_valid_from = now() WHERE id = $1', [userId]);
}

export async function signedIn(req: Request, user: UserRow, mode: UserRole, linked: UserRow[]) {
  const [sid, body] = await Promise.all([sessionFor(req, user.id), describe(req, user, mode, linked)]);
  const ids = linked.map((l) => l.id);
  return {
    ...body,
    accessToken: signAccessToken(user.id, mode, ids, 'user', sid),
    refreshToken: signRefreshToken(user.id, mode, ids, 'user', sid),
  };
}

export async function describe(req: Request, user: UserRow, mode: UserRole, linked: UserRow[]) {
  const can = await capabilities(user.id);
  const confirmed = !!user.phone_verified_at;
  const others = confirmed
    ? await queryOne<{ n: number }>(
        "SELECT count(*)::int AS n FROM users WHERE id <> $1 AND duka_phone(phone) = duka_phone($2) AND merged_into IS NULL AND is_active AND role <> 'admin'",
        [user.id, user.phone]
      )
    : null;
  const modes = (['customer', 'seller', 'shopper'] as Mode[]).filter((m) => can[m] && m !== mode);
  return {
    user: { id: user.id, role: mode, fullName: user.full_name, email: user.email, phone: user.phone, avatarUrl: user.avatar_url },
    linkedAccounts: [
      ...modes
        .filter((m) => m !== 'customer' || !linked.some((l) => l.role === 'customer'))
        .map((m) => ({ id: modeId(user.id, m), role: m as UserRole, fullName: user.full_name })),
      ...linked.map((l) => ({ id: l.id, role: l.role, fullName: l.full_name })),
    ],
    account: {
      selling: can.seller,
      shopping: can.shopper,
      shopperStatus: can.shopperStatus,
      phoneConfirmed: confirmed,
      phoneLost: !confirmed && !!user.phone_lost_at,
      otherAccounts: others?.n ?? 0,
      codes: codesAvailable(req),
    },
  };
}
