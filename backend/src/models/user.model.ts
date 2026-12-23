import { query, queryOne } from '../db/pool';
import { UserRole } from '../types';
import { canonicalPhone } from '../accounts/phone';
import { Tx, txOne, txQuery } from '../seller/db';

export interface UserRow {
  id: string;
  role: UserRole;
  full_name: string;
  email: string | null;
  phone: string;
  password_hash: string;
  avatar_url: string | null;
  is_active: boolean;
  created_at: string;
  phone_verified_at: string | null;
  phone_lost_at: string | null;
  merged_into: string | null;
  sessions_valid_from: Date | null;
}


export function normalizePhone(phone: string): string {
  return phone.replace(/[^0-9+]/g, '');
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function findUsersByPhone(phone: string): Promise<UserRow[]> {
  return query<UserRow>('SELECT * FROM users WHERE duka_phone(phone) = $1 ORDER BY created_at', [canonicalPhone(phone)]);
}

export async function findUsersByEmail(email: string): Promise<UserRow[]> {
  return query<UserRow>(
    'SELECT * FROM users WHERE LOWER(email) = $1 ORDER BY created_at',
    [normalizeEmail(email)]
  );
}

export async function findSiblingAccounts(user: UserRow): Promise<UserRow[]> {
  return query<UserRow>(
    `SELECT * FROM users
      WHERE id <> $1
        AND is_active
        AND merged_into IS NULL
        AND (
          duka_phone(phone) = $2
          OR ($3::text IS NOT NULL AND LOWER(email) = $3)
        )
      ORDER BY role`,
    [user.id, canonicalPhone(user.phone), user.email ? normalizeEmail(user.email) : null]
  );
}

export async function findUserById(id: string): Promise<UserRow | null> {
  return queryOne<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
}

export async function createUser(tx: Tx, input: {
  role: UserRole;
  fullName: string;
  email: string | null;
  phone: string;
  passwordHash: string;
}): Promise<UserRow> {
  const row = await txOne<UserRow>(
    tx,
    `INSERT INTO users (role, full_name, email, phone, password_hash)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [input.role, input.fullName, input.email, input.phone, input.passwordHash]
  );
  if (!row) throw new Error('Failed to create user');
  await addProfile(tx, row.id, input.role);
  return row;
}

const PROFILE_TABLES: Partial<Record<UserRole, string>> = {
  customer: 'customer_profiles',
  shopper: 'shopper_profiles',
  seller: 'seller_profiles',
};

export async function addProfile(tx: Tx, userId: string, role: UserRole): Promise<void> {
  const table = PROFILE_TABLES[role];
  if (table) await txQuery(tx, `INSERT INTO ${table} (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [userId]);
}

export async function updateUserRole(userId: string, role: UserRole): Promise<UserRow> {
  const row = await queryOne<UserRow>(
    'UPDATE users SET role = $2 WHERE id = $1 RETURNING *',
    [userId, role]
  );
  if (!row) throw new Error('Failed to update user role');
  return row;
}

export function toPublicUser(row: UserRow, mode: UserRole = row.role) {
  return {
    id: row.id,
    role: mode,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    avatarUrl: row.avatar_url,
  };
}
