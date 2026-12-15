import { randomUUID } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdir, unlink } from 'fs/promises';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

const SAFE_STORED_FILENAME_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,10})?$/i;
const SAFE_EXTENSION_REGEX = /^[a-z0-9]{1,10}$/i;
const CONTROL_AND_QUOTE_REGEX = /[\u0000-\u001F\u007F"\\/:*?<>|]/g;

export class PathTraversalError extends Error {
  constructor(message = 'Invalid file path') {
    super(message);
    this.name = 'PathTraversalError';
  }
}

export class FileTooLargeError extends Error {
  readonly maxBytes: number;
  constructor(maxBytes: number) {
    super(`File exceeds maximum allowed size of ${maxBytes} bytes`);
    this.name = 'FileTooLargeError';
    this.maxBytes = maxBytes;
  }
}

export function getUploadsDir(): string {
  return path.resolve(process.cwd(), 'uploads');
}

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.posix.basename(rawName.replace(/\\/g, '/'));
  const cleaned = base.replace(CONTROL_AND_QUOTE_REGEX, '_').trim();
  const truncated = cleaned.slice(0, 200);
  if (!truncated || truncated === '.' || truncated === '..') {
    return 'download.bin';
  }
  return truncated;
}

export function buildStoredFilename(originalName: string): string {
  const safeOriginal = sanitizeOriginalFilename(originalName);
  const lastDot = safeOriginal.lastIndexOf('.');
  let ext = '';
  if (lastDot > 0 && lastDot < safeOriginal.length - 1) {
    const candidate = safeOriginal.slice(lastDot + 1);
    if (SAFE_EXTENSION_REGEX.test(candidate)) {
      ext = candidate.toLowerCase();
    }
  }
  return ext ? `${randomUUID()}.${ext}` : randomUUID();
}

export function resolveSafeUploadPath(
  storedFilename: string,
  uploadsRoot: string = getUploadsDir()
): string {
  if (!SAFE_STORED_FILENAME_REGEX.test(storedFilename)) {
    throw new PathTraversalError('Stored filename failed format validation.');
  }

  const normalizedRoot = path.resolve(/*turbopackIgnore: true*/ uploadsRoot);
  const resolved = path.resolve(/*turbopackIgnore: true*/ normalizedRoot, storedFilename);

  if (!resolved.startsWith(normalizedRoot + path.sep)) {
    throw new PathTraversalError('Resolved path escapes uploads directory.');
  }

  return resolved;
}

export function buildContentDisposition(originalName: string): string {
  const safeName = sanitizeOriginalFilename(originalName);
  const asciiFallback = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;]/g, '_') || 'download.bin';
  const rfc5987Encoded = encodeURIComponent(safeName).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${rfc5987Encoded}`;
}

export async function streamFileToDisk(
  file: File,
  destPath: string,
  maxBytes: number
): Promise<number> {
  if (file.size > maxBytes) {
    throw new FileTooLargeError(maxBytes);
  }

  const uploadsDir = path.dirname(destPath);
  await mkdir(uploadsDir, { recursive: true, mode: 0o700 });

  let writtenBytes = 0;
  const webStream = file.stream();
  const reader = webStream.getReader();

  const nodeReadable = new Readable({
    async read() {
      try {
        const { done, value } = await reader.read();
        if (done) {
          this.push(null);
          return;
        }
        writtenBytes += value.byteLength;
        if (writtenBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          this.destroy(new FileTooLargeError(maxBytes));
          return;
        }
        this.push(Buffer.from(value));
      } catch (err) {
        this.destroy(err instanceof Error ? err : new Error('Stream read error'));
      }
    },
  });

  const writeStream = createWriteStream(destPath, { flags: 'wx', mode: 0o600 });

  try {
    await pipeline(nodeReadable, writeStream);
    return writtenBytes;
  } catch (err) {
    await unlink(destPath).catch(() => {});
    throw err;
  }
}
