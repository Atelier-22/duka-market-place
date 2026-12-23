import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Footprints, Heart, HelpCircle, LucideIcon, Package, ShieldCheck, ShoppingBag, Store } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Order, OrderStatus, ShoppingRequest } from '../../types';
import { PublicProduct, PublicStore } from '../../market/types';
import { categoryLabel, formatUgx } from '../../market/format';
import { ActionNeededBanner, isYourTurn } from '../../components/domain/ActionNeededBanner';
import { CategoryTiles } from '../../components/app/CategoryTiles';
import { VerifiedBadge } from '../../components/market/VerifiedBadge';
import { Bone, SkeletonRegion } from '../../components/ui/Skeleton';

interface HomeData {
  featured: PublicProduct[];
  newest: PublicProduct[];
  stores: PublicStore[];
  categories: { category: string; products: number; stores: number }[];
}

const FINISHED: OrderStatus[] = ['completed', 'cancelled', 'refunded'];

const LINKS: { to: string; label: string; icon: LucideIcon; tone: string }[] = [
  { to: '/app/purchases', label: 'Purchases', icon: ShoppingBag, tone: 'blue' },
  { to: '/app/following', label: 'Stores you follow', icon: Heart, tone: 'pink' },
  { to: '/sell', label: 'Sell on Duka', icon: Store, tone: 'orange' },
  { to: '/help', label: 'Help', icon: HelpCircle, tone: 'indigo' },
  { to: '/privacy', label: 'Privacy', icon: ShieldCheck, tone: 'green' },
];

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function AppHomePage() {
  const { user } = useAuth();
  const [home, setHome] = useState<HomeData | null>(null);
  const [failed, setFailed] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [requests, setRequests] = useState<ShoppingRequest[]>([]);

  const load = useCallback(() => {
    setFailed(false);
    api.get('/marketplace/home').then((r) => setHome(r.data)).catch(() => setFailed(true));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    if (user?.role !== 'customer') return;
    api.get('/orders/mine').then((r) => setOrders(r.data.orders)).catch(() => undefined);
    api.get('/requests/mine').then((r) => setRequests(r.data.requests)).catch(() => undefined);
  }, [user]);

  const live = orders.filter((o) => !FINISHED.includes(o.status));
  const activeOrder = live.find((o) => isYourTurn(o.status, 'customer')) ?? live[0];
  const offer = requests.find((r) => r.status === 'offer_received');
  const heroes = home ? (home.featured.length ? home.featured : home.newest).slice(0, 8) : [];
  const shown = new Set(heroes.map((p) => p.id));
  const fresh = home?.newest.filter((p) => !shown.has(p.id)) ?? [];

  return (
    <div className="flex flex-col gap-8">
      <header className="app-heading">
        <p className="text-[13px] font-semibold text-ink-2">{greeting()}</p>
        <h1 className="app-title">{user ? user.fullName.split(' ')[0] : 'Duka'}</h1>
      </header>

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
      ) : !home ? (
        <SkeletonRegion label="Loading shop"><Bone className="aspect-[4/5] w-full rounded-[1.75rem]" /></SkeletonRegion>
      ) : heroes.length > 0 && (
        <section aria-label="Popular now" className="app-shelf">
          {heroes.map((p) => (
            <Link key={p.id} to={`/product/${p.id}`} className={`app-hero app-press ${heroes.length === 1 ? 'app-hero--only' : ''}`}>
              {p.imageUrl && <img src={p.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />}
              <span className="app-hero__text">
                <span className="block text-[13px] font-semibold text-white/85">{p.discountPercent > 0 ? `${p.discountPercent}% off` : categoryLabel(p.category)}</span>
                <span className="mt-1 line-clamp-2 block text-[26px] font-bold leading-[1.12] tracking-tight">{p.name}</span>
                <span className="mt-1.5 block text-[17px] font-medium">{formatUgx(p.priceUgx)}</span>
              </span>
            </Link>
          ))}
        </section>
      )}

      <Link to="/app/requests/new" className="app-ask app-press">
        <span className="block text-[22px] font-bold leading-tight tracking-tight">Can’t find it?</span>
        <span className="mt-1 block max-w-[15rem] text-[15px] leading-snug text-white/85">A Duka shopper will go and get it, then bring it to you.</span>
        <span className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-white px-5 text-[15px] font-semibold text-[#0b3d2e]">Ask a shopper</span>
        <Footprints size={128} strokeWidth={1.2} className="absolute -bottom-5 -right-4 -rotate-12 text-white/20" aria-hidden />
      </Link>

      {fresh.length > 0 && (
        <section>
          <h2 className="app-section">Just added</h2>
          <div className="app-shelf">
            {fresh.map((p) => (
              <Link key={p.id} to={`/product/${p.id}`} className="app-press w-40 shrink-0 snap-start">
                <span className="block aspect-square overflow-hidden rounded-[1.25rem] bg-surface-2">
                  {p.imageUrl && <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />}
                </span>
                <span className="mt-2 block truncate text-[15px] font-medium text-ink">{p.name}</span>
                <span className="block text-[15px] text-ink-2">{formatUgx(p.priceUgx)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {home && home.categories.length > 0 && (
        <section>
          <h2 className="app-section">Browse</h2>
          <CategoryTiles categories={home.categories} />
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

      <nav className="app-group" aria-label="More from Duka">
        {LINKS.map(({ to, label, icon: Icon, tone }) => (
          <Link key={to} to={to} className="app-row">
            <span className={`app-tile app-tile--${tone} flex h-8 w-8 items-center justify-center rounded-[0.6rem]`}><Icon size={17} /></span>
            <span className="flex-1">{label}</span>
            <ChevronRight size={18} className="text-ink-3" aria-hidden />
          </Link>
        ))}
      </nav>
    </div>
  );
}
