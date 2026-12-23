import { internalPath } from './safePath';

export function takeReturnPath(): string | null {
  try {
    const raw = sessionStorage.getItem('duka_return_to');
    sessionStorage.removeItem('duka_return_to');
    return internalPath(raw);
  } catch {
    return null;
  }
}
