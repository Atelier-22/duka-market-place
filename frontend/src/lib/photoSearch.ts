import { api } from '../services/api';
import { sendPicture, toBase64, toJpeg } from './picture';

export interface FoundPhoto { id: string; title: string; previewUrl: string; credit: string | null; colour: string | null }
export interface PhotoQuery { name: string; colours: string[]; lookalikes: string[] }

interface Candidate { id: string; title: string; previewUrl: string; credit: string | null; score: number }

interface CommonsPage {
  pageid?: number;
  title: string;
  index?: number;
  imageinfo?: { thumburl?: string; mime: string; extmetadata?: Record<string, { value: string } | undefined> }[];
}

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const MOST = 14;
const TRIES = 3;
const FILLER = new Set(['the', 'and', 'for', 'with', 'new', 'a', 'of', 'in']);
const EDITIONS = new Set(['pro', 'max', 'mini', 'plus', 'ultra', 'lite', 'air', 'fe', 'se', 'slim', '5g', 'fold', 'flip', 'broken', 'damaged', 'logo', 'wordmark', 'mapillary', 'store', 'mall', 'case', 'cover', 'screenshot']);
const FREE = /^(cc0|public domain|cc by(-sa)? \d(\.\d)?( [a-z]{2,3})?$)/i;
const TAKEN_WITH = /^(photos? |images? |pictures? )?(taken|captured|photographed|shot|uploaded|created) (with|by|using|from|on)\b/i;

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w));
const pause = (ms: number) => new Promise((done) => { setTimeout(done, ms); });

function plain(html: string | undefined): string {
  return new DOMParser().parseFromString(html ?? '', 'text/html').body.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

async function ask<T>(site: string, params: Record<string, string>): Promise<T | null> {
  const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...params });
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    try {
      const res = await fetch(`${site}?${query}`, { signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const data = await res.json();
        if (!data.error) return (data.query ?? {}) as T;
      } else if (res.status !== 429 && res.status < 500) {
        return null;
      }
    } catch {
      return null;
    }
    if (attempt < TRIES) await pause(attempt * 900);
  }
  return null;
}

async function commons(params: Record<string, string>): Promise<CommonsPage[]> {
  const found = await ask<{ pages?: CommonsPage[] }>(COMMONS, {
    prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'LicenseShortName|Artist|Categories', ...params,
  });
  return (found?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

async function articlePhotos(name: string): Promise<CommonsPage[]> {
  const found = await ask<{ pages?: { index?: number; images?: { title: string }[] }[] }>(WIKIPEDIA, {
    generator: 'search', gsrlimit: '2', gsrsearch: name, prop: 'images', imlimit: '100',
  });
  const files = (found?.pages ?? [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .flatMap((page) => page.images ?? [])
    .map((image) => image.title)
    .filter((title) => /\.(jpe?g|png|webp)$/i.test(title));
  const titles = [...new Set(files)].slice(0, 50);
  return titles.length > 0 ? commons({ titles: titles.join('|') }) : [];
}

function pickLikely(pages: CommonsPage[], names: string[]): Candidate[] {
  const seen = new Set<number>();
  return pages.flatMap((page): Candidate[] => {
    const info = page.imageinfo?.[0];
    const licence = plain(info?.extmetadata?.LicenseShortName?.value);
    if (!page.pageid || seen.has(page.pageid) || !info || !/^image\/(jpeg|png|webp)$/.test(info.mime)) return [];
    if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(info.thumburl ?? '') || !FREE.test(licence)) return [];
    seen.add(page.pageid);
    const title = page.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '');
    const inTitle = new Set(words(title));
    const albums = plain(info.extmetadata?.Categories?.value).split('|').filter((c) => !TAKEN_WITH.test(c.trim()));
    const inAlbums = new Set(albums.flatMap(words));
    const score = Math.max(...names.map((name, i) => {
      const wanted = words(name);
      const has = (w: string) => inTitle.has(w) || inAlbums.has(w);
      if (!wanted.filter((w) => /\d/.test(w)).every(has) || wanted.filter(has).length < Math.ceil(wanted.length / 2)) return 0;
      const other = [...inTitle].filter((w) => EDITIONS.has(w) && !wanted.includes(w)).length;
      const named = wanted.filter((w) => inTitle.has(w)).length;
      return (wanted.filter(has).length + named * 2) / wanted.length + named / Math.max(4, inTitle.size) - other * 0.8 - i * 0.6 + 2;
    }));
    if (score <= 0) return [];
    const artist = plain(info.extmetadata?.Artist?.value).slice(0, 80);
    return [{ id: `commons-${page.pageid}`, title, score, previewUrl: info.thumburl!, credit: /^(cc0|public)/i.test(licence) ? null : `Photo: ${artist || 'unknown'}, ${licence}, Wikimedia Commons` }];
  }).sort((a, b) => b.score - a.score);
}

async function picture(url: string): Promise<Blob> {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (res?.ok) return res.blob();
    if (attempt === TRIES || (res && res.status !== 429 && res.status < 500)) throw new Error('That photo is no longer available');
    await pause(attempt * 1_000);
  }
}

async function check(candidates: Candidate[], { name, colours, lookalikes }: PhotoQuery): Promise<FoundPhoto[]> {
  const looked = (await Promise.all(candidates.slice(0, MOST).map(async (candidate) => {
    try {
      return { candidate, jpeg: await toBase64(await toJpeg(await picture(candidate.previewUrl), 400, 0.72)) };
    } catch {
      return null;
    }
  }))).filter((x): x is { candidate: Candidate; jpeg: string } => x !== null);
  if (looked.length === 0) return [];
  const { data } = await api.post('/seller/photos/check', { name, colours: colours.slice(0, 20), lookalikes, pictures: looked.map((x) => ({ title: x.candidate.title.slice(0, 300), jpeg: x.jpeg })) });
  return (data.pictures as { index: number; colour: string | null }[]).map(({ index, colour }) => {
    const { score: _score, ...photo } = looked[index].candidate;
    return { ...photo, colour };
  });
}

function shortName(name: string): string {
  const short = name.replace(/[(),]/g, ' ').replace(/['’]\d\d\b/g, ' ').replace(/\b(19|20)\d\d\b/g, ' ').replace(/\s+/g, ' ').trim();
  return short || name;
}

export async function searchPhotos(query: PhotoQuery): Promise<FoundPhoto[]> {
  const main = shortName(query.name);
  const names = [main, ...query.lookalikes.map(shortName)];
  const bare = main.replace(/^(apple|samsung) /i, '');
  const filed = bare.charAt(0).toUpperCase() + bare.slice(1);
  const [articles, named, album, ...searches] = await Promise.all([
    articlePhotos(main),
    commons({ generator: 'allimages', gaiprefix: filed, gailimit: '40' }),
    commons({ generator: 'categorymembers', gcmtitle: `Category:${filed}`, gcmtype: 'file', gcmlimit: '40' }),
    ...names.slice(0, 3).map((name) => commons({ generator: 'search', gsrnamespace: '6', gsrlimit: '40', gsrsearch: `${name} -mapillary` })),
  ]);
  const likely = pickLikely([...articles, ...named, ...album, ...searches.flat()], names);
  const found = await check(likely, query);
  if (found.length < 3 && likely.length > MOST) found.push(...await check(likely.slice(MOST), query).catch(() => []));
  if (found.length > 0) return found;
  const { data } = await api.get('/seller/photos', { params: { name: main } }).catch(() => ({ data: { photos: [] } }));
  const tried = new Set(likely.slice(0, MOST * 2).map((c) => c.id));
  const more = (data.photos as Candidate[]).filter((c) => !tried.has(c.id));
  return more.length > 0 ? check(more, query) : [];
}

export async function takePhoto(photo: FoundPhoto): Promise<string> {
  const large = await picture(photo.previewUrl.replace(/\/500px-/, '/960px-')).catch(() => picture(photo.previewUrl)).catch(() => null);
  if (large) return sendPicture(large, 'products', 1200);
  const { data } = await api.post('/seller/photos', { id: photo.id });
  return data.url as string;
}
