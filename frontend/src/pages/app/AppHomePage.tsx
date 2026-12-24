import { CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Footprints, Package, Search, Store } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Order, OrderStatus, ShoppingRequest } from '../../types';
import { PublicProduct } from '../../market/types';
import { HomeData, keptHome, loadHome } from '../../lib/homeData';
import { currentPicks, newPicks, newSeed, Picks } from '../../lib/interest';
import { useNativeGlass } from '../../lib/glass';
import { useRefresh } from '../../lib/refresh';
import { Stories } from '../../components/feed/Stories';
import { smallPicture } from '../../lib/picture';
import { categoryLabel, conditionLabel, formatUgx } from '../../market/format';
import { ActionNeededBanner, isYourTurn } from '../../components/domain/ActionNeededBanner';
import { CategoryTiles } from '../../components/app/CategoryTiles';
import { ProductFeed } from '../../components/app/ProductFeed';
import { VerifiedBadge } from '../../components/market/VerifiedBadge';
import { Bone, SkeletonRegion } from '../../components/ui/Skeleton';

const FINISHED: OrderStatus[] = ['completed', 'cancelled', 'refunded'];

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

function Shelf({ title, products }: { title: string; products: PublicProduct[] }) {
  return (
    <section>
      <h2 className="app-section">{title}</h2>
      <div className="app-shelf">
        {products.map((p) => (
          <Link key={p.id} to={`/product/${p.id}`} className="app-press w-40 shrink-0 snap-start">
            <span className="relative block aspect-square overflow-hidden rounded-[1.25rem] bg-white">
              {p.imageUrl && <img src={smallPicture(p.imageUrl)} alt="" loading="lazy" className="h-full w-full object-cover" />}
              {p.discountPercent > 0 && <span className="glass app-glass-tag">{p.discountPercent}% off</span>}
            </span>
            <span className="mt-2 block truncate text-[15px] font-medium text-ink">{p.name}</span>
            <span className="block text-[15px] text-ink-2">{formatUgx(p.priceUgx)}</span>
            {p.condition !== 'new' && <span className="block text-[13px] font-medium text-ink-2">{conditionLabel(p.condition)}</span>}
          </Link>
        ))}
      </div>
    </section>
  );
}

function PickCard({ product: p, eager, only }: { product: PublicProduct; eager: boolean; only: boolean }) {
  const panel = useRef<HTMLSpanElement>(null);
  const label = p.discountPercent > 0 ? `${p.discountPercent}% off` : categoryLabel(p.category);
  useNativeGlass(panel, {
    kind: 'card',
    track: true,
    lines: [
      { text: label, size: 13, weight: 'semibold', soft: true, lines: 1 },
      { text: p.name, size: 24, weight: 'bold', lines: 2 },
      { text: formatUgx(p.priceUgx), size: 17, weight: 'medium', lines: 1 },
    ],
  });
  return (
    <Link to={`/product/${p.id}`} className={`app-hero ${only ? 'app-hero--only' : ''}`}>
      {p.imageUrl && <img src={p.imageUrl} alt="" loading={eager ? 'eager' : 'lazy'} className="absolute inset-0 h-full w-full object-cover" />}
      <span ref={panel} className="glass app-hero__text">
        <span className="block text-[13px] font-semibold text-ink-2">{label}</span>
        <span className="mt-1 line-clamp-2 block text-[24px] font-bold leading-[1.15] tracking-tight">{p.name}</span>
        <span className="mt-1.5 block text-[17px] font-medium">{formatUgx(p.priceUgx)}</span>
      </span>
    </Link>
  );
}

const shuffle = <T,>(list: T[]) => list.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);

let session = newSeed();

export function AppHomePage() {
  const { user } = useAuth();
  const [home, setHome] = useState<HomeData | null>(keptHome);
  const [picks, setPicks] = useState<Picks | null>(currentPicks);
  const [seed, setSeed] = useState(session);
  const [version, setVersion] = useState(0);
  const search = useRef<HTMLAnchorElement>(null);
  const more = useRef<HTMLAnchorElement>(null);
  const [failed, setFailed] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [requests, setRequests] = useState<ShoppingRequest[]>([]);

  const load = useCallback(() => {
    setFailed(false);
    loadHome().then(setHome).catch(() => setFailed(!keptHome()));
    if (!currentPicks()) newPicks().then(setPicks).catch(() => undefined);
  }, []);

  useRefresh(async () => {
    const [next, data] = await Promise.all([newPicks(), loadHome()]);
    session = newSeed();
    setSeed(session);
    setPicks(next);
    setHome({ ...data, featured: shuffle(data.featured), newest: shuffle(data.newest), stores: shuffle(data.stores), categories: data.categories });
    setVersion((v) => v + 1);
    setFailed(false);
  });

  useNativeGlass(search, { kind: 'search', symbol: 'magnifyingglass', stick: true, lines: [{ text: 'Search phones, clothes, food', size: 17, weight: 'regular', soft: true, lines: 1 }] });
  useNativeGlass(more, { kind: 'button', lines: [{ text: 'See all categories', size: 17, weight: 'semibold', lines: 1 }] });

  useEffect(load, [load]);

  useEffect(() => {
    if (user?.role !== 'customer') return;
    api.get('/orders/mine').then((r) => setOrders(r.data.orders)).catch(() => undefined);
    api.get('/requests/mine').then((r) => setRequests(r.data.requests)).catch(() => undefined);
  }, [user]);

  const live = orders.filter((o) => !FINISHED.includes(o.status));
  const activeOrder = live.find((o) => isYourTurn(o.status, 'customer')) ?? live[0];
  const offer = requests.find((r) => r.status === 'offer_received');
  const heroes = picks?.products.length ? picks.products : home ? (home.featured.length ? home.featured : home.newest).slice(0, 8) : [];
  const glow = heroes.find((p) => p.imageUrl)?.imageUrl;
  const shown = new Set(heroes.map((p) => p.id));
  const deals = (home ? [...home.featured, ...home.newest] : []).filter((p, i, all) => p.discountPercent > 0 && all.findIndex((x) => x.id === p.id) === i);
  const fresh = home?.newest.filter((p) => !shown.has(p.id)) ?? [];

  return (
    <div className="flex flex-col gap-8">
      {glow && <div key={glow} aria-hidden className="home-glow" style={{ '--glow': `url("${smallPicture(glow)}")` } as CSSProperties} />}
      <header className="app-heading">
        <p className="text-[13px] font-semibold text-ink-2">{greeting()}</p>
        <h1 className="app-title">{user ? user.fullName.split(' ')[0] : 'Duka'}</h1>
      </header>

      <div className="-mt-3 empty:hidden"><Stories version={version} /></div>

      <Link ref={search} to="/marketplace" className="glass app-press -mt-3 flex min-h-[52px] items-center gap-3 rounded-full px-5 text-[17px] text-ink-2"><Search size={20} aria-hidden /> Search phones, clothes, food</Link>

      {activeOrder && <div className="-my-3"><ActionNeededBanner status={activeOrder.status} perspective="customer" to={`/app/orders/${activeOrder.id}`} /></div>}
      {activeOrder && !isYourTurn(activeOrder.status, 'customer') && (
        <Link to={`/app/orders/${activeOrder.id}`} className="app-row app-press surface rounded-[1.4rem]">
          <span className="app-tile app-tile--green flex h-9 w-9 items-center justify-center rounded-[0.65rem]"><Package size={19} /></span>
          <span className="flex-1">Track your order</span>
          <ChevronRight size={18} className="text-ink-3" aria-hidden />
        </Link>
      )}
      {offer && (
        <Link to={`/app/requests/${offer.id}`} className="app-row app-press surface rounded-[1.4rem]">
          <span className="app-tile app-tile--orange flex h-9 w-9 items-center justify-center rounded-[0.65rem]"><Footprints size={19} /></span>
          <span className="min-w-0 flex-1 truncate">Offers for {offer.title}</span>
          <ChevronRight size={18} className="text-ink-3" aria-hidden />
        </Link>
      )}

      {failed ? (
        <div className="surface rounded-[1.75rem] p-6 text-center">
          <p className="text-[17px] font-semibold text-ink">No connection</p>
          <p className="mt-1 text-[15px] text-ink-2">Check your internet and try again.</p>
          <button type="button" onClick={load} className="app-button mt-5 w-full">Try again</button>
        </div>
      ) : !heroes.length && !home ? (
        <SkeletonRegion label="Loading shop"><Bone className="aspect-[4/5] w-full rounded-[1.75rem]" /></SkeletonRegion>
      ) : heroes.length > 0 && (
        <section>
          <h2 className="app-section">For you</h2>
          <div key={heroes[0].id} data-glass-shelf className="app-shelf home-picks">
            {heroes.map((p, i) => <PickCard key={p.id} product={p} eager={i < 2} only={heroes.length === 1} />)}
          </div>
        </section>
      )}

      <Link to="/app/requests/new" className="app-ask app-press">
        <span className="block text-[22px] font-bold leading-tight tracking-tight">Can’t find it?</span>
        <span className="mt-1 block max-w-[15rem] text-[15px] leading-snug text-white/85">A Duka shopper will go and get it, then bring it to you.</span>
        <span className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-[#ffc21a] px-5 text-[15px] font-semibold text-[#17231c]">Ask a shopper</span>
        <Footprints size={128} strokeWidth={1.2} className="absolute -bottom-5 -right-4 -rotate-12 text-white/20" aria-hidden />
      </Link>

      {deals.length > 1 && <Shelf title="Deals" products={deals} />}
      {fresh.length > 0 && <Shelf title="Just added" products={fresh} />}

      {home && home.categories.length > 0 && (
        <section>
          <h2 className="app-section">Browse</h2>
          <div className="relative">
            <CategoryTiles categories={home.categories.slice(0, home.categories.length > 8 ? 8 : 6)} />
            {home.categories.length > 6 && <Link ref={more} to="/marketplace" className={`glass app-press z-10 flex min-h-[54px] items-center justify-center rounded-full text-[17px] font-semibold text-ink ${home.categories.length > 8 ? '!absolute inset-x-4 bottom-4' : 'mt-3'}`}>See all categories</Link>}
          </div>
        </section>
      )}

      {home && home.stores.length > 0 && (
        <section>
          <h2 className="app-section">Stores</h2>
          <div className="app-group">
            {home.stores.map((s) => (
              <Link key={s.id} to={`/store/${s.slug}`} className="app-row">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2">
                  {s.logo_url ? <img src={s.logo_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Store size={20} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5"><span className="truncate">{s.name}</span>{s.is_verified && <VerifiedBadge size="sm" />}</span>
                  <span className="block truncate text-[15px] text-ink-2">{s.city}</span>
                </span>
                <ChevronRight size={18} className="text-ink-3" aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      )}

      <ProductFeed key={seed} title="All products" seed={seed} />
    </div>
  );
}
