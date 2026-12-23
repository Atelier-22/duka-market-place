import { ReactNode } from 'react';
import { useRefraction } from '../../lib/refraction';

export function ActionBar({ children }: { children: ReactNode }) {
  const ref = useRefraction<HTMLDivElement>();
  return (
    <div ref={ref} className="glass action-bar flex items-center gap-2 md:hidden">
      {children}
    </div>
  );
}
