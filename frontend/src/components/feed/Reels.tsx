import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { setSound, soundOn } from '../../lib/sound';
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
interface ReelProps {
  post: FeedPost;
  active: boolean;
  near: boolean;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  onBusy: (busy: boolean) => void;
  onChange: (patch: Partial<FeedPost>) => void;
  onGone: (what: Gone) => void;
  onClose: () => void;
}

function Reel({ post, active, near, muted, onMuted, onBusy, onChange, onGone, onClose }: ReelProps) {
  const { like, follow, repost, share } = usePostActions(post, onChange);
  const signInFirst = useSignInFirst();
  const video = useRef<HTMLVideoElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const last = useRef(0);
  const wait = useRef(0);
  const [stopped, setStopped] = useState(false);
  const [talking, setTalking] = useState(false);
  const [menu, setMenu] = useState<{ commentId?: string } | null>(null);
  const [burst, setBurst] = useState(0);
  const clip = post.media.find((m) => m.kind === 'video') ?? post.media[0];
  const wide = !!clip.width && !!clip.height && clip.width / clip.height > 0.7;
  const { store, product } = post;
  const views = post.views ?? 0;

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    if (!active) { player.pause(); player.currentTime = 0; setStopped(false); return; }
    player.muted = muted;
    if (stopped) { player.pause(); return; }
    player.play().catch(() => {
      if (player.muted) return;
      player.muted = true;
      onMuted(true);
      player.play().catch(() => undefined);
    });
  }, [active, near, muted, stopped, onMuted]);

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
    wait.current = window.setTimeout(() => setStopped((s) => !s), 300);
  }

  return (
    <section className="reel" aria-label={post.caption ?? store.name}>
      <div className="reel__stage" onClick={tap}>
        {near && (
          <video
            ref={video}
            src={clip.url}
            poster={clip.posterUrl ?? undefined}
            loop
            playsInline
            preload="auto"
            className={wide ? 'object-contain' : 'object-cover'}
            onTimeUpdate={(e) => { if (line.current) line.current.style.transform = `scaleX(${e.currentTarget.currentTime / (e.currentTarget.duration || 1)})`; }}
          />
        )}
        {stopped && active && <Play size={76} className="reel__play" fill="currentColor" strokeWidth={0} aria-hidden />}
        {burst > 0 && <Heart key={burst} size={110} className="feed-burst" fill="currentColor" strokeWidth={0} aria-hidden />}
      </div>

      <div className="reel__side">
        <button type="button" onClick={() => like(!post.liked)} aria-pressed={post.liked} aria-label={post.liked ? 'Unlike' : 'Like'}><Heart key={String(post.liked)} size={31} className={post.liked ? 'feed-liked' : ''} />{post.likes > 0 && <span>{shortCount(post.likes)}</span>}</button>
        <button type="button" onClick={() => setTalking(true)} aria-label={post.comments === 1 ? '1 comment' : `${post.comments} comments`}><MessageCircle size={30} className="-scale-x-100" />{post.comments > 0 && <span>{shortCount(post.comments)}</span>}</button>
        {!post.mine && <button type="button" onClick={repost} aria-pressed={!!post.reposted} aria-label={post.reposted ? 'Undo repost' : 'Repost'} className={post.reposted ? 'feed-reposted' : ''}><Repeat2 size={31} />{!!post.reposts && <span>{shortCount(post.reposts)}</span>}</button>}
        <button type="button" onClick={share} aria-label="Share"><Send size={28} />{!!post.shares && <span>{shortCount(post.shares)}</span>}</button>
        <button type="button" onClick={() => signInFirst(() => setMenu({}))} aria-label="More"><MoreHorizontal size={28} /></button>
        <button type="button" onClick={() => { setSound(muted); onMuted(!muted); }} aria-label={muted ? 'Turn sound on' : 'Turn sound off'}>{muted ? <VolumeX size={26} /> : <Volume2 size={26} />}</button>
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
      <span className="reel__line" aria-hidden><span ref={line} /></span>

      {talking && !menu && <CommentsSheet post={post} onClose={() => setTalking(false)} onCount={(n) => onChange({ comments: Math.max(0, post.comments + n) })} onReport={(commentId) => setMenu({ commentId })} />}
      <PostMenu post={post} commentId={menu?.commentId} open={!!menu} onClose={() => setMenu(null)} onGone={onGone} />
    </section>
  );
}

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
  const latest = useRef(items);
  latest.current = items;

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

  function change(post: FeedPost, patch: Partial<FeedPost>) {
    setItems((now) => now.map((i) => (i.post.id === post.id ? { ...i, post: { ...i.post, ...patch } } : i.post.store.id === post.store.id && patch.following !== undefined ? { ...i, post: { ...i.post, following: patch.following } } : i)));
    onChange(post, patch);
  }

  function gone(post: FeedPost, what: Gone) {
    const left = items.filter((i) => (what === 'post' ? i.post.id !== post.id : i.post.store.id !== post.store.id));
    onGone(post, what);
    if (!left.length) { onClose(); return; }
    setItems(left);
    setAt((n) => Math.min(n, left.length - 1));
  }

  return createPortal(
    <div className="reels" role="dialog" aria-modal="true" aria-label="Videos">
      <div className="reels__scroll" onScroll={(e) => setAt(Math.round(e.currentTarget.scrollTop / e.currentTarget.clientHeight))}>
        {items.map((item, i) => (
          <Reel
            key={item.key}
            post={item.post}
            active={i === at}
            near={Math.abs(i - at) <= 1}
            muted={muted}
            onMuted={setMuted}
            onBusy={onBusy}
            onChange={(patch) => change(item.post, patch)}
            onGone={(what) => gone(item.post, what)}
            onClose={onClose}
          />
        ))}
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="reels__close glass glass-dark"><X size={24} /></button>
    </div>,
    document.body
  );
}
