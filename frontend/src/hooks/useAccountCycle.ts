import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/Toast';
import { UserRole } from '../types';

const PROFILE: Record<string, string> = { customer: '/app/settings', seller: '/seller/settings', shopper: '/shopper/settings' };
const SAY: Record<string, string> = { customer: 'You are on your main account', seller: 'You are on your selling account', shopper: 'You are on your shopping account' };
const ORDER: UserRole[] = ['customer', 'seller', 'shopper'];

export function useAccountCycle() {
  const { user, account, linkedAccounts, switchRole, switchAccount } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const busy = useRef(false);

  return async function next() {
    if (!user || busy.current) return;
    const mine = (role: UserRole) => role === 'customer' || role === user.role || (role === 'seller' ? !!account?.selling : !!account?.shopping);
    const open = ORDER.map((role) => ({ role, other: mine(role) ? undefined : linkedAccounts.find((a) => a.role === role) })).filter(({ role, other }) => mine(role) || other);
    if (open.length < 2) {
      push('You have one account. Turn on Selling or Shopping for others below to add another.', 'info');
      return;
    }
    const target = open[(open.findIndex(({ role }) => role === user.role) + 1) % open.length];
    busy.current = true;
    try {
      if (target.other) await switchAccount(target.other.id);
      else await switchRole(target.role);
      navigate(PROFILE[target.role], { replace: true });
      push(SAY[target.role], 'success');
    } catch (err) {
      push(err instanceof Error ? err.message : 'That did not work. Try again.', 'error');
    } finally {
      busy.current = false;
    }
  };
}
