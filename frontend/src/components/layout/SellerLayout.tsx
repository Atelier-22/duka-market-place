import {
  BarChart3, Boxes, ChartLine, Home, Images, Megaphone, Package, PackagePlus, Settings, Star, Store, Users, Wallet, Heart, ShoppingBag, ShoppingCart } from 'lucide-react';
import { AppShell } from './AppShell';
import { NavItem } from './MobileNav';
import { isNativeApp } from '../../lib/native';

const ITEMS: NavItem[] = [
  { to: '/seller', label: 'Home', icon: Home },
  { to: '/seller/products', label: 'Products', icon: Package },
  { to: '/seller/orders', label: 'Orders', icon: Boxes },
  ...(isNativeApp ? [{ to: '/feed', label: 'Feed', icon: Images }] : []),
  { to: '/seller/inventory', label: 'Stock', icon: PackagePlus },
  { to: '/seller/analytics', label: 'Analytics', icon: ChartLine },
  { to: '/seller/customers', label: 'Customers', icon: Users },
  { to: '/seller/store', label: 'Store', icon: Store },
  { to: '/seller/reviews', label: 'Reviews', icon: Star },
  { to: '/seller/followers', label: 'Followers', icon: Heart },
  { to: '/seller/forecast', label: 'Forecasting', icon: BarChart3 },
  { to: '/seller/promotions', label: 'Promotions', icon: Megaphone },
  { to: '/seller/payments', label: 'Payments', icon: Wallet },
  { to: '/marketplace', label: 'Shop', icon: ShoppingCart },
  { to: '/app/purchases', label: 'Purchases', icon: ShoppingBag },
  { to: '/seller/settings', label: 'Settings', icon: Settings },
];

export function SellerLayout() {
  return <AppShell items={ITEMS} roleLabel="Seller" maxWidth="max-w-[1500px]" />;
}
