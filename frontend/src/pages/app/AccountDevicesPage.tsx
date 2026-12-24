import { useCallback, useEffect, useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { api, apiErrorMessage } from '../../services/api';
import { useRefresh } from '../../lib/refresh';
import { useSignOut } from '../../hooks/useSignOut';
import { useToast } from '../../components/ui/Toast';
import { isNativeApp } from '../../lib/native';

interface Session { id: string; device: string; startedAt: string; lastUsedAt: string; current: boolean }

const row = isNativeApp ? 'app-row' : 'flex min-h-[60px] items-center gap-3 px-4 py-2 text-ink';
const group = isNativeApp ? 'app-group' : 'overflow-hidden rounded-2xl border border-line divide-y divide-line';
const button = isNativeApp ? 'app-group app-row justify-center font-semibold !text-brand-red' : 'min-h-[48px] rounded-2xl border border-line px-4 text-sm font-semibold text-brand-red hover:bg-surface-2';

function when(value: string): string {
  const hours = Math.floor((Date.now() - new Date(value).getTime()) / 3_600_000);
  if (hours < 1) return 'Used in the last hour';
  if (hours < 24) return `Used ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  return `Used ${new Date(value).toLocaleDateString('en-UG', { day: 'numeric', month: 'long' })}`;
}

export function DeviceList() {
  const { push } = useToast();
  const signOut = useSignOut();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await api.get('/auth/sessions');
    setSessions(res.data.sessions);
  }, []);
  useRefresh(load);
  useEffect(() => { load().catch((err) => push(apiErrorMessage(err), 'error')); }, [load, push]);

  async function act(run: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await run();
      await load();
      push(message, 'success');
    } catch (err) {
      push(apiErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function everywhere() {
    setBusy(true);
    try {
      await api.post('/auth/sessions/end-all', { includeThis: true });
      await signOut();
    } catch (err) {
      setBusy(false);
      push(apiErrorMessage(err), 'error');
    }
  }

  const others = sessions?.filter((s) => !s.current) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className={group} aria-busy={!sessions}>
        {sessions?.map((s) => (
          <div key={s.id} className={row}>
            <span className="app-tile app-tile--green flex h-9 w-9 shrink-0 items-center justify-center rounded-[0.6rem]">
              {/iPhone|iPad|Android/.test(s.device) ? <Smartphone size={18} aria-hidden /> : <Monitor size={18} aria-hidden />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{s.device}</span>
              <span className="block text-[15px] text-ink-2">{s.current ? 'This device' : when(s.lastUsedAt)}</span>
            </span>
            {!s.current && (
              <button type="button" disabled={busy} className="min-h-[44px] shrink-0 pl-3 text-[15px] font-semibold text-brand-red" onClick={() => void act(() => api.delete(`/auth/sessions/${s.id}`), 'Device signed out')}>Sign out</button>
            )}
          </div>
        ))}
      </div>
      {others.length > 0 && (
        <button type="button" disabled={busy} className={button} onClick={() => void act(() => api.post('/auth/sessions/end-all', {}), 'All other devices are signed out')}>
          Sign out all other devices
        </button>
      )}
      <button type="button" disabled={busy} className={button} onClick={() => void everywhere()}>Sign out everywhere</button>
    </div>
  );
}

export function AccountDevicesPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="app-title">Devices</h1>
      <DeviceList />
    </div>
  );
}
