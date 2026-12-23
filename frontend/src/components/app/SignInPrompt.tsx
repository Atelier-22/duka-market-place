import { Link, useLocation } from 'react-router-dom';
import { MessageCircle, Package, User } from 'lucide-react';
import { ABOUT_LINKS, AppList } from './AppList';

const COPY = [
  { match: '/app/messages', icon: MessageCircle, title: 'Your chats', body: 'Sign in to message your shopper and the stores you buy from.' },
  { match: '/app/orders', icon: Package, title: 'Your orders', body: 'Sign in to follow deliveries and see everything you have bought.' },
];

export function SignInPrompt() {
  const { pathname, search } = useLocation();
  const copy = COPY.find((c) => pathname.startsWith(c.match))
    ?? { icon: User, title: 'Your Duka account', body: 'Sign in to order, ask a shopper and follow your deliveries.' };
  const Icon = copy.icon;

  function remember() {
    try { sessionStorage.setItem('duka_return_to', pathname + search); } catch { return; }
  }

  return (
    <div className="flex min-h-[68dvh] flex-col items-center justify-center px-4 text-center">
      <span className="app-tile app-tile--green flex h-20 w-20 items-center justify-center rounded-[1.4rem]">
        <Icon size={36} strokeWidth={1.8} />
      </span>
      <h1 className="app-title mt-6">{copy.title}</h1>
      <p className="mt-2 max-w-[17rem] text-[17px] leading-snug text-ink-2">{copy.body}</p>
      <Link to="/login" onClick={remember} className="app-button mt-8 w-full max-w-xs">Sign in</Link>
      <Link to="/register?role=customer" onClick={remember} className="mt-1 flex min-h-[50px] items-center text-[17px] font-medium text-brand-green">Create account</Link>
      {copy.icon === User && <div className="mt-8 w-full"><AppList label="About Duka" items={ABOUT_LINKS} /></div>}
    </div>
  );
}
