import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from './env.js';
import { Errors } from '../utils/errors.js';

const PRIVATE_DIR = path.resolve(process.cwd(), env.LOCAL_STORAGE_DIR);

async function ensurePrivateDir() {
  await fs.mkdir(PRIVATE_DIR, { recursive: true });
}

function resolveSafePath(storageKey) {
  // Strictly allow only safe UUID/hex/extension keys to prevent path traversal
  if (!/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(storageKey)) {
    throw Errors.badRequest('Invalid storage key');
  }
  const fullPath = path.resolve(PRIVATE_DIR, storageKey);
  if (!fullPath.startsWith(PRIVATE_DIR + path.sep)) {
    throw Errors.badRequest('Invalid storage path');
  }
  return fullPath;
}

export function generateStorageKey(mime) {
  const extMap = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
  };
  const ext = extMap[mime] || 'bin';
  return `${crypto.randomUUID()}.${ext}`;
}

/**
 * Inspects file magic bytes to verify actual binary format against allowed MIME types.
 * Explicitly rejects SVG, HTML, executables, and spoofed Content-Types.
 */
export function detectMimeFromMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: %PDF-
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  return null;
}

/**
 * Private file storage adapter.
 * Defaults to local non-public disk directory for development/testing.
 * Can be configured with S3-compatible / Supabase Storage credentials for cloud deployment.
 */
export async function putObject(storageKey, buffer, mime) {
  if (env.STORAGE_PROVIDER === 's3') {
    if (!env.STORAGE_URL || !env.STORAGE_KEY || !env.STORAGE_BUCKET) {
      throw Errors.serviceUnavailable(
        'Cloud private storage is not configured (missing STORAGE_URL, STORAGE_KEY, or STORAGE_BUCKET)'
      );
    }
    const url = `${env.STORAGE_URL.replace(/\/$/, '')}/object/${env.STORAGE_BUCKET}/${storageKey}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.STORAGE_KEY}`,
        'Content-Type': mime,
        'x-upsert': 'false',
      },
      body: buffer,
    });
    if (!res.ok) {
      throw new Error(`Private object storage upload failed (${res.status})`);
    }
    return { key: storageKey };
  }

  await ensurePrivateDir();
  const fullPath = resolveSafePath(storageKey);
  await fs.writeFile(fullPath, buffer, { mode: 0o600 });
  return { key: storageKey };
}

export async function getObjectBuffer(storageKey) {
  if (env.STORAGE_PROVIDER === 's3') {
    if (!env.STORAGE_URL || !env.STORAGE_KEY || !env.STORAGE_BUCKET) {
      throw Errors.serviceUnavailable('Cloud private storage is not configured');
    }
    const url = `${env.STORAGE_URL.replace(/\/$/, '')}/object/authenticated/${env.STORAGE_BUCKET}/${storageKey}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${env.STORAGE_KEY}`,
      },
    });
    if (!res.ok) {
      throw Errors.notFound('Attachment file not found in storage');
    }
    const arrBuf = await res.arrayBuffer();
    return Buffer.from(arrBuf);
  }

  const fullPath = resolveSafePath(storageKey);
  try {
    return await fs.readFile(fullPath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw Errors.notFound('Attachment file not found');
    }
    throw err;
  }
}

export async function deleteObject(storageKey) {
  if (env.STORAGE_PROVIDER === 's3') {
    if (!env.STORAGE_URL || !env.STORAGE_KEY || !env.STORAGE_BUCKET) {
      return;
    }
    const url = `${env.STORAGE_URL.replace(/\/$/, '')}/object/${env.STORAGE_BUCKET}/${storageKey}`;
    await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${env.STORAGE_KEY}`,
      },
    });
    return;
  }

  const fullPath = resolveSafePath(storageKey);
  try {
    await fs.unlink(fullPath);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}
