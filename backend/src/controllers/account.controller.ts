import { Request, Response } from 'express';
import { z } from 'zod';
import { query } from '../db/pool';
import { ApiError } from '../middleware/errorHandler';
import { findUserById, normalizePhone, UserRow } from '../models/user.model';
import { hashPassword, verifyPassword } from '../utils/auth';
import { txOne, txQuery, withTransaction } from '../seller/db';
import { refreshStoreCounters } from '../seller/store.model';
import { refreshProductRating } from '../seller/product.model';
import { Mode, capabilities, describe, endSessions, linkedRows, signedIn } from '../accounts/access';
import { checkCode, codesAvailable, sendCode, useCode } from '../accounts/codes';
import { canonicalPhone } from '../accounts/phone';
import { notifySecurity } from '../services/notification.service';
import { Joined, joinAccounts, moveLateRows } from '../accounts/join';

const code = z.string().trim().regex(/^\d{6}$/, 'Enter the 6 digits');
const phoneField = z.string().trim().min(9).max(30);
const password = z.string().min(8, 'Password must be at least 8 characters').max(200);

async function person(req: Request): Promise<UserRow> {
  if (req.user!.kind === 'staff') throw new ApiError(403, 'Staff accounts are managed by a super admin');
  const user = await findUserById(req.user!.id);
  if (!user) throw new ApiError(404, 'User not found');
  return user;
}

export async function options(req: Request, res: Response) {
  res.json({ codes: codesAvailable(req) });
}

export async function sendPhoneCode(req: Request, res: Response) {
  const input = z.object({ phone: phoneField.optional(), password: z.string().max(200).optional() }).parse(req.body);
  const user = await person(req);
  const changing = !!input.phone && canonicalPhone(input.phone) !== canonicalPhone(user.phone);
  if (changing) {
    if (!input.password) throw new ApiError(400, 'Enter your password to change your number');
    if (!(await verifyPassword(input.password, user.password_hash))) throw new ApiError(403, 'That password is not correct');
  } else if (user.phone_verified_at) {
    throw new ApiError(409, 'This number is already confirmed', { code: 'already_confirmed' });
  }
  res.json(await sendCode(req, { purpose: 'confirm', phone: changing ? input.phone! : user.phone, userId: user.id }));
}

export async function confirmPhone(req: Request, res: Response) {
  const input = z.object({ phone: phoneField.optional(), code }).parse(req.body);
  const user = await person(req);
  const phone = input.phone && canonicalPhone(input.phone) !== canonicalPhone(user.phone) ? normalizePhone(input.phone) : user.phone;
  const canonical = canonicalPhone(phone);
  const proven = await checkCode(req, { purpose: 'confirm', phone, code: input.code, userId: user.id });

  await withTransaction(async (tx) => {
    await txQuery(tx, 'SELECT pg_advisory_xact_lock(hashtext($1))', [`duka-phone:${canonical}`]);
    const holder = await txOne(
      tx,
      'SELECT id FROM users WHERE duka_phone(phone) = $1 AND phone_verified_at IS NOT NULL AND merged_into IS NULL AND id <> $2',
      [canonical, user.id]
    );
    if (holder) {
      throw new ApiError(409, 'This number is already confirmed on another Duka account. Sign in to that account, then open Profile and join this one to it.', { code: 'number_taken' });
    }
    await useCode(tx, proven.id);
    await txQuery(tx, 'UPDATE users SET phone = $2, phone_verified_at = now(), phone_lost_at = NULL, updated_at = now() WHERE id = $1', [user.id, phone]);
    await txQuery(
      tx,
      `WITH lost AS (
         UPDATE users SET phone_lost_at = now() WHERE duka_phone(phone) = $1 AND id <> $2 AND merged_into IS NULL AND phone_lost_at IS NULL RETURNING id
       ) INSERT INTO notifications (user_id, channel, title, body)
         SELECT id, 'in_app', 'Check your phone number', 'The number on this account was confirmed on another Duka account. Open Profile in the Duka app to add your own number.' FROM lost`,
      [canonical, user.id]
    );
  });

  const fresh = (await findUserById(user.id))!;
  res.json(await describe(req, fresh, req.user!.role as UserRow['role'], await linkedRows(req.user!.linked, user.id, req.user!.issuedAt)));
}

async function confirmedOwner(phone: string): Promise<UserRow | null> {
  const [row] = await query<UserRow>(
    `SELECT * FROM users WHERE duka_phone(phone) = $1 AND phone_verified_at IS NOT NULL AND merged_into IS NULL AND is_active AND role <> 'admin'`,
    [canonicalPhone(phone)]
  );
  return row ?? null;
}

export async function sendResetCode(req: Request, res: Response) {
  const input = z.object({ phone: phoneField }).parse(req.body);
  const owner = await confirmedOwner(input.phone);
  res.json(await sendCode(req, { purpose: 'reset', phone: input.phone, userId: owner?.id ?? null }));
}

export async function resetPassword(req: Request, res: Response) {
  const input = z.object({ phone: phoneField, code, newPassword: password }).parse(req.body);
  const proven = await checkCode(req, { purpose: 'reset', phone: input.phone, code: input.code });
  const passwordHash = await hashPassword(input.newPassword);
  await withTransaction(async (tx) => {
    await useCode(tx, proven.id);
    const updated = await txOne(
      tx,
      `UPDATE users SET password_hash = $2, must_change_password = FALSE, updated_at = now()
        WHERE id = $1 AND duka_phone(phone) = $3 AND phone_verified_at IS NOT NULL AND merged_into IS NULL AND is_active RETURNING id`,
      [proven.userId, passwordHash, canonicalPhone(input.phone)]
    );
    if (!updated) throw new ApiError(400, 'That code is not right, or it has expired. Check it or ask for a new one.', { code: 'bad_code' });
  });
  await endSessions(proven.userId);
  await notifySecurity(proven.userId, 'Your password was changed', 'It was reset with a code sent to your phone.');
  const user = (await findUserById(proven.userId))!;
  res.json(await signedIn(req, user, user.role, []));
}

export async function sessions(req: Request, res: Response) {
  const user = await person(req);
  const rows = await query<{ id: string; device: string; created_at: string; last_used_at: string }>(
    `SELECT id, device, created_at, last_used_at FROM account_sessions
      WHERE user_id = $1 AND ended_at IS NULL AND last_used_at > now() - interval '30 days' ORDER BY last_used_at DESC LIMIT 50`,
    [user.id]
  );
  res.json({ sessions: rows.map((r) => ({ id: r.id, device: r.device, startedAt: r.created_at, lastUsedAt: r.last_used_at, current: r.id === req.user!.sid })) });
}

export async function endSession(req: Request, res: Response) {
  const id = z.string().uuid().parse(req.params.id);
  const user = await person(req);
  const ended = await query('UPDATE account_sessions SET ended_at = now() WHERE id = $1 AND user_id = $2 AND ended_at IS NULL RETURNING id', [id, user.id]);
  if (ended.length === 0) throw new ApiError(404, 'That device is already signed out');
  res.json({ ok: true });
}

export async function endAllSessions(req: Request, res: Response) {
  const { includeThis } = z.object({ includeThis: z.boolean().default(false) }).parse(req.body ?? {});
  const user = await person(req);
  await endSessions(user.id, includeThis ? null : req.user!.sid);
  res.json({ ok: true });
}

export async function logout(req: Request, res: Response) {
  if (req.user!.kind === 'user' && req.user!.sid) {
    await query('UPDATE account_sessions SET ended_at = now() WHERE device_id = (SELECT device_id FROM account_sessions WHERE id = $1) AND ended_at IS NULL', [req.user!.sid]);
  }
  res.json({ ok: true });
}

async function joinable(user: UserRow): Promise<UserRow[]> {
  if (!user.phone_verified_at) return [];
  return query<UserRow>(
    `SELECT * FROM users WHERE duka_phone(phone) = $1 AND id <> $2 AND merged_into IS NULL AND is_active AND role <> 'admin' ORDER BY created_at`,
    [canonicalPhone(user.phone), user.id]
  );
}

export async function others(req: Request, res: Response) {
  const user = await person(req);
  const rows = await joinable(user);
  const accounts = await Promise.all(rows.map(async (r) => {
    const can = await capabilities(r.id);
    return { id: r.id, uses: (['customer', 'seller', 'shopper'] as Mode[]).filter((m) => can[m]), since: r.created_at };
  }));
  res.json({ accounts });
}

async function joinTarget(user: UserRow, otherId: string): Promise<UserRow> {
  const other = (await joinable(user)).find((r) => r.id === otherId);
  if (!other) throw new ApiError(404, 'That account is not on your confirmed number, or it was already joined');
  return other;
}

export async function sendJoinCode(req: Request, res: Response) {
  const { accountId } = z.object({ accountId: z.string().uuid() }).parse(req.body);
  const user = await person(req);
  const other = await joinTarget(user, accountId);
  res.json(await sendCode(req, { purpose: 'join', phone: user.phone, userId: user.id, subjectId: other.id }));
}

export async function afterJoin(result: Joined) {
  await Promise.all([...result.stores.map(refreshStoreCounters), ...result.products.map(refreshProductRating)]).catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[accounts] could not refresh counters after a join', err);
  });
}

async function collectLateRows(joinId: string) {
  try {
    await withTransaction((tx) => moveLateRows(tx, joinId));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[accounts] could not collect late rows after a join', err);
  }
}

export async function join(req: Request, res: Response) {
  const input = z.object({ accountId: z.string().uuid(), code, password: z.string().min(1).max(200) }).parse(req.body);
  const user = await person(req);
  const other = await joinTarget(user, input.accountId);
  const proven = await checkCode(req, { purpose: 'join', phone: user.phone, code: input.code, userId: user.id, subjectId: other.id });
  if (!(await verifyPassword(input.password, other.password_hash))) {
    throw new ApiError(403, 'That is not the password of the other account', { code: 'bad_password' });
  }
  const result = await withTransaction(async (tx) => {
    await useCode(tx, proven.id);
    const joined = await joinAccounts(tx, user.id, other.id);
    const still = await txOne(tx, 'SELECT 1 FROM users WHERE id = $1 AND phone_verified_at IS NOT NULL AND duka_phone(phone) = $2', [user.id, canonicalPhone(user.phone)]);
    if (!still) throw new ApiError(409, 'Your number changed. Start again.');
    await txQuery(
      tx,
      `INSERT INTO notifications (user_id, channel, title, body)
       VALUES ($1, 'in_app', 'Your accounts are joined', 'Everything from your other account is here now. If you did not do this, message Duka support.')`,
      [user.id]
    );
    return joined;
  });
  await afterJoin(result);
  for (const delay of [3_000, 60_000]) setTimeout(() => void collectLateRows(result.id), delay).unref();
  const fresh = (await findUserById(user.id))!;
  res.json({ joined: result.counts, ...(await describe(req, fresh, req.user!.role as UserRow['role'], await linkedRows(req.user!.linked, user.id, req.user!.issuedAt))) });
}
