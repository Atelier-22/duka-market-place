import { api } from '../services/api';
import { PublicProduct, PublicStore } from '../market/types';

export interface HomeData {
  featured: PublicProduct[];
  newest: PublicProduct[];
  stores: PublicStore[];
  categories: { category: string; products: number; stores: number }[];
}

const KEY = 'duka_home';
let request: Promise<HomeData> | null = null;

export function keptHome(): HomeData | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as HomeData | null;
    return kept && Array.isArray(kept.featured) && Array.isArray(kept.newest) && Array.isArray(kept.stores) && Array.isArray(kept.categories) ? kept : null;
  } catch {
    return null;
  }
}

export function loadHome(): Promise<HomeData> {
  request ??= api.get('/marketplace/home').then((r) => {
    try { localStorage.setItem(KEY, JSON.stringify(r.data)); } catch { localStorage.removeItem(KEY); }
    return r.data as HomeData;
  }).finally(() => { request = null; });
  return request;
}
