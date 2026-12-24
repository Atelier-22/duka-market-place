import { BadgeCheck, Home, Images, Map, MessageCircle, Settings, ShoppingBag, ShoppingCart, Store, User, Wallet } from 'lucide-react';
import { AppShell } from './AppShell';
import { NavItem } from './MobileNav';
import { isNativeApp } from '../../lib/native';

const ITEMS: NavItem[] = [
  { to: '/shopper', label: 'Home', icon: Home },
  { to: '/shopper/available', label: 'Jobs', icon: Map },
  { to: '/shopper/orders', label: 'My jobs', icon: ShoppingBag },
  { to: '/shopper/messages', label: 'Chats', icon: MessageCircle, badge: 'messages' as const },
  { to: '/shopper/earnings', label: 'Earnings', icon: Wallet },
  { to: '/shopper/verification', label: 'Verification', icon: BadgeCheck },
  { to: '/shopper/profile', label: 'Profile', icon: User },
  { to: '/marketplace', label: 'Marketplace', icon: Store },
  ...(isNativeApp ? [{ to: '/feed', label: 'Feed', icon: Images }] : []),
  { to: '/app/purchases', label: 'Purchases', icon: ShoppingCart },
  { to: '/shopper/settings', label: 'Settings', icon: Settings },
];

export function ShopperLayout() {
  return <AppShell items={ITEMS} roleLabel="Shopper" />;
}
