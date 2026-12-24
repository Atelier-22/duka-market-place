import { Request, Response } from 'express';
import { z } from 'zod';
import {
  addProfile, createUser, findSiblingAccounts, findUserById, findUsersByEmail, findUsersByPhone,
  normalizeEmail, normalizePhone, updateUserRole, UserRow,
} from '../models/user.model';
import { hashPassword, signAccessToken, signRefreshToken, verifyPassword, verifyRefreshToken } from '../utils/auth';
import { findStaffById, findStaffByPhone, findStaffByEmail, toPublicStaff, touchStaffLogin } from '../models/staff.model';
import { ApiError } from '../middleware/errorHandler';
import { query } from '../db/pool';
import { txQuery, withTransaction } from '../seller/db';
import {
  Mode, capabilities, describe, holds, linkedRows, loadAccess, modeId, olderSession, resolveUser, signedIn, stillProven,
} from '../accounts/access';
import { canonicalPhone } from '../accounts/phone';
import { deviceName } from '../accounts/access';
import { notifySecurity } from '../services/notification.service';

const registerSchema = z.object({
  role: z.enum(['customer', 'shopper', 'seller']).optional(),
  fullName: z.string().min(2).max(150),
  email: z.string().email().optional().nullable(),
  phone: z.string().min(9).max(30),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export async function register(req: Request, res: Response) {
  const input = registerSchema.parse(req.body);
  const phone = normalizePhone(input.phone);
  const email = input.email?.trim() ? normalizeEmail(input.email) : null;
  const role = input.role;

  if (email && role) {
    for (const row of (await findUsersByEmail(email)).filter((r) => !r.merged_into && canonicalPhone(r.phone) !== canonicalPhone(phone))) {
      if (row.role === role || (await capabilities(row.id))[role]) {
        throw new ApiError(409, `You already have a ${role} account on this email — try logging in instead`);
      }
    }
  }

  const passwordHash = await hashPassword(input.password);
  const user = await withTransaction(async (tx) => {
    await txQuery(tx, 'SELECT pg_advisory_xact_lock(hashtext($1))', [`duka-phone:${canonicalPhone(phone)}`]);
    const rows = (await txQuery<UserRow>(tx, 'SELECT * FROM users WHERE duka_phone(phone) = $1 AND merged_into IS NULL ORDER BY created_at', [canonicalPhone(phone)]))
      .filter((r) => r.role !== 'admin');
    const own = [];
    for (const row of rows) if (await verifyPassword(input.password, row.password_hash)) own.push(row);

    if (role) {
      for (const row of rows) {
        if (row.role === role || (await capabilities(row.id, tx))[role]) {
          throw new ApiError(409, `You already have a ${role} account on this phone number — try logging in instead`);
        }
      }
      if (own.length > 0) {
        const mine = own.find((r) => r.is_active && r.phone_verified_at) ?? own.find((r) => r.is_active);
        if (!mine) throw new ApiError(403, 'This account has been deactivated');
        await addProfile(tx, mine.id, role);
        await txQuery(tx, 'UPDATE users SET role = $2 WHERE id = $1', [mine.id, role]);
        return { ...mine, role };
      }
    }
    if (rows.some((r) => r.phone_verified_at) || (!role && own.length > 0)) {
      throw new ApiError(409, 'This phone number already has a Duka account. Sign in instead.', { code: 'have_account' });
    }
    return createUser(tx, { role: role ?? 'customer', fullName: input.fullName.trim(), email, phone, passwordHash });
  });

  res.status(201).json(await signedIn(req, user, user.role, await proveLinkedAccounts(user, input.password)));
}

async function proveLinkedAccounts(user: UserRow, password: string): Promise<UserRow[]> {
  const siblings = await findSiblingAccounts(user);
  const proven = await Promise.all(
    siblings.map(async (s) => ((await verifyPassword(password, s.password_hash)) ? s : null))
  );
  return proven.filter((s): s is UserRow => s !== null);
}

const loginSchema = z.object({
  identifier: z.string().min(3).optional(),
  phone: z.string().min(3).optional(),
  email: z.string().optional(),
  password: z.string().min(1),
}).refine((v) => v.identifier || v.phone || v.email, {
  message: 'Enter your phone number or email address',
});

function looksLikeEmail(value: string): boolean {
  return value.includes('@');
}

export async function login(req: Request, res: Response) {
  const input = loginSchema.parse(req.body);
  const raw = (input.identifier ?? input.phone ?? input.email ?? '').trim();
  const byEmail = looksLikeEmail(raw);

  const staff = byEmail ? await findStaffByEmail(normalizeEmail(raw)) : await findStaffByPhone(raw);
  if (staff && (await verifyPassword(input.password, staff.password_hash))) {
    if (!staff.is_active) throw new ApiError(403, 'This account has been suspended');
    await touchStaffLogin(staff.id);
    return res.json({
      user: toPublicStaff(staff),
      linkedAccounts: [],
      accessToken: signAccessToken(staff.id, staff.role, [], 'staff'),
      refreshToken: signRefreshToken(staff.id, staff.role, [], 'staff'),
    });
  }

  const candidates = byEmail
    ? await findUsersByEmail(normalizeEmail(raw))
    : await findUsersByPhone(raw);
  const matches = await Promise.all(
    candidates.map(async (c) => ((await verifyPassword(input.password, c.password_hash)) ? c : null))
  );
  const owned = matches.filter((c): c is UserRow => c !== null);
  const own = owned.filter((u) => !u.merged_into);

  if (own.length === 0) {
    if (owned.length > 0) throw new ApiError(401, 'This account was joined with your main Duka account. Sign in with the main account’s password.');
    throw new ApiError(401, byEmail ? 'Invalid email or password' : 'Invalid phone number or password');
  }

  const active = own.filter((u) => u.is_active);
  if (active.length === 0) throw new ApiError(403, 'This account has been deactivated');

  const user = active.find((u) => u.phone_verified_at) ?? active.find((u) => u.role === 'customer') ?? active[0];
  const before = await query('UPDATE users u SET last_login_at = now() FROM (SELECT last_login_at FROM users WHERE id = $1) old WHERE u.id = $1 AND old.last_login_at IS NOT NULL RETURNING u.id', [user.id]);
  if (before.length === 0) await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  else await notifySecurity(user.id, 'New sign in to your account', `${deviceName(req)}. If this was not you, change your password.`);
  res.json(await signedIn(req, user, user.role, await proveLinkedAccounts(user, input.password)));
}

const switchAccountSchema = z.object({ userId: z.string().uuid() });
const MODES: Mode[] = ['customer', 'seller', 'shopper'];

export async function switchAccount(req: Request, res: Response) {
  const { userId } = switchAccountSchema.parse(req.body);
  if (req.user!.kind === 'staff') throw new ApiError(403, 'Staff accounts have one role');
  const me = await findUserById(req.user!.id);
  if (!me) throw new ApiError(404, 'User not found');

  const mode = MODES.find((m) => modeId(me.id, m) === userId);
  if (mode) {
    if (!holds(req.user!, mode)) throw new ApiError(403, 'That account is not linked to this session — log in to it directly');
    return res.json(await changeMode(req, me, mode));
  }

  const found = req.user!.linked.includes(userId) || userId === me.id ? await resolveUser(userId) : null;
  const joined = found ? null : await findUserById(userId);
  const target = joined?.merged_into === me.id ? { user: me, joinedFrom: joined } : found;
  if (!target) throw new ApiError(403, 'That account is not linked to this session — log in to it directly');
  if (!target.user.is_active) throw new ApiError(403, 'That account has been deactivated');

  if (target.user.id === me.id) {
    const can = await capabilities(me.id);
    const wanted = target.joinedFrom?.role ?? me.role;
    return res.json(await changeMode(req, me, holds(can, wanted) ? (wanted as Mode) : 'customer'));
  }
  if (!stillProven(target.user, req.user!.issuedAt)) {
    throw new ApiError(403, 'That account is not linked to this session — log in to it directly');
  }
  const linked = await linkedRows([...req.user!.linked, me.id], target.user.id, req.user!.issuedAt);
  if (!linked.some((l) => l.id === me.id)) linked.push(me);
  res.json(await signedIn(req, target.user, target.user.role, linked));
}

async function changeMode(req: Request, user: UserRow, mode: Mode) {
  await withTransaction((tx) => addProfile(tx, user.id, mode));
  const updated = await updateUserRole(user.id, mode);
  return signedIn(req, updated, mode, await linkedRows(req.user!.linked, user.id, req.user!.issuedAt));
}

const refreshSchema = z.object({ refreshToken: z.string() });

export async function refresh(req: Request, res: Response) {
  const { refreshToken } = refreshSchema.parse(req.body);
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new ApiError(401, 'Invalid or expired refresh token');
  }

  if (payload.kind === 'staff') {
    const staff = await findStaffById(payload.sub);
    if (!staff || !staff.is_active) throw new ApiError(401, 'Session no longer valid');
    return res.json({ accessToken: signAccessToken(staff.id, staff.role, [], 'staff') });
  }

  const found = await resolveUser(payload.sub);
  if (!found || !found.user.is_active) throw new ApiError(401, 'Session no longer valid');
  const issuedAt = payload.iat ?? 0;
  const sid = payload.sid ?? (await olderSession(req, refreshToken, found.user, issuedAt));
  const access = sid ? await loadAccess({ ...payload, sid }) : null;
  if (!access || !access.active) throw new ApiError(401, 'Session no longer valid');
  if (payload.sid) await query('UPDATE account_sessions SET last_used_at = now() WHERE id = $1', [sid]);

  const linked = (await linkedRows(payload.linked ?? [], access.id, issuedAt)).map((r) => r.id);
  res.json({ accessToken: signAccessToken(access.id, access.role, linked, 'user', sid!) });
}

export async function me(req: Request, res: Response) {
  if (req.user!.kind === 'staff') {
    const staff = await findStaffById(req.user!.id);
    if (!staff || !staff.is_active) throw new ApiError(401, 'Session no longer valid');
    return res.json({ user: toPublicStaff(staff), linkedAccounts: [] });
  }

  const user = await findUserById(req.user!.id);
  if (!user) throw new ApiError(404, 'User not found');
  res.json(await describe(req, user, req.user!.role as UserRow['role'], await linkedRows(req.user!.linked, user.id, req.user!.issuedAt)));
}

const switchRoleSchema = z.object({ role: z.enum(['customer', 'shopper', 'seller']) });

export async function switchRole(req: Request, res: Response) {
  const { role } = switchRoleSchema.parse(req.body);
  if (req.user!.kind === 'staff') throw new ApiError(403, 'Staff accounts have one role');

  const user = await findUserById(req.user!.id);
  if (!user) throw new ApiError(404, 'User not found');
  if (user.role === 'admin') throw new ApiError(403, 'An admin account has one role');

  if (!(await capabilities(user.id))[role]) {
    const separate = (await linkedRows(req.user!.linked, user.id, req.user!.issuedAt)).find((l) => l.role === role);
    if (separate) throw new ApiError(409, `You already have a separate ${role} account — use the account switcher instead`, { code: 'separate_account' });
  }
  res.json(await changeMode(req, user, role));
}
