import { Request, Response } from 'express';
import { storageService } from '../services/storage.service';
import { ApiError } from '../middleware/errorHandler';

const CACHE_SECONDS = 60 * 60 * 24 * 365;

const PRIVATE_FOLDERS = ['verification', 'seller-verification', 'identity', 'id', 'kyc'];
const SAFE_KEY = /^[a-z0-9_-]+\/[a-z0-9-]+\.[a-z0-9]{1,5}$/i;

export async function serve(req: Request, res: Response) {
  const key = req.params[0];
  if (!key || !SAFE_KEY.test(key)) throw new ApiError(404, 'File not found');
  if (PRIVATE_FOLDERS.includes(key.split('/')[0].toLowerCase())) throw new ApiError(404, 'File not found');

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    const part = await storageService.readPart(key, { start: range[1] ? Number(range[1]) : null, end: range[2] ? Number(range[2]) : null });
    if (!part) throw new ApiError(404, 'File not found');
    setHeaders(res, part.mimeType);
    if (!part.data) {
      res.setHeader('Content-Range', `bytes */${part.byteSize}`);
      return res.status(416).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${part.start}-${part.end}/${part.byteSize}`);
    res.setHeader('Content-Length', String(part.data.byteLength));
    return res.end(part.data);
  }

  const file = await storageService.read(key);
  if (!file) throw new ApiError(404, 'File not found');
  setHeaders(res, file.mimeType);
  res.setHeader('Content-Length', String(file.byteSize));
  return res.end(file.data);
}

function setHeaders(res: Response, mimeType: string) {
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Cache-Control', `public, max-age=${CACHE_SECONDS}, immutable`);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
}
