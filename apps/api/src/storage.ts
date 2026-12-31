import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { env, useS3 } from './env';

let s3: S3Client | null = null;
if (useS3) {
  s3 = new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
  });
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/webm': 'webm',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
};

export function safeExtension(filename: string, contentType?: string | null) {
  const ext = path.extname(filename).replace(/[^a-zA-Z0-9.]/g, '').toLowerCase();
  if (ext && ext.length <= 8) return ext.slice(1);
  if (contentType && MIME_EXT[contentType]) return MIME_EXT[contentType];
  return 'bin';
}

export interface StoredFile {
  key: string;
  url: string;
  size: number;
}

export async function storeBuffer(prefix: string, originalName: string, contentType: string | null, buffer: Buffer): Promise<StoredFile> {
  const ext = safeExtension(originalName || 'file', contentType);
  const key = `${prefix}/${nanoid(20)}.${ext}`;
  if (s3) {
    await s3.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: contentType || 'application/octet-stream',
      }),
    );
    const base = env.S3_PUBLIC_URL || `${env.S3_ENDPOINT!.replace(/\/$/, '')}/${env.S3_BUCKET}`;
    return { key, url: `${base}/${key}`, size: buffer.length };
  }
  const full = path.join(env.UPLOAD_DIR, key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, buffer);
  return { key, url: `/uploads/${key}`, size: buffer.length };
}

export async function deleteStored(url: string) {
  if (!url) return;
  try {
    if (url.startsWith('/uploads/')) {
      const key = url.slice('/uploads/'.length);
      const full = path.join(env.UPLOAD_DIR, key);
      if (full.startsWith(env.UPLOAD_DIR)) await fs.unlink(full).catch(() => null);
    } else if (s3 && url.includes('/')) {
      const key = url.split('/').slice(-2).join('/');
      await s3.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key })).catch(() => null);
    }
  } catch {
    /* ignore */
  }
}

/** Read basic image dimensions from PNG/GIF/JPEG/WebP buffers without dependencies. */
export function imageDimensions(buf: Buffer, contentType?: string | null): { width: number; height: number } | null {
  try {
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (buf.length > 10 && buf.toString('ascii', 0, 3) === 'GIF') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < buf.length - 8) {
        if (buf[i] !== 0xff) {
          i++;
          continue;
        }
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        }
        i += 2 + len;
      }
    }
    if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const fmt = buf.toString('ascii', 12, 16);
      if (fmt === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (fmt === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (fmt === 'VP8L') {
        const b = buf.readUInt32LE(21);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
    }
  } catch {
    /* ignore */
  }
  void contentType;
  return null;
}

/** Record whether an image is animated (GIF or animated WebP/PNG). */
export function isAnimatedImage(buf: Buffer, contentType?: string | null): boolean {
  if (buf.length > 10 && buf.toString('ascii', 0, 3) === 'GIF') return true;
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 12, 16) === 'VP8X') {
    return (buf[20] & 0x02) !== 0;
  }
  if (contentType === 'image/png') {
    let i = 8;
    while (i < buf.length - 8) {
      const len = buf.readUInt32BE(i);
      const type = buf.toString('ascii', i + 4, i + 8);
      if (type === 'acTL') return true;
      if (type === 'IDAT' || type === 'IEND') break;
      i += 12 + len;
    }
  }
  return false;
}
