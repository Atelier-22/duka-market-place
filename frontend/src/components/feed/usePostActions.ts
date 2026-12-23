import { useRef } from 'react';
import { api, apiErrorMessage } from '../../services/api';
import { publicOrigin } from '../../lib/native';
import { rememberProduct } from '../../lib/interest';
import { useToast } from '../ui/Toast';
import { FeedPost } from './types';
import { useSignInFirst } from './useSignInFirst';

const viewed = new Set<string>();

export function countView(post: FeedPost) {
  if (post.mine || viewed.has(post.id)) return;
  viewed.add(post.id);
  api.post(`/feed/posts/${post.id}/view`).catch(() => undefined);
}

export function usePostActions(post: FeedPost, onChange: (patch: Partial<FeedPost>) => void) {
  const { push } = useToast();
  const signInFirst = useSignInFirst();
  const turns = useRef(0);
  const likeTurns = useRef(0);
  const { store, product } = post;

  function like(liked: boolean) {
    if (liked === post.liked) return;
    signInFirst(() => {
      const turn = (likeTurns.current += 1);
      onChange({ liked, likes: Math.max(0, post.likes + (liked ? 1 : -1)) });
      if (liked && product) rememberProduct(product.id);
      (liked ? api.put(`/feed/posts/${post.id}/like`) : api.delete(`/feed/posts/${post.id}/like`))
        .then((r) => { if (turn === likeTurns.current) onChange({ liked: r.data.liked, likes: r.data.likes }); })
        .catch((err) => { if (turn === likeTurns.current) onChange({ liked: post.liked, likes: post.likes }); push(apiErrorMessage(err), 'error'); });
    });
  }

  function follow() {
    signInFirst(() => {
      onChange({ following: true });
      api.post(`/marketplace/stores/${store.slug}/follow`).catch((err) => { onChange({ following: false }); push(apiErrorMessage(err), 'error'); });
    });
  }

  function repost() {
    const reposted = !post.reposted;
    const before = { reposted: post.reposted, reposts: post.reposts ?? 0 };
    signInFirst(() => {
      const turn = (turns.current += 1);
      onChange({ reposted, reposts: Math.max(0, before.reposts + (reposted ? 1 : -1)) });
      (reposted ? api.put(`/feed/posts/${post.id}/repost`) : api.delete(`/feed/posts/${post.id}/repost`))
        .then((r) => { if (turn === turns.current) onChange({ reposted: r.data.reposted, reposts: r.data.reposts }); if (reposted) push('Reposted', 'success'); })
        .catch((err) => { if (turn === turns.current) onChange(before); push(apiErrorMessage(err), 'error'); });
    });
  }

  function countShare() {
    api.post(`/feed/posts/${post.id}/share`).then((r) => onChange({ shares: r.data.shares })).catch(() => undefined);
  }

  function share() {
    const url = product ? `${publicOrigin}/product/${product.id}` : `${publicOrigin}/store/${store.slug}`;
    if (navigator.share) navigator.share({ title: post.caption ?? store.name, url }).then(countShare).catch(() => undefined);
    else navigator.clipboard?.writeText(url).then(() => { push('Link copied', 'success'); countShare(); }).catch(() => undefined);
  }

  return { like, follow, repost, share };
}
