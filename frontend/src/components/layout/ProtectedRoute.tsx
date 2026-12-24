import { useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import { SkeletonAppShell } from '../ui/Skeleton';
import { homeFor } from '../../utils/home';
import { NativeFrame } from '../app/NativeFrame';
import { SignInPrompt } from '../app/SignInPrompt';
import { isNativeApp } from '../../lib/native';

function OpenAsBuyer({ role }: { role: UserRole }) {
  const { switchRole } = useAuth();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    switchRole('customer').catch(() => setFailed(true));
  }, [switchRole]);

  return failed ? <Navigate to={homeFor(role)} replace /> : <SkeletonAppShell />;
}

export function ProtectedRoute({ allow }: { allow: UserRole[] }) {
  const { user, isLoading } = useAuth();
  const { pathname } = useLocation();
  const opened = useRef<string | null>(null);
  const allowed = !!user && allow.includes(user.role);
  if (allowed) opened.current = pathname;

  if (isLoading) return <SkeletonAppShell />;
  if (!user && isNativeApp) return <NativeFrame><SignInPrompt /></NativeFrame>;
  if (!user) return <Navigate to="/login" replace />;
  if (!allowed) {
    const buys = allow.includes('customer') && (user.role === 'seller' || user.role === 'shopper');
    if (buys && opened.current !== pathname) return <OpenAsBuyer role={user.role} />;
    return <Navigate to={homeFor(user.role)} replace />;
  }
  return <Outlet />;
}
