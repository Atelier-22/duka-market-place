import { useCallback, useState } from 'react';

const STORAGE_KEY = 'duka_reduce_transparency';
const ATTRIBUTE = 'data-transparency';
export const TRANSPARENCY_EVENT = 'duka:transparency';

function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function apply(reduced: boolean) {
  if (reduced) document.documentElement.setAttribute(ATTRIBUTE, 'reduce');
  else document.documentElement.removeAttribute(ATTRIBUTE);
  window.dispatchEvent(new Event(TRANSPARENCY_EVENT));
}

export function restoreTransparency() {
  apply(read());
}

export function transparencyReduced(): boolean {
  return document.documentElement.getAttribute(ATTRIBUTE) === 'reduce';
}

export function useReducedTransparency(): [boolean, (next: boolean) => void] {
  const [reduced, setReduced] = useState(read);
  const choose = useCallback((next: boolean) => {
    setReduced(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      setReduced(next);
    }
    apply(next);
  }, []);
  return [reduced, choose];
}
