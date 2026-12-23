import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ShopFace } from './ShopFace';
import { StoryViewer } from './StoryViewer';
import { StoryShop } from './types';

let kept: StoryShop[] = [];

export function Stories({ version = 0 }: { version?: number }) {
  const { user } = useAuth();
  const [shops, setShops] = useState<StoryShop[]>(kept);
  const [open, setOpen] = useState<number | null>(null);
  const selling = user?.role === 'seller';

  const load = useCallback(() => {
    api.get('/feed/stories').then((r) => { kept = r.data.shops; setShops(kept); }).catch(() => undefined);
  }, []);
  useEffect(load, [load, version, user?.id]);

  const markSeen = useCallback((id: string) => {
    setShops((now) => {
      kept = now.map((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, seen: true } : i)) }));
      return kept;
    });
  }, []);

  if (!shops.length && !selling) return null;
  return (
    <>
      <div className="app-shelf story-row" role="list" aria-label="Stories">
        {selling && (
          <Link to="/feed/new?kind=story" role="listitem" className="story-item">
            <span className="story-add"><Plus size={28} strokeWidth={2.4} aria-hidden /></span>
            <span className="truncate">Add story</span>
          </Link>
        )}
        {shops.map((shop, i) => (
          <button key={shop.store.id} type="button" role="listitem" onClick={() => setOpen(i)} className="story-item">
            <span className={`story-ring ${shop.items.every((s) => s.seen) ? 'story-ring--seen' : ''}`}><ShopFace store={shop.store} className="h-full w-full" /></span>
            <span className="w-full truncate">{shop.mine ? 'Your story' : shop.store.name}</span>
          </button>
        ))}
      </div>
      {open !== null && shops[open] && <StoryViewer shops={shops} start={open} onSeen={markSeen} onClose={() => setOpen(null)} onGone={() => { setOpen(null); load(); }} />}
    </>
  );
}
