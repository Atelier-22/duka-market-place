import { NextFunction, Request, Response } from 'express';
import { verifyAccessToken } from '../utils/auth';
import { touchPresence } from '../services/presence.service';
import { findStaffById } from '../models/staff.model';
import { loadAccess } from '../accounts/access';
import { JwtPayload, UserRole } from '../types';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role: UserRole | 'admin' | 'super_admin';
        linked: string[];
        kind: 'user' | 'staff';
        sid: string | null;
        issuedAt: number;
        seller: boolean;
        shopper: boolean;
      };
    }
  }
}

const SIGNED_OUT = 'Invalid or expired token';

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header' });
  }
  let payload: JwtPayload;
  try {
    payload = verifyAccessToken(header.slice('Bearer '.length));
  } catch {
    return res.status(401).json({ error: SIGNED_OUT });
  }

  try {
    if (payload.kind === 'staff') {
      const staff = await findStaffById(payload.sub);
      if (!staff || !staff.is_active) return res.status(401).json({ error: SIGNED_OUT });
      req.user = { id: staff.id, role: staff.role, linked: [], kind: 'staff', sid: null, issuedAt: payload.iat ?? 0, seller: false, shopper: false };
    } else {
      const access = await loadAccess(payload);
      if (!access) return res.status(401).json({ error: SIGNED_OUT });
      if (!access.active) return res.status(401).json({ error: 'This account has been deactivated' });
      req.user = {
        id: access.id,
        role: access.role,
        linked: (payload.linked ?? []).filter((id) => id !== access.id),
        kind: 'user',
        sid: payload.sid ?? null,
        issuedAt: payload.iat ?? 0,
        seller: access.seller,
        shopper: access.shopper,
      };
    }
  } catch (err) {
    return next(err);
  }

  touchPresence(req.user.id);
  next();
}

export function requireRole(...roles: (UserRole | 'admin' | 'super_admin')[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });

    const held: string[] = req.user.role === 'super_admin' ? ['super_admin', 'admin']
      : req.user.role === 'admin' ? ['admin']
      : ['customer', ...(req.user.seller ? ['seller'] : []), ...(req.user.shopper ? ['shopper'] : [])];
    if (!roles.some((r) => held.includes(r))) {
      return res.status(403).json({ error: `Requires role: ${roles.join(' or ')}` });
    }
    next();
  };
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (req.user.kind !== 'staff' || req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Requires a super admin' });
  }
  next();
}
