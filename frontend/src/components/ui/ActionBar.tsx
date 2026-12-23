import { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRefraction } from '../../lib/refraction';
import { isNativeApp } from '../../lib/native';

export function ActionBar({ children }: { children: ReactNode }) {
  const ref = useRefraction<HTMLDivElement>();
  const bar = (
    <div ref={ref} className="glass action-bar flex items-center gap-2 md:hidden">
      {children}
    </div>
  );
  return isNativeApp ? createPortal(bar, document.body) : bar;
}
