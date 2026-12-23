import { useEffect, useState } from 'react';
import { isNativeApp } from '../../lib/native';
import artwork from './DukaIntro.svg?raw';
import './DukaIntro.css';

export const installed = isNativeApp || window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function DukaIntro() {
  const [mode, setMode] = useState<'launch' | 'return' | null>(document.hidden ? null : 'launch');

  useEffect(() => {
    let hidden = document.hidden;
    function visibility() {
      if (hidden === document.hidden) return;
      hidden = document.hidden;
      setMode(hidden ? null : 'return');
    }
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);

  useEffect(() => {
    if (!mode) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setMode(null), reduced ? 240 : mode === 'launch' ? 2160 : 680);
    return () => window.clearTimeout(timer);
  }, [mode]);

  if (!mode) return null;
  return (
    <div key={mode} className={'duka-intro ' + (mode === 'return' ? 'd-still' : '')}
      aria-hidden="true" onPointerDown={() => setMode(null)}>
      <div className="duka-art" dangerouslySetInnerHTML={{ __html: artwork }} />
    </div>
  );
}
