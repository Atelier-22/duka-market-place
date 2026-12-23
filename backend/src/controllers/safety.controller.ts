import { Request, Response } from 'express';
import { z } from 'zod';
import { query, queryOne } from '../db/pool';
import { ApiError } from '../middleware/errorHandler';
import { findOrderById } from '../models/order.model';

export const REPORT_REASONS = ['harassment', 'scam', 'offensive', 'spam', 'other'] as const;

async function otherPerson(orderId: string, userId: string): Promise<string> {
  const order = await findOrderById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  const other = order.customer_id === userId ? order.shopper_id : order.shopper_id === userId ? order.customer_id : null;
  if (!other) throw new ApiError(403, 'Not part of this conversation');
  return other;
}

const orderSchema = z.object({ orderId: z.string().uuid() });

export async function block(req: Request, res: Response) {
  const { orderId } = orderSchema.parse(req.body);
  const other = await otherPerson(orderId, req.user!.id);
  await query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user!.id, other]);
  res.json({ blocked: true });
}

export async function unblock(req: Request, res: Response) {
  const { orderId } = orderSchema.parse(req.params);
  const other = await otherPerson(orderId, req.user!.id);
  await query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [req.user!.id, other]);
  res.json({ blocked: false });
}

const reportSchema = orderSchema.extend({
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional(),
});

export async function report(req: Request, res: Response) {
  const input = reportSchema.parse(req.body);
  const other = await otherPerson(input.orderId, req.user!.id);
  await queryOne(
    'INSERT INTO user_reports (reporter_id, reported_id, order_id, reason, details) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [req.user!.id, other, input.orderId, input.reason, input.details || null]
  );
  res.status(201).json({ reported: true });
}

export async function listReports(_req: Request, res: Response) {
  const reports = await query(
    `SELECT r.id, r.reason, r.details, r.status, r.created_at, r.closed_at, r.order_id,
            r.post_id, r.comment_id, c.body AS comment_body, p.caption AS post_caption, s.name AS store_name,
            (SELECT COALESCE(m.poster_url, m.url) FROM feed_media m WHERE m.post_id = r.post_id ORDER BY m.position LIMIT 1) AS post_picture,
            r.reporter_id, a.full_name AS reporter_name, a.role AS reporter_role,
            r.reported_id, b.full_name AS reported_name, b.role AS reported_role, b.is_active AS reported_active
       FROM user_reports r JOIN users a ON a.id = r.reporter_id JOIN users b ON b.id = r.reported_id
       LEFT JOIN feed_posts p ON p.id = r.post_id LEFT JOIN seller_stores s ON s.id = p.store_id LEFT JOIN feed_comments c ON c.id = r.comment_id
      ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 200`
  );
  res.json({ reports });
}

export async function closeReport(req: Request, res: Response) {
  const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
  const row = await queryOne(
    "UPDATE user_reports SET status = 'closed', closed_by = $2, closed_at = now() WHERE id = $1 AND status = 'open' RETURNING id",
    [id, req.user!.id]
  );
  if (!row) throw new ApiError(404, 'That report is not open');
  res.json({ closed: true });
}
