import { useEffect, useRef } from 'react';
import { isNativeApp } from './native';

export interface ShellTab { id: string; label: string; symbol: string; badge?: number; initials?: string; photo?: string }
export interface ShellAction { id: string; label: string; symbol: string; badge?: number }

interface ShellState {
  tabs: ShellTab[];
  selected: string | null;
  back: boolean;
  actions: ShellAction[];
  refreshing: boolean;
  refreshable: boolean;
}

interface ShellWindow extends Window {
  webkit?: { messageHandlers?: { dukaShell?: { postMessage: (state: unknown) => void } } };
  dukaShell?: (id: string) => void;
}

const host = window as ShellWindow;
const listeners = new Map<string, Set<() => void>>();
let state: ShellState = { tabs: [], selected: null, back: false, actions: [], refreshing: false, refreshable: false };
let lastSent = '';
let queued = false;

function send() {
  queued = false;
  const root = document.documentElement;
  const message = {
    ...state,
    eclipse: root.getAttribute('data-mood') === 'eclipse',
    dark: root.getAttribute('data-theme') === 'dark',
    theme: root.getAttribute('data-theme-mode') ?? 'system',
    hidden: Boolean(document.querySelector('[aria-modal="true"], .duka-boot')),
  };
  const key = JSON.stringify(message);
  if (key === lastSent) return;
  lastSent = key;
  host.webkit?.messageHandlers?.dukaShell?.postMessage(message);
}

function queue() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(send);
}

export function setShell(patch: Partial<ShellState>) {
  if (!isNativeApp) return;
  state = { ...state, ...patch };
  queue();
}

export function openPhoneSettings() {
  host.webkit?.messageHandlers?.dukaShell?.postMessage({ openSettings: true });
}

export function tapPhone() {
  host.webkit?.messageHandlers?.dukaShell?.postMessage({ tap: true });
}

export function startShell() {
  if (!isNativeApp) return;
  host.dukaShell = (id) => listeners.get(id)?.forEach((run) => run());
  host.webkit?.messageHandlers?.dukaShell?.postMessage({ glass: [] });
  new MutationObserver(queue).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-theme', 'data-theme-mode', 'data-mood', 'aria-modal'],
  });
}

export function useShellEvent(id: string, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!isNativeApp) return;
    const listener = () => latest.current();
    const set = listeners.get(id) ?? new Set();
    listeners.set(id, set.add(listener));
    return () => { set.delete(listener); };
  }, [id]);
}
