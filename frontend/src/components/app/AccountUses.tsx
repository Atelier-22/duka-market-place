import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronRight, Link2, LucideIcon, ShieldCheck, ShoppingBasket, Store } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import { homeFor } from '../../utils/home';
import { useToast } from '../ui/Toast';
import { AppList, Tone } from './AppList';

interface Use { role: UserRole; label: string; start: string; icon: LucideIcon; tone: Tone }

const USES: Use[] = [
  { role: 'seller', label: 'Selling', start: 'Start selling', icon: Store, tone: 'orange' },
  { role: 'shopper', label: 'Shopping for others', start: 'Earn as a shopper', icon: ShoppingBasket, tone: 'blue' },
];

export function AccountUses() {
  const { user, account, linkedAccounts, switchRole, switchAccount } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<UserRole | null>(null);
  if (!user) return null;

  const mine = (role: UserRole) => role === user.role || role === 'customer' || (role === 'seller' ? !!account?.selling : !!account?.shopping);
  const separate = (role: UserRole) => (mine(role) ? undefined : linkedAccounts.find((a) => a.role === role));

  async function open(tapped: UserRole) {
    const role = tapped === user!.role ? 'customer' : tapped;
    const other = separate(role);
    const starting = !mine(role) && !other;
    setBusy(tapped);
    try {
      if (other) await switchAccount(other.id);
      else await switchRole(role);
      navigate(starting && role === 'shopper' ? '/shopper/verification' : homeFor(role));
    } catch (err) {
      push(err instanceof Error ? err.message : 'That did not work. Try again.', 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {account?.codes && !account.phoneConfirmed && (
        <AppList label="Your number" items={[{ to: '/account/number', label: account.phoneLost ? 'Add your own number' : 'Confirm your number', icon: ShieldCheck, tone: 'red' }]} />
      )}
      {account?.codes && account.otherAccounts > 0 && (
        <AppList label="Other accounts" items={[{ to: '/account/join', label: 'Join your other account', icon: Link2, tone: 'indigo' }]} />
      )}
      <section>
        <h2 className="mb-2 px-4 text-[15px] font-semibold text-ink-2">Use Duka for</h2>
        <div className="app-group">
          {USES.map(({ role, label, start, icon: Icon, tone }) => {
            const current = role === user.role;
            return (
              <button key={role} type="button" className="app-row w-full text-left" aria-pressed={current} disabled={busy !== null} onClick={() => void open(role)}>
                <span className={`app-tile app-tile--${tone} flex h-8 w-8 items-center justify-center rounded-[0.6rem]`}><Icon size={17} aria-hidden /></span>
                <span className="min-w-0 flex-1 truncate">{busy === role ? (current ? 'Closing…' : 'Opening…') : mine(role) || separate(role) ? label : start}</span>
                {current ? <Check size={20} strokeWidth={2.4} className="text-brand-green" aria-hidden /> : <ChevronRight size={18} className="text-ink-3" aria-hidden />}
              </button>
            );
          })}
        </div>
        <p className="mt-2 px-4 text-[13px] text-ink-2">You can always buy, whichever one you use. Double tap Profile to change between them.</p>
      </section>
    </>
  );
}
