import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Heart, MessageCircle, MoreHorizontal, Phone, Send } from 'lucide-react';
import { api, apiErrorMessage } from '../../services/api';
import { formatUgx, timeAgo } from '../../market/format';
import { publicOrigin } from '../../lib/native';
import { rememberProduct } from '../../lib/interest';
import { useToast } from '../ui/Toast';
import { CommentsSheet } from './CommentsSheet';
import { PostMedia } from './PostMedia';
import { PostMenu } from './PostMenu';
import { ShopFace } from './ShopFace';
import { FeedPost } from './types';
import { useSignInFirst } from './useSignInFirst';

interface Props { post: FeedPost; onChange: (patch: Partial<FeedPost>) => void; onGone: (what: 'post' | 'store') => void }

export function PostCard({ post, onChange, onGone }: Props) {
  const { push } = useToast();
  const signInFirst = useSignInFirst();
  const [talking, setTalking] = useState(false);
  const [menu, setMenu] = useState<{ commentId?: string } | null>(null);
  const turns = useRef(0);
  const { store, product } = post;

  function like(liked: boolean) {
    if (liked === post.liked) return;
    signInFirst(() => {
      const turn = (turns.current += 1);
      onChange({ liked, likes: Math.max(0, post.likes + (liked ? 1 : -1)) });
      if (liked && product) rememberProduct(product.id);
      (liked ? api.put(`/feed/posts/${post.id}/like`) : api.delete(`/feed/posts/${post.id}/like`))
        .then((r) => { if (turn === turns.current) onChange({ liked: r.data.liked, likes: r.data.likes }); })
        .catch((err) => { if (turn === turns.current) onChange({ liked: post.liked, likes: post.likes }); push(apiErrorMessage(err), 'error'); });
    });
  }

  function follow() {
    signInFirst(() => {
      onChange({ following: true });
      api.post(`/marketplace/stores/${store.slug}/follow`).catch((err) => { onChange({ following: false }); push(apiErrorMessage(err), 'error'); });
    });
  }

  function share() {
    const url = product ? `${publicOrigin}/product/${product.id}` : `${publicOrigin}/store/${store.slug}`;
    if (navigator.share) navigator.share({ title: post.caption ?? store.name, url }).catch(() => undefined);
    else navigator.clipboard?.writeText(url).then(() => push('Link copied', 'success')).catch(() => undefined);
  }

  return (
    <article className="feed-post">
      <header className="flex items-center gap-3 px-4 py-2.5">
        <Link to={`/store/${store.slug}`} className="flex min-w-0 flex-1 items-center gap-3">
          <ShopFace store={store} className="h-10 w-10" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[16px] font-semibold leading-tight text-ink"><span className="truncate">{store.name}</span>{store.isVerified && <BadgeCheck size={16} className="shrink-0 text-brand-green" aria-label="Verified by Duka" />}</span>
            <span className="block truncate text-[13px] text-ink-2">{store.city} · {timeAgo(post.created_at)}</span>
          </span>
        </Link>
        {!post.mine && !post.following && <button type="button" onClick={follow} className="min-h-[44px] shrink-0 px-1 text-[15px] font-semibold text-brand-green">Follow</button>}
        <button type="button" onClick={() => signInFirst(() => setMenu({}))} aria-label="More" className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-ink"><MoreHorizontal size={22} /></button>
      </header>

      <PostMedia media={post.media} label={post.caption ?? product?.name ?? store.name} onLike={() => like(true)} />

      <div className="flex items-center px-2 pt-1">
        <button type="button" onClick={() => like(!post.liked)} aria-pressed={post.liked} aria-label={post.liked ? 'Unlike' : 'Like'} className="feed-action"><Heart key={String(post.liked)} size={27} className={post.liked ? 'feed-liked' : ''} /></button>
        <button type="button" onClick={() => setTalking(true)} aria-label="Comments" className="feed-action"><MessageCircle size={26} className="-scale-x-100" /></button>
        <button type="button" onClick={share} aria-label="Share" className="feed-action"><Send size={25} /></button>
        {product && <Link to={`/product/${product.id}`} className="app-button ml-auto mr-2 !min-h-[44px] px-4 !text-[15px]">{product.inStock ? formatUgx(product.priceUgx) : 'Sold out'}</Link>}
      </div>

      <div className="px-4 pb-4">
        {post.likes > 0 && <p className="text-[15px] font-semibold text-ink">{post.likes.toLocaleString('en-UG')} {post.likes === 1 ? 'like' : 'likes'}</p>}
        {post.caption && <p className="mt-0.5 whitespace-pre-line break-words text-[16px] leading-snug text-ink"><span className="font-semibold">{store.name}</span> {post.caption}</p>}
        {post.comments > 0 && <button type="button" onClick={() => setTalking(true)} className="mt-1 block min-h-[28px] text-[15px] text-ink-2">{post.comments === 1 ? 'View 1 comment' : `View all ${post.comments} comments`}</button>}
        {store.phone && <a href={`tel:${store.phone}`} className="mt-1 inline-flex min-h-[32px] items-center gap-1.5 text-[15px] font-medium text-brand-green"><Phone size={15} aria-hidden /> {store.phone}</a>}
      </div>

      {talking && !menu && <CommentsSheet post={post} onClose={() => setTalking(false)} onCount={(n) => onChange({ comments: Math.max(0, post.comments + n) })} onReport={(commentId) => setMenu({ commentId })} />}
      <PostMenu post={post} commentId={menu?.commentId} open={!!menu} onClose={() => setMenu(null)} onGone={onGone} />
    </article>
  );
}
