import { useState } from 'react';
import { Camera, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAvatar } from '../../hooks/useAvatar';

export function AvatarEditor({ size = 112, canRemove = false }: { size?: number; canRemove?: boolean }) {
  const { user } = useAuth();
  const { choose, remove, busy, preview, picker } = useAvatar();
  const [broken, setBroken] = useState<string | null>(null);
  if (!user) return null;
  const wanted = preview ?? user.avatarUrl;
  const photo = wanted === broken ? null : wanted;
  const initials = user.fullName.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');

  return (
    <div className="flex flex-col items-center">
      <button type="button" onClick={choose} disabled={busy} aria-label={photo ? 'Change your profile picture' : 'Add a profile picture'} className="avatar-editor app-press" style={{ width: size, height: size }}>
        {photo
          ? <img src={photo} alt="" onError={() => setBroken(photo)} className="h-full w-full rounded-full object-cover" />
          : <span className="flex h-full w-full items-center justify-center rounded-full bg-brand-green font-semibold text-white" style={{ fontSize: size * 0.36 }}>{initials}</span>}
        {busy && <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white" role="status" aria-label="Saving your picture"><Loader2 size={28} className="animate-spin" aria-hidden /></span>}
        <span className="avatar-editor__badge" aria-hidden><Camera size={17} strokeWidth={2.2} /></span>
      </button>
      {canRemove && user.avatarUrl && !busy && <button type="button" onClick={() => void remove()} className="mt-2 min-h-[44px] px-3 text-sm font-medium text-ink-2">Remove picture</button>}
      {picker}
    </div>
  );
}
