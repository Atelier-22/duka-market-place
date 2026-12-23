import { Link } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';
import { useCart } from '../../market/cart';

export function CartButton({ className = '' }: { className?: string }) {
  const { count } = useCart();
  return (
    <Link
      to="/cart"
      aria-label={count ? `Cart, ${count} item${count === 1 ? '' : 's'}` : 'Cart'}
      className={`relative flex h-11 w-11 items-center justify-center rounded-full text-ink-2 transition-[background-color,color,transform] hover:bg-ink/5 hover:text-ink active:scale-95 focus-visible:outline-none focus-visible:shadow-focus ${className}`}
    >
      <ShoppingCart size={20} strokeWidth={1.8} />
      {count > 0 && (
        <span className="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand-green px-1 text-[11px] font-bold text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
