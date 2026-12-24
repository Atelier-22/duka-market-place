import { api } from '../services/api';

const LONGEST_SIDE = 1440;

export function smallPicture(url: string): string {
  return url.includes('wikimedia.org/') ? url.replace(/\/\d+px-/, '/500px-') : url;
}

export async function toJpeg(source: Blob, side = LONGEST_SIDE, quality = 0.86): Promise<Blob> {
  const address = URL.createObjectURL(source);
  try {
    const image = new Image();
    image.src = address;
    await image.decode().catch(() => { throw new Error('That photo could not be read. Choose another one.'); });
    const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#ffffff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((done, fail) => {
      canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('That photo could not be read. Choose another one.'))), 'image/jpeg', quality);
    });
  } finally {
    URL.revokeObjectURL(address);
  }
}

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => fail(new Error('That photo could not be read. Choose another one.'));
    reader.readAsDataURL(blob);
  });
}

export async function sendPicture(file: Blob, folder: string, side = LONGEST_SIDE): Promise<string> {
  const form = new FormData();
  form.append('file', await toJpeg(file, side), 'photo.jpg');
  const { data } = await api.post(`/uploads?folder=${folder}`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 90_000 });
  return data.url as string;
}
