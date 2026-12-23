import { Request, Response } from 'express';
import { z } from 'zod';
import { ApiError } from '../middleware/errorHandler';
import { storageService } from '../services/storage.service';
import { contentMatchesDeclaredType } from '../utils/fileSignature';

const SOURCE = 'https://api.openverse.org/v1/images/';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const HEADERS = { 'User-Agent': 'photo-finder/1.0' };
const MAX_BYTES = 8 * 1024 * 1024;
const CACHE_MS = 6 * 60 * 60 * 1000;
const CACHE_SIZE = 300;
const EXTENSIONS: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const FILLER = new Set(['the', 'and', 'for', 'with', 'new', 'a', 'of', 'in']);

interface SourceImage {
  id: string;
  url: string;
  title: string | null;
  creator: string | null;
  license: string;
  license_version: string | null;
  tags?: { name: string }[];
}

export interface FoundPhoto {
  inColour: boolean;
  id: string;
  title: string;
  previewUrl: string;
  credit: string | null;
}

interface CommonsPage {
  pageid: number;
  title: string;
  index?: number;
  imageinfo?: {
    thumburl?: string;
    mime: string;
    extmetadata?: Record<string, { value: string } | undefined>;
  }[];
}

const cache = new Map<string, { at: number; photos: FoundPhoto[] }>();

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w));
}

const COLOURS = ['black', 'white', 'silver', 'gray', 'gold', 'blue', 'red', 'green', 'purple', 'pink', 'yellow', 'orange', 'brown', 'beige', 'midnight', 'starlight', 'graphite'];

function colourWords(text: string): string[] {
  return words(text.toLowerCase().replace(/grey/g, 'gray'));
}

function shadesOf(colour: string): string[] {
  const all = colourWords(colour).filter((word) => word !== 'titanium');
  const known = all.filter((word) => COLOURS.includes(word));
  return known.length > 0 ? known : all;
}

function creditFor(image: SourceImage): string | null {
  if (image.license === 'cc0' || image.license === 'pdm') return null;
  return `Photo: ${image.creator || 'unknown'}, CC ${image.license.toUpperCase()}${image.license_version ? ` ${image.license_version}` : ''}`;
}

function sized(image: SourceImage, width: 500 | 960): string {
  const fallback = `${SOURCE}${image.id}/thumb/`;
  let url: URL;
  try { url = new URL(image.url); } catch { return fallback; }
  if (url.protocol !== 'https:') return fallback;
  if (url.hostname === 'live.staticflickr.com') return url.href;
  const file = url.hostname === 'upload.wikimedia.org' && url.pathname.match(/^\/wikipedia\/commons\/([0-9a-f]\/[0-9a-f]{2})\/([^/]+\.(?:jpe?g|png|webp))$/i);
  return file ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${file[1]}/${file[2]}/${width}px-${file[2]}` : fallback;
}

async function read(url: string): Promise<globalThis.Response> {
  const res = await fetch(url, { headers: HEADERS, redirect: 'error', signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (!res) throw new ApiError(502, 'Could not reach the photo library. Try again.');
  if (res.status === 429) throw new ApiError(429, 'Too many photo searches right now. Try again in a minute.');
  if (res.status === 404) throw new ApiError(404, 'That photo is no longer available');
  if (!res.ok) throw new ApiError(502, 'The photo library is not answering. Try again.');
  return res;
}

export function rankPhotos(images: SourceImage[], name: string, colour: string): FoundPhoto[] {
  const wanted = words(name);
  const shade = shadesOf(colour);
  const models = wanted.filter((w) => /\d/.test(w));
  return images
    .map((image) => {
      const title = new Set(words(image.title ?? ''));
      const everything = new Set([...title, ...(image.tags ?? []).flatMap((t) => words(t.name))]);
      const seen = new Set(colourWords([image.title ?? '', ...(image.tags ?? []).map((t) => t.name)].join(' ')));
      const inColour = shade.some((w) => seen.has(w));
      const matched = wanted.filter((w) => everything.has(w)).length;
      const usable = models.every((m) => everything.has(m)) && matched >= Math.ceil(wanted.length / 2);
      const score = matched + wanted.filter((w) => title.has(w)).length + (inColour ? 2 : 0);
      return { image, usable, score, inColour };
    })
    .filter((x) => x.usable)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ image, inColour }) => ({
      inColour,
      id: image.id,
      title: image.title || name,
      previewUrl: sized(image, 500),
      credit: creditFor(image),
    }));
}

function plain(html: string | undefined): string {
  return (html ?? '').replace(/<[^>]*>/g, ' ').replace(/&[a-z0-9#]+;/gi, ' ').replace(/\s+/g, ' ').trim();
}

function commonsLicense(page: CommonsPage): string | null {
  const name = plain(page.imageinfo?.[0]?.extmetadata?.LicenseShortName?.value);
  return /^(cc0|public domain|cc by(-sa)? \d(\.\d)?( [a-z]{2,3})?$)/i.test(name) ? name : null;
}

function commonsCredit(page: CommonsPage, license: string): string | null {
  if (/^(cc0|public domain)/i.test(license)) return null;
  const artist = plain(page.imageinfo?.[0]?.extmetadata?.Artist?.value).slice(0, 80);
  return `Photo: ${artist || 'unknown'}, ${license}, Wikimedia Commons`;
}

async function askWiki<T>(site: string, query: URLSearchParams): Promise<T> {
  const data = (await (await read(`${site}?${query}`)).json()) as { error?: { code: string }; query?: T };
  if (data.error) throw new ApiError(503, 'The photo library is busy. Try again in a minute.');
  return data.query ?? ({} as T);
}

async function commonsPages(params: Record<string, string>, width: 500 | 960): Promise<CommonsPage[]> {
  const query = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|mime|extmetadata',
    iiurlwidth: String(width), iiextmetadatafilter: 'LicenseShortName|Artist|Categories', ...params,
  });
  const data = await askWiki<{ pages?: CommonsPage[] }>(COMMONS, query);
  return (data.pages ?? []).filter((page) => {
    const info = page.imageinfo?.[0];
    return !!info && !!EXTENSIONS[info.mime] && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(info.thumburl ?? '') && commonsLicense(page) !== null;
  });
}

async function searchCommons(name: string, colour: string): Promise<FoundPhoto[]> {
  return commonsPhotos(await commonsPages({ generator: 'search', gsrnamespace: '6', gsrlimit: '40', gsrsearch: name }, 500), name, colour);
}

async function searchWikipedia(name: string, colour: string): Promise<FoundPhoto[]> {
  const query = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrlimit: '3', gsrsearch: name, prop: 'images', imlimit: '100',
  });
  const articles = await askWiki<{ pages?: { index?: number; images?: { title: string }[] }[] }>(WIKIPEDIA, query);
  const files = (articles.pages ?? [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .flatMap((article) => article.images ?? [])
    .map((image) => image.title)
    .filter((title) => /\.(jpe?g|png|webp)$/i.test(title));
  const titles = [...new Set(files)].slice(0, 50);
  return titles.length > 0 ? commonsPhotos(await commonsPages({ titles: titles.join('|') }, 500), name, colour) : [];
}

function commonsPhotos(pages: CommonsPage[], name: string, colour: string): FoundPhoto[] {
  const byId = new Map(pages.map((page) => [String(page.pageid), page]));
  const images = pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((page): SourceImage => ({
    id: String(page.pageid),
    url: '',
    title: page.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''),
    creator: null,
    license: '',
    license_version: null,
    tags: plain(page.imageinfo![0].extmetadata?.Categories?.value).split('|').map((tag) => ({ name: tag })),
  }));
  return rankPhotos(images, name, colour).map((photo) => {
    const page = byId.get(photo.id)!;
    return { ...photo, id: `commons-${photo.id}`, previewUrl: page.imageinfo![0].thumburl!, credit: commonsCredit(page, commonsLicense(page)!) };
  });
}

async function searchOpenverse(name: string, colour: string): Promise<FoundPhoto[]> {
  const params = new URLSearchParams({ q: name, license: 'cc0,pdm,by,by-sa', page_size: '20', mature: 'false' });
  const data = (await (await read(`${SOURCE}?${params}`)).json()) as { results?: SourceImage[] };
  return rankPhotos(data.results ?? [], name, colour);
}

const searchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  colour: z.string().trim().max(40).optional().default(''),
});

export async function findPhotos(req: Request, res: Response) {
  const { name, colour } = searchSchema.parse(req.query);
  const key = `${name}|${colour}`.toLowerCase();
  const known = cache.get(key);
  if (known && Date.now() - known.at < CACHE_MS) return res.json({ photos: known.photos });

  let photos: FoundPhoto[] = [];
  let failure: unknown = null;
  for (const search of [searchCommons, searchWikipedia, searchOpenverse]) {
    try {
      photos = await search(name, colour);
      if (photos.length > 0) break;
    } catch (err) {
      failure = err;
    }
  }
  if (photos.length === 0 && failure) throw failure;
  if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), photos });
  res.json({ photos });
}

async function commonsPhoto(pageId: string): Promise<{ url: string; credit: string | null }> {
  const [page] = await commonsPages({ pageids: pageId }, 960);
  if (!page) throw new ApiError(400, 'That photo cannot be used in a shop');
  return { url: page.imageinfo![0].thumburl!, credit: commonsCredit(page, commonsLicense(page)!) };
}

async function openversePhoto(id: string): Promise<{ url: string; credit: string | null }> {
  const image = (await (await read(`${SOURCE}${id}/`)).json()) as SourceImage;
  if (!['cc0', 'pdm', 'by', 'by-sa'].includes(image.license)) throw new ApiError(400, 'That photo cannot be used in a shop');
  return { url: sized(image, 960), credit: creditFor(image) };
}

const importSchema = z.object({ id: z.union([z.string().uuid(), z.string().regex(/^commons-\d{1,12}$/)]) });

export async function importPhoto(req: Request, res: Response) {
  const { id } = importSchema.parse(req.body);
  const chosen = id.startsWith('commons-') ? await commonsPhoto(id.slice(8)) : await openversePhoto(id);
  const file = await read(chosen.url);
  if (Number(file.headers.get('content-length') ?? 0) > MAX_BYTES) throw new ApiError(400, 'That photo is too large');
  const buffer = Buffer.from(await file.arrayBuffer());
  const declared = (file.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const mime = contentMatchesDeclaredType(buffer, declared);
  if (buffer.length > MAX_BYTES || !mime || !EXTENSIONS[mime]) throw new ApiError(400, 'That photo could not be used. Pick another one.');

  const key = await storageService.save(buffer, `found${EXTENSIONS[mime]}`, 'products', { mimeType: mime, uploadedBy: req.user!.id });
  res.status(201).json({ url: storageService.getUrl(key), credit: chosen.credit });
}
