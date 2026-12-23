import { Link } from 'react-router-dom';
import { ChevronRight, LucideIcon } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSignOut } from '../../hooks/useSignOut';
import { useConversations } from '../../hooks/useConversations';
import { ABOUT_LINKS, AppList, Tone } from '../../components/app/AppList';
import { useAppMenu } from '../../components/app/menu';
import { AccountUses } from '../../components/app/AccountUses';

const TONES: Tone[] = ['green', 'blue', 'orange', 'indigo', 'pink', 'teal', 'red'];

interface SettingsSection { id: string; label: string; icon: LucideIcon; items: { id: string; label: string }[] }

export function AppProfilePage({ base, sections }: { base: string; sections: SettingsSection[] }) {
  const { user } = useAuth();
  const { totalUnread } = useConversations(!!user);
  const signOut = useSignOut();
  const menu = useAppMenu();
  if (!user) return null;

  const initials = user.fullName.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');

  return (
    <div className="flex flex-col gap-7">
      <header className="flex flex-col items-center text-center">
        <Link to={`${base}/personal`} aria-label="Edit your profile" className="app-press">
          {user.avatarUrl
            ? <img src={user.avatarUrl} alt="" className="h-28 w-28 rounded-full object-cover" />
            : <span className="app-tile app-tile--green flex h-28 w-28 items-center justify-center rounded-full text-[40px] font-semibold">{initials}</span>}
        </Link>
        <h1 className="app-title mt-4 max-w-full truncate !text-[28px]">{user.fullName}</h1>
        <p className="mt-1 text-[17px] text-ink-2">{user.phone}</p>
        {user.email && <p className="max-w-full truncate text-[15px] text-ink-2">{user.email}</p>}
        <Link to={`${base}/personal`} className="glass app-press mt-4 inline-flex min-h-[44px] items-center rounded-full px-6 text-[15px] font-semibold text-ink">Edit profile</Link>
      </header>

      <AccountUses />

      {menu.length > 0 && (
        <AppList
          label="Menu"
          items={menu.map((item, i) => ({ to: item.to, label: item.label, icon: item.icon, tone: TONES[i % TONES.length], badge: item.badge === 'messages' ? totalUnread : 0 }))}
        />
      )}

      {sections.map((section) => (
        <section key={section.id}>
          <h2 className="mb-2 px-4 text-[15px] font-semibold text-ink-2">{section.label}</h2>
          <nav className="app-group" aria-label={section.label}>
            {section.items.map((item) => (
              <Link key={item.id} to={item.id === 'devices' ? '/account/devices' : `${base}/${item.id}`} className="app-row">
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <ChevronRight size={18} className="text-ink-3" aria-hidden />
              </Link>
            ))}
          </nav>
        </section>
      ))}

      <AppList label="About Duka" items={ABOUT_LINKS.filter((link) => link.to !== '/sell' || user.role === 'customer')} />
      <button type="button" onClick={() => void signOut()} className="app-group app-row justify-center font-semibold !text-brand-red">Log out</button>
      {import.meta.env.VITE_APP_VERSION && <p className="text-center text-[13px] text-ink-2">Duka {import.meta.env.VITE_APP_VERSION}</p>}
    </div>
  );
}
