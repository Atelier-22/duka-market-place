import { FormEvent, InputHTMLAttributes, ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { ArrowLeft, X } from 'lucide-react';
import { showLightStatusBar, syncStatusBar } from '../../lib/native';
import { api, apiErrorMessage } from '../../services/api';

type Motion = 'forward' | 'back' | 'still';

export function useSteps<T extends string>(first: T) {
  const [params] = useSearchParams();
  const { key, state } = useLocation();
  const navigate = useNavigate();
  const type = useNavigationType();
  const arrow = useRef(false);
  const seen = useRef(key);
  const motion = useRef<Motion>('still');
  const step = (params.get('step') as T | null) ?? first;

  if (seen.current !== key) {
    seen.current = key;
    motion.current = type !== 'POP' ? (arrow.current ? 'back' : 'forward') : arrow.current ? 'back' : 'still';
    arrow.current = false;
  }

  const go = useCallback((next: T, replace = false) => navigate({ search: next === first ? '' : `?step=${next}` }, { replace, state }), [navigate, first, state]);
  const back = useCallback((to?: T) => {
    arrow.current = true;
    if (to) go(to, true);
    else navigate(-1);
  }, [navigate, go]);

  return { step, motion: motion.current, go, back };
}

interface StepScreenProps {
  name: string;
  motion?: Motion;
  title: string;
  text?: ReactNode;
  onBack?: () => void;
  onClose?: () => void;
  onSubmit?: () => void;
  children: ReactNode;
  foot?: ReactNode;
}

export function StepScreen({ name, motion = 'still', title, text, onBack, onClose, onSubmit, children, foot }: StepScreenProps) {
  useEffect(() => {
    showLightStatusBar();
    return syncStatusBar;
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit?.();
  }

  return (
    <div className="sign">
      <div className="sign__bar">
        {onBack && <button type="button" className="sign__icon" aria-label="Back" onClick={onBack}><ArrowLeft size={25} strokeWidth={2.1} /></button>}
        {onClose && <button type="button" className="sign__icon" aria-label="Close" onClick={onClose}><X size={25} strokeWidth={2.1} /></button>}
      </div>
      <form key={name} className={`sign__step sign__step--${motion}`} onSubmit={submit} noValidate>
        <h1 className="sign__title">{title}</h1>
        {text && <p className="sign__text">{text}</p>}
        <div className="sign__stack">{children}</div>
        {foot && <div className="sign__foot">{foot}</div>}
      </form>
    </div>
  );
}

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> { label: string; error?: ReactNode; hint?: string; secret?: boolean; focus?: boolean }

export function TextField({ label, error, hint, secret, focus, className = '', ...rest }: TextFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (focus) input.current?.focus({ preventScroll: true });
  }, [focus]);

  return (
    <div>
      <div className="sign__field" data-invalid={error ? '' : undefined}>
        <input
          {...rest}
          ref={input}
          id={id}
          type={secret ? (shown ? 'text' : 'password') : rest.type ?? 'text'}
          placeholder=" "
          className={`sign__input ${secret ? 'sign__input--secret' : ''} ${className}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-note` : undefined}
        />
        <label htmlFor={id} className="sign__label">{label}</label>
        {secret && <button type="button" className="sign__show" onClick={() => setShown((v) => !v)} aria-pressed={shown}>{shown ? 'Hide' : 'Show'}</button>}
      </div>
      {error ? <div id={`${id}-note`} role="alert" className="sign__error">{error}</div> : hint && <p id={`${id}-note`} className="sign__hint">{hint}</p>}
    </div>
  );
}

interface CodeRequest { path: string; body: Record<string, unknown> }
type Sent = 'sent' | 'waiting' | 'failed';

const identity = ({ path, body }: CodeRequest) => JSON.stringify([path, body.phone, body.accountId]);

export function useCode() {
  const [request, setRequest] = useState<CodeRequest | null>(null);
  const [testCode, setTestCode] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) {
      setHeld(false);
      return;
    }
    const t = window.setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function send(next: CodeRequest): Promise<{ result: Sent; status?: number }> {
    if (wait > 0 && request && identity(request) === identity(next)) return { result: 'sent' };
    setBusy(true);
    setError(null);
    try {
      const res = await api.post(next.path, next.body);
      setRequest(next);
      setTestCode(res.data.pretendCode ?? null);
      setWait(res.data.resendIn ?? 60);
      setHeld(false);
      return { result: 'sent' };
    } catch (err) {
      const response = (err as { response?: { status?: number; data?: { retryAfter?: number } } }).response;
      const retry = response?.data?.retryAfter;
      if (retry && retry <= 60) {
        setWait(retry);
        setHeld(true);
        return { result: 'waiting', status: response?.status };
      }
      setError(apiErrorMessage(err));
      return { result: 'failed', status: response?.status };
    } finally {
      setBusy(false);
    }
  }

  return { testCode, wait, held, busy, error, send, clear: () => setError(null), resend: () => (request ? send(request) : Promise.resolve({ result: 'failed' as Sent })) };
}

export type CodeState = ReturnType<typeof useCode>;

export function sendLabel(code: CodeState, label: string): string {
  if (code.busy) return 'Sending…';
  return code.held ? `Next code in ${code.wait}s` : label;
}

interface CodeEntryProps { code: CodeState; onCode: (digits: string) => Promise<void> | void; onRetry?: () => void; first?: string | null }

export function CodeEntry({ code, onCode, onRetry, first = null }: CodeEntryProps) {
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(first);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  async function change(value: string) {
    const next = value.replace(/\D/g, '').slice(0, 6);
    setDigits(next);
    if (next) setError(null);
    if (next.length !== 6 || busy) return;
    setBusy(true);
    try {
      await onCode(next);
    } catch (err) {
      if (!alive.current) return;
      setError(apiErrorMessage(err));
      setDigits('');
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const resend = onRetry ?? (() => void code.resend());

  return (
    <>
      <TextField
        label="6 digit code"
        focus
        inputMode="numeric"
        autoComplete="one-time-code"
        className="sign__input--code"
        value={digits}
        readOnly={busy}
        aria-busy={busy}
        onChange={(e) => void change(e.target.value)}
        error={error ?? code.error ?? undefined}
      />
      {code.testCode && <p className="sign__test">Test app, no SMS is sent. Your code is <strong>{code.testCode}</strong></p>}
      <button type="button" className="sign__link" disabled={busy || code.wait > 0 || code.busy} onClick={() => { setError(null); resend(); }}>
        {busy ? 'Checking the code…' : code.busy ? 'Sending…' : code.wait > 0 ? `Send a new code in ${code.wait}s` : 'Send a new code'}
      </button>
    </>
  );
}

export function phoneProblem(phone: string): string | null {
  const digits = phone.replace(/\D/g, '').length;
  return digits < 9 || digits > 15 ? 'Enter your full phone number, like 0700 123 456.' : null;
}
