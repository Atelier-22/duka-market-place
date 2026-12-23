import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { PublicProduct } from '../../market/types';
import { conditionLabel, formatUgx } from '../../market/format';
import { smallPicture } from '../../lib/picture';
import { Bone, SkeletonRegion } from '../ui/Skeleton';

const PAGE = 40;

export function ProductFeed({ title, category, excludeId, seed }: { title: string; category?: string; excludeId?: string; seed?: string }) {
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const next = useRef(0);
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      const { data } = await api.get('/marketplace/products', { params: { limit: PAGE, offset: next.current, category, seed, inStock: '1' } });
      next.current += PAGE;
      setProducts((now) => {
        const seen = new Set(now.map((p) => p.id));
        return [...now, ...(data.products as PublicProduct[]).filter((p) => !seen.has(p.id))];
      });
      if (next.current >= data.total) setDone(true);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
    }
  }, [category, seed]);

  useEffect(() => {
    const target = end.current;
    if (!target || done || failed) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) void load(); }, { rootMargin: '2000px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [load, done, failed, products.length]);

  const shown = products.filter((p) => p.id !== excludeId);
  if (done && shown.length === 0) return null;

  return (
    <section>
      <h2 className="app-section">{title}</h2>
      <div className="grid grid-cols-2 gap-x-3 gap-y-5">
        {shown.map((p) => (
          <Link key={p.id} to={`/product/${p.id}`} className="app-press min-w-0">
            <span className="relative block aspect-square overflow-hidden rounded-[1.4rem] bg-white">
              {p.imageUrl && <img src={smallPicture(p.imageUrl)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
              {p.discountPercent > 0 && <span className="glass app-glass-tag">{p.discountPercent}% off</span>}
            </span>
            <span className="mt-2 line-clamp-2 block text-[15px] font-medium leading-snug text-ink">{p.name}</span>
            <span className="mt-0.5 block text-[15px] font-semibold text-ink">{formatUgx(p.priceUgx)}</span>
            {p.condition !== 'new' && <span className="block text-[13px] font-medium text-ink-2">{conditionLabel(p.condition)}</span>}
            {p.store && <span className="block truncate text-[13px] text-ink-2">{p.store.name}</span>}
          </Link>
        ))}
      </div>
      {failed ? (
        <button type="button" onClick={() => void load()} className="app-button mt-6 w-full">Try again</button>
      ) : !done && (
        <div ref={end} className="mt-5">
          <SkeletonRegion label="Loading products"><div className="grid grid-cols-2 gap-3"><Bone className="aspect-square w-full rounded-[1.4rem]" /><Bone className="aspect-square w-full rounded-[1.4rem]" /></div></SkeletonRegion>
        </div>
      )}
    </section>
  );
}
