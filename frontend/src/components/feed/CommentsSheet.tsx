import { FormEvent, useEffect, useState } from 'react';
import { ArrowUp, Flag, Heart, Trash2 } from 'lucide-react';
import { api, apiErrorMessage } from '../../services/api';
import { shortCount, timeAgo } from '../../market/format';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { FeedComment, FeedPost } from './types';
import { useSignInFirst } from './useSignInFirst';

interface Props { post: FeedPost; onClose: () => void; onCount: (change: number) => void; onReport: (commentId: string) => void }

export function CommentsSheet({ post, onClose, onCount, onReport }: Props) {
  const { user } = useAuth();
  const { push } = useToast();
  const signInFirst = useSignInFirst();
  const [comments, setComments] = useState<FeedComment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get(`/feed/posts/${post.id}/comments`).then((r) => setComments(r.data.comments)).catch(() => setFailed(true));
  }, [post.id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/feed/posts/${post.id}/comments`, { body: text.trim() });
      setComments((now) => [data.comment, ...(now ?? [])]);
      setText('');
      onCount(1);
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function like(comment: FeedComment) {
    signInFirst(() => {
      const liked = !comment.liked;
      const set = (patch: Partial<FeedComment>) => setComments((now) => now?.map((c) => (c.id === comment.id ? { ...c, ...patch } : c)) ?? null);
      set({ liked, likes: Math.max(0, (comment.likes ?? 0) + (liked ? 1 : -1)) });
      (liked ? api.put(`/feed/comments/${comment.id}/like`) : api.delete(`/feed/comments/${comment.id}/like`))
        .then((r) => set({ liked: r.data.liked, likes: r.data.likes }))
        .catch((err) => { set({ liked: comment.liked, likes: comment.likes }); push(apiErrorMessage(err), 'error'); });
    });
  }

  async function remove(id: string) {
    try {
      await api.delete(`/feed/comments/${id}`);
      setComments((now) => now?.filter((c) => c.id !== id) ?? null);
      onCount(-1);
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    }
  }

  return (
    <Modal open onClose={onClose} title="Comments">
      <div className="flex h-[52dvh] flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {failed ? <p className="pt-10 text-center text-[17px] text-ink-2">Comments could not load. Close this and try again.</p>
            : !comments ? <p className="pt-10 text-center text-[17px] text-ink-2">Loading</p>
            : comments.length === 0 ? <p className="pt-10 text-center text-[17px] text-ink-2">No comments yet</p>
            : comments.map((c) => (
              <div key={c.id} className="flex gap-3 py-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-green text-[15px] font-semibold text-white">
                  {c.avatar ? <img src={c.avatar} alt="" className="h-full w-full object-cover" /> : c.author[0]?.toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] text-ink-2"><span className="font-semibold text-ink">{c.author}</span>{c.is_shop && ' · Shop'} · {timeAgo(c.created_at)}</p>
                  <p className="whitespace-pre-line break-words text-[16px] leading-snug text-ink">{c.body}</p>
                </div>
                <button type="button" onClick={() => like(c)} aria-pressed={!!c.liked} aria-label={c.liked ? 'Unlike comment' : 'Like comment'} className="flex h-11 min-w-[36px] flex-col items-center justify-center gap-0.5 text-[12px] text-ink-2"><Heart size={18} className={c.liked ? 'feed-liked' : ''} />{!!c.likes && <span>{shortCount(c.likes)}</span>}</button>
                {c.removable
                  ? <button type="button" onClick={() => void remove(c.id)} aria-label="Delete comment" className="flex h-11 w-11 items-center justify-center text-ink-2"><Trash2 size={17} /></button>
                  : <button type="button" onClick={() => signInFirst(() => onReport(c.id))} aria-label="Report comment" className="flex h-11 w-11 items-center justify-center text-ink-2"><Flag size={17} /></button>}
              </div>
            ))}
        </div>
        {user ? (
          <form onSubmit={submit} className="flex items-center gap-2 pt-3">
            <div className="app-search flex-1"><input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Add a comment" aria-label="Add a comment" enterKeyHint="send" /></div>
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#137a4c] text-white disabled:opacity-40"><ArrowUp size={22} strokeWidth={2.6} /></button>
          </form>
        ) : <button type="button" onClick={() => signInFirst(() => undefined)} className="app-button mt-3 w-full">Sign in to comment</button>}
      </div>
    </Modal>
  );
}
