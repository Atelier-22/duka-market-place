import { isNativeApp } from './native';

const KEY = 'duka_sound';

function read(): boolean {
  try { return (localStorage.getItem(KEY) ?? (isNativeApp ? 'on' : 'off')) === 'on'; } catch { return isNativeApp; }
}

let on = read();

export const soundOn = () => on;

export function setSound(next: boolean) {
  on = next;
  try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { return; }
}

const AUTOPLAY = 'duka_autoplay';

export function autoplayOn(): boolean {
  try { return localStorage.getItem(AUTOPLAY) !== 'off'; } catch { return true; }
}

export function setAutoplay(next: boolean) {
  try { localStorage.setItem(AUTOPLAY, next ? 'on' : 'off'); } catch { return; }
}
