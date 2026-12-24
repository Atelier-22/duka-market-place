import { useCallback, useRef, useState } from 'react';
import { api } from '../services/api';

export interface ProductFill {
  known: boolean;
  displayName: string;
  brand: string | null;
  model: string | null;
  category: string;
  kind: string | null;
  description: string;
  versionType: string | null;
  versions: string[];
  colours: { name: string; hex: string }[];
  details: { label: string; value: string }[];
  stillMade: boolean;
  lookalikes: string[];
}

export type FillState = 'idle' | 'looking' | 'done' | 'failed';

const kept = new Map<string, ProductFill>();
const keyOf = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();

export function useProductFill(apply: (fill: ProductFill) => void) {
  const [state, setState] = useState<FillState>('idle');
  const [fill, setFill] = useState<ProductFill | null>(null);
  const latest = useRef('');
  const use = useRef(apply);
  use.current = apply;

  const look = useCallback(async (name: string, again = false) => {
    const key = keyOf(name);
    if (key.length < 3 || (!again && latest.current === key)) return;
    latest.current = key;
    setState('looking');
    try {
      const found = kept.get(key) ?? (await api.get('/seller/product-details', { params: { name: name.trim() } })).data.product as ProductFill;
      kept.set(key, found);
      if (latest.current !== key) return;
      latest.current = key;
      setFill(found);
      setState('done');
      use.current(found);
    } catch {
      if (latest.current === key) setState('failed');
    }
  }, []);

  const clear = useCallback(() => { latest.current = ''; setFill(null); setState('idle'); }, []);

  const settle = useCallback((name: string) => { latest.current = keyOf(name); }, []);

  return { state, fill, look, clear, settle };
}

export function officialName(typed: string, fill: ProductFill): string {
  const flat = (text: string) => keyOf(text.replace(/[(),]/g, ' '));
  const mine = flat(typed);
  const official = fill.displayName;
  if (!fill.known) return typed;
  if (keyOf(official).endsWith(mine)) return official.slice(official.length - mine.length);
  const words = flat(official).split(' ');
  return mine.split(' ').every((word) => words.includes(word)) ? official : typed;
}
