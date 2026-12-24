import { ReactNode, useRef, useState } from 'react';
import { api, apiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/Toast';
import { sendPicture } from '../lib/picture';

export function useAvatar(): { choose: () => void; remove: () => Promise<void>; busy: boolean; preview: string | null; picker: ReactNode } {
  const { refresh } = useAuth();
  const { push } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  async function save(avatarUrl: string | null) {
    await api.patch('/settings/profile', { avatarUrl });
    await refresh();
  }

  async function chosen(file: File) {
    const shown = URL.createObjectURL(file);
    setPreview(shown);
    setBusy(true);
    try {
      await save(await sendPicture(file, 'avatars', 720));
      push('Profile picture saved', 'success');
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    } finally {
      setBusy(false);
      setPreview(null);
      URL.revokeObjectURL(shown);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await save(null);
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function choose() {
    if (!input.current || busy) return;
    input.current.value = '';
    input.current.click();
  }

  return {
    choose, remove, busy, preview,
    picker: <input ref={input} type="file" accept="image/*" aria-label="Choose a profile picture" className="sr-only" tabIndex={-1} onChange={(e) => { const file = e.target.files?.[0]; if (file) void chosen(file); }} />,
  };
}
