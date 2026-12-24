import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { env } from '../config/env';
import { query, queryOne } from '../db/pool';

export interface StorageDriver {
  save(buffer: Buffer, originalName: string, folder: string, meta?: SaveMeta): Promise<string>;
  getUrl(key: string): string;

  read(key: string): Promise<StoredFile | null>;
  readPart(key: string, part: FilePart): Promise<StoredPart | null>;
  delete(key: string): Promise<void>;
}

export interface SaveMeta {
  mimeType?: string;
  uploadedBy?: string | null;
}

export interface StoredFile {
  data: Buffer;
  mimeType: string;
  byteSize: number;
  filename: string | null;
}

export interface FilePart {
  start: number | null;
  end: number | null;
}

export interface StoredPart {
  data: Buffer | null;
  mimeType: string;
  byteSize: number;
  start: number;
  end: number;
}

function resolvePart(part: FilePart, byteSize: number): { start: number; end: number } | null {
  const start = part.start === null ? Math.max(0, byteSize - (part.end ?? 0)) : part.start;
  const end = part.start === null || part.end === null ? byteSize - 1 : Math.min(part.end, byteSize - 1);
  return start >= byteSize || start > end ? null : { start, end };
}

function cutPart(file: StoredFile | null, part: FilePart): StoredPart | null {
  if (!file) return null;
  const range = resolvePart(part, file.byteSize);
  return {
    data: range ? file.data.subarray(range.start, range.end + 1) : null,
    mimeType: file.mimeType,
    byteSize: file.byteSize,
    start: range?.start ?? 0,
    end: range?.end ?? 0,
  };
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.heic': 'image/heic', '.heif': 'image/heif',
  '.weba': 'audio/webm', '.webm': 'audio/webm', '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.aac': 'audio/aac', '.wav': 'audio/wav',
  '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
};

function mimeFromExtension(key: string): string {
  return MIME_BY_EXTENSION[path.extname(key).toLowerCase()] ?? 'application/octet-stream';
}

function buildKey(originalName: string, folder: string): string {
  const ext = path.extname(originalName) || '.bin';
  return `${folder}/${randomUUID()}${ext}`;
}

const HOT_FILE_BYTES = 6 * 1024 * 1024;
const HOT_TOTAL_BYTES = 48 * 1024 * 1024;

class HotFiles {
  private files = new Map<string, StoredFile>();
  private waiting = new Map<string, Promise<StoredFile | null>>();
  private size = 0;

  get(key: string, load: () => Promise<StoredFile | null>): Promise<StoredFile | null> {
    const kept = this.files.get(key);
    if (kept) {
      this.files.delete(key);
      this.files.set(key, kept);
      return Promise.resolve(kept);
    }
    const running = this.waiting.get(key);
    if (running) return running;
    const next = load()
      .then((file) => { if (file && this.waiting.get(key) === next) this.keep(key, file); return file; })
      .finally(() => { if (this.waiting.get(key) === next) this.waiting.delete(key); });
    this.waiting.set(key, next);
    return next;
  }

  drop(key: string) {
    this.waiting.delete(key);
    const file = this.files.get(key);
    if (!file) return;
    this.size -= file.data.byteLength;
    this.files.delete(key);
  }

  private keep(key: string, file: StoredFile) {
    if (file.data.byteLength > HOT_FILE_BYTES) return;
    this.files.set(key, file);
    this.size += file.data.byteLength;
    for (const old of this.files.keys()) {
      if (this.size <= HOT_TOTAL_BYTES) break;
      this.drop(old);
    }
  }
}

const hotFiles = new HotFiles();

class DatabaseStorageDriver implements StorageDriver {
  async save(buffer: Buffer, originalName: string, folder: string, meta: SaveMeta = {}): Promise<string> {
    const key = buildKey(originalName, folder);
    await query(
      `INSERT INTO uploaded_files (key, folder, filename, mime_type, byte_size, data, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        key,
        folder,
        originalName,
        meta.mimeType ?? 'application/octet-stream',
        buffer.byteLength,
        buffer,
        meta.uploadedBy ?? null,
      ]
    );
    return key;
  }

  getUrl(key: string): string {

    return `${env.publicUrl}/uploads/${key}`;
  }

  read(key: string): Promise<StoredFile | null> {
    return key.startsWith('feed/') ? hotFiles.get(key, () => this.load(key)) : this.load(key);
  }

  private async load(key: string): Promise<StoredFile | null> {
    const row = await queryOne<{ data: Buffer; mime_type: string; byte_size: number; filename: string | null }>(
      'SELECT data, mime_type, byte_size, filename FROM uploaded_files WHERE key = $1',
      [key]
    );
    if (!row) return null;
    return { data: row.data, mimeType: row.mime_type, byteSize: row.byte_size, filename: row.filename };
  }

  async readPart(key: string, part: FilePart): Promise<StoredPart | null> {
    const info = await queryOne<{ mime_type: string; byte_size: number }>('SELECT mime_type, byte_size FROM uploaded_files WHERE key = $1', [key]);
    if (!info) return null;
    const range = resolvePart(part, info.byte_size);
    if (!range) return { data: null, mimeType: info.mime_type, byteSize: info.byte_size, start: 0, end: 0 };
    if (key.startsWith('feed/') && info.byte_size <= HOT_FILE_BYTES) return cutPart(await this.read(key), part);
    const row = await queryOne<{ data: Buffer }>(
      'SELECT substring(data FROM $2::int FOR $3::int) AS data FROM uploaded_files WHERE key = $1',
      [key, range.start + 1, range.end - range.start + 1]
    );
    return row && { data: row.data, mimeType: info.mime_type, byteSize: info.byte_size, ...range };
  }

  async delete(key: string): Promise<void> {
    hotFiles.drop(key);
    await query('DELETE FROM uploaded_files WHERE key = $1', [key]);
  }
}

class R2StorageDriver implements StorageDriver {
  private client: S3Client;
  private bucket: string;

  private legacy = new DatabaseStorageDriver();

  constructor() {
    const { endpoint, accessKeyId, secretAccessKey, bucket, region } = env.r2;

    const missing = [
      !endpoint && 'R2_ENDPOINT (or R2_ACCOUNT_ID)',
      !accessKeyId && 'R2_ACCESS_KEY_ID',
      !secretAccessKey && 'R2_SECRET_ACCESS_KEY',
      !bucket && 'R2_BUCKET',
    ].filter(Boolean);
    if (missing.length) {
      throw new Error(`STORAGE_DRIVER=r2 but ${missing.join(', ')} not set`);
    }

    this.bucket = bucket;
    this.client = new S3Client({
      region,
      endpoint,

      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  async save(buffer: Buffer, originalName: string, folder: string, meta: SaveMeta = {}): Promise<string> {
    const key = buildKey(originalName, folder);
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: buffer,
      ContentType: meta.mimeType ?? mimeFromExtension(key),
      ContentLength: buffer.byteLength,
    }));
    return key;
  }

  getUrl(key: string): string {

    return `${env.publicUrl}/uploads/${key}`;
  }

  async read(key: string): Promise<StoredFile | null> {
    try {
      const result = await this.client.send(new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }));
      if (!result.Body) return null;
      const data = Buffer.from(await result.Body.transformToByteArray());
      return {
        data,
        mimeType: result.ContentType ?? mimeFromExtension(key),
        byteSize: data.byteLength,
        filename: path.basename(key),
      };
    } catch (err) {
      if (!isNotFound(err)) throw err;

      return this.legacy.read(key);
    }
  }

  async readPart(key: string, part: FilePart): Promise<StoredPart | null> {
    const wanted = part.start === null ? `bytes=-${part.end ?? 0}` : `bytes=${part.start}-${part.end ?? ''}`;
    try {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: wanted }));
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(result.ContentRange ?? '');
      if (!result.Body || !match) return cutPart(await this.read(key), part);
      return {
        data: Buffer.from(await result.Body.transformToByteArray()),
        mimeType: result.ContentType ?? mimeFromExtension(key),
        byteSize: Number(match[3]),
        start: Number(match[1]),
        end: Number(match[2]),
      };
    } catch (err) {
      if (isNotFound(err)) return this.legacy.readPart(key, part);
      return cutPart(await this.read(key), part);
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));

    await this.legacy.delete(key);
  }
}

function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === 'NoSuchKey' || e?.name === 'NotFound'
    || e?.Code === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
}

class LocalStorageDriver implements StorageDriver {
  private root = path.resolve(process.cwd(), env.uploadDir);

  constructor() {
    fs.mkdirSync(this.root, { recursive: true });
  }

  async save(buffer: Buffer, originalName: string, folder: string): Promise<string> {
    const key = buildKey(originalName, folder);
    const fullPath = path.join(this.root, key);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buffer);
    return key;
  }

  getUrl(key: string): string {
    return `${env.publicUrl}/uploads/${key}`;
  }

  async read(key: string): Promise<StoredFile | null> {
    const fullPath = path.join(this.root, key);

    if (!fullPath.startsWith(this.root)) return null;
    if (!fs.existsSync(fullPath)) return null;
    const data = fs.readFileSync(fullPath);

    return {
      data,
      mimeType: mimeFromExtension(key),
      byteSize: data.byteLength,
      filename: path.basename(key),
    };
  }

  async readPart(key: string, part: FilePart): Promise<StoredPart | null> {
    return cutPart(await this.read(key), part);
  }

  async delete(key: string): Promise<void> {
    const fullPath = path.join(this.root, key);
    if (fullPath.startsWith(this.root) && fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  }
}

export let activeStorageDriver: 'database' | 'local' | 's3' | 'r2' = 'database';

function getStorageDriver(): StorageDriver {

  if (env.storageDriver === 'local' && env.nodeEnv === 'production') {
    console.warn(
      '[storage] STORAGE_DRIVER=local is not durable in production — a container disk ' +
      'does not survive a restart and is not shared between instances, so uploads would ' +
      'disappear minutes after being sent. Falling back to the database driver. ' +
      'Remove STORAGE_DRIVER from the environment to silence this warning.'
    );
    activeStorageDriver = 'database';
    return new DatabaseStorageDriver();
  }

  switch (env.storageDriver) {
    case 'local':
      activeStorageDriver = 'local';
      return new LocalStorageDriver();

    case 'r2':
    case 's3':
      activeStorageDriver = env.storageDriver;
      return new R2StorageDriver();
    case 'database':
    default:
      activeStorageDriver = 'database';
      return new DatabaseStorageDriver();
  }
}

export const storageService = getStorageDriver();

export const localDriver = new LocalStorageDriver();
