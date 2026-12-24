import { Request, Response } from 'express';
import { z } from 'zod';
import { mediaUrl } from '../utils/validators';
import { getOrCreatePreferences, updatePreferences } from '../models/preferences.model';
import {
  findUserById, findUsersByEmail,
  normalizeEmail, normalizePhone, toPublicUser,
} from '../models/user.model';
import { queryOne, query } from '../db/pool';
import { hashPassword, verifyPassword } from '../utils/auth';
import { findStaffById, toPublicStaff } from '../models/staff.model';
import { ApiError } from '../middleware/errorHandler';
import { storageService } from '../services/storage.service';
import { txQuery, withTransaction } from '../seller/db';
import { deviceName, endSessions } from '../accounts/access';
import { notifySecurity } from '../services/notification.service';
import { canonicalPhone } from '../accounts/phone';
import { UserRole } from '../types';

export async function getPreferences(req: Request, res: Response) {
  res.json({ preferences: await getOrCreatePreferences(req.user!.id) });
}

const preferencesSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']).optional(),

  accent: z.enum([
    'green', 'ocean', 'sunset', 'grape', 'charcoal',
    'rose', 'amber', 'teal', 'indigo', 'crimson',
    'lime', 'plum', 'sky', 'copper', 'forest', 'slate',
  ]).optional(),
  language: z.enum(['en', 'sw', 'lg']).optional(),
  tone: z.enum(['professional', 'friendly', 'candid', 'efficient', 'encouraging']).optional(),
  traits: z.array(z.string().max(30)).max(8).optional(),
  notifyMessages: z.boolean().optional(),
  notifyOrders: z.boolean().optional(),
  notifyOffers: z.boolean().optional(),
  notifyNewRequests: z.boolean().optional(),
  notifyStoreUpdates: z.boolean().optional(),
  notifyMarketing: z.boolean().optional(),
  shareLocation: z.boolean().optional(),

  locationPromptDismissedAt: z.string().datetime().nullable().optional(),

  notifySecurity: z.boolean().optional(),
  deliveryInstructions: z.string().max(500).nullable().optional(),
  deliveryHandoff: z.enum(['meet', 'gate', 'call']).optional(),
  deliveryContact: z.enum(['call', 'message', 'either']).optional(),
  defaultCity: z.string().max(80).nullable().optional(),
  defaultSourcing: z
    .enum(['specific_market', 'specific_shop', 'social_seller', 'shopper_choice'])
    .nullable()
    .optional(),
});

export async function patchPreferences(req: Request, res: Response) {
  const input = preferencesSchema.parse(req.body);

  const preferences = await updatePreferences(req.user!.id, {
    theme: input.theme,
    accent: input.accent,
    language: input.language,
    tone: input.tone,
    traits: input.traits,
    notify_messages: input.notifyMessages,
    notify_orders: input.notifyOrders,
    notify_offers: input.notifyOffers,
    notify_new_requests: input.notifyNewRequests,
    notify_store_updates: input.notifyStoreUpdates,
    notify_marketing: input.notifyMarketing,
    share_location: input.shareLocation,
    location_prompt_dismissed_at: input.locationPromptDismissedAt,
    notify_security: input.notifySecurity,
    delivery_instructions: input.deliveryInstructions,
    delivery_handoff: input.deliveryHandoff,
    delivery_contact: input.deliveryContact,
    default_city: input.defaultCity,
    default_sourcing: input.defaultSourcing,
  });

  res.json({ preferences });
}

const profileSchema = z.object({
  fullName: z.string().min(2).max(150).optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(9).max(30).optional(),
  currentPassword: z.string().max(200).optional(),
  avatarUrl: mediaUrl.nullable().optional(),
});

export async function updateProfile(req: Request, res: Response) {

  if (req.user!.kind === 'staff') {
    const input = profileSchema.parse(req.body);
    const updated = await queryOne(
      `UPDATE staff SET
         full_name  = COALESCE($2, full_name),
         email      = COALESCE($3, email),
         phone      = COALESCE($4, phone),
         avatar_url = CASE WHEN $6::boolean THEN $5 ELSE avatar_url END,
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [
        req.user!.id, input.fullName, input.email, input.phone,
        input.avatarUrl ?? null, input.avatarUrl !== undefined,
      ]
    );
    if (!updated) throw new ApiError(404, 'Staff account not found');
    return res.json({ user: toPublicStaff(updated as never) });
  }

  const input = profileSchema.parse(req.body);
  const user = await findUserById(req.user!.id);
  if (!user) throw new ApiError(404, 'User not found');

  const sets: string[] = [];
  const params: unknown[] = [user.id];
  let i = 2;

  if (input.fullName !== undefined) {
    sets.push(`full_name = $${i++}`);
    params.push(input.fullName.trim());
  }

  if (input.email !== undefined) {
    const email = input.email?.trim() ? normalizeEmail(input.email) : null;
    if (email) {
      const clash = (await findUsersByEmail(email)).find((r) => r.id !== user.id && !r.merged_into && r.role === user.role && !(user.email && normalizeEmail(user.email) === email));
      if (clash) {
        throw new ApiError(409, `Another ${user.role} account already uses this email`);
      }
    }
    sets.push(`email = $${i++}`);
    params.push(email);
  }

  if (input.phone !== undefined) {
    const phone = normalizePhone(input.phone);
    if (canonicalPhone(phone) !== canonicalPhone(user.phone)) {
      if (!input.currentPassword) {
        throw new ApiError(403, 'To keep your account safe, change your phone number in the Duka app, or message Duka support.', { code: 'password_needed' });
      }
      if (!(await verifyPassword(input.currentPassword, user.password_hash))) throw new ApiError(403, 'That password is not correct');
      const taken = await queryOne('SELECT 1 FROM users WHERE duka_phone(phone) = $1 AND id <> $2 AND phone_verified_at IS NOT NULL AND merged_into IS NULL', [canonicalPhone(phone), user.id]);
      if (taken) throw new ApiError(409, 'Another account already uses this phone number');
      sets.push(`phone = $${i++}`, 'phone_verified_at = NULL', 'phone_lost_at = NULL');
      params.push(phone);
    }
  }

  if (input.avatarUrl !== undefined) {
    sets.push(`avatar_url = $${i++}`);
    params.push(input.avatarUrl);
  }

  if (sets.length === 0) return res.json({ user: toPublicUser(user, req.user!.role as UserRole) });

  sets.push('updated_at = now()');
  const updated = await queryOne(
    `UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
    params
  );
  res.json({ user: toPublicUser(updated as any, req.user!.role as UserRole) });
}

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

export async function changePassword(req: Request, res: Response) {
  if (req.user!.kind === 'staff') {
    const input = passwordSchema.parse(req.body);
    const me = await findStaffById(req.user!.id);
    if (!me) throw new ApiError(404, 'Staff account not found');
    if (!(await verifyPassword(input.currentPassword, me.password_hash))) {
      throw new ApiError(401, 'Your current password is not right');
    }
    if (await verifyPassword(input.newPassword, me.password_hash)) {
      throw new ApiError(400, 'The new password must be different from the current one');
    }
    await query(
      'UPDATE staff SET password_hash = $2, must_change_password = FALSE, updated_at = now() WHERE id = $1',
      [me.id, await hashPassword(input.newPassword)]
    );
    return res.json({ ok: true });
  }

  const input = passwordSchema.parse(req.body);
  const user = await findUserById(req.user!.id);
  if (!user) throw new ApiError(404, 'User not found');

  const valid = await verifyPassword(input.currentPassword, user.password_hash);
  if (!valid) throw new ApiError(403, 'Your current password is not correct');

  if (input.currentPassword === input.newPassword) {
    throw new ApiError(400, 'The new password must be different from the current one');
  }

  const passwordHash = await hashPassword(input.newPassword);
  await query('UPDATE users SET password_hash = $2, must_change_password = FALSE, updated_at = now() WHERE id = $1', [
    user.id,
    passwordHash,
  ]);
  await endSessions(user.id, req.user!.sid);
  await notifySecurity(user.id, 'Your password was changed', `${deviceName(req)}. Other devices were signed out.`);

  res.json({ ok: true });
}

export async function exportData(req: Request, res: Response) {
  const userId = req.user!.id;
  const user = await findUserById(userId);
  if (!user) throw new ApiError(404, 'User not found');

  const [preferences, addresses, requests, orders, ratings, notifications, purchases, store, products, posts, comments] = await Promise.all([
    getOrCreatePreferences(userId),
    query('SELECT * FROM addresses WHERE user_id = $1', [userId]),
    query('SELECT * FROM shopping_requests WHERE customer_id = $1', [userId]),
    query('SELECT * FROM orders WHERE customer_id = $1 OR shopper_id = $1', [userId]),
    query('SELECT * FROM ratings WHERE rated_by = $1 OR rated_user = $1', [userId]),
    query('SELECT * FROM notifications WHERE user_id = $1', [userId]),
    query('SELECT * FROM seller_orders WHERE customer_id = $1 OR seller_id = $1', [userId]),
    query('SELECT * FROM seller_stores WHERE owner_id = $1', [userId]),
    query('SELECT * FROM seller_products WHERE owner_id = $1', [userId]),
    query('SELECT * FROM feed_posts WHERE author_id = $1', [userId]),
    query('SELECT * FROM feed_comments WHERE user_id = $1', [userId]),
  ]);

  res.json({
    exportedAt: new Date().toISOString(),
    account: toPublicUser(user),
    preferences,
    addresses,
    requests,
    orders,
    ratings,
    notifications,
    purchases,
    store,
    products,
    posts,
    comments,
  });
}

const deleteSchema = z.object({ password: z.string().min(1, 'Enter your password') });

export async function deleteAccount(req: Request, res: Response) {
  if (req.user!.kind === 'staff') throw new ApiError(403, 'Staff accounts are removed by a super admin');
  const { password } = deleteSchema.parse(req.body);
  const user = await findUserById(req.user!.id);
  if (!user) throw new ApiError(404, 'User not found');
  if (!(await verifyPassword(password, user.password_hash))) throw new ApiError(403, 'That password is not correct');

  const documents = await withTransaction(async (tx) => {
    await txQuery(tx, 'SELECT id FROM users WHERE id = $1 FOR UPDATE', [user.id]);
    const [open] = await txQuery<{ n: number }>(
      tx,
      `SELECT (SELECT count(*) FROM orders WHERE (customer_id = $1 OR shopper_id = $1) AND status NOT IN ('completed', 'cancelled', 'refunded'))::int
            + (SELECT count(*) FROM seller_orders WHERE (customer_id = $1 OR seller_id = $1) AND status NOT IN ('completed', 'cancelled', 'refunded'))::int AS n`,
      [user.id]
    );
    if (open.n > 0) throw new ApiError(409, `Finish or cancel your ${open.n === 1 ? 'open order' : `${open.n} open orders`} first`);
    const [owed] = await txQuery<{ available_balance_ugx: number }>(tx, 'SELECT available_balance_ugx FROM shopper_profiles WHERE user_id = $1', [user.id]);
    if (Number(owed?.available_balance_ugx ?? 0) > 0) throw new ApiError(409, 'Collect your earnings before you delete your account');

    const files = await txQuery<{ key: string | null }>(
      tx,
      `SELECT storage_key AS key FROM verification_records WHERE shopper_id = $1
       UNION SELECT document_key FROM seller_verifications WHERE seller_id = $1
       UNION SELECT substring(f.file FROM '/uploads/(feed/.+)$') FROM feed_posts p JOIN feed_media m ON m.post_id = p.id CROSS JOIN LATERAL (VALUES (m.url), (m.poster_url)) AS f(file) WHERE p.author_id = $1
       UNION SELECT key FROM uploaded_files WHERE folder = 'avatars' AND uploaded_by = $1`,
      [user.id]
    );
    for (const statement of [
      'DELETE FROM verification_records WHERE shopper_id = $1',
      'DELETE FROM seller_verifications WHERE seller_id = $1',
      'DELETE FROM feed_posts WHERE author_id = $1',
      'DELETE FROM feed_comments WHERE user_id = $1',
      'DELETE FROM feed_likes WHERE user_id = $1',
      'DELETE FROM feed_story_views WHERE user_id = $1',
      'DELETE FROM feed_reposts WHERE user_id = $1',
      'DELETE FROM feed_comment_likes WHERE user_id = $1',
      'DELETE FROM feed_hidden_stores WHERE user_id = $1',
      'DELETE FROM seller_followers WHERE follower_id = $1',
      'DELETE FROM seller_settings WHERE user_id = $1',
      'DELETE FROM account_joins WHERE main_id = $1 OR other_id = $1',
      'DELETE FROM account_codes WHERE user_id = $1 OR subject_id = $1',
      'DELETE FROM account_sessions WHERE user_id = $1',
      'DELETE FROM notifications WHERE user_id = $1',
      'DELETE FROM user_preferences WHERE user_id = $1',
      "UPDATE shopping_requests SET status = 'cancelled' WHERE customer_id = $1 AND status IN ('draft', 'open', 'offer_received')",
      "UPDATE shopper_offers SET status = 'withdrawn' WHERE shopper_id = $1 AND status = 'pending'",
      `UPDATE addresses SET label = 'Deleted', line1 = 'Deleted', landmark = NULL, lat = NULL, lng = NULL, phone = NULL, deleted_at = COALESCE(deleted_at, now()) WHERE user_id = $1`,
      "UPDATE shopper_profiles SET bio = NULL, operating_area = NULL, operating_lat = NULL, operating_lng = NULL, is_online = FALSE WHERE user_id = $1",
      "UPDATE seller_products SET status = 'archived' WHERE owner_id = $1",
      `UPDATE seller_stores SET status = 'hidden', name = 'Closed store', slug = 'closed-' || id, tagline = NULL, description = NULL, location = NULL,
              contact_phone = NULL, contact_email = NULL, whatsapp = NULL, logo_url = NULL, cover_url = NULL, policies = NULL WHERE owner_id = $1`,
      `UPDATE users SET full_name = 'Deleted user', email = NULL, phone = 'deleted-' || translate(substr(md5(id::text), 1, 20), '0123456789', 'ghijklmnop'), avatar_url = NULL,
              password_hash = '!', is_active = FALSE, phone_verified_at = NULL, updated_at = now() WHERE id = $1 OR merged_into = $1`,
    ]) await txQuery(tx, statement, [user.id]);
    return files.map((f) => f.key).filter((key): key is string => Boolean(key));
  });

  await Promise.allSettled(documents.map((key) => storageService.delete(key)));
  res.json({ deleted: true });
}
