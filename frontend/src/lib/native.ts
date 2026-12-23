interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options: Record<string, unknown>) => Promise<unknown>;
}

const SITE = 'https://www.dukashoppers.com';
const bridge = (window as Window & { Capacitor?: CapacitorBridge }).Capacitor;

export const isNativeApp = bridge?.isNativePlatform?.() === true;
export const publicOrigin = isNativeApp ? SITE : window.location.origin;

function syncStatusBar() {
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

export function startNativeShell() {
  if (!isNativeApp) return;
  document.documentElement.setAttribute('data-native', 'ios');
  document.addEventListener('click', keepLinksInApp, true);
  new MutationObserver(syncStatusBar).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  syncStatusBar();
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
