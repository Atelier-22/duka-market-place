import { api } from '../services/api';

export interface FoundPhoto { id: string; title: string; previewUrl: string; credit: string | null; inColour: boolean }

interface CommonsPage {
  pageid?: number;
  title: string;
  index?: number;
  imageinfo?: { thumburl?: string; mime: string; extmetadata?: Record<string, { value: string } | undefined> }[];
}

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const ENOUGH = 6;
const LIMIT = 12;
const FILLER = new Set(['the', 'and', 'for', 'with', 'new', 'a', 'of', 'in']);
const COLOURS = ['black', 'white', 'silver', 'gray', 'gold', 'blue', 'red', 'green', 'purple', 'pink', 'yellow', 'orange', 'brown', 'beige', 'midnight', 'starlight', 'graphite'];
const FREE = /^(cc0|public domain|cc by(-sa)? \d(\.\d)?( [a-z]{2,3})?$)/i;

const words = (text: string) => text.toLowerCase().replace(/grey/g, 'gray').split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w));

function plain(html: string | undefined): string {
  return new DOMParser().parseFromString(html ?? '', 'text/html').body.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

const TRIES = 3;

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
    if (attempt < TRIES) await new Promise((done) => setTimeout(done, attempt * 900));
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
    generator: 'search', gsrlimit: '3', gsrsearch: name, prop: 'images', imlimit: '100',
  });
  const files = (found?.pages ?? [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .flatMap((page) => page.images ?? [])
    .map((image) => image.title)
    .filter((title) => /\.(jpe?g|png|webp)$/i.test(title));
  const titles = [...new Set(files)].slice(0, 50);
  return titles.length > 0 ? commons({ titles: titles.join('|') }) : [];
}

function rank(pages: CommonsPage[], name: string, colour: string): FoundPhoto[] {
  const wanted = words(name);
  const models = wanted.filter((w) => /\d/.test(w));
  const all = words(colour).filter((w) => w !== 'titanium');
  const known = all.filter((w) => COLOURS.includes(w));
  const shades = known.length > 0 ? known : all;
  const seen = new Set<number>();
  return pages
    .flatMap((page) => {
      const info = page.imageinfo?.[0];
      const licence = plain(info?.extmetadata?.LicenseShortName?.value);
      if (!page.pageid || seen.has(page.pageid) || !info || !/^image\/(jpeg|png|webp)$/.test(info.mime)) return [];
      if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(info.thumburl ?? '') || !FREE.test(licence)) return [];
      seen.add(page.pageid);
      const label = page.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '');
      const title = new Set(words(label));
      const everything = new Set([...title, ...words(info.extmetadata?.Categories?.value ?? '')]);
      const matched = wanted.filter((w) => everything.has(w)).length;
      if (!models.every((m) => everything.has(m)) || matched < Math.ceil(wanted.length / 2)) return [];
      const inColour = shades.some((w) => everything.has(w));
      const artist = plain(info.extmetadata?.Artist?.value).slice(0, 80);
      return [{
        score: matched + wanted.filter((w) => title.has(w)).length + (inColour ? 4 : 0),
        photo: {
          id: `commons-${page.pageid}`,
          title: label,
          previewUrl: info.thumburl!,
          credit: /^(cc0|public)/i.test(licence) ? null : `Photo: ${artist || 'unknown'}, ${licence}, Wikimedia Commons`,
          inColour,
        },
      }];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, LIMIT)
    .map((x) => x.photo);
}

export async function searchPhotos(name: string, colour: string): Promise<FoundPhoto[]> {
  const filed = name.charAt(0).toUpperCase() + name.slice(1);
  const [named, album, search] = await Promise.all([
    commons({ generator: 'allimages', gaiprefix: filed, gailimit: '40' }),
    commons({ generator: 'categorymembers', gcmtitle: `Category:${filed}`, gcmtype: 'file', gcmlimit: '40' }),
    commons({ generator: 'search', gsrnamespace: '6', gsrlimit: '40', gsrsearch: colour ? `${name} ${colour}` : name }),
  ]);
  let pages = [...search, ...named, ...album];
  let photos = rank(pages, name, colour);
  if (photos.length < ENOUGH) {
    pages = [...pages, ...(await articlePhotos(name))];
    photos = rank(pages, name, colour);
  }
  if (photos.length > 0) return photos;
  const { data } = await api.get('/seller/photos', { params: { name, colour } });
  return data.photos;
}
