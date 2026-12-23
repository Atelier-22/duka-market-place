import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Images } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { PostCard } from '../../components/feed/PostCard';
import { Reels } from '../../components/feed/Reels';
import { Stories } from '../../components/feed/Stories';
import { FeedPost } from '../../components/feed/types';
import { Bone, SkeletonRegion } from '../../components/ui/Skeleton';
import { newSeed } from '../../lib/interest';
import { useRefresh } from '../../lib/refresh';

let kept: { user: string; seed: string; posts: FeedPost[]; next: number | null } | null = null;

export function FeedPage() {
  const { user } = useAuth();
  const who = user?.id ?? '';
  const [params] = useSearchParams();
  const wanted = params.get('post');
  const mine = kept?.user === who ? kept : null;
  const seed = useRef(mine?.seed ?? newSeed());
  const [posts, setPosts] = useState<FeedPost[]>(mine?.posts ?? []);
  const [next, setNext] = useState<number | null>(mine ? mine.next : 0);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [opened, setOpened] = useState<FeedPost | null>(null);
  const [watching, setWatching] = useState<FeedPost | null>(null);
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { kept = { user: who, seed: seed.current, posts, next }; }, [who, posts, next]);

  useEffect(() => {
    setOpened(null);
    if (wanted) api.get(`/feed/posts/${wanted}`).then((r) => setOpened(r.data.post)).catch(() => undefined);
  }, [wanted]);

  const load = useCallback(async (offset: number, fresh: boolean) => {
    if (busy.current && !fresh) return;
    busy.current = true;
    setFailed(false);
    const mySeed = seed.current;
    try {
      const { data } = await api.get('/feed', { params: { seed: mySeed, offset } });
      if (mySeed !== seed.current) return;
      setPosts((now) => (fresh ? data.posts : [...now, ...(data.posts as FeedPost[]).filter((p) => !now.some((n) => n.id === p.id))]));
      setNext(data.next);
    } catch (err) {
      setFailed(true);
      if (fresh) throw err;
    } finally {
      busy.current = false;
    }
  }, []);

  useRefresh(async () => {
    seed.current = newSeed();
    setVersion((v) => v + 1);
    await load(0, true);
  });

  useEffect(() => {
    const target = end.current;
    if (!target || next === null || failed) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) void load(next, false); }, { rootMargin: '1600px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [load, next, failed]);

  const change = (post: FeedPost, patch: Partial<FeedPost>) => {
    const same = (p: FeedPost) => (p.id === post.id ? { ...p, ...patch } : p.store.id === post.store.id && patch.following !== undefined ? { ...p, following: patch.following } : p);
    setPosts((now) => now.map(same));
    setOpened((now) => now && same(now));
  };
  const gone = (post: FeedPost, what: 'post' | 'store') => {
    const stays = (p: FeedPost) => (what === 'post' ? p.id !== post.id : p.store.id !== post.store.id);
    setPosts((now) => now.filter(stays));
    setOpened((now) => (now && stays(now) ? now : null));
    if (what === 'store') setVersion((v) => v + 1);
  };
  const shown = opened ? [opened, ...posts.filter((p) => p.id !== opened.id)] : posts;

  return (
    <div>
      {watching && <Reels first={watching} onChange={change} onGone={gone} onClose={() => setWatching(null)} />}
      <header className="app-heading"><h1 className="app-title pt-1.5">Feed</h1></header>
      <div className="mt-4"><Stories version={version} /></div>
      <div className="feed-list">
        {shown.map((post) => <PostCard key={post.id} post={post} held={!!watching} onWatch={() => setWatching(post)} onChange={(patch) => change(post, patch)} onGone={(what) => gone(post, what)} />)}
      </div>
      {failed ? (
        <div className="px-4 py-10 text-center">
          <p className="text-[17px] font-semibold text-ink">No connection</p>
          <button type="button" onClick={() => void load(next ?? 0, false)} className="app-button mt-4 w-full">Try again</button>
        </div>
      ) : next !== null ? (
        <div ref={end} className="-mx-4"><SkeletonRegion label="Loading posts"><Bone className="aspect-square w-full !rounded-none" /></SkeletonRegion></div>
      ) : shown.length === 0 && (
        <div className="flex flex-col items-center px-4 py-20 text-center">
          <Images size={44} strokeWidth={1.5} className="text-ink-2" aria-hidden />
          <p className="mt-4 text-[22px] font-bold text-ink">No posts yet</p>
          {user?.role === 'seller'
            ? <Link to="/feed/new" className="app-button mt-5 px-6">Post something</Link>
            : <p className="mt-1 text-[17px] text-ink-2">Photos and videos from shops will show here.</p>}
        </div>
      )}
    </div>
  );
}
