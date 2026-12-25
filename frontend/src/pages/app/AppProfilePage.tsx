import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell, Boxes, ChevronRight, CircleHelp, Clapperboard, Download, Eye, KeyRound, LucideIcon, MapPin, Megaphone, MessageCircle, MonitorSmartphone,
  Package, Palette, Search, ShieldAlert, ShieldCheck, ShoppingBag, SlidersHorizontal, Sparkles, StickyNote, Store, Truck, User, Wallet,
} from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { eclipseOn } from '../../lib/eclipse';
import { suggestionsOn } from '../../lib/interest';
import { soundOn } from '../../lib/sound';
import { useAuth } from '../../context/AuthContext';
import { useSignOut } from '../../hooks/useSignOut';
import { useConversations } from '../../hooks/useConversations';
import { ABOUT_LINKS, AppList, Tone } from '../../components/app/AppList';
import { useAppMenu } from '../../components/app/menu';
import { AvatarEditor } from '../../components/domain/AvatarEditor';
import { AccountUses } from '../../components/app/AccountUses';

const TONES: Tone[] = ['green', 'blue', 'orange', 'indigo', 'pink', 'teal', 'red'];

interface SettingsSection { id: string; label: string; icon: LucideIcon; items: { id: string; label: string; description: string; keywords: string }[] }

const LOOKS: Record<string, [LucideIcon, Tone]> = {
  personal: [User, 'green'], security: [KeyRound, 'orange'], addresses: [MapPin, 'green'], location: [MapPin, 'teal'],
  'store-profile': [Store, 'orange'], verification: [ShieldCheck, 'green'], 'seller-orders': [Package, 'green'], 'seller-inventory': [Boxes, 'teal'],
  'seller-payout': [Wallet, 'orange'], 'payment-methods': [Wallet, 'orange'], delivery: [Truck, 'green'], instructions: [StickyNote, 'pink'],
  'notify-orders': [Bell, 'orange'], 'notify-seller': [Bell, 'orange'], 'notify-stores': [Store, 'green'], 'notify-promotions': [Megaphone, 'pink'],
  'notify-security': [ShieldAlert, 'indigo'], appearance: [Palette, 'orange'], videos: [Clapperboard, 'green'], suggestions: [Sparkles, 'orange'],
  shopping: [ShoppingBag, 'green'], privacy: [Download, 'green'], devices: [MonitorSmartphone, 'indigo'], permissions: [Eye, 'teal'],
  'help-center': [CircleHelp, 'green'], contact: [MessageCircle, 'orange'],
};

export function AppProfilePage({ base, sections, canDelete }: { base: string; sections: SettingsSection[]; canDelete: boolean }) {
  const { preferences } = usePreferences();
  const [search, setSearch] = useState('');
  const { user } = useAuth();
  const { totalUnread } = useConversations(!!user);
  const signOut = useSignOut();
  const menu = useAppMenu();
  if (!user) return null;

  const onOff = (on: boolean) => (on ? 'On' : 'Off');
  const values: Record<string, string> = {
    appearance: preferences.theme === 'dark' && eclipseOn() ? 'Eclipse' : { system: 'System', light: 'Light', dark: 'Dark' }[preferences.theme],
    videos: soundOn() ? 'Sound on' : 'Sound off',
    suggestions: onOff(suggestionsOn()),
    location: onOff(preferences.share_location),
    'notify-stores': onOff(preferences.notify_store_updates),
    'notify-promotions': onOff(preferences.notify_marketing),
    'notify-security': onOff(preferences.notify_security),
    ...(preferences.default_city ? { shopping: preferences.default_city } : {}),
  };
  const words = search.trim().toLowerCase();
  const shown = words
    ? sections.map((s) => ({ ...s, items: s.items.filter((i) => `${i.label} ${i.description} ${i.keywords} ${s.label}`.toLowerCase().includes(words)) })).filter((s) => s.items.length > 0)
    : sections;
  const wantsDelete = canDelete && (!words || 'delete remove close account'.includes(words));

  return (
    <div className="flex flex-col gap-7">
      <header className="flex flex-col items-center text-center">
        <AvatarEditor />
        <h1 className="app-title mt-4 max-w-full truncate !text-[28px]">{user.fullName}</h1>
        <p className="mt-1 text-[17px] text-ink-2">{user.phone}</p>
        {user.email && <p className="max-w-full truncate text-[15px] text-ink-2">{user.email}</p>}
        <Link to={`${base}/personal`} className="glass app-press mt-4 inline-flex min-h-[44px] items-center rounded-full px-6 text-[15px] font-semibold text-ink">Edit profile</Link>
      </header>

      <label className="app-group flex min-h-[48px] items-center gap-3 px-4">
        <Search size={18} className="shrink-0 text-ink-2" aria-hidden />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search settings" aria-label="Search settings" className="min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-ink-2" />
      </label>

      {!words && <AccountUses />}

      {!words && menu.length > 0 && (
        <AppList
          label="Menu"
          items={menu.map((item, i) => ({ to: item.to, label: item.label, icon: item.icon, tone: TONES[i % TONES.length], badge: item.badge === 'messages' ? totalUnread : 0 }))}
        />
      )}

      {shown.map((section) => (
        <section key={section.id}>
          <h2 className="mb-2 px-4 text-[15px] font-semibold text-ink-2">{section.label}</h2>
          <nav className="app-group" aria-label={section.label}>
            {section.items.map((item) => {
              const [Icon, tone] = LOOKS[item.id] ?? [SlidersHorizontal, 'green'];
              return (
                <Link key={item.id} to={item.id === 'devices' ? '/account/devices' : `${base}/${item.id}`} className="app-row">
                  <span className={`app-tile app-tile--${tone} flex h-8 w-8 shrink-0 items-center justify-center rounded-[0.6rem]`}><Icon size={17} aria-hidden /></span>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {values[item.id] && <span className="shrink-0 text-[15px] text-ink-2">{values[item.id]}</span>}
                  <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
                </Link>
              );
            })}
          </nav>
        </section>
      ))}

      {words && shown.length === 0 && !wantsDelete && <p className="py-6 text-center text-[17px] text-ink-2">No setting matches “{search.trim()}”.</p>}
      {!words && <AppList label="About Duka" items={ABOUT_LINKS.filter((link) => link.to !== '/sell' || user.role === 'customer')} />}
      {!words && <button type="button" onClick={() => void signOut()} className="app-group app-row justify-center font-semibold !text-brand-red">Log out</button>}
      {wantsDelete && <Link to={`${base}/delete-account`} className="app-group app-row justify-center font-semibold !text-brand-red">Delete account</Link>}
      {import.meta.env.VITE_APP_VERSION && <p className="text-center text-[13px] text-ink-2">Duka {import.meta.env.VITE_APP_VERSION}</p>}
    </div>
  );
}
