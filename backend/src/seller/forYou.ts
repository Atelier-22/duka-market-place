import { query } from '../db/pool';
import { PublicProductFilters, listPublicProducts } from './product.model';

type Product = Awaited<ReturnType<typeof listPublicProducts>>['products'][number];

interface Taste {
  category: string;
  subcategory: string | null;
  brand: string | null;
  price: number;
  weight: number;
}

interface Asked {
  userId: string | null;
  seen: string[];
  skip: string[];
  words: string[];
}

const SHELF = 16;

async function tastes({ userId, seen }: Asked): Promise<Taste[]> {
  const rows = seen.length
    ? await query<{ id: string; category: string; subcategory: string | null; brand: string | null; price: number }>(
        'SELECT id, category, subcategory, brand, COALESCE(sale_price_ugx, price_ugx) AS price FROM seller_products WHERE id = ANY($1::uuid[])',
        [seen]
      )
    : [];
  const looked = rows.map((r) => ({ ...r, price: Number(r.price), weight: 1 / (1 + seen.indexOf(r.id) * 0.15) }));
  if (!userId) return looked;
  const bought = await query<{ category: string; subcategory: string | null; brand: string | null; price: number }>(
    `SELECT p.category, p.subcategory, p.brand, i.unit_price_ugx AS price
       FROM seller_orders o JOIN seller_order_items i ON i.order_id = o.id JOIN seller_products p ON p.id = i.product_id
      WHERE o.customer_id = $1 AND o.status <> 'cancelled' ORDER BY o.created_at DESC LIMIT 20`,
    [userId]
  );
  return [...looked, ...bought.map((b) => ({ ...b, price: Number(b.price), weight: 0.5 }))];
}

function add(map: Map<string, number>, key: string | null, value: number) {
  if (key) map.set(key.toLowerCase(), (map.get(key.toLowerCase()) ?? 0) + value);
}

function share(map: Map<string, number>, key: string | null): number {
  const most = Math.max(0, ...map.values());
  return key && most ? (map.get(key.toLowerCase()) ?? 0) / most : 0;
}

function spread(ranked: Product[], perKind: number): Product[] {
  const counts = new Map<string, number>();
  const picked: Product[] = [];
  const later: Product[] = [];
  for (const p of ranked) {
    const kind = p.subcategory ?? p.category;
    const n = counts.get(kind) ?? 0;
    if (picked.length < SHELF && n < perKind) {
      counts.set(kind, n + 1);
      picked.push(p);
    } else later.push(p);
  }
  return [...picked, ...later].slice(0, SHELF);
}

export async function forYou(asked: Asked): Promise<{ personal: boolean; products: Product[] }> {
  const [profile, followed] = await Promise.all([
    tastes(asked),
    asked.userId ? query<{ store_id: string }>('SELECT store_id FROM seller_followers WHERE follower_id = $1 LIMIT 50', [asked.userId]) : [],
  ]);
  const categories = new Map<string, number>();
  const kinds = new Map<string, number>();
  const brands = new Map<string, number>();
  for (const t of profile) {
    add(categories, t.category, t.weight);
    add(kinds, t.subcategory, t.weight);
    add(brands, t.brand, t.weight);
  }
  const stores = new Set(followed.map((f) => f.store_id));
  const weight = profile.reduce((sum, t) => sum + t.weight, 0);
  const usual = weight ? Math.exp(profile.reduce((sum, t) => sum + t.weight * Math.log(Math.max(1000, t.price)), 0) / weight) : 0;
  const favourite = [...categories].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
  const personal = profile.length > 0 || asked.words.length > 0 || stores.size > 0;

  const seed = Math.random().toString(36).slice(2, 10);
  const fresh = (filters: PublicProductFilters) => listPublicProducts({ inStockOnly: true, seed, exclude: asked.skip, ...filters }).then((r) => r.products);
  const [searched, liked, anything] = await Promise.all([
    Promise.all(asked.words.map((q) => fresh({ q, limit: 12 }).catch(() => []))),
    Promise.all(favourite.map((category) => fresh({ category, limit: 60 }))),
    fresh({ limit: 60 }),
  ]);
  const wanted = new Set(searched.flat().map((p) => p.id));
  const pool = new Map([...searched.flat(), ...liked.flat(), ...anything].map((p) => [p.id, p]));

  const score = (p: Product) =>
    2 * share(categories, p.category) +
    1.5 * share(kinds, p.subcategory) +
    1.2 * share(brands, p.brand) +
    (wanted.has(p.id) ? 2.5 : 0) +
    (p.store && stores.has(p.store.id) ? 1 : 0) +
    (usual ? Math.max(0, 1 - Math.abs(Math.log(p.priceUgx / usual)) / 1.5) : 0) +
    (p.imageUrl ? 1 : 0) -
    (asked.seen.includes(p.id) ? 1.5 : 0) +
    Math.random() * 1.6;

  const ranked = [...pool.values()].map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s).map(({ p }) => p);
  return { personal, products: spread(ranked, personal ? 5 : 2) };
}
