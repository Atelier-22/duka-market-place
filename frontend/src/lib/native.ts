interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options: Record<string, unknown>) => Promise<unknown>;
}

const SITE = 'https://www.dukashoppers.com';
const bridge = (window as Window & { Capacitor?: CapacitorBridge }).Capacitor;

export const isNativeApp = bridge?.isNativePlatform?.() === true;
export const isIphoneApp = isNativeApp && !('DukaAndroid' in window);
export const publicOrigin = isNativeApp ? SITE : window.location.origin;

export function showLightStatusBar() {
  bridge?.nativePromise?.('SystemBars', 'setStyle', { style: 'DARK' }).catch(() => undefined);
}

export function syncStatusBar() {
  if (!isNativeApp) return;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  bridge?.nativePromise?.('SystemBars', 'setStyle', { style: dark ? 'DARK' : 'LIGHT' }).catch(() => undefined);
}

function keepLinksInApp(event: MouseEvent) {
  const anchor = (event.target as Element | null)?.closest?.('a[target="_blank"]') as HTMLAnchorElement | null;
  if (!anchor || anchor.hasAttribute('download') || anchor.origin !== window.location.origin) return;
  event.preventDefault();
  event.stopPropagation();
  window.history.pushState(null, '', anchor.pathname + anchor.search + anchor.hash);
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
}

const NO_KEYBOARD = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image']);

function opensKeyboard(target: EventTarget | null) {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) return !NO_KEYBOARD.has(target.type);
  return target instanceof HTMLElement && target.isContentEditable;
}

function trackTyping() {
  const root = document.documentElement;
  let settle = 0;
  document.addEventListener('focusin', (event) => {
    if (!opensKeyboard(event.target)) return;
    clearTimeout(settle);
    root.setAttribute('data-typing', '');
  });
  document.addEventListener('focusout', () => {
    clearTimeout(settle);
    settle = window.setTimeout(() => {
      if (opensKeyboard(document.activeElement)) return;
      window.scrollTo(window.scrollX, window.scrollY);
      root.removeAttribute('data-typing');
    }, 320);
  });
}

export function startNativeShell() {
  if (!isNativeApp) return;
  document.documentElement.setAttribute('data-native', 'ios');
  document.addEventListener('click', keepLinksInApp, true);
  new MutationObserver(syncStatusBar).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  showLightStatusBar();
  trackTyping();
}

export async function shareFile(blob: Blob, filename: string): Promise<boolean> {
  if (!isNativeApp) return false;
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  if (!navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file] });
  } catch (err) {
    if ((err as Error).name !== 'AbortError') throw err;
  }
  return true;
}
