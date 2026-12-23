import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { env } from '../config/env';
import { queryOne } from '../db/pool';
import { ApiError } from '../middleware/errorHandler';
import { Tx, txOne, txQuery, withTransaction } from '../seller/db';
import { codeMode, isLiveHost } from './codeMode';
import { canReceiveCodes, canonicalPhone } from './phone';

export type CodePurpose = 'confirm' | 'reset' | 'join';

export const CODE_LIMITS = {
  minutes: 10,
  tries: 5,
  gapSeconds: 60,
  perNumberHour: 5,
  perNumberDay: 10,
  perAccountHour: 5,
  perAccountDay: 10,
  perConnectionHour: 30,
  perConnectionDay: 100,
  totalDay: Math.max(1, Number(process.env.SMS_DAILY_CAP) || 500),
};

const BAD_CODE = 'That code is not right, or it has expired. Check it or ask for a new one.';

function hashed(value: string): string {
  return createHmac('sha256', `codes:${env.jwtRefreshSecret}`).update(value).digest('hex');
}

function currentSender(req: Request): 'off' | 'pretend' {
  if (isLiveHost(req.hostname) || isLiveHost(req.get('host'))) return 'off';
  return codeMode(process.env, env.publicUrl);
}

export function codesAvailable(req: Request): boolean {
  return currentSender(req) !== 'off';
}

function requireSender(req: Request) {
  const sender = currentSender(req);
  if (sender === 'off') {
    throw new ApiError(503, 'Codes by SMS are not available yet. You can still sign in with your password, or message Duka support.', { code: 'codes_unavailable' });
  }
  return sender;
}

interface Usage { hour: number; day: number; age: number | null }

async function usage(tx: Tx, column: 'phone' | 'user_id' | 'connection', value: string): Promise<Usage> {
  const row = await txOne<Usage>(
    tx,
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS hour, count(*)::int AS day,
            EXTRACT(EPOCH FROM now() - max(created_at))::int AS age
       FROM account_codes WHERE ${column} = $1 AND created_at > now() - interval '24 hours'`,
    [value]
  );
  return row!;
}

function tooMany(message: string, retryAfter: number): ApiError {
  return new ApiError(429, message, { code: 'wait', retryAfter });
}

export interface SentCode { sent: true; expiresIn: number; resendIn: number; pretendCode?: string }

export async function sendCode(
  req: Request,
  input: { purpose: CodePurpose; phone: string; userId: string | null; subjectId?: string | null }
): Promise<SentCode> {
  const sender = requireSender(req);
  if (!canReceiveCodes(input.phone)) throw new ApiError(400, 'Enter a Ugandan mobile number, like 0700 123456');
  const phone = canonicalPhone(input.phone);
  const connection = hashed(`ip:${req.ip ?? 'unknown'}`);
  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');

  await withTransaction(async (tx) => {
    await txQuery(tx, "SELECT pg_advisory_xact_lock(hashtext('duka-account-codes'))");
    const number = await usage(tx, 'phone', phone);
    if (number.age !== null && number.age < CODE_LIMITS.gapSeconds) {
      const wait = CODE_LIMITS.gapSeconds - number.age;
      throw tooMany(`Wait ${wait} seconds before asking for another code`, wait);
    }
    if (number.day >= CODE_LIMITS.perNumberDay) throw tooMany('Too many codes for this number today. Try again tomorrow.', 86_400);
    if (number.hour >= CODE_LIMITS.perNumberHour) throw tooMany('Too many codes for this number. Try again in an hour.', 3_600);
    if (input.purpose !== 'reset' && input.userId) {
      const account = await usage(tx, 'user_id', input.userId);
      if (account.day >= CODE_LIMITS.perAccountDay) throw tooMany('Too many codes for this account today. Try again tomorrow.', 86_400);
      if (account.hour >= CODE_LIMITS.perAccountHour) throw tooMany('Too many codes for this account. Try again in an hour.', 3_600);
    }
    const link = await usage(tx, 'connection', connection);
    if (link.day >= CODE_LIMITS.perConnectionDay || link.hour >= CODE_LIMITS.perConnectionHour) {
      throw tooMany('Too many codes from this connection. Try again later.', 3_600);
    }
    const total = await txOne<{ n: number }>(tx, "SELECT count(*)::int AS n FROM account_codes WHERE created_at > now() - interval '24 hours'");
    if (total!.n >= CODE_LIMITS.totalDay) throw tooMany('Codes are busy right now. Try again later.', 3_600);

    await txQuery(
      tx,
      `UPDATE account_codes SET expires_at = now()
        WHERE purpose = $1 AND phone = $2 AND used_at IS NULL AND expires_at > now() AND ($1 = 'reset' OR user_id = $3)`,
      [input.purpose, phone, input.userId]
    );
    await txQuery(
      tx,
      `INSERT INTO account_codes (id, purpose, phone, user_id, subject_id, code_hash, sender, connection, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() + make_interval(mins => $9))`,
      [id, input.purpose, phone, input.userId, input.subjectId ?? null, hashed(`${id}:${code}`), sender, connection, CODE_LIMITS.minutes]
    );
  });

  return { sent: true, expiresIn: CODE_LIMITS.minutes * 60, resendIn: CODE_LIMITS.gapSeconds, pretendCode: code };
}

export async function checkCode(
  req: Request,
  input: { purpose: CodePurpose; phone: string; code: string; userId?: string; subjectId?: string }
): Promise<{ id: string; userId: string }> {
  const sender = requireSender(req);
  const row = await queryOne<{ id: string; user_id: string | null; code_hash: string }>(
    `UPDATE account_codes SET attempts = attempts + 1
      WHERE id = (
        SELECT id FROM account_codes
         WHERE purpose = $1 AND phone = $2 AND sender = $3
           AND ($4::uuid IS NULL OR user_id = $4) AND ($5::uuid IS NULL OR subject_id = $5)
         ORDER BY created_at DESC LIMIT 1
      ) AND used_at IS NULL AND expires_at > now() AND attempts < $6
      RETURNING id, user_id, code_hash`,
    [input.purpose, canonicalPhone(input.phone), sender, input.userId ?? null, input.subjectId ?? null, CODE_LIMITS.tries]
  );
  const given = Buffer.from(hashed(`${row?.id ?? 'none'}:${input.code}`));
  const right = !!row && timingSafeEqual(given, Buffer.from(row.code_hash));
  if (!row || !right || !row.user_id) throw new ApiError(400, BAD_CODE, { code: 'bad_code' });
  return { id: row.id, userId: row.user_id };
}

export async function useCode(tx: Tx, id: string): Promise<void> {
  const used = await txOne(tx, 'UPDATE account_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id', [id]);
  if (!used) throw new ApiError(400, BAD_CODE, { code: 'bad_code' });
}
