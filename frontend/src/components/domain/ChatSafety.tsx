import { useState } from 'react';
import { Ban, Flag } from 'lucide-react';
import { api, apiErrorMessage } from '../../services/api';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';
import { useToast } from '../ui/Toast';

const REASONS = [
  { id: 'harassment', label: 'Harassment or threats' },
  { id: 'scam', label: 'Scam or fraud' },
  { id: 'offensive', label: 'Offensive or sexual content' },
  { id: 'spam', label: 'Spam' },
  { id: 'other', label: 'Something else' },
];

interface ChatSafetyProps {
  open: boolean;
  onClose: () => void;
  orderId: string;
  name: string;
  blocked: boolean;
  onBlockedChange: (blocked: boolean) => void;
}

export function ChatSafety({ open, onClose, orderId, name, blocked, onBlockedChange }: ChatSafetyProps) {
  const { push } = useToast();
  const [view, setView] = useState<'menu' | 'report' | 'block'>('menu');
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  function close() {
    if (busy) return;
    setView('menu');
    setReason('');
    setDetails('');
    onClose();
  }

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      push(done, 'success');
      setView('menu');
      setReason('');
      setDetails('');
      onClose();
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const block = () => run(async () => {
    await api.post('/safety/blocks', { orderId });
    onBlockedChange(true);
  }, `${name} is blocked`);
  const unblock = () => run(async () => {
    await api.delete(`/safety/blocks/${orderId}`);
    onBlockedChange(false);
  }, `${name} is unblocked`);
  const report = () => run(() => api.post('/safety/reports', { orderId, reason, details: details.trim() || undefined }), 'Report sent. Duka will look at this chat.');

  const row = 'flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-base font-medium text-ink disabled:opacity-50';
  const title = view === 'report' ? `Report ${name}` : view === 'block' ? `Block ${name}?` : 'Chat options';

  return (
    <Modal open={open} onClose={close} title={title}>
      {view === 'menu' && (
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
          <button type="button" className={row} onClick={() => setView('report')}><Flag size={18} className="text-brand-red" /> Report {name}</button>
          <button type="button" className={row} disabled={busy} onClick={() => (blocked ? void unblock() : setView('block'))}><Ban size={18} className="text-brand-red" /> {blocked ? 'Unblock' : 'Block'} {name}</button>
        </div>
      )}
      {view === 'block' && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-2">Neither of you can send messages in this chat, and they cannot make new offers to you. Your order stays open. If you need to end it, open the order.</p>
          <button type="button" disabled={busy} onClick={() => void block()} className="min-h-[50px] rounded-2xl bg-brand-red px-4 text-base font-semibold text-white disabled:opacity-50">Block</button>
          <Button type="button" variant="secondary" onClick={() => setView('menu')} disabled={busy}>Cancel</Button>
        </div>
      )}
      {view === 'report' && (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void report(); }}>
          <fieldset className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
            <legend className="sr-only">What is wrong?</legend>
            {REASONS.map((r) => (
              <label key={r.id} className={`${row} cursor-pointer`}>
                <input type="radio" name="reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} className="h-5 w-5 accent-[rgb(var(--brand-green))]" />
                {r.label}
              </label>
            ))}
          </fieldset>
          <Textarea label="What happened? (optional)" rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
          <p className="text-caption text-ink-2">Duka's team can read this chat to check the report. {name} is not told who reported them.</p>
          <Button type="submit" fullWidth disabled={busy || !reason}>{busy ? 'Sending…' : 'Send report'}</Button>
        </form>
      )}
    </Modal>
  );
}
