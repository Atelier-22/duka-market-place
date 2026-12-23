import { Heart, Home, MessageCircle, Package, PlusCircle, ShoppingBag, Store, User } from 'lucide-react';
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
];

export function CustomerLayout() {
  return <AppShell items={ITEMS} roleLabel="Customer" />;
}
