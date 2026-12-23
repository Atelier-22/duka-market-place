import { Request, Response } from 'express';
import { z } from 'zod';
import { mediaUrl } from '../utils/validators';
import {
  MAX_ACTIVE_JOBS, countActiveJobs, findOrderById, listOrdersForUser,
  updateOrderStatus, getOrderStatusHistory,
} from '../models/order.model';
import { assertValidTransition } from '../utils/orderStateMachine';
import { computePricing } from '../services/pricing.service';
import { notifyOrderStatus } from '../services/notification.service';
import { query, queryOne } from '../db/pool';
import { ApiError } from '../middleware/errorHandler';
import { OrderStatus } from '../types';
import { hasOversight, sideOf } from '../utils/roles';

async function loadOrderOrThrow(id: string) {
  const order = await findOrderById(id);
  if (!order) throw new ApiError(404, 'Order not found');
  return order;
}

function assertParticipant(order: { customer_id: string; shopper_id: string }, userId: string, role: string) {
  if (hasOversight(role)) return;
  if (order.customer_id !== userId && order.shopper_id !== userId) {
    throw new ApiError(403, 'Not authorized to act on this order');
  }
}

export async function getById(req: Request, res: Response) {
  const order = await loadOrderOrThrow(req.params.id);
  assertParticipant(order, req.user!.id, req.user!.role);

  // Independent look-ups; run them together so the page is not paying for six round trips.
  const [history, items, shopper, customerDelivery, offer, myRating] = await Promise.all([
    getOrderStatusHistory(order.id),
    query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at', [order.id]),
    order.shopper_id
      ? queryOne(
          `SELECT u.id, u.full_name, u.avatar_url, u.phone,
                  sp.verification_status, sp.rating_avg, sp.rating_count,
                  sp.completed_jobs, sp.operating_area
             FROM users u
             LEFT JOIN shopper_profiles sp ON sp.user_id = u.id
            WHERE u.id = $1`,
          [order.shopper_id]
        )
      : Promise.resolve(null),
    // What the customer asked for at the door.
    queryOne<{ delivery_instructions: string | null; delivery_handoff: string; delivery_contact: string }>(
      `SELECT delivery_instructions, delivery_handoff, delivery_contact
         FROM user_preferences WHERE user_id = $1`,
      [order.customer_id]
    ),
    // The accepted offer's estimate travels with the order.
    order.accepted_offer_id
      ? queryOne<{ estimated_minutes: number | null; message: string | null }>(
          'SELECT estimated_minutes, message FROM shopper_offers WHERE id = $1',
          [order.accepted_offer_id]
        )
      : Promise.resolve(null),
    // Whether the caller already rated, so the prompt does not come back after a reload.
    queryOne<{ stars: number }>(
      'SELECT stars FROM ratings WHERE order_id = $1 AND rated_by = $2',
      [order.id, req.user!.id]
    ),
  ]);

  res.json({
    order,
    history,
    items,
    shopper,
    delivery: customerDelivery ?? null,
    offer: offer ?? null,
    myRating: myRating?.stars ?? null,
  });
}

export async function listMine(req: Request, res: Response) {

  const orders = await listOrdersForUser(
    req.user!.id,
    req.user!.role === 'super_admin' ? 'admin' : req.user!.role
  );
  res.json({ orders });
}

async function transition(req: Request, res: Response, to: OrderStatus, note?: string) {
  const order = await loadOrderOrThrow(req.params.id);
  assertParticipant(order, req.user!.id, req.user!.role);
  assertValidTransition(order.status, to, sideOf(order, req.user!));
  const updated = await updateOrderStatus(order.id, to, req.user!.id, { note });
  await notifyOrderStatus(updated, to, req.user!.id);
  res.json({ order: updated });
}

export async function markAssigned(req: Request, res: Response) {

  const order = await loadOrderOrThrow(req.params.id);
  if (order.shopper_id === req.user!.id) {
    const carrying = await countActiveJobs(req.user!.id, order.id);
    if (carrying >= MAX_ACTIVE_JOBS) {
      throw new ApiError(409,
        `You already have ${MAX_ACTIVE_JOBS} jobs on the go — finish or hand one back before taking another`);
    }
  }
  await transition(req, res, 'shopper_assigned');
}

export async function markShopping(req: Request, res: Response) {
  await transition(req, res, 'shopping', 'Shopper is at the location searching for the item');
}

const itemFoundSchema = z.object({
  actualPriceUgx: z.number().int().positive(),
  photoUrl: mediaUrl,
  shopName: z.string().max(150).optional(),
});

export async function markItemFound(req: Request, res: Response) {
  const input = itemFoundSchema.parse(req.body);
  const order = await loadOrderOrThrow(req.params.id);
  assertParticipant(order, req.user!.id, req.user!.role);
  assertValidTransition(order.status, 'item_found', sideOf(order, req.user!));

  await query(
    `INSERT INTO evidence (order_id, uploaded_by, type, file_url, caption) VALUES ($1,$2,'item_photo',$3,$4)`,
    [order.id, req.user!.id, input.photoUrl, input.shopName ?? null]
  );

  const updated = await updateOrderStatus(order.id, 'item_found', req.user!.id, {
    itemPriceUgx: input.actualPriceUgx,
    note: `Item found at ${input.shopName ?? 'the location'} for the recorded price`,
  });

  assertValidTransition(updated.status, 'awaiting_customer_approval', sideOf(updated, req.user!));
  const awaiting = await updateOrderStatus(updated.id, 'awaiting_customer_approval', req.user!.id);
  await notifyOrderStatus(awaiting, 'awaiting_customer_approval', req.user!.id);

  res.json({ order: awaiting, pricing: computePricing({
    itemPriceUgx: input.actualPriceUgx,
    shoppingFeeUgx: awaiting.shopping_fee_ugx,
    deliveryFeeUgx: awaiting.delivery_fee_ugx,
  }) });
}

export async function approvePurchase(req: Request, res: Response) {
  const order = await loadOrderOrThrow(req.params.id);
  assertParticipant(order, req.user!.id, req.user!.role);
  assertValidTransition(order.status, 'purchased', sideOf(order, req.user!));
  if (order.customer_id !== req.user!.id) throw new ApiError(403, 'Only the customer can approve a purchase');
  if (!order.item_price_ugx) throw new ApiError(409, 'No item price has been recorded yet');

  const pricing = computePricing({
    itemPriceUgx: order.item_price_ugx,
    shoppingFeeUgx: order.shopping_fee_ugx,
    deliveryFeeUgx: order.delivery_fee_ugx,
  });

  const updated = await updateOrderStatus(order.id, 'purchased', req.user!.id, {
    platformFeeUgx: pricing.platformFeeUgx,
    totalAmountUgx: pricing.totalAmountUgx,
    note: 'Customer approved the purchase price and photo',
  });
  await notifyOrderStatus(updated, 'purchased', req.user!.id);

  await query(
    `INSERT INTO payments (order_id, payer_id, method, status, amount_ugx)
     VALUES ($1,$2,'cash_on_delivery','pending',$3)`,
    [order.id, order.customer_id, pricing.totalAmountUgx]
  );

  res.json({ order: updated, pricing });
}

const receiptSchema = z.object({
  receiptPhotoUrl: mediaUrl,
  amountUgx: z.number().int().positive().optional(),
});

export async function markOutForDelivery(req: Request, res: Response) {
  const input = receiptSchema.parse(req.body);
  const order = await loadOrderOrThrow(req.params.id);
  assertParticipant(order, req.user!.id, req.user!.role);
  assertValidTransition(order.status, 'out_for_delivery', sideOf(order, req.user!));

  const receiptAmount = input.amountUgx ?? Number(order.item_price_ugx ?? 0);
  if (!receiptAmount) {
    throw new ApiError(409, 'No purchase price has been recorded for this order yet');
  }

  const evidence = await queryOne<{ id: string }>(
    `INSERT INTO evidence (order_id, uploaded_by, type, file_url) VALUES ($1,$2,'receipt',$3) RETURNING id`,
    [order.id, req.user!.id, input.receiptPhotoUrl]
  );
  await query(
    `INSERT INTO receipts (order_id, evidence_id, amount_ugx) VALUES ($1,$2,$3)`,
    [order.id, evidence?.id ?? null, receiptAmount]
  );

  const updated = await updateOrderStatus(order.id, 'out_for_delivery', req.user!.id, {
    note: 'Shopper purchased the item and is delivering it',
  });
  await notifyOrderStatus(updated, 'out_for_delivery', req.user!.id);
  res.json({ order: updated });
}

export async function confirmDelivered(req: Request, res: Response) {
  const order = await loadOrderOrThrow(req.params.id);
  assertParticipant(order, req.user!.id, req.user!.role);
  if (order.customer_id !== req.user!.id && !hasOversight(req.user!.role)) {
    throw new ApiError(403, 'Only the customer can confirm delivery');
  }
  assertValidTransition(order.status, 'delivered', sideOf(order, req.user!));
  const updated = await updateOrderStatus(order.id, 'delivered', req.user!.id, {
    note: 'Customer confirmed receipt of the item',
  });
  await notifyOrderStatus(updated, 'delivered', req.user!.id);
  res.json({ order: updated });
}

export async function complete(req: Request, res: Response) {
  const order = await loadOrderOrThrow(req.params.id);
  assertParticipant(order, req.user!.id, req.user!.role);
  assertValidTransition(order.status, 'completed', sideOf(order, req.user!));

  const updated = await updateOrderStatus(order.id, 'completed', req.user!.id);
  await notifyOrderStatus(updated, 'completed', req.user!.id);

  const pricing = computePricing({
    itemPriceUgx: order.item_price_ugx ?? 0,
    shoppingFeeUgx: order.shopping_fee_ugx,
    deliveryFeeUgx: order.delivery_fee_ugx,
  });

  await query(
    `INSERT INTO shopper_earnings (shopper_id, order_id, amount_ugx, status, released_at)
     VALUES ($1,$2,$3,'available', now())
     ON CONFLICT (order_id) DO NOTHING`,
    [order.shopper_id, order.id, pricing.shopperPayoutUgx]
  );
  await query(
    `UPDATE shopper_profiles SET
       available_balance_ugx = available_balance_ugx + $2,
       lifetime_earnings_ugx = lifetime_earnings_ugx + $2,
       completed_jobs = completed_jobs + 1
     WHERE user_id = $1`,
    [order.shopper_id, pricing.shopperPayoutUgx]
  );
  await query(
    `INSERT INTO transactions (order_id, user_id, type, amount_ugx, description)
     VALUES ($1,$2,'shopper_payout',$3,'Earnings released on order completion')`,
    [order.id, order.shopper_id, pricing.shopperPayoutUgx]
  );
  await query(
    `UPDATE customer_profiles SET
       total_orders = total_orders + 1,
       total_spent_ugx = total_spent_ugx + $2
     WHERE user_id = $1`,
    [order.customer_id, order.total_amount_ugx ?? 0]
  );

  res.json({ order: updated });
}

const cancelSchema = z.object({ reason: z.string().max(500).optional() });

export async function cancel(req: Request, res: Response) {
  const { reason } = cancelSchema.parse(req.body);
  const order = await loadOrderOrThrow(req.params.id);
  assertParticipant(order, req.user!.id, req.user!.role);
  assertValidTransition(order.status, 'cancelled', sideOf(order, req.user!));
  const updated = await updateOrderStatus(order.id, 'cancelled', req.user!.id, { note: reason });
  await notifyOrderStatus(updated, 'cancelled', req.user!.id);
  res.json({ order: updated });
}
