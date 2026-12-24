import { BadgeCheck } from 'lucide-react';

export function VerifiedTick({ size = 16, label }: { size?: number; label?: string }) {
  return <BadgeCheck size={size} className="verified-tick" aria-label={label} aria-hidden={label ? undefined : true} />;
}
