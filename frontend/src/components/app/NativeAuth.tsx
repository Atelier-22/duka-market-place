import { FormEvent, InputHTMLAttributes, ReactNode, useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { DukaMark } from '../ui/DukaLogo';
import { showLightStatusBar, syncStatusBar } from '../../lib/native';
import { UserRole } from '../../types';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> { label: string; error?: string; secret?: boolean }

function Field({ label, error, secret, ...rest }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="sign__label">{label}</label>
      <div className="relative">
        <input {...rest} id={id} type={secret ? (shown ? 'text' : 'password') : rest.type} className={`sign__input ${secret ? 'pr-20' : ''}`} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
        {secret && <button type="button" className="sign__show" onClick={() => setShown((v) => !v)} aria-pressed={shown}>{shown ? 'Hide' : 'Show'}</button>}
      </div>
      {error && <p id={`${id}-error`} className="sign__error">{error}</p>}
    </div>
  );
}

const ROLES: { value: UserRole; label: string }[] = [
  { value: 'customer', label: 'Buy' },
  { value: 'seller', label: 'Sell' },
  { value: 'shopper', label: 'Shop for others' },
];

interface NativeAuthProps {
  login: boolean;
  onSwitch: () => void;
  onLogin: (e: FormEvent) => void;
  onSignup: (e: FormEvent) => void;
  busy: boolean;
  error: string | null;
  errors: Record<string, string>;
  values: { identifier: string; password: string; fullName: string; phone: string; email: string; newPassword: string; consented: boolean; role: UserRole };
  set: { identifier: (v: string) => void; password: (v: string) => void; fullName: (v: string) => void; phone: (v: string) => void; email: (v: string) => void; newPassword: (v: string) => void; consented: (v: boolean) => void; role: (v: UserRole) => void };
  onForgot: () => void;
  children?: ReactNode;
}

export function NativeAuth({ login, onSwitch, onLogin, onSignup, busy, error, errors, values, set, onForgot, children }: NativeAuthProps) {
  const navigate = useNavigate();
  useEffect(() => {
    showLightStatusBar();
    return syncStatusBar;
  }, []);

  return (
    <div className="sign">
      <button type="button" className="sign__close" aria-label="Close" onClick={() => navigate('/', { replace: true })}><X size={24} strokeWidth={2.2} /></button>
      <div className="sign__body">
        <DukaMark size={72} variant="light" />
        <h1 className="sign__title">{login ? 'Sign in' : 'Create your account'}</h1>

        <form onSubmit={login ? onLogin : onSignup} className="sign__form" noValidate>
          {login ? (
            <>
              <Field label="Phone number or email" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" value={values.identifier} onChange={(e) => set.identifier(e.target.value)} />
              <Field label="Password" secret autoComplete="current-password" value={values.password} onChange={(e) => set.password(e.target.value)} />
              <button type="button" className="sign__link self-end" onClick={onForgot}>Forgot password?</button>
            </>
          ) : (
            <>
              <div role="radiogroup" aria-label="Account type" className="sign__roles">
                {ROLES.map((r) => <button key={r.value} type="button" role="radio" aria-checked={values.role === r.value} onClick={() => set.role(r.value)}>{r.label}</button>)}
              </div>
              <Field label="Full name" autoComplete="name" value={values.fullName} onChange={(e) => set.fullName(e.target.value)} error={errors.fullName} />
              <Field label="Phone number" type="tel" inputMode="tel" autoComplete="tel" value={values.phone} onChange={(e) => set.phone(e.target.value)} error={errors.phone} />
              <Field label="Email (optional)" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={values.email} onChange={(e) => set.email(e.target.value)} error={errors.email} />
              <Field label="Password, at least 8 characters" secret autoComplete="new-password" value={values.newPassword} onChange={(e) => set.newPassword(e.target.value)} error={errors.password} />
              <div>
                <label className="sign__consent">
                  <input type="checkbox" checked={values.consented} onChange={(e) => set.consented(e.target.checked)} />
                  <span>I agree to the <Link to="/privacy">Privacy Policy</Link> and <Link to="/terms">Terms</Link>. My name and phone number are shown to the other person on my orders.</span>
                </label>
                {errors.consent && <p className="sign__error">{errors.consent}</p>}
              </div>
            </>
          )}
          {error && <p role="alert" className="sign__error">{error}</p>}
          <button type="submit" className="sign__submit" disabled={busy}>{busy ? (login ? 'Signing in…' : 'Creating account…') : login ? 'Sign in' : 'Create account'}</button>
        </form>

        <p className="sign__swap">
          {login ? 'New to Duka?' : 'Already have an account?'}
          <button type="button" className="sign__link" onClick={onSwitch}>{login ? 'Create account' : 'Sign in'}</button>
        </p>
      </div>
      {children}
    </div>
  );
}
