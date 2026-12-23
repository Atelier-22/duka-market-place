import { Store } from 'lucide-react';
import { FeedStore } from './types';

export function ShopFace({ store, className = 'h-9 w-9' }: { store: FeedStore; className?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 text-ink-2 ${className}`}>
      {store.logoUrl ? <img src={store.logoUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Store size={18} aria-hidden />}
    </span>
  );
}
