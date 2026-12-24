import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api, apiErrorMessage } from '../../services/api';
import { CodeEntry, StepScreen, TextField, useCode, useSteps } from '../../components/app/Steps';
import { useToast } from '../../components/ui/Toast';

type Step = 'pick' | 'code' | 'password';
interface OtherAccount { id: string; uses: string[]; since: string }

const USE: Record<string, string> = { customer: 'Your main account', seller: 'Selling', shopper: 'Shopping for others' };

function nameOf(account: OtherAccount): string {
  return account.uses.map((u, i) => (i ? USE[u].toLowerCase() : USE[u])).join(' and ') || 'Duka account';
}

export function JoinPage() {
  const { user, refresh } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const next = (useLocation().state as { next?: string } | null)?.next;
  const { step, motion, go, back } = useSteps<Step>('pick');
  const [accounts, setAccounts] = useState<OtherAccount[] | null>(null);
  const [picked, setPicked] = useState<OtherAccount | null>(null);
  const [digits, setDigits] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const depth = useRef(0);
  const code = useCode();

  const leave = () => (next ? navigate(next, { replace: true }) : navigate(-1 - depth.current));

  useEffect(() => {
    depth.current = ['pick', 'code', 'password'].indexOf(step);
    if ((step === 'code' && !picked) || (step === 'password' && !digits)) go('pick', true);
  }, [step]);

  useEffect(() => {
    api.get('/auth/join').then((r) => setAccounts(r.data.accounts)).catch((err) => setError(apiErrorMessage(err)));
  }, []);

  const send = (account: OtherAccount) => code.send({ path: '/auth/join/code', body: { accountId: account.id } });

  async function pick(account: OtherAccount) {
    setPicked(account);
    if ((await send(account)).result === 'sent') go('code');
  }

  async function join() {
    if (!picked || !password) {
      setError('Enter the password of the other account.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/join', { accountId: picked.id, code: digits, password });
    } catch (err) {
      setBusy(false);
      if ((err as { response?: { data?: { code?: string } } }).response?.data?.code === 'bad_code') {
        setRefused(apiErrorMessage(err));
        setDigits('');
        back();
      } else setError(apiErrorMessage(err));
      return;
    }
    await refresh();
    push('Your accounts are joined', 'success');
    const rest = (accounts ?? []).filter((a) => a.id !== picked.id);
    if (rest.length === 0) {
      leave();
      return;
    }
    setAccounts(rest);
    setPicked(null);
    setDigits('');
    setPassword('');
    setBusy(false);
    navigate(-2);
  }

  const screen = { name: step, motion };

  if (step === 'code') {
    return (
      <StepScreen {...screen} title="Enter the code" text={<>We sent a code to <strong>{user?.phone}</strong> to join your other account.</>} onBack={() => back()}>
        <CodeEntry code={code} first={refused} onRetry={() => { if (picked) void send(picked); }} onCode={(value) => { setDigits(value); setRefused(null); go('password'); }} />
      </StepScreen>
    );
  }

  if (step === 'password') {
    return (
      <StepScreen {...screen} title="Password of the other account" text="Its orders, chats, products and money move to this account." onBack={() => back()} onSubmit={() => { if (!busy) void join(); }}>
        <TextField label="Password" secret focus autoComplete="off" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} error={error ?? undefined} />
        <button type="submit" className="sign__submit" disabled={busy}>{busy ? 'Joining your accounts…' : 'Join accounts'}</button>
      </StepScreen>
    );
  }

  return (
    <StepScreen
      {...screen}
      title="Is this also you?"
      text={accounts?.length === 0 ? 'There is no other account on your number.' : <>There is another account on <strong>{user?.phone}</strong>. Join yours to keep everything in one place.</>}
      onClose={leave}
      foot={<button type="button" className="sign__link" onClick={leave}>{accounts?.length ? 'Not now' : 'Done'}</button>}
    >
      {accounts?.map((a) => (
        <button key={a.id} type="button" className="sign__choice" disabled={code.busy || code.held} onClick={() => void pick(a)}>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block font-semibold">{nameOf(a)}</strong>
            <span>Since {new Date(a.since).toLocaleDateString('en-UG', { month: 'long', year: 'numeric' })}</span>
          </span>
          <ChevronRight size={20} aria-hidden />
        </button>
      ))}
      {code.held && <p className="sign__plain" role="status">You can get the next code in {code.wait}s.</p>}
      {(error ?? code.error) && <p role="alert" className="sign__error">{error ?? code.error}</p>}
    </StepScreen>
  );
}
