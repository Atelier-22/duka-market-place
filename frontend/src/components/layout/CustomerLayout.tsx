import { Heart, Home, MessageCircle, Package, PlusCircle, Repeat2, ShoppingBag, Store, User } from 'lucide-react';
import { AppShell } from './AppShell';
import { NavItem } from './MobileNav';

const ITEMS: NavItem[] = [
  { to: '/app', label: 'Home', icon: Home },
  { to: '/app/requests/new', label: 'Request', icon: PlusCircle },
  { to: '/app/orders', label: 'Orders', icon: Package },
  { to: '/app/messages', label: 'Chats', icon: MessageCircle, badge: 'messages' as const },
  { to: '/app/settings', label: 'Account', icon: User },
  { to: '/marketplace', label: 'Shop', icon: Store },
  { to: '/app/purchases', label: 'Purchases', icon: ShoppingBag },
  { to: '/app/following', label: 'Following', icon: Heart },
  { to: '/feed/reposts', label: 'Reposts', icon: Repeat2 },
];

export function CustomerLayout() {
  return <AppShell items={ITEMS} roleLabel="Customer" />;
}
