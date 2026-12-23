import { detectMimeType } from '../utils/fileSignature';

const IMAGES: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const PLACE = /[+-]\d{2}\.\d{3,}[+-]\d{3}\.\d{3,}(?:[+-]\d+(?:\.\d+)?)?\//g;

export interface FeedFile {
  kind: 'image' | 'video';
  mimeType: string;
  extension: string;
  data: Buffer;
}

function withoutPlace(buffer: Buffer): Buffer {
  const found = [...buffer.toString('latin1').matchAll(PLACE)];
  if (!found.length) return buffer;
  const copy = Buffer.from(buffer);
  for (const match of found) copy.write(match[0].replace(/\d/g, '0'), match.index, 'latin1');
  return copy;
}

export function readMedia(buffer: Buffer): FeedFile | null {
  const detected = detectMimeType(buffer);
  if (detected && IMAGES[detected]) return { kind: 'image', mimeType: detected, extension: IMAGES[detected], data: buffer };
  if (buffer.length < 12 || buffer.toString('latin1', 4, 8) !== 'ftyp') return null;
  const brand = buffer.toString('latin1', 8, 12).trim().toLowerCase();
  if (/^(m4a|m4b|m4p|heic|heix|heif|hevc|mif1|msf1|avif)$/.test(brand)) return null;
  const quicktime = brand === 'qt';
  return { kind: 'video', mimeType: quicktime ? 'video/quicktime' : 'video/mp4', extension: quicktime ? '.mov' : '.mp4', data: withoutPlace(buffer) };
}
