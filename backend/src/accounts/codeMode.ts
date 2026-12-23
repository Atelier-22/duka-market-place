export const PRETEND_SERVICE_ID = 'srv-dclscl0473hc73aq73dg';

const LIVE_DOMAIN = /dukashoppers\.com/i;
const LOCAL_HOST = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i;

export type CodeMode = 'off' | 'pretend';

export function codeMode(vars: Record<string, string | undefined>, publicUrl: string): CodeMode {
  if ((vars.SMS_SENDER ?? '').trim().toLowerCase() !== 'pretend') return 'off';
  const addresses = [publicUrl, vars.PUBLIC_URL, vars.RENDER_EXTERNAL_URL, vars.RENDER_EXTERNAL_HOSTNAME];
  if (addresses.some((address) => address && LIVE_DOMAIN.test(address))) return 'off';
  const onRender = Object.keys(vars).some((name) => name === 'RENDER' || name.startsWith('RENDER_'));
  if (onRender) return vars.RENDER_SERVICE_ID === PRETEND_SERVICE_ID ? 'pretend' : 'off';
  return LOCAL_HOST.test(publicUrl) ? 'pretend' : 'off';
}

export function isLiveHost(host: string | undefined): boolean {
  return LIVE_DOMAIN.test(host ?? '');
}
