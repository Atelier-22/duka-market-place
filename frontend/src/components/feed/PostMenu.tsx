import { useState } from 'react';
import { EyeOff, Flag, Trash2 } from 'lucide-react';
import { api, apiErrorMessage } from '../../services/api';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { FeedPost } from './types';

const REASONS = [
  { id: 'scam', label: 'Scam or fake item' },
  { id: 'offensive', label: 'Offensive or sexual content' },
  { id: 'harassment', label: 'Harassment or threats' },
  { id: 'spam', label: 'Spam' },
  { id: 'other', label: 'Something else' },
];

interface Props { post: FeedPost; commentId?: string; open: boolean; onClose: () => void; onGone: (what: 'post' | 'store') => void }

export function PostMenu({ post, commentId, open, onClose, onGone }: Props) {
  const { push } = useToast();
  const [view, setView] = useState<'menu' | 'report'>('menu');
  const [busy, setBusy] = useState(false);
  const reporting = view === 'report' || !!commentId;

  function close() {
    setView('menu');
    onClose();
  }

  async function run(action: () => Promise<unknown>, done: string, gone?: 'post' | 'store') {
    setBusy(true);
    try {
      await action();
      push(done, 'success');
      close();
      if (gone) onGone(gone);
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const row = 'flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-[17px] font-medium text-ink disabled:opacity-50';
  return (
    <Modal open={open} onClose={close} title={reporting ? 'What is wrong?' : post.store.name}>
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
        {reporting ? REASONS.map((r) => (
          <button key={r.id} type="button" className={row} disabled={busy} onClick={() => void run(() => api.post(`/feed/posts/${post.id}/report`, { reason: r.id, commentId }), 'Report sent. Duka will look at it.')}>{r.label}</button>
        )) : post.mine ? (
          <button type="button" className={`${row} !text-brand-red`} disabled={busy} onClick={() => void run(() => api.delete(`/feed/posts/${post.id}`), 'Deleted', 'post')}><Trash2 size={19} /> Delete</button>
        ) : (
          <>
            <button type="button" className={`${row} !text-brand-red`} onClick={() => setView('report')}><Flag size={19} /> Report</button>
            <button type="button" className={row} disabled={busy} onClick={() => void run(() => api.post(`/feed/posts/${post.id}/hide-store`), 'Hidden. Follow the shop to see it again.', 'store')}><EyeOff size={19} /> Hide this shop</button>
          </>
        )}
      </div>
    </Modal>
  );
}
