import { useEffect, useRef } from 'react';
import { setShell } from './shell';

const SHORTEST = 700;
const FORMS = /\/(new|edit|checkout|settings|verification|promotions|inventory|profile)(\/|$)|^\/seller\/store|^\/seller\/products\/.|\/messages\/.|^\/(login|register)/;

let handler: (() => Promise<unknown>) | null = null;
let running = false;

export const canRefresh = (pathname: string) => !FORMS.test(pathname);

export function useRefresh(run: () => Promise<unknown>) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const mine = () => latest.current();
    handler = mine;
    return () => { if (handler === mine) handler = null; };
  }, []);
}

export async function refreshNow(remount: () => void | Promise<void>) {
  if (running) return;
  running = true;
  setShell({ refreshing: true });
  const wait = new Promise((done) => { setTimeout(done, SHORTEST); });
  try {
    if (handler) await handler();
    else await remount();
  } catch {
    await wait;
  } finally {
    await wait;
    running = false;
    setShell({ refreshing: false });
  }
}
