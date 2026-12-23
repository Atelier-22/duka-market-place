import { Link, useLocation } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';
import { useCart } from '../../market/cart';
import { formatUgx } from '../../market/format';
import { useRefraction } from '../../lib/refraction';

export function FloatingCart() {
  const { count, subtotal } = useCart();
  const { pathname } = useLocation();
  const hidden = count === 0 || pathname === '/cart' || pathname === '/checkout' || pathname.startsWith('/product/');
  const ref = useRefraction<HTMLAnchorElement>(!hidden);
  if (hidden) return null;
  return (
    <Link
      ref={ref}
      to="/cart"
      className="glass glass-tinted fixed right-4 z-30 flex min-h-[50px] items-center gap-2 rounded-full px-5 py-3 text-[15px] font-semibold text-white transition-transform active:scale-95"
      style={{ bottom: 'calc(20px + env(safe-area-inset-bottom))' }}
      aria-label={`Cart, ${count} item${count === 1 ? '' : 's'}`}
    >
      <ShoppingCart size={18} strokeWidth={2} />
      {count} · {formatUgx(subtotal)}
    </Link>
  );
}
