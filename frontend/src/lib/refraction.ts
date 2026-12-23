import { useEffect, useRef } from 'react';
import { TRANSPARENCY_EVENT, transparencyReduced } from './transparency';

const SVG_NS = 'http://www.w3.org/2000/svg';
const BLUR_PX = 8;
const DISPERSION = 0.04;
const MIN_DEVICE_MEMORY_GB = 4;
const REDUCED_QUERIES = [
  '(prefers-reduced-transparency: reduce)',
  '(prefers-contrast: more)',
  '(forced-colors: active)',
];

interface NavigatorHints extends Navigator {
  userAgentData?: { brands?: { brand: string }[] };
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

let defs: SVGDefsElement | null = null;
let counter = 0;

function isChromium(nav: NavigatorHints): boolean {
  if (nav.userAgentData?.brands?.some((b) => b.brand === 'Chromium')) return true;
  return /Chrome\/\d+/.test(nav.userAgent) && !/Firefox|FxiOS|EdgiOS|CriOS/.test(nav.userAgent);
}

function canRefract(): boolean {
  const nav = navigator as NavigatorHints;
  if (!isChromium(nav) || !window.CSS?.supports('backdrop-filter', 'url(#a)')) return false;
  if ((nav.deviceMemory ?? MIN_DEVICE_MEMORY_GB) < MIN_DEVICE_MEMORY_GB) return false;
  if (nav.connection?.saveData || transparencyReduced()) return false;
  return !REDUCED_QUERIES.some((q) => window.matchMedia(q).matches);
}

function ensureDefs(): SVGDefsElement {
  if (defs?.isConnected) return defs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

function edgeField(x: number, y: number, halfW: number, halfH: number, radius: number) {
  const signX = x < 0 ? -1 : 1;
  const signY = y < 0 ? -1 : 1;
  const qx = Math.abs(x) - (halfW - radius);
  const qy = Math.abs(y) - (halfH - radius);
  if (qx > 0 && qy > 0) {
    const length = Math.hypot(qx, qy) || 1;
    return { inside: radius - length, nx: (qx / length) * signX, ny: (qy / length) * signY };
  }
  return qx > qy
    ? { inside: radius - qx, nx: signX, ny: 0 }
    : { inside: radius - qy, nx: 0, ny: signY };
}

function displacementMap(w: number, h: number, radius: number, bezel: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const image = ctx.createImageData(w, h);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const { inside, nx, ny } = edgeField(px + 0.5 - w / 2, py + 0.5 - h / 2, w / 2, h / 2, radius);
      let pull = 0;
      if (inside < bezel && inside > -1) {
        const t = 1 - Math.max(0, inside) / bezel;
        pull = Math.pow(t * t * (3 - 2 * t), 1.6);
      }
      const i = (py * w + px) * 4;
      image.data[i] = Math.round(128 - nx * pull * 127);
      image.data[i + 1] = Math.round(128 - ny * pull * 127);
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

function buildFilter(id: string, w: number, h: number, radius: number): SVGFilterElement {
  const bezel = Math.min(Math.max(10, Math.min(22, radius * 0.6)), Math.min(w, h) * 0.32);
  const scale = bezel * 1.6;
  const filter = document.createElementNS(SVG_NS, 'filter');
  const set = (node: Element, attrs: Record<string, string | number>) =>
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
  const add = (tag: string, attrs: Record<string, string | number>) => {
    const node = document.createElementNS(SVG_NS, tag);
    set(node, attrs);
    filter.appendChild(node);
  };

  set(filter, {
    id, x: 0, y: 0, width: w, height: h,
    filterUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  });
  add('feImage', {
    href: displacementMap(w, h, radius, bezel),
    x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'raw',
  });
  add('feGaussianBlur', { in: 'raw', stdDeviation: Math.max(1.5, bezel * 0.25), result: 'map' });

  const channels = [
    { name: 'r', shift: scale, matrix: '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0' },
    { name: 'g', shift: scale * (1 - DISPERSION), matrix: '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0' },
    { name: 'b', shift: scale * (1 - 2 * DISPERSION), matrix: '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0' },
  ];
  channels.forEach(({ name, shift, matrix }) => {
    add('feDisplacementMap', {
      in: 'SourceGraphic', in2: 'map', scale: shift.toFixed(2),
      xChannelSelector: 'R', yChannelSelector: 'G', result: `d${name}`,
    });
    add('feColorMatrix', { in: `d${name}`, type: 'matrix', values: matrix, result: name });
  });
  add('feComposite', { in: 'r', in2: 'g', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rg' });
  add('feComposite', { in: 'rg', in2: 'b', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0 });
  return filter;
}

function attachRefraction(el: HTMLElement): () => void {
  const id = `duka-refract-${++counter}`;
  let filter: SVGFilterElement | null = null;
  let lastKey = '';

  const clear = () => {
    filter?.remove();
    filter = null;
    lastKey = '';
    el.style.removeProperty('--glass-filter');
    el.classList.remove('is-refracting');
  };

  const render = () => {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (w < 8 || h < 8 || !canRefract()) {
      clear();
      return;
    }
    const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2);
    const key = `${w}/${h}/${radius}`;
    if (key === lastKey) return;
    lastKey = key;
    filter?.remove();
    filter = buildFilter(id, w, h, radius);
    ensureDefs().appendChild(filter);
    el.style.setProperty('--glass-filter', `url(#${id}) blur(${BLUR_PX}px) saturate(180%)`);
    el.classList.add('is-refracting');
  };

  const observer = new ResizeObserver(render);
  observer.observe(el);
  const queries = REDUCED_QUERIES.map((q) => window.matchMedia(q));
  queries.forEach((q) => q.addEventListener('change', render));

  window.addEventListener(TRANSPARENCY_EVENT, render);

  return () => {
    observer.disconnect();
    window.removeEventListener(TRANSPARENCY_EVENT, render);
    queries.forEach((q) => q.removeEventListener('change', render));
    clear();
  };
}

export function useRefraction<T extends HTMLElement>(active = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!active || !ref.current) return;
    return attachRefraction(ref.current);
  }, [active]);
  return ref;
}
