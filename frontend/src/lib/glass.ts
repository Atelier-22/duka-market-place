import { RefObject, useEffect, useRef } from 'react';
import { isNativeApp } from './native';
import { TRANSPARENCY_EVENT, transparencyReduced } from './transparency';

export interface GlassLine { text: string; size: number; weight: 'regular' | 'medium' | 'semibold' | 'bold'; soft?: boolean; lines?: number }
export interface GlassSpec { kind: 'search' | 'button' | 'card'; symbol?: string; lines: GlassLine[]; track?: boolean; stick?: boolean }

interface GlassWindow extends Window {
  webkit?: { messageHandlers?: { dukaShell?: { postMessage: (state: unknown) => void } } };
  dukaGlass?: (ids: string[]) => void;
  dukaGlassTap?: (id: string) => void;
}

const host = window as GlassWindow;
const pieces = new Map<string, { element: HTMLElement; spec: GlassSpec }>();
let counter = 0;
let queued = false;
let sent = '[]';

function place(id: string, { element, spec }: { element: HTMLElement; spec: GlassSpec }) {
  const box = element.getBoundingClientRect();
  const scroller = spec.track ? element.closest<HTMLElement>('[data-glass-shelf]') : null;
  const frame = scroller?.getBoundingClientRect();
  return {
    id,
    ...spec,
    x: Math.round((frame ? box.left - frame.left + scroller!.scrollLeft : box.left + window.scrollX) * 2) / 2,
    y: Math.round((frame ? box.top - frame.top : box.top + window.scrollY) * 2) / 2,
    w: Math.round(box.width * 2) / 2,
    h: Math.round(box.height * 2) / 2,
    radius: parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0,
    shelf: frame && { x: frame.left + window.scrollX, y: frame.top + window.scrollY, w: frame.width, h: frame.height },
  };
}

function measure() {
  queued = false;
  const list = transparencyReduced() ? [] : [...pieces].filter(([, p]) => p.element.isConnected && p.element.offsetWidth > 0).map(([id, p]) => place(id, p));
  const key = JSON.stringify(list);
  if (key === sent) return;
  sent = key;
  host.webkit?.messageHandlers?.dukaShell?.postMessage({ glass: list });
}

function queue() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(measure);
}

let watcher: ResizeObserver | null = null;

function start() {
  if (watcher) return;
  watcher = new ResizeObserver(queue);
  watcher.observe(document.body);
  window.addEventListener(TRANSPARENCY_EVENT, queue);
  document.addEventListener('animationend', queue);
  document.addEventListener('transitionend', queue);
  host.dukaGlass = (ids) => {
    const shown = new Set(ids);
    for (const [id, { element }] of pieces) element.toggleAttribute('data-native-glass', shown.has(id));
  };
  host.dukaGlassTap = (id) => pieces.get(id)?.element.click();
}

export function useNativeGlass(ref: RefObject<HTMLElement>, spec: GlassSpec) {
  const id = useRef('');
  const key = JSON.stringify(spec);
  useEffect(() => {
    const element = ref.current;
    if (!isNativeApp || !element) return;
    start();
    id.current ||= `glass${counter += 1}`;
    const mine = id.current;
    pieces.set(mine, { element, spec: JSON.parse(key) });
    watcher?.observe(element);
    queue();
    const later = window.setTimeout(queue, 500);
    return () => {
      window.clearTimeout(later);
      pieces.delete(mine);
      watcher?.unobserve(element);
      element.removeAttribute('data-native-glass');
      queue();
    };
  }, [ref, key]);
}
