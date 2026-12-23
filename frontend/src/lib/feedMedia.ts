import { api } from '../services/api';

export interface Chosen { id: string; kind: 'image' | 'video'; file: Blob; preview: string; poster: Blob | null; width: number; height: number }

const LONGEST_SIDE = 1440;
const MAX_VIDEO = 30 * 1024 * 1024;
const MAX_SECONDS = 60;

function draw(source: CanvasImageSource, width: number, height: number, side: number): Promise<Blob> {
  const scale = Math.min(1, side / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('That photo could not be read'))), 'image/jpeg', 0.86));
}

async function photo(file: File): Promise<Chosen> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode().catch(() => { throw new Error('That photo could not be read'); });
    const blob = await draw(image, image.naturalWidth, image.naturalHeight, LONGEST_SIDE);
    return { id: crypto.randomUUID(), kind: 'image', file: blob, preview: URL.createObjectURL(blob), poster: null, width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(source);
  }
}

function until(target: HTMLVideoElement, event: string, ms: number): Promise<boolean> {
  return new Promise((done) => {
    const timer = window.setTimeout(() => done(false), ms);
    target.addEventListener(event, () => { window.clearTimeout(timer); done(true); }, { once: true });
  });
}

async function video(file: File): Promise<Chosen> {
  if (file.size > MAX_VIDEO) throw new Error('That video is too big. Choose one under 30 MB.');
  const preview = URL.createObjectURL(file);
  const player = document.createElement('video');
  player.muted = true;
  player.playsInline = true;
  player.preload = 'auto';
  player.src = preview;
  if (!(await until(player, 'loadeddata', 12_000))) { URL.revokeObjectURL(preview); throw new Error('That video could not be read'); }
  if (player.duration > MAX_SECONDS + 1) { URL.revokeObjectURL(preview); throw new Error('Choose a video of 60 seconds or less'); }
  const moved = until(player, 'seeked', 4000);
  player.currentTime = Math.min(0.5, player.duration / 2);
  await moved;
  const poster = await draw(player, player.videoWidth, player.videoHeight, 1080).catch(() => null);
  return { id: crypto.randomUUID(), kind: 'video', file, preview, poster, width: player.videoWidth, height: player.videoHeight };
}

export const prepare = (file: File): Promise<Chosen> => (file.type.startsWith('video/') ? video(file) : photo(file));

async function send(blob: Blob, name: string, onProgress: (sent: number) => void): Promise<string> {
  const form = new FormData();
  form.append('file', blob, name);
  const { data } = await api.post('/feed/media', form, { headers: { 'Content-Type': 'multipart/form-data' }, onUploadProgress: (e) => onProgress(e.loaded) });
  return data.url as string;
}

export async function uploadAll(chosen: Chosen[], onProgress: (part: number) => void) {
  const total = chosen.reduce((sum, c) => sum + c.file.size, 0);
  let before = 0;
  const media = [];
  for (const c of chosen) {
    const url = await send(c.file, c.kind === 'image' ? 'photo.jpg' : 'video.mp4', (sent) => onProgress(Math.min(1, (before + sent) / total)));
    before += c.file.size;
    const posterUrl = c.poster ? await send(c.poster, 'cover.jpg', () => undefined) : null;
    media.push({ kind: c.kind, url, posterUrl, width: c.width, height: c.height });
  }
  return media;
}
