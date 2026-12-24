import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Camera } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api, apiErrorMessage } from '../../services/api';
import { sendPicture } from '../../lib/picture';
import { UserRole } from '../../types';
import { homeFor } from '../../utils/home';
import { takeReturnPath } from '../../utils/returnPath';
import { CodeEntry, StepScreen, TextField, phoneProblem, sendLabel, useCode, useSteps } from './Steps';

type Step = 'name' | 'phone' | 'password' | 'agree' | 'code' | 'change' | 'photo';

const EMPTY = { name: '', phone: '', password: '', role: 'customer' as UserRole };
const draft = { ...EMPTY };

export function NativeSignUp() {
  const { user, account, register, switchRole, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { step, motion, go, back } = useSteps<Step>('name');
  const [values, setValues] = useState({ ...draft });
  const [newPhone, setNewPhone] = useState('');
  const [changed, setChanged] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState<string | null>(null);
  const [codes, setCodes] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const created = useRef(false);
  const last = useRef<Step>(step);
  const picker = useRef<HTMLInputElement>(null);
  const code = useCode();

  const set = (patch: Partial<typeof draft>) => {
    Object.assign(draft, patch);
    setValues({ ...draft });
    setError(null);
  };

  useEffect(() => {
    const wanted = params.get('role');
    if (step === 'name') draft.role = wanted === 'seller' || wanted === 'shopper' ? wanted : 'customer';
  }, [step, params]);

  useEffect(() => {
    api.get('/auth/options').then((r) => setCodes(!!r.data.codes)).catch(() => setCodes(null));
  }, []);

  function finish() {
    Object.assign(draft, EMPTY);
    const next = takeReturnPath() ?? homeFor(user?.role ?? 'customer');
    if (account?.phoneConfirmed && account.otherAccounts > 0) navigate('/account/join', { replace: true, state: { next } });
    else navigate(next, { replace: true });
  }

  useEffect(() => {
    const before = last.current;
    last.current = step;
    if (created.current) {
      if (step === 'code' || step === 'change' || step === 'photo') return;
      if (before === 'code') go('change', true);
      else finish();
      return;
    }
    if (user) {
      navigate(homeFor(user.role), { replace: true });
      return;
    }
    if (step !== 'name' && (!draft.name || (step !== 'phone' && !draft.phone) || (step !== 'phone' && step !== 'password' && !draft.password))) go('name', true);
    else if (step === 'code' || step === 'change' || step === 'photo') go('agree', true);
  }, [step]);

  const sendTo = (phone: string) => code.send({ path: '/auth/phone/code', body: phone ? { phone, password: values.password } : {} });

  async function create() {
    setBusy(true);
    setError(null);
    try {
      created.current = true;
      await register({ fullName: values.name.trim(), phone: values.phone.trim(), password: values.password });
    } catch (err) {
      created.current = false;
      setBusy(false);
      if ((err as { code?: string }).code === 'have_account') {
        setUsed(values.phone);
        navigate(-2);
      } else setError(err instanceof Error ? err.message : 'Could not create your account');
      return;
    }
    if (values.role !== 'customer') await switchRole(values.role).catch(() => undefined);
    setBusy(false);
    if (codes === false) {
      go('photo', true);
      return;
    }
    go('code', true);
    void sendTo('');
  }

  async function confirm(digits: string) {
    await api.post('/auth/phone/confirm', { code: digits, ...(changed ? { phone: changed } : {}) });
    await refresh();
    go('photo', true);
  }

  async function change() {
    const problem = phoneProblem(newPhone);
    if (problem) {
      setError(problem);
      return;
    }
    if ((await sendTo(newPhone.trim())).result !== 'sent') return;
    setChanged(newPhone.trim());
    go('code', true);
  }

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const avatarUrl = await sendPicture(file, 'avatars', 720);
      await api.patch('/settings/profile', { avatarUrl });
      setPhoto(avatarUrl);
      await refresh();
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function openPicker() {
    if (!picker.current) return;
    picker.current.value = '';
    picker.current.click();
  }

  const have = <button type="button" className="sign__link" onClick={() => navigate('/login', { replace: true })}>I already have an account</button>;
  const screen = { name: step, motion };

  if (step === 'phone') {
    const taken = used !== null && used === values.phone;
    return (
      <StepScreen
        {...screen}
        title="What’s your phone number?"
        text={codes === false ? 'You will sign in with this number.' : 'We will send a code to this number to check it is yours.'}
        onBack={() => back()}
        foot={have}
        onSubmit={() => {
          const problem = phoneProblem(values.phone);
          if (problem) setError(problem);
          else if (!taken) go('password');
        }}
      >
        <TextField
          label="Phone number"
          type="tel"
          focus
          inputMode="tel"
          autoComplete="tel"
          value={values.phone}
          onChange={(e) => set({ phone: e.target.value })}
          error={taken
            ? <>This number already has an account. <button type="button" className="sign__inline" onClick={() => navigate('/login', { state: { phone: values.phone } })}>Sign in</button></>
            : error ?? undefined}
        />
        <button type="submit" className="sign__submit">Next</button>
      </StepScreen>
    );
  }

  if (step === 'password') {
    return (
      <StepScreen
        {...screen}
        title="Create a password"
        text="Pick something other people cannot guess."
        onBack={() => back()}
        foot={have}
        onSubmit={() => (values.password.length < 8 ? setError('Your password needs at least 8 characters.') : go('agree'))}
      >
        <TextField label="Password" secret focus autoComplete="new-password" hint="At least 8 characters" value={values.password} onChange={(e) => set({ password: e.target.value })} error={error ?? undefined} />
        <button type="submit" className="sign__submit">Next</button>
      </StepScreen>
    );
  }

  if (step === 'agree') {
    return (
      <StepScreen
        {...screen}
        title="Agree to Duka’s terms"
        text={<>By tapping I agree, you create an account and accept the <Link to="/privacy">Privacy Policy</Link> and <Link to="/terms">Terms</Link>.</>}
        onBack={() => back()}
        foot={have}
        onSubmit={() => { if (!busy) void create(); }}
      >
        <p className="sign__plain">Your name and phone number are shown to the other person on your orders, so they can reach you.</p>
        {error && <p role="alert" className="sign__error">{error}</p>}
        <button type="submit" className="sign__submit" disabled={busy}>{busy ? 'Creating your account…' : 'I agree'}</button>
      </StepScreen>
    );
  }

  if (step === 'code') {
    return (
      <StepScreen
        {...screen}
        title="Enter the code"
        text={code.busy ? 'Sending a code to your number…' : code.error ? <>Your account is ready, but the code to <strong>{changed || values.phone}</strong> could not be sent.</> : <>We sent a code to <strong>{changed || values.phone}</strong>.</>}
        onBack={() => go('change', true)}
      >
        <CodeEntry key={changed} code={code} onCode={confirm} onRetry={() => void sendTo(changed)} />
        <button type="button" className="sign__link" onClick={() => go('change', true)}>Change number</button>
        {code.error && <button type="button" className="sign__link" onClick={() => go('photo', true)}>Do this later</button>}
      </StepScreen>
    );
  }

  if (step === 'change') {
    return (
      <StepScreen {...screen} title="Change your number" text="We will send a code to the new number." onBack={() => back('code')} onSubmit={() => { if (!code.busy && !code.held) void change(); }}>
        <TextField label="Phone number" type="tel" focus inputMode="tel" autoComplete="tel" value={newPhone} onChange={(e) => { setNewPhone(e.target.value); setError(null); code.clear(); }} error={error ?? code.error ?? undefined} />
        <button type="submit" className="sign__submit" disabled={code.busy || code.held}>{sendLabel(code, 'Send code')}</button>
      </StepScreen>
    );
  }

  if (step === 'photo') {
    return (
      <StepScreen
        {...screen}
        title="Add a profile picture"
        text="It helps people know who they are dealing with."
        onSubmit={() => (photo ? finish() : openPicker())}
        foot={!photo && <button type="button" className="sign__link" disabled={busy} onClick={finish}>Skip</button>}
      >
        <button type="button" className="sign__photo" aria-label={photo ? 'Change picture' : 'Choose a picture'} disabled={busy} onClick={() => openPicker()}>
          {photo ? <img src={photo} alt="" /> : <Camera size={44} strokeWidth={1.6} aria-hidden />}
        </button>
        <input ref={picker} type="file" accept="image/*" aria-hidden tabIndex={-1} className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file); }} />
        {error && <p role="alert" className="sign__error">{error}</p>}
        <button type="submit" className="sign__submit" disabled={busy}>{busy ? 'Saving your picture…' : photo ? 'Done' : 'Choose a picture'}</button>
      </StepScreen>
    );
  }

  return (
    <StepScreen
      {...screen}
      title="What’s your name?"
      text="Shoppers and sellers use it to know who to look for."
      onClose={() => { Object.assign(draft, EMPTY); navigate('/', { replace: true }); }}
      foot={have}
      onSubmit={() => (values.name.trim().length < 2 ? setError('Enter your name.') : go('phone'))}
    >
      <TextField label="Full name" focus autoComplete="name" autoCapitalize="words" value={values.name} onChange={(e) => set({ name: e.target.value })} error={error ?? undefined} />
      <button type="submit" className="sign__submit">Next</button>
    </StepScreen>
  );
}
