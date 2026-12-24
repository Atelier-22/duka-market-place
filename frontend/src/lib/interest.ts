import { api } from '../services/api';
import { PublicProduct } from '../market/types';

const SEEN = 'duka_seen';
const WORDS = 'duka_words';
const NEXT = 'duka_picks';
const OFF = 'duka_no_suggestions';

export function suggestionsOn(): boolean {
  try { return localStorage.getItem(OFF) !== '1'; } catch { return true; }
}

export interface Picks { personal: boolean; products: PublicProduct[] }

let current: Picks | null = null;

function read<T>(key: string, empty: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? empty;
  } catch {
    return empty;
  }
}

function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { localStorage.removeItem(key); }
}

function put(key: string, value: string, most: number) {
  if (!suggestionsOn()) return;
  write(key, [value, ...read<string[]>(key, []).filter((v) => v !== value)].slice(0, most));
}

export const rememberProduct = (id: string) => put(SEEN, id, 24);

export function rememberSearch(words: string) {
  const clean = words.replace(/\|/g, ' ').trim().toLowerCase().slice(0, 38);
  if (clean.length > 1) put(WORDS, clean, 5);
}

export function forgetInterest() {
  current = null;
  for (const key of [SEEN, WORDS, NEXT]) localStorage.removeItem(key);
}

export function setSuggestions(on: boolean) {
  try {
    if (on) localStorage.removeItem(OFF);
    else localStorage.setItem(OFF, '1');
  } catch { return; }
  if (!on) forgetInterest();
}

async function ask(skip: PublicProduct[]): Promise<Picks> {
  const { data } = await api.get('/marketplace/for-you', {
    params: {
      seen: read<string[]>(SEEN, []).join(',') || undefined,
      words: read<string[]>(WORDS, []).join('|') || undefined,
      skip: skip.map((p) => p.id).join(',') || undefined,
    },
  });
  return data as Picks;
}

function keepNext() {
  ask(current?.products ?? []).then((next) => { if (next.products.length) write(NEXT, next); }).catch(() => undefined);
}

export function currentPicks(): Picks | null {
  if (current) return current;
  const kept = read<Picks | null>(NEXT, null);
  if (!kept || !Array.isArray(kept.products) || !kept.products.length) return null;
  current = kept;
  keepNext();
  return current;
}

export async function newPicks(): Promise<Picks> {
  const next = await ask(current?.products ?? []);
  current = next.products.length ? next : await ask([]);
  keepNext();
  return current;
}

export const newSeed = () => Math.random().toString(36).slice(2, 10);
