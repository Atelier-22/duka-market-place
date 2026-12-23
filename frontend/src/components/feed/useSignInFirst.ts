import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export function useSignInFirst() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return (run: () => void) => {
    if (user) { run(); return; }
    try { sessionStorage.setItem('duka_return_to', pathname + search); } catch { navigate('/login'); return; }
    navigate('/login');
  };
}
