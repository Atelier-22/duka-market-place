import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ChevronRight, MoreHorizontal, X } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { formatUgx, timeAgo } from '../../market/format';
import { PostMenu } from './PostMenu';
import { ShopFace } from './ShopFace';
import { StoryShop } from './types';
import { useSignInFirst } from './useSignInFirst';

const PHOTO_MS = 5000;

interface Props { shops: StoryShop[]; start: number; onSeen: (id: string) => void; onClose: () => void; onGone: () => void }

export function StoryViewer({ shops, start, onSeen, onClose, onGone }: Props) {
  const { user } = useAuth();
  const signInFirst = useSignInFirst();
  const firstUnseen = (shop: number) => Math.max(0, shops[shop].items.findIndex((i) => !i.seen));
  const [at, setAt] = useState(() => ({ shop: start, item: firstUnseen(start) }));
  const [held, setHeld] = useState(false);
  const [menu, setMenu] = useState(false);
  const [ready, setReady] = useState(false);
  const bar = useRef<HTMLSpanElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const press = useRef({ time: 0, x: 0, y: 0 });
  const spent = useRef(0);
  const shop = shops[at.shop];
  const story = shop.items[at.item] ?? shop.items[0];
  const media = story.media[0];
  const paused = held || menu || !ready;

  const go = useCallback((step: 1 | -1) => {
    spent.current = 0;
    setReady(false);
    const item = at.item + step;
    if (item >= 0 && item < shop.items.length) { setAt({ shop: at.shop, item }); return; }
    const next = at.shop + step;
    if (next >= shops.length) { onClose(); return; }
    if (next < 0) { setAt({ shop: at.shop, item: 0 }); setReady(true); return; }
    setAt({ shop: next, item: step === 1 ? firstUnseen(next) : shops[next].items.length - 1 });
  }, [at, shop, shops, onClose]);

  useEffect(() => {
    onSeen(story.id);
    if (user && !story.seen) api.post(`/feed/posts/${story.id}/seen`).catch(() => undefined);
  }, [story.id]);

  useEffect(() => {
    const player = video.current;
    if (player) {
      if (paused && ready) player.pause();
      else player.play().catch(() => { player.muted = true; player.play().catch(() => undefined); });
    }
    if (paused) return;
    let frame = 0;
    let before = performance.now();
    const tick = (now: number) => {
      spent.current += now - before;
      before = now;
      const part = player ? player.currentTime / (player.duration || 1) : spent.current / PHOTO_MS;
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, part)})`;
      if (!player && part >= 1) go(1);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paused, ready, story.id, go]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
    document.addEventListener('keydown', key);
    return () => { document.body.style.overflow = previous; document.removeEventListener('keydown', key); };
  }, [go, onClose]);

  function release(e: React.PointerEvent) {
    setHeld(false);
    const { time, x, y } = press.current;
    if (!time) return;
    press.current.time = 0;
    if (e.clientY - y > 90) { onClose(); return; }
    if (Math.abs(e.clientX - x) > 50) { go(e.clientX < x ? 1 : -1); return; }
    if (Date.now() - time < 260) go(e.clientX < window.innerWidth / 3 ? -1 : 1);
  }

  return createPortal(
    <div className="story-view" role="dialog" aria-modal="true" aria-label={`Story from ${shop.store.name}`}>
      <div
        className="story-stage"
        onPointerDown={(e) => { press.current = { time: Date.now(), x: e.clientX, y: e.clientY }; setHeld(true); }}
        onPointerUp={release}
        onPointerCancel={() => { press.current.time = 0; setHeld(false); }}
      >
        {media.kind === 'video'
          ? <video key={story.id} ref={video} src={media.url} poster={media.posterUrl ?? undefined} playsInline autoPlay preload="auto" onLoadedData={() => setReady(true)} onError={() => go(1)} onEnded={() => go(1)} />
          : <img key={story.id} src={media.url} alt={story.caption ?? ''} draggable={false} onLoad={() => setReady(true)} onError={() => go(1)} />}
      </div>
      <div className="story-top">
        <div className="flex gap-1">
          {shop.items.map((s, i) => <span key={s.id} className="story-bar"><span ref={i === at.item ? bar : undefined} style={{ transform: `scaleX(${i < at.item ? 1 : 0})` }} /></span>)}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <Link to={`/store/${shop.store.slug}`} onClick={onClose} className="flex min-w-0 flex-1 items-center gap-2.5">
            <ShopFace store={shop.store} />
            <span className="truncate text-[16px] font-semibold">{shop.store.name}</span>
            <span className="shrink-0 text-[14px] text-white/80">{timeAgo(story.created_at)}</span>
          </Link>
          <button type="button" onClick={() => signInFirst(() => setMenu(true))} aria-label="More" className="flex h-11 w-9 items-center justify-center"><MoreHorizontal size={24} /></button>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-9 items-center justify-center"><X size={26} /></button>
        </div>
      </div>
      <div className="story-bottom">
        {story.caption && <p className="text-[17px] font-medium leading-snug">{story.caption}</p>}
        {story.product && (
          <Link to={`/product/${story.product.id}`} onClick={onClose} className="glass glass-dark mt-3 flex min-h-[52px] items-center gap-3 rounded-full px-5 text-[16px] font-semibold">
            <span className="min-w-0 flex-1 truncate">{story.product.name}</span>
            <span className="shrink-0">{story.product.inStock ? formatUgx(story.product.priceUgx) : 'Sold out'}</span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        )}
      </div>
      <PostMenu post={story} open={menu} onClose={() => setMenu(false)} onGone={onGone} />
    </div>,
    document.body
  );
}
