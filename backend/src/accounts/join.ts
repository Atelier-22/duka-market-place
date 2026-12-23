import { randomUUID } from 'crypto';
import { ApiError } from '../middleware/errorHandler';
import { UserRow } from '../models/user.model';
import { Tx, txOne, txQuery } from '../seller/db';

type Rule = 'move' | 'clash' | 'profile' | 'leave';

const LINKED: Record<string, Rule> = {
  'account_codes.subject_id': 'leave',
  'account_codes.user_id': 'leave',
  'account_joins.main_id': 'leave',
  'account_joins.other_id': 'leave',
  'account_sessions.user_id': 'move',
  'addresses.user_id': 'move',
  'customer_profiles.user_id': 'profile',
  'disputes.raised_by': 'move',
  'evidence.uploaded_by': 'move',
  'feed_comments.user_id': 'move',
  'feed_hidden_stores.user_id': 'clash',
  'feed_likes.user_id': 'clash',
  'feed_posts.author_id': 'move',
  'feed_story_views.user_id': 'clash',
  'messages.sender_id': 'move',
  'notifications.user_id': 'move',
  'order_locations.user_id': 'move',
  'orders.customer_id': 'move',
  'orders.shopper_id': 'move',
  'payments.payer_id': 'move',
  'ratings.rated_by': 'move',
  'ratings.rated_user': 'move',
  'seller_followers.follower_id': 'clash',
  'seller_orders.customer_id': 'move',
  'seller_orders.seller_id': 'move',
  'seller_product_reviews.author_id': 'move',
  'seller_products.owner_id': 'move',
  'seller_profiles.user_id': 'profile',
  'seller_settings.user_id': 'profile',
  'seller_store_reviews.author_id': 'move',
  'seller_stores.owner_id': 'move',
  'seller_verifications.seller_id': 'move',
  'shopper_earnings.shopper_id': 'move',
  'shopper_locations.shopper_id': 'move',
  'shopper_offers.shopper_id': 'move',
  'shopper_profiles.user_id': 'profile',
  'shopping_requests.customer_id': 'move',
  'transactions.user_id': 'move',
  'user_blocks.blocked_id': 'clash',
  'user_blocks.blocker_id': 'clash',
  'user_reports.reported_id': 'move',
  'user_reports.reporter_id': 'move',
  'users.merged_into': 'move',
  'verification_records.shopper_id': 'move',
};

const UNLINKED: Record<string, Rule> = {
  'admin_audit_log.admin_id': 'leave',
  'admin_audit_log.target_id': 'leave',
  'audit_logs.actor_id': 'leave',
  'canonical_corrections.decided_by': 'leave',
  'canonical_corrections.seller_id': 'move',
  'canonical_spec_sources.admin_id': 'leave',
  'canonical_spec_sources.seller_id': 'move',
  'disputes.resolved_by': 'leave',
  'identity_registry.first_user_id': 'move',
  'identity_registry.last_user_id': 'move',
  'order_status_history.changed_by': 'move',
  'platform_settings.updated_by': 'leave',
  'product_knowledge_audit.actor_id': 'leave',
  'product_observations.seller_id': 'move',
  'research_jobs.requested_by': 'move',
  'seller_inventory_events.actor_id': 'move',
  'seller_order_events.actor_id': 'move',
  'seller_orders.cancelled_by': 'move',
  'seller_products.flagged_by': 'leave',
  'seller_verifications.reviewed_by': 'leave',
  'shopper_earnings.paid_out_by': 'leave',
  'staff.created_by': 'leave',
  'uploaded_files.uploaded_by': 'move',
  'user_preferences.user_id': 'clash',
  'user_reports.closed_by': 'leave',
  'verification_records.reviewed_by': 'leave',
};

type Step =
  | { op: 'delete'; table: string; rows: Record<string, unknown>[] }
  | { op: 'move'; table: string; column: string; keys: Record<string, unknown>[] }
  | { op: 'add'; table: string; values: Record<string, number> }
  | { op: 'set'; table: string; column: string; before: unknown; after: unknown };

export interface JoinPlan {
  main: UserRow;
  other: UserRow;
  counts: Record<string, number>;
  blockers: string[];
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function rules(tx: Tx): Promise<{ table: string; column: string; rule: Rule }[]> {
  const linked = await txQuery<{ name: string }>(
    tx,
    `SELECT c.conrelid::regclass::text || '.' || a.attname AS name
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass ORDER BY 1`
  );
  const loose = await txQuery<{ name: string }>(
    tx,
    `SELECT k.table_name || '.' || k.column_name AS name
       FROM information_schema.columns k JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE k.table_schema = current_schema() AND t.table_type = 'BASE TABLE' AND k.data_type = 'uuid'
        AND k.column_name ~ '(^|_)(user|author|actor|admin|sender|owner|seller|customer|shopper|payer|follower|blocker|blocked|reporter|reported|target|requested|uploaded|created|updated|changed|decided|resolved|reviewed|closed|cancelled|flagged|paid_out)(_user)?(_id|_by)$'
        AND NOT EXISTS (
          SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
           WHERE c.contype = 'f' AND c.conrelid = (quote_ident(k.table_schema) || '.' || quote_ident(k.table_name))::regclass AND a.attname = k.column_name)
      ORDER BY 1`
  );
  const unhandled = [
    ...linked.filter((l) => !LINKED[l.name]).map((l) => l.name),
    ...loose.filter((l) => !UNLINKED[l.name]).map((l) => l.name),
  ];
  if (unhandled.length > 0) throw new Error(`Joining accounts does not know what to do with: ${unhandled.join(', ')}`);
  return [...linked.map((l) => ({ name: l.name, rule: LINKED[l.name] })), ...loose.map((l) => ({ name: l.name, rule: UNLINKED[l.name] }))]
    .map(({ name, rule }) => ({ table: name.split('.')[0], column: name.split('.')[1], rule }));
}

async function counted(tx: Tx, list: { table: string; column: string }[], userId: string): Promise<Record<string, number>> {
  if (list.length === 0) return {};
  const rows = await txQuery<{ name: string; n: number }>(
    tx,
    list.map(({ table, column }) => `SELECT '${table}.${column}' AS name, count(*)::int AS n FROM ${quote(table)} WHERE ${quote(column)} = $1`).join(' UNION ALL '),
    [userId]
  );
  return Object.fromEntries(rows.map((r) => [r.name, r.n]));
}

export async function planJoin(tx: Tx, mainId: string, otherId: string): Promise<JoinPlan> {
  const people = await txQuery<UserRow>(tx, 'SELECT * FROM users WHERE id = ANY($1::uuid[])', [[mainId, otherId]]);
  const main = people.find((p) => p.id === mainId);
  const other = people.find((p) => p.id === otherId);
  if (!main || !other || main.id === other.id) throw new ApiError(404, 'That account was not found');
  const list = (await rules(tx)).filter((r) => r.rule !== 'leave');
  const all = await counted(tx, list, otherId);
  const counts = Object.fromEntries(Object.entries(all).filter(([, n]) => n > 0));

  const facts = await txOne<Record<string, boolean>>(
    tx,
    `SELECT (SELECT count(*) FROM seller_stores WHERE owner_id IN ($1, $2)) > 1 AS stores,
            EXISTS (SELECT 1 FROM orders WHERE customer_id IN ($1, $2) AND shopper_id IN ($1, $2) AND status NOT IN ('completed', 'cancelled', 'refunded'))
            OR EXISTS (SELECT 1 FROM seller_orders WHERE customer_id IN ($1, $2) AND seller_id IN ($1, $2) AND status NOT IN ('completed', 'cancelled', 'refunded')) AS open_orders,
            EXISTS (SELECT 1 FROM shopper_offers o JOIN shopping_requests r ON r.id = o.request_id
                     WHERE o.status = 'pending' AND o.shopper_id IN ($1, $2) AND r.customer_id IN ($1, $2)) AS open_offers,
            EXISTS (SELECT 1 FROM shopper_offers a JOIN shopper_offers b ON b.request_id = a.request_id WHERE a.shopper_id = $1 AND b.shopper_id = $2) AS same_request,
            EXISTS (SELECT 1 FROM seller_profiles WHERE user_id IN ($1, $2) AND is_suspended) AS shop_suspended`,
    [mainId, otherId]
  );
  const blockers: string[] = [];
  if (main.merged_into || other.merged_into) blockers.push('One of these accounts was already joined');
  else if (!main.is_active || !other.is_active) blockers.push('One of these accounts is switched off. Message Duka support.');
  if (main.role === 'admin' || other.role === 'admin') blockers.push('Admin accounts cannot be joined');
  if (facts!.stores) blockers.push('Both accounts have a store. Message Duka support to choose which one to keep.');
  if (facts!.shop_suspended) blockers.push('One of these accounts has a suspended store. Message Duka support.');
  if (facts!.open_orders) blockers.push('Finish or cancel the open orders between these two accounts first');
  if (facts!.open_offers) blockers.push('There is an offer waiting between these two accounts. Cancel that request first.');
  if (facts!.same_request) blockers.push('Both accounts sent an offer on the same request. Message Duka support.');
  return { main, other, counts, blockers };
}

async function removeRows(tx: Tx, steps: Step[], table: string, where: string, params: unknown[]): Promise<number> {
  const rows = (await txQuery<{ row: Record<string, unknown> }>(tx, `SELECT to_jsonb(t) AS row FROM ${quote(table)} t WHERE ${where}`, params)).map((r) => r.row);
  if (rows.length === 0) return 0;
  const children = await txQuery<{ child: string; child_column: string; parent_column: string; on_delete: string }>(
    tx,
    `SELECT c.conrelid::regclass::text AS child, a.attname AS child_column, p.attname AS parent_column, c.confdeltype AS on_delete
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       JOIN pg_attribute p ON p.attrelid = c.confrelid AND p.attnum = c.confkey[1]
      WHERE c.contype = 'f' AND c.confrelid = $1::regclass`,
    [table]
  );
  for (const link of children) {
    const values = rows.map((r) => String(r[link.parent_column]));
    if (link.on_delete === 'c') {
      await removeRows(tx, steps, link.child, `t.${quote(link.child_column)}::text = ANY($1)`, [values]);
    } else {
      const held = await txOne(tx, `SELECT 1 FROM ${quote(link.child)} WHERE ${quote(link.child_column)}::text = ANY($1) LIMIT 1`, [values]);
      if (held) throw new Error(`Rows of ${table} are still used by ${link.child}`);
    }
  }
  steps.push({ op: 'delete', table, rows });
  await txQuery(tx, `DELETE FROM ${quote(table)} t WHERE ${where}`, params);
  return rows.length;
}

async function keyColumns(tx: Tx, table: string): Promise<string[]> {
  const rows = await txQuery<{ name: string }>(
    tx,
    `SELECT a.attname AS name FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = $1::regclass AND i.indisprimary`,
    [table]
  );
  if (rows.length === 0) throw new Error(`${table} has no primary key`);
  return rows.map((r) => r.name);
}

async function moveRows(tx: Tx, steps: Step[], table: string, column: string, from: string, to: string): Promise<number> {
  const keys = (await keyColumns(tx, table)).filter((k) => k !== column);
  const picked = keys.length ? `jsonb_build_object(${keys.map((k) => `'${k}', ${quote(k)}::text`).join(', ')})` : "'{}'::jsonb";
  const rows = await txQuery<{ key: Record<string, unknown> }>(
    tx,
    `UPDATE ${quote(table)} SET ${quote(column)} = $1 WHERE ${quote(column)} = $2 RETURNING ${picked} AS key`,
    [to, from]
  );
  if (rows.length > 0) steps.push({ op: 'move', table, column, keys: rows.map((r) => r.key) });
  return rows.length;
}

async function dropClashes(tx: Tx, steps: Step[], table: string, column: string, main: string, other: string) {
  const indexes = await txQuery<{ columns: string[] }>(
    tx,
    `SELECT array_agg(a.attname::text) AS columns FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = $1::regclass AND i.indisunique GROUP BY i.indexrelid`,
    [table]
  );
  for (const { columns } of indexes) {
    if (!columns.includes(column)) continue;
    const same = columns.filter((c) => c !== column).map((c) => ` AND m.${quote(c)} = t.${quote(c)}`).join('');
    await removeRows(tx, steps, table, `t.${quote(column)} = $2 AND EXISTS (SELECT 1 FROM ${quote(table)} m WHERE m.${quote(column)} = $1${same})`, [main, other]);
  }
}

async function setValue(tx: Tx, steps: Step[], table: string, column: string, userId: string, before: unknown, after: unknown) {
  if (after === null || after === undefined || before === after) return;
  const key = table === 'users' ? 'id' : 'user_id';
  await txQuery(tx, `UPDATE ${quote(table)} SET ${quote(column)} = $2 WHERE ${key} = $1`, [userId, after]);
  steps.push({ op: 'set', table, column, before: before ?? null, after });
}

const ADDED: Record<string, string[]> = {
  customer_profiles: ['total_orders', 'total_spent_ugx'],
  shopper_profiles: ['completed_jobs', 'cancelled_jobs', 'available_balance_ugx', 'lifetime_earnings_ugx'],
};
const FILLED: Record<string, string[]> = {
  customer_profiles: ['default_address_id'],
  shopper_profiles: ['bio', 'operating_area', 'operating_lat', 'operating_lng', 'operating_radius_km'],
};
const ID_ORDER = ['unverified', 'pending', 'approved', 'rejected'];

async function joinProfile(tx: Tx, steps: Step[], table: string, main: string, other: string) {
  const rows = await txQuery<Record<string, any>>(tx, `SELECT * FROM ${quote(table)} WHERE user_id IN ($1, $2)`, [main, other]);
  const mine = rows.find((r) => r.user_id === main);
  const theirs = rows.find((r) => r.user_id === other);
  if (!theirs) return;
  if (!mine) {
    await moveRows(tx, steps, table, 'user_id', other, main);
    return;
  }
  const values = Object.fromEntries((ADDED[table] ?? []).map((c) => [c, Number(theirs[c] ?? 0)]).filter(([, n]) => n !== 0));
  await removeRows(tx, steps, table, 't.user_id = $1', [other]);
  if (Object.keys(values).length > 0) {
    const names = Object.keys(values);
    await txQuery(tx, `UPDATE ${quote(table)} SET ${names.map((c, i) => `${quote(c)} = ${quote(c)} + $${i + 2}`).join(', ')} WHERE user_id = $1`, [main, ...names.map((c) => values[c])]);
    steps.push({ op: 'add', table, values });
  }
  for (const column of FILLED[table] ?? []) if (mine[column] === null) await setValue(tx, steps, table, column, main, null, theirs[column]);
  if (table === 'shopper_profiles' && ID_ORDER.indexOf(theirs.verification_status) > ID_ORDER.indexOf(mine.verification_status)) {
    await setValue(tx, steps, table, 'verification_status', main, mine.verification_status, theirs.verification_status);
  }
}

async function joinShop(tx: Tx, steps: Step[], main: string, other: string) {
  const store = await txOne<{ owner_id: string }>(tx, 'SELECT owner_id FROM seller_stores WHERE owner_id IN ($1, $2)', [main, other]);
  const theirs = await txOne(tx, 'SELECT 1 FROM seller_profiles WHERE user_id = $1', [other]);
  const loser = store?.owner_id === other || (!store && !(await txOne(tx, 'SELECT 1 FROM seller_profiles WHERE user_id = $1', [main]))) ? main : other;
  if (theirs) {
    await removeRows(tx, steps, 'seller_profiles', 't.user_id = $1', [loser]);
    await removeRows(tx, steps, 'seller_settings', 't.user_id = $1', [loser]);
  }
  await joinProfile(tx, steps, 'seller_profiles', main, other);
  await joinProfile(tx, steps, 'seller_settings', main, other);
}

export async function shopperRating(tx: Tx, userId: string) {
  await txQuery(
    tx,
    `UPDATE shopper_profiles SET
       rating_count = (SELECT count(*) FROM ratings WHERE rated_user = $1),
       rating_avg = COALESCE((SELECT ROUND(AVG(stars)::numeric, 2) FROM ratings WHERE rated_user = $1), 0)
     WHERE user_id = $1`,
    [userId]
  );
}

export interface Joined { id: string; counts: Record<string, number>; stores: string[]; products: string[] }

function touched(steps: Step[]): { stores: string[]; products: string[] } {
  const stores = new Set<string>();
  const products = new Set<string>();
  for (const step of steps) {
    const rows = step.op === 'delete' ? step.rows : step.op === 'move' ? step.keys : [];
    for (const row of rows) {
      if (typeof row.store_id === 'string') stores.add(row.store_id);
      if (step.table === 'seller_product_reviews' && typeof row.product_id === 'string') products.add(row.product_id);
    }
  }
  return { stores: [...stores], products: [...products] };
}

async function moveRest(tx: Tx, steps: Step[], mainId: string, otherId: string) {
  const list = (await rules(tx)).filter((r) => r.rule === 'move' || r.rule === 'clash');
  const left = await counted(tx, list, otherId);
  for (const { table, column, rule } of list) {
    if (!left[`${table}.${column}`]) continue;
    if (rule === 'clash') await dropClashes(tx, steps, table, column, mainId, otherId);
    await moveRows(tx, steps, table, column, otherId, mainId);
  }
}

export async function moveLateRows(tx: Tx, joinId: string): Promise<void> {
  const join = await txOne<{ main_id: string; other_id: string }>(
    tx, 'SELECT main_id, other_id FROM account_joins WHERE id = $1 AND undone_at IS NULL FOR UPDATE', [joinId]
  );
  if (!join) return;
  const steps: Step[] = [];
  await moveRest(tx, steps, join.main_id, join.other_id);
  if (steps.length > 0) await txQuery(tx, 'UPDATE account_joins SET log = log || $2::jsonb WHERE id = $1', [joinId, JSON.stringify(steps)]);
}

function ratingsChanged(steps: Step[]): boolean {
  return steps.some((s) => s.op === 'delete' && (s.table === 'ratings' || s.table === 'shopper_profiles'));
}

export async function joinAccounts(tx: Tx, mainId: string, otherId: string): Promise<Joined> {
  await txQuery(tx, 'SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[mainId, otherId]]);
  const plan = await planJoin(tx, mainId, otherId);
  if (plan.blockers.length > 0) throw new ApiError(409, plan.blockers[0], { code: 'cannot_join' });
  const steps: Step[] = [];
  const pair = [mainId, otherId];

  await removeRows(tx, steps, 'user_blocks', 't.blocker_id IN ($1, $2) AND t.blocked_id IN ($1, $2)', pair);
  await removeRows(tx, steps, 'ratings', 't.rated_by IN ($1, $2) AND t.rated_user IN ($1, $2)', pair);
  await removeRows(tx, steps, 'seller_store_reviews', 't.author_id IN ($1, $2) AND t.store_id IN (SELECT id FROM seller_stores WHERE owner_id IN ($1, $2))', pair);
  await removeRows(tx, steps, 'seller_product_reviews', 't.author_id IN ($1, $2) AND t.product_id IN (SELECT id FROM seller_products WHERE owner_id IN ($1, $2))', pair);
  await removeRows(tx, steps, 'seller_followers', 't.follower_id IN ($1, $2) AND t.store_id IN (SELECT id FROM seller_stores WHERE owner_id IN ($1, $2))', pair);

  await joinProfile(tx, steps, 'customer_profiles', mainId, otherId);
  await joinProfile(tx, steps, 'shopper_profiles', mainId, otherId);
  await joinShop(tx, steps, mainId, otherId);

  await moveRest(tx, steps, mainId, otherId);

  if (!plan.main.email && plan.other.email) await setValue(tx, steps, 'users', 'email', mainId, null, plan.other.email);
  if (!plan.main.avatar_url && plan.other.avatar_url) await setValue(tx, steps, 'users', 'avatar_url', mainId, null, plan.other.avatar_url);
  if (ratingsChanged(steps)) await shopperRating(tx, mainId);

  await txQuery(tx, 'UPDATE users SET is_active = FALSE, merged_into = $1, merged_at = now(), phone_verified_at = NULL WHERE id = $2', [mainId, otherId]);
  await txQuery(tx, 'UPDATE account_codes SET expires_at = LEAST(expires_at, now()) WHERE user_id = $1 OR subject_id = $1', [otherId]);
  const id = randomUUID();
  await txQuery(tx, 'INSERT INTO account_joins (id, main_id, other_id, log) VALUES ($1, $2, $3, $4)', [id, mainId, otherId, JSON.stringify(steps)]);
  return { id, counts: plan.counts, ...touched(steps) };
}

export async function undoJoin(tx: Tx, joinId: string): Promise<Joined & { mainId: string; otherId: string }> {
  const join = await txOne<{ id: string; main_id: string; other_id: string; log: Step[]; undone_at: string | null }>(
    tx, 'SELECT * FROM account_joins WHERE id = $1 FOR UPDATE', [joinId]
  );
  if (!join) throw new ApiError(404, 'That join was not found');
  if (join.undone_at) throw new ApiError(409, 'That join was already undone');
  await txQuery(tx, 'SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[join.main_id, join.other_id]]);
  const main = await txOne<{ merged_into: string | null }>(tx, 'SELECT merged_into FROM users WHERE id = $1', [join.main_id]);
  if (main?.merged_into) throw new ApiError(409, 'The main account was joined again later. Undo that join first.');

  for (const step of [...join.log].reverse()) {
    if (step.op === 'delete') {
      await txQuery(tx, `INSERT INTO ${quote(step.table)} OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(NULL::${quote(step.table)}, $1::jsonb) ON CONFLICT DO NOTHING`, [JSON.stringify(step.rows)]);
    } else if (step.op === 'move') {
      const keys = Object.keys(step.keys[0]);
      const match = keys.map((k) => ` AND t.${quote(k)}::text = k->>'${k}'`).join('');
      await txQuery(
        tx,
        `UPDATE ${quote(step.table)} t SET ${quote(step.column)} = $1 FROM jsonb_array_elements($3::jsonb) AS k WHERE t.${quote(step.column)} = $2${match}`,
        [join.other_id, join.main_id, JSON.stringify(step.keys)]
      );
    } else if (step.op === 'add') {
      const names = Object.keys(step.values);
      await txQuery(tx, `UPDATE ${quote(step.table)} SET ${names.map((c, i) => `${quote(c)} = ${quote(c)} - $${i + 2}`).join(', ')} WHERE user_id = $1`, [join.main_id, ...names.map((c) => step.values[c])]);
    } else {
      const key = step.table === 'users' ? 'id' : 'user_id';
      await txQuery(tx, `UPDATE ${quote(step.table)} t SET ${quote(step.column)} = b.${quote(step.column)}
          FROM jsonb_populate_record(NULL::${quote(step.table)}, $2::jsonb) b, jsonb_populate_record(NULL::${quote(step.table)}, $3::jsonb) a
         WHERE t.${key} = $1 AND t.${quote(step.column)} = a.${quote(step.column)}`,
        [join.main_id, JSON.stringify({ [step.column]: step.before }), JSON.stringify({ [step.column]: step.after })]);
    }
  }
  if (ratingsChanged(join.log)) {
    await shopperRating(tx, join.main_id);
    await shopperRating(tx, join.other_id);
  }
  await txQuery(tx, 'UPDATE users SET is_active = TRUE, merged_into = NULL, merged_at = NULL WHERE id = $1', [join.other_id]);
  await txQuery(tx, 'UPDATE account_joins SET undone_at = now() WHERE id = $1', [join.id]);
  return { id: join.id, counts: {}, mainId: join.main_id, otherId: join.other_id, ...touched(join.log) };
}
