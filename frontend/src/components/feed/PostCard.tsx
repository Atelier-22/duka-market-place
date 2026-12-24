import { memo, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { VerifiedTick } from '../market/VerifiedTick';
import { Heart, MessageCircle, MoreHorizontal, Phone, Repeat2, Send } from 'lucide-react';
import { formatUgx, plainCount, shortCount, timeAgo } from '../../market/format';
import { CommentsSheet } from './CommentsSheet';
import { PostMedia } from './PostMedia';
import { PostMenu } from './PostMenu';
import { ShopFace } from './ShopFace';
import { FeedPost } from './types';
import { countView, usePostActions } from './usePostActions';
import { useSignInFirst } from './useSignInFirst';

interface Props { post: FeedPost; held: boolean; onWatch: (post: FeedPost) => void; onChange: (post: FeedPost, patch: Partial<FeedPost>) => void; onGone: (post: FeedPost, what: 'post' | 'store') => void }

export const PostCard = memo(function PostCard({ post, held, onWatch, onChange: changed, onGone }: Props) {
  const onChange = (patch: Partial<FeedPost>) => changed(post, patch);
  const signInFirst = useSignInFirst();
  const [talking, setTalking] = useState(false);
  const [menu, setMenu] = useState<{ commentId?: string } | null>(null);
  const card = useRef<HTMLElement>(null);
  const { like, follow, repost, share } = usePostActions(post, onChange);
  const { store, product } = post;

  useEffect(() => {
    const element = card.current;
    if (!element || held) return;
    let timer = 0;
    const observer = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer);
      if (!entry.isIntersecting) return;
      timer = window.setTimeout(() => {
        observer.disconnect();
        countView(post);
      }, 1000);
    }, { threshold: 0.5 });
    observer.observe(element);
    return () => { window.clearTimeout(timer); observer.disconnect(); };
  }, [post.id, held]);

  const views = post.views ?? 0;
  const counts = [
    post.likes > 0 && `${plainCount(post.likes)} ${post.likes === 1 ? 'like' : 'likes'}`,
    views > 0 && `${plainCount(views)} ${views === 1 ? 'view' : 'views'}`,
  ].filter(Boolean).join(' · ');

  return (
    <article ref={card} className="feed-post">
      {(post.repostedBy || post.reposted) && <p className="flex items-center gap-2 px-4 pt-2.5 text-[13px] font-semibold text-ink-2"><Repeat2 size={15} aria-hidden /> {post.reposted ? 'You reposted' : `${post.repostedBy} reposted`}</p>}
      <header className="flex items-center gap-3 px-4 py-2.5">
        <Link to={`/store/${store.slug}`} className="flex min-w-0 flex-1 items-center gap-3">
          <ShopFace store={store} className="h-10 w-10" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[16px] font-semibold leading-tight text-ink"><span className="truncate">{store.name}</span>{store.isVerified && <VerifiedTick label="Verified by Duka" />}</span>
            <span className="block truncate text-[13px] text-ink-2">{store.city} · {timeAgo(post.created_at)}</span>
          </span>
        </Link>
        {!post.mine && !post.following && <button type="button" onClick={follow} className="min-h-[44px] shrink-0 px-1 text-[15px] font-semibold text-brand-green">Follow</button>}
        <button type="button" onClick={() => signInFirst(() => setMenu({}))} aria-label="More" className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-ink"><MoreHorizontal size={22} /></button>
      </header>

      <PostMedia media={post.media} label={post.caption ?? product?.name ?? store.name} held={held} onWatch={() => onWatch(post)} onLike={() => like(true)} />

      <div className="flex items-center px-2 pt-1">
        <button type="button" onClick={() => like(!post.liked)} aria-pressed={post.liked} aria-label={post.liked ? 'Unlike' : 'Like'} className="feed-action"><Heart key={String(post.liked)} size={27} className={post.liked ? 'feed-liked' : ''} /></button>
        <button type="button" onClick={() => setTalking(true)} aria-label={post.comments === 1 ? '1 comment' : `${post.comments} comments`} className="feed-action feed-action--count"><MessageCircle size={26} className="-scale-x-100" />{post.comments > 0 && <span aria-hidden>{shortCount(post.comments)}</span>}</button>
        {!post.mine && <button type="button" onClick={repost} aria-pressed={!!post.reposted} aria-label={post.reposted ? 'Undo repost' : 'Repost'} className={`feed-action feed-action--count ${post.reposted ? 'feed-reposted' : ''}`}><Repeat2 size={28} />{!!post.reposts && <span>{shortCount(post.reposts)}</span>}</button>}
        <button type="button" onClick={share} aria-label="Share" className="feed-action feed-action--count"><Send size={25} />{!!post.shares && <span>{shortCount(post.shares)}</span>}</button>
      </div>

      <div className="px-4 pb-4">
        {(counts || product) && (
          <div className="flex min-h-[44px] items-center justify-between gap-3">
            <p className="min-w-0 text-[15px] font-semibold text-ink">{counts}</p>
            {product && <Link to={`/product/${product.id}`} className="app-button app-button--accent shrink-0 !min-h-[44px] px-4 !text-[15px]">{product.inStock ? formatUgx(product.priceUgx) : 'Sold out'}</Link>}
          </div>
        )}
        {post.caption && <p className="mt-0.5 whitespace-pre-line break-words text-[16px] leading-snug text-ink"><span className="font-semibold">{store.name}</span> {post.caption}</p>}
        {post.comments > 0 && <button type="button" onClick={() => setTalking(true)} className="mt-1 block min-h-[28px] text-[15px] text-ink-2">{post.comments === 1 ? 'View 1 comment' : `View all ${post.comments} comments`}</button>}
        {store.phone && <a href={`tel:${store.phone}`} className="mt-1 inline-flex min-h-[32px] items-center gap-1.5 text-[15px] font-medium text-brand-green"><Phone size={15} aria-hidden /> {store.phone}</a>}
      </div>

      {talking && !menu && <CommentsSheet post={post} onClose={() => setTalking(false)} onCount={(n) => onChange({ comments: Math.max(0, post.comments + n) })} onReport={(commentId) => setMenu({ commentId })} />}
      <PostMenu post={post} commentId={menu?.commentId} open={!!menu} onClose={() => setMenu(null)} onGone={(what) => onGone(post, what)} />
    </article>
  );
});
