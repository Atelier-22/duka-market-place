import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { api, apiErrorMessage } from '../services/api';
import { forgetInterest } from '../lib/interest';
import { isNativeApp } from '../lib/native';
import { clearSession, getAccessToken, setSession } from '../services/session';
import { Account, LinkedAccount, User, UserRole } from '../types';

interface SessionData { user: User; accessToken: string; refreshToken: string; linkedAccounts?: LinkedAccount[]; account?: Account }

interface AuthContextValue {
  user: User | null;
  account: Account | null;

  linkedAccounts: LinkedAccount[];
  isLoading: boolean;
  login: (identifier: string, password: string, remember?: boolean) => Promise<User & { askNumber: boolean }>;
  register: (input: { role?: UserRole; fullName: string; phone: string; email?: string; password: string }) => Promise<void>;
  switchRole: (role: UserRole) => Promise<void>;
  switchAccount: (userId: string) => Promise<UserRole>;

  refresh: () => Promise<void>;
  adopt: (data: SessionData) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedAccount[]>([]);
  const [account, setAccount] = useState<Account | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadMe = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsLoading(false);
      return;
    }
    try {
      const res = await api.get('/auth/me');
      setUser(res.data.user);
      setLinkedAccounts(res.data.linkedAccounts ?? []);
      setAccount(res.data.account ?? null);
    } catch {
      clearSession();
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  function adoptSession(data: SessionData, remember = true) {
    setSession(data.accessToken, data.refreshToken, remember);
    setUser(data.user);
    setLinkedAccounts(data.linkedAccounts ?? []);
    setAccount(data.account ?? null);
  }

  async function login(identifier: string, password: string, remember = true): Promise<User & { askNumber: boolean }> {
    try {
      const res = await api.post('/auth/login', { identifier, password });
      adoptSession(res.data, remember);
      const signedIn = res.data.account as Account | undefined;
      return { ...(res.data.user as User), askNumber: !!signedIn && signedIn.codes && !signedIn.phoneConfirmed };
    } catch (err) {
      throw new Error(apiErrorMessage(err));
    }
  }

  async function register(input: { role?: UserRole; fullName: string; phone: string; email?: string; password: string }) {
    try {
      const res = await api.post('/auth/register', input);
      adoptSession(res.data);
    } catch (err) {
      throw Object.assign(new Error(apiErrorMessage(err)), { code: (err as { response?: { data?: { code?: string } } }).response?.data?.code });
    }
  }

  async function switchRole(role: UserRole) {
    try {
      const res = await api.post('/auth/switch-role', { role });
      adoptSession({ linkedAccounts, ...res.data }, isNativeApp);
    } catch (err) {
      throw new Error(apiErrorMessage(err));
    }
  }

  async function switchAccount(userId: string): Promise<UserRole> {
    try {
      const res = await api.post('/auth/switch-account', { userId });
      adoptSession(res.data, isNativeApp);
      return res.data.user.role as UserRole;
    } catch (err) {
      throw new Error(apiErrorMessage(err));
    }
  }

  function logout() {
    api.post('/auth/logout', {}).catch(() => undefined);
    clearSession();
    forgetInterest();
    setUser(null);
    setLinkedAccounts([]);
    setAccount(null);
  }

  return (
    <AuthContext.Provider
      value={{ user, account, linkedAccounts, isLoading, login, register, switchRole, switchAccount, refresh: loadMe, adopt: adoptSession, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
