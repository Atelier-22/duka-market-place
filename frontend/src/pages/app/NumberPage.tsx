import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { CodeEntry, StepScreen, TextField, phoneProblem, sendLabel, useCode, useSteps } from '../../components/app/Steps';
import { useToast } from '../../components/ui/Toast';

type Step = 'start' | 'number' | 'password' | 'code';

export function NumberPage() {
  const { user, account, refresh } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const state = useLocation().state as { next?: string; change?: boolean } | null;
  const { step, motion, go, back } = useSteps<Step>('start');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(false);
  const depth = useRef(0);
  const code = useCode();
  const lost = !!account?.phoneLost;
  const direct = !!state?.change || lost;
  const current = step === 'start' && direct ? 'number' : step;

  const leave = () => (state?.next ? navigate(state.next, { replace: true }) : navigate(-1 - depth.current));

  useEffect(() => {
    depth.current = ['start', 'number', 'password', 'code'].indexOf(step);
    if (direct && depth.current > 0) depth.current -= 1;
    if ((step === 'password' && !phone) || (step === 'code' && !password)) go('start', true);
  }, [step]);

  useEffect(() => {
    if (asked.current || current !== 'start' || !account) return;
    asked.current = true;
    if (!account.codes || account.phoneConfirmed) leave();
    else void code.send({ path: '/auth/phone/code', body: {} });
  });

  async function confirm(digits: string, changed: boolean) {
    const res = await api.post('/auth/phone/confirm', { code: digits, ...(changed ? { phone: phone.trim() } : {}) });
    await refresh();
    push('Your number is confirmed', 'success');
    if (res.data.account.otherAccounts > 0) navigate('/account/join', { replace: true, state: { next: state?.next } });
    else leave();
  }

  const sendNew = () => code.send({ path: '/auth/phone/code', body: { phone: phone.trim(), password } });

  async function send() {
    if (!password) {
      setError('Enter your Duka password.');
      return;
    }
    const sent = await sendNew();
    if (sent.result === 'sent') go('code');
  }

  const later = <button type="button" className="sign__link" onClick={leave}>Not now</button>;
  const screen = { name: current, motion };

  if (current === 'number') {
    const text = lost
      ? <>Another person confirmed <strong>{user?.phone}</strong>. Enter the number you use yourself.</>
      : account && !account.codes
        ? 'Codes by SMS are not available yet. Message Duka support to change your number.'
        : 'We will send a code to this number to check it is yours.';
    return (
      <StepScreen
        {...screen}
        title={lost ? 'Add your own number' : 'What’s your phone number?'}
        text={text}
        onBack={step === 'start' ? undefined : () => back()}
        onClose={step === 'start' ? leave : undefined}
        foot={state?.next && later}
        onSubmit={() => {
          const problem = phoneProblem(phone);
          if (problem) setError(problem);
          else go('password');
        }}
      >
        <TextField label="Phone number" type="tel" focus inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setError(null); code.clear(); }} error={error ?? undefined} />
        <button type="submit" className="sign__submit" disabled={!!account && !account.codes}>Next</button>
      </StepScreen>
    );
  }

  if (current === 'password') {
    return (
      <StepScreen {...screen} title="Enter your password" text="We check it is you before your number changes." onBack={() => back()} onSubmit={() => { if (!code.busy && !code.held) void send(); }}>
        <TextField label="Duka password" secret focus autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); code.clear(); }} error={error ?? code.error ?? undefined} />
        <button type="submit" className="sign__submit" disabled={code.busy || code.held}>{sendLabel(code, 'Send code')}</button>
      </StepScreen>
    );
  }

  const changed = current === 'code';
  const target = changed ? phone.trim() : user?.phone;
  return (
    <StepScreen
      {...screen}
      title={changed ? 'Enter the code' : 'Confirm your number'}
      text={code.busy ? 'Sending a code to your number…' : code.error ? <>We could not send a code to <strong>{target}</strong>.</> : code.held && !changed ? <>We sent a code to <strong>{target}</strong> a moment ago.</> : <>We sent a code to <strong>{target}</strong>.</>}
      onBack={changed ? () => back() : undefined}
      onClose={changed ? undefined : leave}
      foot={state?.next && later}
    >
      <CodeEntry key={current} code={code} onCode={(digits) => confirm(digits, changed)} onRetry={() => void (changed ? sendNew() : code.send({ path: '/auth/phone/code', body: {} }))} />
      {!changed && <button type="button" className="sign__link" onClick={() => { code.clear(); go('number'); }}>That’s not my number</button>}
    </StepScreen>
  );
}
