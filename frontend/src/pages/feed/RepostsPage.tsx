import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Repeat2 } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { PostCard } from '../../components/feed/PostCard';
import { Reels } from '../../components/feed/Reels';
import { FeedPost } from '../../components/feed/types';
import { Bone, SkeletonRegion } from '../../components/ui/Skeleton';
import { useRefresh } from '../../lib/refresh';

export function RepostsPage() {
  const { user, isLoading } = useAuth();
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [watching, setWatching] = useState<FeedPost | null>(null);

  const load = useCallback(async (offset: number) => {
    setFailed(false);
    try {
      const { data } = await api.get('/feed/reposts', { params: { offset } });
      setPosts((now) => (offset && now ? [...now, ...(data.posts as FeedPost[]).filter((p) => !now.some((n) => n.id === p.id))] : data.posts));
      setNext(data.next);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => { if (user) void load(0); }, [user?.id, load]);
  useRefresh(() => load(0));

  if (!isLoading && !user) return <Navigate to="/login" replace />;

  const change = (post: FeedPost, patch: Partial<FeedPost>) => setPosts((now) => now?.map((p) => (p.id === post.id ? { ...p, ...patch } : p)) ?? null);
  const gone = (post: FeedPost, what: 'post' | 'store') => setPosts((now) => now?.filter((p) => (what === 'post' ? p.id !== post.id : p.store.id !== post.store.id)) ?? null);

  return (
    <div>
      {watching && <Reels first={watching} onChange={change} onGone={gone} onClose={() => setWatching(null)} />}
      <h1 className="app-title">Reposts</h1>
      {posts && posts.length > 0 && (
        <div className="feed-list mt-4">
          {posts.map((post) => <PostCard key={post.id} post={post} held={!!watching} onWatch={() => setWatching(post)} onChange={(patch) => change(post, patch)} onGone={(what) => gone(post, what)} />)}
        </div>
      )}
      {failed ? (
        <div className="px-4 py-10 text-center">
          <p className="text-[17px] font-semibold text-ink">No connection</p>
          <button type="button" onClick={() => void load(posts?.length ? next ?? 0 : 0)} className="app-button mt-4 w-full">Try again</button>
        </div>
      ) : !posts ? (
        <div className="-mx-4 mt-4"><SkeletonRegion label="Loading reposts"><Bone className="aspect-square w-full !rounded-none" /></SkeletonRegion></div>
      ) : posts.length === 0 ? (
        <div className="flex flex-col items-center px-4 py-20 text-center">
          <Repeat2 size={44} strokeWidth={1.5} className="text-ink-2" aria-hidden />
          <p className="mt-4 text-[22px] font-bold text-ink">No reposts yet</p>
          <p className="mt-1 text-[17px] text-ink-2">Posts you repost will show here.</p>
          <Link to="/feed" className="app-button mt-5 px-6">Open Feed</Link>
        </div>
      ) : next !== null && <button type="button" onClick={() => void load(next)} className="app-button mt-4 w-full">Show more</button>}
    </div>
  );
}
