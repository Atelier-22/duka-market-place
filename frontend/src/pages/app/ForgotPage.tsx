import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api, apiErrorMessage } from '../../services/api';
import { BRAND } from '../../config/brand';
import { homeFor } from '../../utils/home';
import { CodeEntry, StepScreen, TextField, phoneProblem, sendLabel, useCode, useSteps } from '../../components/app/Steps';

type Step = 'phone' | 'code' | 'password';

export function ForgotPage() {
  const { adopt } = useAuth();
  const navigate = useNavigate();
  const typed = (useLocation().state as { phone?: string } | null)?.phone ?? '';
  const { step, motion, go, back } = useSteps<Step>('phone');
  const [phone, setPhone] = useState(typed.includes('@') ? '' : typed);
  const [digits, setDigits] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [codes, setCodes] = useState(true);
  const [busy, setBusy] = useState(false);
  const code = useCode();
  const support = `https://wa.me/${BRAND.supportPhone.replace(/[^\d]/g, '')}?text=${encodeURIComponent('Hi Duka, I cannot get into my account.')}`;

  useEffect(() => {
    api.get('/auth/options').then((r) => setCodes(!!r.data.codes)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if ((step === 'code' && !phone) || (step === 'password' && !digits)) go('phone', true);
  }, [step]);

  const send = () => code.send({ path: '/auth/reset/code', body: { phone: phone.trim() } });

  async function reset() {
    if (password.length < 8) {
      setError('Your password needs at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.post('/auth/reset', { phone: phone.trim(), code: digits, newPassword: password });
      adopt(res.data);
      navigate(homeFor(res.data.user.role), { replace: true });
    } catch (err) {
      setBusy(false);
      if ((err as { response?: { data?: { code?: string } } }).response?.data?.code === 'bad_code') {
        setRefused(apiErrorMessage(err));
        setDigits('');
        back();
      } else setError(apiErrorMessage(err));
    }
  }

  const screen = { name: step, motion };
  const help = <a className="sign__link" href={support} target="_blank" rel="noreferrer">I cannot use that number</a>;

  if (!codes) {
    return (
      <StepScreen {...screen} title="Forgot your password?" text="Message support with the phone number on your account and a person will reset it for you." onBack={() => back()}>
        <a className="sign__submit flex items-center justify-center" href={support} target="_blank" rel="noreferrer">WhatsApp {BRAND.supportPhone}</a>
        <a className="sign__outline flex items-center justify-center" href={`mailto:${BRAND.supportEmail}?subject=${encodeURIComponent('Password reset')}`}>{BRAND.supportEmail}</a>
      </StepScreen>
    );
  }

  if (step === 'code') {
    return (
      <StepScreen {...screen} title="Enter the code" text={<>If <strong>{phone}</strong> is confirmed on a Duka account, a code is on its way.</>} onBack={() => back()} foot={help}>
        <CodeEntry code={code} first={refused} onRetry={() => void send()} onCode={(value) => { setDigits(value); setRefused(null); go('password'); }} />
      </StepScreen>
    );
  }

  if (step === 'password') {
    return (
      <StepScreen {...screen} title="Create a new password" text="This signs out all your other devices." onBack={() => back()} onSubmit={() => { if (!busy) void reset(); }}>
        <TextField label="New password" secret focus autoComplete="new-password" hint="At least 8 characters" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} error={error ?? undefined} />
        <button type="submit" className="sign__submit" disabled={busy}>{busy ? 'Saving…' : 'Save and log in'}</button>
      </StepScreen>
    );
  }

  return (
    <StepScreen
      {...screen}
      title="Forgot your password?"
      text="Enter the phone number you confirmed on Duka."
      onBack={() => back()}
      foot={help}
      onSubmit={() => {
        const problem = phoneProblem(phone);
        if (problem) setError(problem);
        else if (!code.busy && !code.held) void send().then((r) => { if (r.result === 'sent') go('code'); });
      }}
    >
      <TextField label="Phone number" type="tel" focus inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setError(null); code.clear(); }} error={error ?? code.error ?? undefined} />
      <button type="submit" className="sign__submit" disabled={code.busy || code.held}>{sendLabel(code, 'Send code')}</button>
    </StepScreen>
  );
}
