import { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { query, queryOne } from '../db/pool';
import { ApiError } from '../middleware/errorHandler';
import { createNotification } from '../models/notification.model';
import { ensureProfile, findStoreByOwner } from '../seller/store.model';
import { PUBLIC_ACCOUNT_FILTER } from '../seller/publicFilter';
import { REPORT_REASONS } from '../controllers/safety.controller';
import { storageService } from '../services/storage.service';
import { verifyAccessToken } from '../utils/auth';
import { mediaUrl } from '../utils/validators';
import { readMedia } from './media';

export const MAX_MEDIA_BYTES = 30 * 1024 * 1024;
const PAGE = 10;
const NOBODY = '00000000-0000-0000-0000-000000000000';

function viewerOf(req: Request): string {
  if (req.user) return req.user.id;
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return NOBODY;
  try {
    return verifyAccessToken(header.slice(7)).sub;
  } catch {
    return NOBODY;
  }
}

const POSTS = `
  SELECT p.id, p.kind, p.caption, p.created_at, p.views, p.author_id = $1 AS mine,
         json_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'logoUrl', s.logo_url, 'phone', s.contact_phone, 'city', s.city,
                           'isVerified', sp.verification_status = 'verified') AS store,
         (SELECT json_agg(json_build_object('kind', m.kind, 'url', m.url, 'posterUrl', m.poster_url, 'width', m.width, 'height', m.height) ORDER BY m.position)
            FROM feed_media m WHERE m.post_id = p.id) AS media,
         (SELECT json_build_object('id', x.id, 'name', x.name, 'priceUgx', COALESCE(x.sale_price_ugx, x.price_ugx), 'inStock', x.stock_quantity > x.reserved_quantity)
            FROM seller_products x WHERE x.id = p.product_id AND x.status = 'published' AND x.flagged_at IS NULL) AS product,
         p.like_count AS likes, p.share_count AS shares, p.repost_count AS reposts,
         (SELECT count(*)::int FROM feed_comments c WHERE c.post_id = p.id) AS comments,
         EXISTS (SELECT 1 FROM feed_likes l WHERE l.post_id = p.id AND l.user_id = $1) AS liked,
         EXISTS (SELECT 1 FROM feed_reposts r WHERE r.post_id = p.id AND r.user_id = $1) AS reposted,
         (SELECT rs.name FROM feed_reposts r JOIN seller_stores rs ON rs.owner_id = r.user_id AND rs.status = 'active' AND rs.id <> p.store_id
            JOIN seller_followers rf ON rf.store_id = rs.id AND rf.follower_id = $1 WHERE r.post_id = p.id ORDER BY r.created_at DESC LIMIT 1) AS "repostedBy",
         EXISTS (SELECT 1 FROM feed_story_views v WHERE v.post_id = p.id AND v.user_id = $1) AS seen,
         EXISTS (SELECT 1 FROM seller_followers f WHERE f.store_id = s.id AND f.follower_id = $1) AS following
    FROM feed_posts p
    JOIN seller_stores s ON s.id = p.store_id AND s.status = 'active'
    JOIN seller_profiles sp ON sp.user_id = s.owner_id AND NOT sp.is_suspended
    JOIN users u ON u.id = s.owner_id AND u.is_active${PUBLIC_ACCOUNT_FILTER}
   WHERE (p.expires_at IS NULL OR p.expires_at > now())
     AND NOT EXISTS (SELECT 1 FROM feed_hidden_stores h WHERE h.store_id = s.id AND h.user_id = $1)
     AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = $1 AND b.blocked_id = s.owner_id)`;

const idOf = (req: Request) => z.object({ id: z.string().uuid() }).parse(req.params).id;

export async function list(req: Request, res: Response) {
  const { seed, offset, video } = z.object({
    video: z.literal('1').optional(),
    seed: z.string().regex(/^[a-z0-9]{1,16}$/i).default('0'),
    offset: z.coerce.number().int().min(0).max(5000).default(0),
  }).parse(req.query);
  const posts = await query(
    `SELECT * FROM (${POSTS} AND p.kind = 'post'${video ? " AND EXISTS (SELECT 1 FROM feed_media v WHERE v.post_id = p.id AND v.kind = 'video')" : ''}) q
      ORDER BY extract(epoch FROM q.created_at) / 86400 + (CASE WHEN q.following OR q."repostedBy" IS NOT NULL THEN 1.5 ELSE 0 END)
             + ('x' || substr(md5(q.id::text || $2), 1, 6))::bit(24)::int / 16777216.0 * 4 DESC, q.id
      LIMIT ${PAGE + 1} OFFSET $3`,
    [viewerOf(req), seed, offset]
  );
  res.json({ posts: posts.slice(0, PAGE), next: posts.length > PAGE ? offset + PAGE : null });
}

export async function one(req: Request, res: Response) {
  const post = await queryOne(`${POSTS} AND p.kind = 'post' AND p.id = $2`, [viewerOf(req), idOf(req)]);
  if (!post) throw new ApiError(404, 'That post is no longer there');
  res.json({ post });
}

export async function reposts(req: Request, res: Response) {
  const { offset } = z.object({ offset: z.coerce.number().int().min(0).max(5000).default(0) }).parse(req.query);
  const posts = await query(
    `SELECT q.* FROM (${POSTS} AND p.kind = 'post') q JOIN feed_reposts mine ON mine.post_id = q.id AND mine.user_id = $1
      ORDER BY mine.created_at DESC, q.id LIMIT ${PAGE + 1} OFFSET $2`,
    [req.user!.id, offset]
  );
  res.json({ posts: posts.slice(0, PAGE), next: posts.length > PAGE ? offset + PAGE : null });
}

export async function stories(req: Request, res: Response) {
  const rows = await query<{ mine: boolean; seen: boolean; following: boolean; created_at: string; store: { id: string } }>(
    `${POSTS} AND p.kind = 'story' ORDER BY p.created_at LIMIT 300`,
    [viewerOf(req)]
  );
  const shops = new Map<string, { store: unknown; mine: boolean; following: boolean; items: typeof rows; latest: number }>();
  for (const row of rows) {
    const shop = shops.get(row.store.id) ?? { store: row.store, mine: row.mine, following: row.following, items: [], latest: 0 };
    shop.items.push(row);
    shop.latest = new Date(row.created_at).getTime();
    shops.set(row.store.id, shop);
  }
  const rank = (s: { mine: boolean; following: boolean; items: { seen: boolean }[] }) => (s.mine ? 4 : 0) + (s.items.some((i) => !i.seen) ? 2 : 0) + (s.following ? 1 : 0);
  res.json({ shops: [...shops.values()].sort((a, b) => rank(b) - rank(a) || b.latest - a.latest) });
}

export async function uploadMedia(req: Request, res: Response) {
  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file) throw new ApiError(400, 'No file was sent');
  const media = readMedia(file.buffer);
  if (!media) throw new ApiError(400, 'Choose a photo or a video');
  const key = await storageService.save(media.data, `${media.kind}${media.extension}`, 'feed', { mimeType: media.mimeType, uploadedBy: req.user!.id });
  res.status(201).json({ kind: media.kind, url: storageService.getUrl(key) });
}

const ownFile = (url: string) => url.startsWith(`${env.publicUrl}/uploads/feed/`);
const createSchema = z.object({
  kind: z.enum(['post', 'story']),
  caption: z.string().trim().max(600).optional(),
  productId: z.string().uuid().nullable().optional(),
  media: z.array(z.object({
    kind: z.enum(['image', 'video']),
    url: mediaUrl,
    posterUrl: mediaUrl.nullable().optional(),
    width: z.number().int().min(1).max(10000).optional(),
    height: z.number().int().min(1).max(10000).optional(),
  }).refine((m) => m.kind === 'image' || ownFile(m.url), 'Upload the video first')).min(1).max(8),
});

export async function create(req: Request, res: Response) {
  const input = createSchema.parse(req.body);
  const profile = await ensureProfile(req.user!.id);
  if (profile.is_suspended) throw new ApiError(403, 'Your store is suspended. Contact Duka support.');
  const store = await findStoreByOwner(req.user!.id);
  if (!store) throw new ApiError(409, 'Create your store first');
  if (store.status !== 'active') throw new ApiError(409, 'Open your store first, then post');
  if (input.productId && !(await queryOne('SELECT id FROM seller_products WHERE id = $1 AND owner_id = $2', [input.productId, req.user!.id]))) {
    throw new ApiError(404, 'That product is not in your store');
  }
  const post = await queryOne<{ id: string }>(
    `WITH made AS (
       INSERT INTO feed_posts (store_id, author_id, kind, caption, product_id, expires_at)
       VALUES ($1, $2, $3::varchar, $4, $5, CASE WHEN $3::varchar = 'story' THEN now() + interval '24 hours' END) RETURNING id
     ), files AS (
       INSERT INTO feed_media (post_id, position, kind, url, poster_url, width, height)
       SELECT made.id, m.n, m.item->>'kind', m.item->>'url', m.item->>'posterUrl', (m.item->>'width')::int, (m.item->>'height')::int
         FROM made, jsonb_array_elements($6::jsonb) WITH ORDINALITY AS m(item, n)
     ) SELECT id FROM made`,
    [store.id, req.user!.id, input.kind, input.caption || null, input.productId ?? null, JSON.stringify(input.media)]
  );
  void clearOldStories(store.id);
  res.status(201).json({ id: post!.id });
}

async function deletePosts(where: string, params: unknown[]): Promise<number> {
  const posts = await query<{ id: string }>(`SELECT p.id FROM feed_posts p WHERE ${where}`, params);
  if (!posts.length) return 0;
  const ids = posts.map((p) => p.id);
  const files = await query<{ url: string; poster_url: string | null }>('SELECT url, poster_url FROM feed_media WHERE post_id = ANY($1::uuid[])', [ids]);
  await query('DELETE FROM feed_posts WHERE id = ANY($1::uuid[])', [ids]);
  const keys = files.flatMap((f) => [f.url, f.poster_url]).filter((u): u is string => !!u && ownFile(u)).map((u) => u.slice(`${env.publicUrl}/uploads/`.length));
  const unused = await Promise.all(keys.map(async (key) => ((await queryOne('SELECT 1 AS used FROM feed_media WHERE url = $1 OR poster_url = $1 LIMIT 1', [storageService.getUrl(key)])) ? null : key)));
  await Promise.allSettled(unused.filter((k): k is string => !!k).map((key) => storageService.delete(key)));
  return ids.length;
}

async function clearOldStories(storeId: string) {
  try {
    await deletePosts("p.store_id = $1 AND p.kind = 'story' AND p.expires_at < now()", [storeId]);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[feed] could not clear old stories', err);
  }
}

const isStaff = (req: Request) => req.user!.kind === 'staff' && ['admin', 'super_admin'].includes(req.user!.role);

export async function remove(req: Request, res: Response) {
  const removed = await deletePosts('p.id = $1 AND ($2 OR p.author_id = $3)', [idOf(req), isStaff(req), req.user!.id]);
  if (!removed) throw new ApiError(404, 'That post is no longer there');
  res.json({ deleted: true });
}

async function reachable(req: Request): Promise<{ id: string; author_id: string; store_id: string }> {
  const post = await queryOne<{ id: string; author_id: string; store_id: string }>(
    'SELECT id, author_id, store_id FROM feed_posts WHERE id = $1 AND (expires_at IS NULL OR expires_at > now())',
    [idOf(req)]
  );
  if (!post) throw new ApiError(404, 'That post is no longer there');
  return post;
}

function people(req: Request) {
  if (req.user!.kind === 'staff') throw new ApiError(403, 'Use a buyer or seller account for this');
}

const likesOf = async (id: string) => (await queryOne<{ n: number }>('SELECT like_count AS n FROM feed_posts WHERE id = $1', [id]))?.n ?? 0;

export async function like(req: Request, res: Response) {
  people(req);
  const post = await reachable(req);
  await query('INSERT INTO feed_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [post.id, req.user!.id]);
  res.json({ liked: true, likes: await likesOf(post.id) });
}

export async function unlike(req: Request, res: Response) {
  const id = idOf(req);
  await query('DELETE FROM feed_likes WHERE post_id = $1 AND user_id = $2', [id, req.user!.id]);
  res.json({ liked: false, likes: await likesOf(id) });
}

const repostsOf = async (id: string) => (await queryOne<{ n: number }>('SELECT repost_count AS n FROM feed_posts WHERE id = $1', [id]))?.n ?? 0;

export async function repost(req: Request, res: Response) {
  people(req);
  const post = await reachable(req);
  if (post.author_id === req.user!.id) throw new ApiError(409, 'This is already your post');
  await query("INSERT INTO feed_reposts (post_id, user_id) SELECT id, $2 FROM feed_posts WHERE id = $1 AND kind = 'post' ON CONFLICT DO NOTHING", [post.id, req.user!.id]);
  res.json({ reposted: true, reposts: await repostsOf(post.id) });
}

export async function unrepost(req: Request, res: Response) {
  const id = idOf(req);
  await query('DELETE FROM feed_reposts WHERE post_id = $1 AND user_id = $2', [id, req.user!.id]);
  res.json({ reposted: false, reposts: await repostsOf(id) });
}

export async function shared(req: Request, res: Response) {
  const row = await queryOne<{ shares: number }>("UPDATE feed_posts SET share_count = share_count + 1 WHERE id = $1 AND kind = 'post' RETURNING share_count AS shares", [idOf(req)]);
  if (!row) throw new ApiError(404, 'That post is no longer there');
  res.json(row);
}

const commentLikes = async (id: string) => (await queryOne<{ n: number }>('SELECT like_count AS n FROM feed_comments WHERE id = $1', [id]))?.n ?? 0;

export async function likeComment(req: Request, res: Response) {
  people(req);
  const id = idOf(req);
  if (!(await queryOne('SELECT 1 AS yes FROM feed_comments WHERE id = $1', [id]))) throw new ApiError(404, 'That comment is no longer there');
  await query('INSERT INTO feed_comment_likes (comment_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, req.user!.id]);
  res.json({ liked: true, likes: await commentLikes(id) });
}

export async function unlikeComment(req: Request, res: Response) {
  const id = idOf(req);
  await query('DELETE FROM feed_comment_likes WHERE comment_id = $1 AND user_id = $2', [id, req.user!.id]);
  res.json({ liked: false, likes: await commentLikes(id) });
}

export async function seen(req: Request, res: Response) {
  people(req);
  const post = await reachable(req);
  await query('INSERT INTO feed_story_views (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [post.id, req.user!.id]);
  res.json({ seen: true });
}

export async function view(req: Request, res: Response) {
  await query("UPDATE feed_posts SET views = views + 1 WHERE id = $1 AND kind = 'post'", [idOf(req)]);
  res.json({ viewed: true });
}

const COMMENTS = `
  SELECT c.id, c.body, c.created_at, c.like_count AS likes, EXISTS (SELECT 1 FROM feed_comment_likes k WHERE k.comment_id = c.id AND k.user_id = $1) AS liked, c.user_id = $1 AS mine, (c.user_id = $1 OR p.author_id = $1) AS removable,
         c.user_id = p.author_id AS is_shop,
         CASE WHEN c.user_id = p.author_id THEN s.name ELSE split_part(u.full_name, ' ', 1) END AS author,
         CASE WHEN c.user_id = p.author_id THEN s.logo_url ELSE u.avatar_url END AS avatar
    FROM feed_comments c JOIN feed_posts p ON p.id = c.post_id JOIN seller_stores s ON s.id = p.store_id JOIN users u ON u.id = c.user_id
   WHERE NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = $1 AND b.blocked_id = c.user_id)`;

export async function comments(req: Request, res: Response) {
  res.json({ comments: await query(`${COMMENTS} AND c.post_id = $2 ORDER BY c.created_at DESC LIMIT 200`, [viewerOf(req), idOf(req)]) });
}

export async function comment(req: Request, res: Response) {
  people(req);
  const { body } = z.object({ body: z.string().trim().min(1, 'Write something first').max(500) }).parse(req.body);
  const post = await reachable(req);
  if (await queryOne('SELECT 1 AS yes FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [post.author_id, req.user!.id])) {
    throw new ApiError(403, 'You cannot comment on this shop');
  }
  const row = await queryOne<{ id: string }>('INSERT INTO feed_comments (post_id, user_id, body) VALUES ($1, $2, $3) RETURNING id', [post.id, req.user!.id, body]);
  const made = await queryOne<{ author: string }>(`${COMMENTS} AND c.id = $2`, [req.user!.id, row!.id]);
  if (post.author_id !== req.user!.id) {
    void createNotification({ userId: post.author_id, title: `${made!.author} commented on your post`, body: body.slice(0, 140), link: `/feed?post=${post.id}` }).catch(() => undefined);
  }
  res.status(201).json({ comment: made });
}

export async function removeComment(req: Request, res: Response) {
  const row = await queryOne(
    `DELETE FROM feed_comments c USING feed_posts p
      WHERE c.id = $1 AND p.id = c.post_id AND ($2 OR c.user_id = $3 OR p.author_id = $3) RETURNING c.id`,
    [idOf(req), isStaff(req), req.user!.id]
  );
  if (!row) throw new ApiError(404, 'That comment is no longer there');
  res.json({ deleted: true });
}

export async function report(req: Request, res: Response) {
  people(req);
  const input = z.object({ reason: z.enum(REPORT_REASONS), commentId: z.string().uuid().optional() }).parse(req.body);
  const post = await reachable(req);
  const target = input.commentId
    ? await queryOne<{ user_id: string }>('SELECT user_id FROM feed_comments WHERE id = $1 AND post_id = $2', [input.commentId, post.id])
    : { user_id: post.author_id };
  if (!target) throw new ApiError(404, 'That comment is no longer there');
  await query(
    'INSERT INTO user_reports (reporter_id, reported_id, reason, post_id, comment_id) VALUES ($1, $2, $3, $4, $5)',
    [req.user!.id, target.user_id, input.reason, post.id, input.commentId ?? null]
  );
  res.status(201).json({ reported: true });
}

export async function hideStore(req: Request, res: Response) {
  people(req);
  const post = await reachable(req);
  await query('INSERT INTO feed_hidden_stores (user_id, store_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user!.id, post.store_id]);
  await query('DELETE FROM seller_followers WHERE follower_id = $1 AND store_id = $2', [req.user!.id, post.store_id]);
  res.json({ hidden: true });
}
