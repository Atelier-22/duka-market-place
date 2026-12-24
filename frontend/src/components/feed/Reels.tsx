import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { setSound, soundOn } from '../../lib/sound';
import { startVideo } from '../../lib/video';
import { VerifiedTick } from '../market/VerifiedTick';
import { ChevronRight, Heart, MessageCircle, MoreHorizontal, Play, Repeat2, Send, Volume2, VolumeX, X } from 'lucide-react';
import { api } from '../../services/api';
import { formatUgx, plainCount, shortCount } from '../../market/format';
import { newSeed } from '../../lib/interest';
import { CommentsSheet } from './CommentsSheet';
import { PostMenu } from './PostMenu';
import { ShopFace } from './ShopFace';
import { FeedPost } from './types';
import { countView, usePostActions } from './usePostActions';
import { useSignInFirst } from './useSignInFirst';

type Gone = 'post' | 'store';
interface Item { key: number; post: FeedPost }
interface Hub {
  onMuted: (muted: boolean) => void;
  onStop: () => void;
  onBusy: (busy: boolean) => void;
  onChange: (post: FeedPost, patch: Partial<FeedPost>) => void;
  onGone: (post: FeedPost, what: Gone) => void;
  onClose: () => void;
}
interface ReelProps { post: FeedPost; active: boolean; filmed: boolean; muted: boolean; stopped: boolean; hub: Hub }

const clipOf = (post: FeedPost) => post.media.find((m) => m.kind === 'video') ?? post.media[0];
const isWide = (post: FeedPost) => { const { width, height } = clipOf(post); return !!width && !!height && width / height > 0.7; };

const Reel = memo(function Reel({ post, active, filmed, muted, stopped, hub }: ReelProps) {
  const { onBusy, onClose } = hub;
  const onChange = (patch: Partial<FeedPost>) => hub.onChange(post, patch);
  const { like, follow, repost, share } = usePostActions(post, onChange);
  const signInFirst = useSignInFirst();
  const last = useRef(0);
  const wait = useRef(0);
  const [talking, setTalking] = useState(false);
  const [menu, setMenu] = useState<{ commentId?: string } | null>(null);
  const [burst, setBurst] = useState(0);
  const { store, product } = post;
  const views = post.views ?? 0;

  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => countView(post), 1000);
    return () => window.clearTimeout(timer);
  }, [active, post.id]);

  useEffect(() => { if (active) onBusy(talking || !!menu); }, [active, talking, menu, onBusy]);
  useEffect(() => () => window.clearTimeout(wait.current), []);

  function tap() {
    window.clearTimeout(wait.current);
    const now = Date.now();
    if (now - last.current < 300) {
      last.current = 0;
      setBurst((n) => n + 1);
      like(true);
      return;
    }
    last.current = now;
    wait.current = window.setTimeout(hub.onStop, 300);
  }

  return (
    <section className="reel" aria-label={post.caption ?? store.name}>
      <div className="reel__stage" onClick={tap}>
        {!filmed && clipOf(post).posterUrl && <img src={clipOf(post).posterUrl!} alt="" decoding="async" draggable={false} className={isWide(post) ? 'object-contain' : 'object-cover'} />}
        {stopped && active && <Play size={76} className="reel__play" fill="currentColor" strokeWidth={0} aria-hidden />}
        {burst > 0 && <Heart key={burst} size={110} className="feed-burst" fill="currentColor" strokeWidth={0} aria-hidden />}
      </div>

      <div className="reel__side">
        <button type="button" onClick={() => like(!post.liked)} aria-pressed={post.liked} aria-label={post.liked ? 'Unlike' : 'Like'}><Heart key={String(post.liked)} size={31} className={post.liked ? 'feed-liked' : ''} />{post.likes > 0 && <span>{shortCount(post.likes)}</span>}</button>
        <button type="button" onClick={() => setTalking(true)} aria-label={post.comments === 1 ? '1 comment' : `${post.comments} comments`}><MessageCircle size={30} className="-scale-x-100" />{post.comments > 0 && <span>{shortCount(post.comments)}</span>}</button>
        {!post.mine && <button type="button" onClick={repost} aria-pressed={!!post.reposted} aria-label={post.reposted ? 'Undo repost' : 'Repost'} className={post.reposted ? 'feed-reposted' : ''}><Repeat2 size={31} />{!!post.reposts && <span>{shortCount(post.reposts)}</span>}</button>}
        <button type="button" onClick={share} aria-label="Share"><Send size={28} />{!!post.shares && <span>{shortCount(post.shares)}</span>}</button>
        <button type="button" onClick={() => signInFirst(() => setMenu({}))} aria-label="More"><MoreHorizontal size={28} /></button>
        <button type="button" onClick={() => { setSound(muted); hub.onMuted(!muted); }} aria-label={muted ? 'Turn sound on' : 'Turn sound off'}>{muted ? <VolumeX size={26} /> : <Volume2 size={26} />}</button>
      </div>

      <div className="reel__foot">
        <div className="flex items-center gap-2.5">
          <Link to={`/store/${store.slug}`} onClick={onClose} className="flex min-h-[44px] min-w-0 items-center gap-2.5">
            <ShopFace store={store} className="h-9 w-9" />
            <span className="truncate text-[16px] font-semibold">{store.name}</span>
            {store.isVerified && <VerifiedTick label="Verified by Duka" />}
          </Link>
          {!post.mine && !post.following && <button type="button" onClick={follow} className="reel__follow">Follow</button>}
        </div>
        {post.caption && <p className="mt-1 line-clamp-2 text-[15px] leading-snug">{post.caption}</p>}
        {views > 0 && <p className="mt-1 text-[14px] text-white/80">{plainCount(views)} {views === 1 ? 'view' : 'views'}</p>}
        {product && (
          <Link to={`/product/${product.id}`} onClick={onClose} className="glass glass-dark mt-3 flex min-h-[48px] items-center gap-3 rounded-full px-5 text-[15px] font-semibold">
            <span className="min-w-0 flex-1 truncate">{product.name}</span>
            <span className="shrink-0">{product.inStock ? formatUgx(product.priceUgx) : 'Sold out'}</span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        )}
      </div>

      {talking && !menu && <CommentsSheet post={post} onClose={() => setTalking(false)} onCount={(n) => onChange({ comments: Math.max(0, post.comments + n) })} onReport={(commentId) => setMenu({ commentId })} />}
      <PostMenu post={post} commentId={menu?.commentId} open={!!menu} onClose={() => setMenu(null)} onGone={(what) => hub.onGone(post, what)} />
    </section>
  );
});

interface Props { first: FeedPost; onChange: (post: FeedPost, patch: Partial<FeedPost>) => void; onGone: (post: FeedPost, what: Gone) => void; onClose: () => void }

export function Reels({ first, onChange, onGone, onClose }: Props) {
  const [items, setItems] = useState<Item[]>([{ key: 0, post: first }]);
  const [at, setAt] = useState(0);
  const [muted, setMuted] = useState(() => !soundOn());
  const keys = useRef(1);
  const place = useRef<{ seed: string; next: number; round: number }>({ seed: newSeed(), next: 0, round: 0 });
  const loading = useRef(false);
  const finished = useRef(false);
  const busy = useRef(false);
  const [stopped, setStopped] = useState(false);
  const latest = useRef(items);
  latest.current = items;
  const scroller = useRef<HTMLDivElement>(null);
  const videos = useRef<(HTMLVideoElement | null)[]>([null, null, null]);
  const line = useRef<HTMLSpanElement>(null);
  const settle = useRef(0);

  const more = useCallback(async () => {
    if (loading.current || finished.current) return;
    loading.current = true;
    const { seed, next, round } = place.current;
    try {
      const { data } = await api.get('/feed', { params: { seed, offset: next, video: 1 } });
      const found = data.posts as FeedPost[];
      const known = new Map(latest.current.map((i) => [i.post.id, i.post]));
      const fresh = found.filter((p) => p.media.some((m) => m.kind === 'video') && (round > 0 || p.id !== first.id));
      if (round > 0 && fresh.length > 1 && fresh[0].id === latest.current[latest.current.length - 1]?.post.id) fresh.push(fresh.shift()!);
      if (!fresh.length && data.next === null) finished.current = true;
      setItems((now) => [...now, ...fresh.map((p) => ({ key: keys.current++, post: known.get(p.id) ?? p }))]);
      place.current = data.next === null ? { seed: newSeed(), next: 0, round: round + 1 } : { seed, next: data.next, round };
    } catch {
      window.setTimeout(() => { if (latest.current.length) setItems((now) => [...now]); }, 4000);
    } finally {
      loading.current = false;
    }
  }, [first.id]);

  useEffect(() => { if (at >= items.length - 3) void more(); }, [at, items, more]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy.current) onClose(); };
    document.addEventListener('keydown', key, true);
    return () => { document.body.style.overflow = previous; document.removeEventListener('keydown', key, true); };
  }, [onClose]);

  const onBusy = useCallback((now: boolean) => { busy.current = now; }, []);

  const land = useCallback(() => {
    window.clearTimeout(settle.current);
    const box = scroller.current;
    if (box) setAt(Math.max(0, Math.min(latest.current.length - 1, Math.round(box.scrollTop / box.clientHeight))));
  }, []);

  function scrolled() {
    const box = scroller.current!;
    const page = box.scrollTop / box.clientHeight;
    window.clearTimeout(settle.current);
    if (Math.abs(page - Math.round(page)) < 0.015) land();
    else settle.current = window.setTimeout(land, 140);
  }

  useEffect(() => () => window.clearTimeout(settle.current), []);
  useEffect(() => { setStopped(false); if (line.current) line.current.style.transform = 'scaleX(0)'; }, [at]);

  const around = useDeferredValue(at);
  const playing = items[at]?.key;
  useEffect(() => {
    videos.current.forEach((player, slot) => {
      if (!player) return;
      if (slot !== at % 3) {
        if (!player.paused) player.pause();
        if (player.currentTime > 0) player.currentTime = 0;
        return;
      }
      if (stopped) player.pause();
      else startVideo(player, muted, () => setMuted(true));
    });
  }, [at, playing, muted, stopped]);

  useEffect(() => {
    const pool = videos.current;
    return () => pool.forEach((player) => { if (player) { player.pause(); player.removeAttribute('src'); player.load(); } });
  }, []);

  const onClosed = useRef(onClose);
  onClosed.current = onClose;
  const told = useRef({ onChange, onGone });
  told.current = { onChange, onGone };

  const hub = useMemo<Hub>(() => ({
    onMuted: setMuted,
    onStop: () => setStopped((s) => !s),
    onBusy,
    onClose: () => onClosed.current(),
    onChange(post, patch) {
      setItems((now) => now.map((i) => (i.post.id === post.id ? { ...i, post: { ...i.post, ...patch } } : i.post.store.id === post.store.id && patch.following !== undefined ? { ...i, post: { ...i.post, following: patch.following } } : i)));
      told.current.onChange(post, patch);
    },
    onGone(post, what) {
      const left = latest.current.filter((i) => (what === 'post' ? i.post.id !== post.id : i.post.store.id !== post.store.id));
      told.current.onGone(post, what);
      if (!left.length) { onClosed.current(); return; }
      setItems(left);
      setAt((n) => Math.min(n, left.length - 1));
    },
  }), [onBusy]);

  return createPortal(
    <div className="reels" role="dialog" aria-modal="true" aria-label="Videos">
      <div ref={scroller} className="reels__scroll" onScroll={scrolled}>
        {[0, 1, 2].map((slot) => {
          const i = [at, at + 1, at - 1].find((n) => n >= 0 && n % 3 === slot);
          const item = i === undefined ? undefined : items[i];
          return (
            <video
              key={slot}
              ref={(player) => { videos.current[slot] = player; }}
              src={item && clipOf(item.post).url}
              poster={item ? clipOf(item.post).posterUrl ?? undefined : undefined}
              loop
              playsInline
              preload="auto"
              aria-hidden
              hidden={!item}
              className={`reels__video ${item && isWide(item.post) ? 'object-contain' : 'object-cover'}`}
              style={{ top: `${(i ?? 0) * 100}%` }}
              onTimeUpdate={(e) => { if (i === at && line.current) line.current.style.transform = `scaleX(${e.currentTarget.currentTime / (e.currentTarget.duration || 1)})`; }}
            />
          );
        })}
        {items.map((item, i) => (Math.min(Math.abs(i - at), Math.abs(i - around) - 1) <= 2
          ? <Reel key={item.key} post={item.post} active={i === at} filmed={Math.abs(i - at) <= 1} muted={muted} stopped={stopped && i === at} hub={hub} />
          : <section key={item.key} className="reel" aria-hidden />))}
      </div>
      <span className="reel__line" aria-hidden><span ref={line} /></span>
      <button type="button" onClick={onClose} aria-label="Close" className="reels__close glass glass-dark"><X size={24} /></button>
    </div>,
    document.body
  );
}
