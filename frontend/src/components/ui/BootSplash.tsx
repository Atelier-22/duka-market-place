import { useEffect, useState } from 'react';
import { DukaMark } from './DukaLogo';
import { BRAND } from '../../config/brand';
import { isIphoneApp, isNativeApp, showLightStatusBar, syncStatusBar } from '../../lib/native';
import { keptHome, loadHome } from '../../lib/homeData';

const SHOW_MS = isNativeApp ? 1400 : 5000;
const LONGEST_MS = 3500;
const FADE_MS = 420;

export function BootSplash() {
  const [phase, setPhase] = useState<'shown' | 'leaving' | 'done'>(() =>
    typeof navigator !== 'undefined' && navigator.webdriver ? 'done' : 'shown'
  );

  useEffect(() => {
    if (phase === 'done') return;
    let done: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    const go = () => {
      if (left) return;
      left = true;
      setPhase('leaving');
      if (isNativeApp && !document.querySelector('.sign')) syncStatusBar();
      done = setTimeout(() => setPhase('done'), FADE_MS);
    };
    if (isNativeApp) showLightStatusBar();
    let shown = false;
    let ready = !isNativeApp || keptHome() !== null;
    const leave = setTimeout(() => { shown = true; if (ready) go(); }, SHOW_MS);
    const longest = setTimeout(go, Math.max(SHOW_MS, LONGEST_MS));
    if (isNativeApp) loadHome().catch(() => undefined).then(() => { ready = true; if (shown) go(); });
    return () => { left = true; clearTimeout(leave); clearTimeout(longest); clearTimeout(done); };
  }, []);

  if (phase === 'done') return null;

  return (
    <div className="duka-boot" data-leaving={phase === 'leaving' ? 'true' : undefined} role="status" aria-live="polite" aria-label={`${BRAND.name} is loading`}>
      <div className="duka-boot__stage">
        {isIphoneApp
          ? <img src="/duka-mark-glass.webp" alt="" className="duka-boot__glass" draggable={false} />
          : <DukaMark size={isNativeApp ? 150 : 140} variant="light" className="duka-boot__mark" />}
        <div className="duka-boot__foot">
          <p className="duka-boot__name">{BRAND.name}</p>
          <span className="duka-boot__line" aria-hidden />
        </div>
      </div>
    </div>
  );
}
