import { ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { NavItem } from '../layout/MobileNav';
import { NotificationBell } from '../domain/NotificationBell';
import { SkeletonHeading, SkeletonRegion, SkeletonRows } from '../ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useConversations } from '../../hooks/useConversations';
import { useAccountCycle } from '../../hooks/useAccountCycle';
import { useCart } from '../../market/cart';
import { AppMenuContext } from './menu';
import { canRefresh, refreshNow } from '../../lib/refresh';
import { setShell, ShellAction, ShellTab, useShellEvent } from '../../lib/shell';

interface NativeTab extends ShellTab { to: string }

const SYMBOLS: Record<string, string> = {
  Home: 'house.fill',
  Orders: 'shippingbox.fill',
  Chats: 'bubble.left.and.bubble.right.fill',
  Account: 'person.crop.circle.fill',
  Jobs: 'map.fill',
  'My jobs': 'bag.fill',
  Products: 'tag.fill',
  Stock: 'archivebox.fill',
  Overview: 'house.fill',
  Customers: 'person.2.fill',
  Shoppers: 'figure.walk',
  Sellers: 'storefront.fill',
  Feed: 'play.square.stack.fill',
};

const BUYER_TABS: NativeTab[] = [
  { id: 'home', to: '/', label: 'Home', symbol: 'house.fill' },
  { id: 'feed', to: '/feed', label: 'Feed', symbol: 'play.square.stack.fill' },
  { id: 'chats', to: '/app/messages', label: 'Chats', symbol: 'bubble.left.and.bubble.right.fill' },
  { id: 'profile', to: '/app/settings', label: 'Profile', symbol: 'person.crop.circle.fill' },
  { id: 'search', to: '/marketplace', label: 'Search', symbol: 'magnifyingglass' },
];

const DIRECT_TABS = 4;
const DOUBLE_TAP = 600;

function staffTabs(items: NavItem[]): NativeTab[] {
  const direct = items.slice(0, DIRECT_TABS).map((item) => ({
    id: item.to,
    to: item.to,
    label: item.label,
    symbol: SYMBOLS[item.label] ?? 'square.grid.2x2.fill',
  }));
  const settings = items.find((item) => item.to.endsWith('/settings'))?.to ?? '/app/settings';
  return [...direct, { id: 'profile', to: settings, label: 'Profile', symbol: 'person.crop.circle.fill' }];
}

function matches(to: string, pathname: string) {
  if (to === '/') return pathname === '/' || pathname === '/app';
  if (to.split('/').length <= 2) return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

const LONGEST_KEEP = 10_000;

async function keepPage(remount: () => void) {
  const main = document.getElementById('main');
  const page = main?.querySelector('.page-enter');
  if (!main || !page) { remount(); return; }
  const kept = document.createElement('div');
  kept.className = `${main.className} native-keep`;
  kept.setAttribute('aria-hidden', 'true');
  kept.inert = true;
  const copy = page.cloneNode(true) as HTMLElement;
  copy.classList.remove('page-enter');
  copy.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));
  kept.append(copy);
  main.append(kept);
  remount();
  const until = Date.now() + LONGEST_KEEP;
  do await new Promise((done) => { setTimeout(done, 120); });
  while (Date.now() < until && main.querySelector(':scope > .page-enter [aria-busy="true"]'));
  kept.remove();
}

function TabEvent({ tab, onSelect }: { tab: NativeTab; onSelect: (tab: NativeTab) => void }) {
  useShellEvent(tab.id, () => onSelect(tab));
  return null;
}

export function NativeFrame({ items = [], children }: { items?: NavItem[]; children: ReactNode }) {
  const { user } = useAuth();
  const { count } = useCart();
  const { totalUnread } = useConversations(!!user);
  const location = useLocation();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  const [version, setVersion] = useState(0);
  const lastTab = useRef<string | null>(null);
  const tapped = useRef({ id: '', at: 0 });
  const nextAccount = useAccountCycle();

  const buyer = !user || user.role === 'customer';
  const tabs = useMemo(() => (buyer ? BUYER_TABS : staffTabs(items)), [buyer, items]);
  const menu = useMemo(() => items.filter((item) => item.to !== '/app' && !tabs.some((tab) => tab.to === item.to)), [items, tabs]);
  const initials = user?.fullName.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');
  const photo = user?.avatarUrl?.startsWith('https://') ? user.avatarUrl : undefined;
  const active = tabs.find((tab) => tab.to && matches(tab.to, location.pathname));
  if (active) lastTab.current = active.id;
  const atRoot = !location.search && (tabs.some((tab) => tab.to === location.pathname) || location.pathname === '/app');
  const selected = lastTab.current ?? tabs[0].id;
  const showCart = buyer || user?.role === 'shopper' || user?.role === 'seller';
  const checkingOut = location.pathname === '/checkout';

  useEffect(() => {
    const actions: ShellAction[] = [];
    if (user?.role === 'seller' && location.pathname === '/feed') actions.push({ id: 'post', label: 'New post', symbol: 'plus' });
    if (showCart && location.pathname !== '/cart' && !checkingOut) actions.push({ id: 'cart', label: 'Cart', symbol: 'cart', badge: count });
    if (user) actions.push({ id: 'bell', label: 'Notifications', symbol: 'bell', badge: unread });
    setShell({
      tabs: checkingOut ? [] : tabs.map(({ id, label, symbol, to }) => ({
        id, label, symbol, badge: to.endsWith('/messages') ? totalUnread : 0,
        ...(id === 'profile' && initials ? { initials, photo } : {}),
      })),
      selected,
      back: !atRoot,
      refreshable: canRefresh(location.pathname),
      actions,
    });
  }, [tabs, selected, atRoot, count, unread, totalUnread, user, showCart, checkingOut, location.pathname, initials, photo]);

  useEffect(() => {
    document.documentElement.dataset.tabs = checkingOut ? 'off' : 'on';
    return () => { delete document.documentElement.dataset.tabs; };
  }, [checkingOut]);

  useEffect(() => () => setShell({ tabs: [], actions: [], back: false, selected: null }), []);

  useShellEvent('cart', () => navigate('/cart'));
  useShellEvent('post', () => navigate('/feed/new'));
  useShellEvent('refresh', refresh);
  useShellEvent('back', () => {
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate(active?.to || tabs[0].to, { replace: true });
  });

  function refresh() {
    void refreshNow(() => keepPage(() => setVersion((v) => v + 1)));
  }

  function select(tab: NativeTab) {
    const again = tapped.current.id === tab.id && Date.now() - tapped.current.at < DOUBLE_TAP;
    tapped.current = { id: again ? '' : tab.id, at: Date.now() };
    if (again && tab.id === 'profile') {
      void nextAccount();
      return;
    }
    if (again && tab.to === location.pathname && canRefresh(location.pathname)) {
      window.scrollTo({ top: 0 });
      refresh();
      return;
    }
    if (tab.to === location.pathname && !location.search) window.scrollTo({ top: 0, behavior: 'smooth' });
    else navigate(tab.to);
  }

  return (
    <div className="native-frame">
      <span aria-hidden className="native-edge" />
      {tabs.map((tab) => <TabEvent key={tab.id} tab={tab} onSelect={select} />)}
      {user && <NotificationBell onUnread={setUnread} />}
      <main id="main" className="app-main native-main">
        <div key={`${location.pathname}:${version}`} className="page-enter">
          <Suspense
            fallback={(
              <SkeletonRegion label="Loading page">
                <SkeletonHeading />
                <div className="mt-6"><SkeletonRows count={4} /></div>
              </SkeletonRegion>
            )}
          >
            <AppMenuContext.Provider value={menu}>{children}</AppMenuContext.Provider>
          </Suspense>
        </div>
      </main>
    </div>
  );
}
