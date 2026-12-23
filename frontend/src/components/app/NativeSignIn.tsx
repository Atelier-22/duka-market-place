import { FormEvent, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { showLightStatusBar, syncStatusBar } from '../../lib/native';
import { homeFor } from '../../utils/home';
import { takeReturnPath } from '../../utils/returnPath';
import { useBrandTransition } from '../ui/BrandTransition';
import { DukaMark } from '../ui/DukaLogo';
import { TextField } from './Steps';

export function NativeSignIn() {
  const { user, login } = useAuth();
  const { play } = useBrandTransition();
  const navigate = useNavigate();
  const typed = (useLocation().state as { phone?: string } | null)?.phone ?? '';
  const [identifier, setIdentifier] = useState(typed);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const leaving = useRef(false);

  useEffect(() => {
    showLightStatusBar();
    return syncStatusBar;
  }, []);

  useEffect(() => {
    if (user && !leaving.current) navigate(homeFor(user.role), { replace: true });
  }, [user, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setError('Enter your phone number and password.');
      return;
    }
    setError(null);
    setBusy(true);
    leaving.current = true;
    try {
      const me = await login(identifier.trim(), password);
      const first = me.fullName.trim().split(' ')[0];
      await play({
        label: first ? `Welcome back, ${first}` : 'Welcome back',
        task: () => {
          const next = takeReturnPath() ?? homeFor(me.role);
          if (me.askNumber) navigate('/account/number', { replace: true, state: { next } });
          else navigate(next, { replace: true });
        },
      });
    } catch (err) {
      leaving.current = false;
      setError(err instanceof Error ? err.message : 'Could not sign you in');
      setBusy(false);
    }
  }

  return (
    <div className="sign">
      <div className="sign__bar">
        <button type="button" className="sign__icon" aria-label="Close" onClick={() => navigate('/', { replace: true })}><X size={25} strokeWidth={2.1} /></button>
      </div>
      <form className="sign__step" onSubmit={submit} noValidate>
        <h1 className="sr-only">Log in to Duka</h1>
        <div className="sign__logo"><DukaMark size={64} variant="light" /></div>
        <div className="sign__stack">
          <TextField label="Phone number or email" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
          <TextField label="Password" secret focus={!!typed} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={error ?? undefined} />
          <button type="submit" className="sign__submit" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
          <button type="button" className="sign__link" onClick={() => navigate('/forgot-password', { state: { phone: identifier } })}>Forgot password?</button>
        </div>
        <div className="sign__foot"><button type="button" className="sign__outline" onClick={() => navigate('/register')}>Create new account</button></div>
      </form>
    </div>
  );
}
