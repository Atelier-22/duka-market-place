import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, HelpCircle, LucideIcon, ScrollText, ShieldCheck, Store } from 'lucide-react';

export type Tone = 'green' | 'blue' | 'indigo' | 'red' | 'orange' | 'pink' | 'teal';

export interface AppListItem { to: string; label: string; icon: LucideIcon; tone: Tone; badge?: number }

export const ABOUT_LINKS: AppListItem[] = [
  { to: '/sell', label: 'Sell on Duka', icon: Store, tone: 'orange' },
  { to: '/help', label: 'Help', icon: HelpCircle, tone: 'indigo' },
  { to: '/privacy', label: 'Privacy Policy', icon: ShieldCheck, tone: 'green' },
  { to: '/terms', label: 'Terms', icon: ScrollText, tone: 'blue' },
];

export function AppList({ label, items, children }: { label: string; items: AppListItem[]; children?: ReactNode }) {
  return (
    <nav className="app-group text-left" aria-label={label}>
      {items.map(({ to, label: text, icon: Icon, tone, badge }) => (
        <Link key={to} to={to} className="app-row">
          <span className={`app-tile app-tile--${tone} flex h-8 w-8 items-center justify-center rounded-[0.6rem]`}><Icon size={17} /></span>
          <span className="min-w-0 flex-1 truncate">{text}</span>
          {!!badge && <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-red px-1.5 text-[13px] font-semibold text-white">{badge > 99 ? '99+' : badge}</span>}
          <ChevronRight size={18} className="text-ink-3" aria-hidden />
        </Link>
      ))}
      {children}
    </nav>
  );
}
