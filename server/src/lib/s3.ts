/**
 * S3-compatible object store (Cloudflare R2, Backblaze B2, AWS S3, MinIO, …).
 * The AWS SDK v3 default CRC32 checksums break R2, so they are left off unless required.
 */
import { createReadStream, type ReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import {
  S3Client,
  GetObjectCommand,
  HeadObjectCommand,
  HeadBucketCommand,
  DeleteObjectsCommand,
  CopyObjectCommand,
  NotFound,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';

export function s3ObjectKey(blobId: string): string {
  return `blobs/${blobId}`;
}

export interface ObjectRange { start: number; end: number }

export interface ObjectStore {
  putFile(key: string, filePath: string, size: number): Promise<void>;
  getStream(key: string, range?: ObjectRange): Promise<{ stream: Readable; contentLength: number; totalSize: number }>;
  head(key: string): Promise<{ size: number } | null>;
  delete(keys: string[]): Promise<void>;
  copy(srcKey: string, destKey: string): Promise<void>;
  ping?(): Promise<void>;
}

export type S3Settings = {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  region: string;
};

export function createS3Client(cfg: S3Settings): S3Client {
  const options: S3ClientConfig = {
    region: cfg.region || 'auto',
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    // Required for R2 / B2 / MinIO. AWS S3 also accepts path-style when an endpoint is set.
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  };
  if (cfg.endpoint) options.endpoint = cfg.endpoint;
  return new S3Client(options);
}

export class S3ObjectStore implements ObjectStore {
  constructor(private readonly client: S3Client, private readonly bucket: string) {}

  async putFile(key: string, filePath: string, size: number): Promise<void> {
    const body: ReadStream = createReadStream(filePath);
    const upload = new Upload({
      client: this.client,
      params: {
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentLength: size,
        ContentType: 'application/octet-stream',
      },
    });
    try {
      await upload.done();
    } finally {
      body.destroy();
    }
  }

  async getStream(key: string, range?: ObjectRange) {
    const head = await this.head(key);
    if (!head) throw Object.assign(new Error('Object not found'), { status: 404 });
    const totalSize = head.size;
    const start = range ? range.start : 0;
    const end = range ? range.end : Math.max(0, totalSize - 1);
    const cmd: ConstructorParameters<typeof GetObjectCommand>[0] = { Bucket: this.bucket, Key: key };
    if (range || start !== 0 || (totalSize > 0 && end !== totalSize - 1)) {
      cmd.Range = `bytes=${start}-${end}`;
    }
    const out = await this.client.send(new GetObjectCommand(cmd));
    const body = out.Body;
    if (!body) throw new Error('S3 GetObject returned an empty body');
    const stream = body instanceof Readable ? body : Readable.fromWeb(body as any);
    const contentLength = Number(out.ContentLength ?? (end - start + 1));
    return { stream, contentLength, totalSize };
  }

  async head(key: string): Promise<{ size: number } | null> {
    try {
      const out = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: Number(out.ContentLength ?? 0) };
    } catch (e) {
      if (e instanceof NotFound || (e as { name?: string; $metadata?: { httpStatusCode?: number } }).name === 'NotFound'
        || (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
        return null;
      }
      throw e;
    }
  }

  async delete(keys: string[]): Promise<void> {
    const unique = [...new Set(keys.filter(Boolean))];
    for (let i = 0; i < unique.length; i += 1000) {
      const batch = unique.slice(i, i + 1000);
      await this.client.send(new DeleteObjectsCommand({
        Bucket: this.bucket,
        Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
      }));
    }
  }

  async copy(srcKey: string, destKey: string): Promise<void> {
    const src = `${this.bucket}/${srcKey}`.split('/').map(encodeURIComponent).join('/');
    await this.client.send(new CopyObjectCommand({
      Bucket: this.bucket,
      Key: destKey,
      CopySource: src,
    }));
  }

  async ping(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }
}

export function createConfiguredS3Store(cfg: S3Settings & { enabled: boolean }): S3ObjectStore | null {
  if (!cfg.enabled) return null;
  return new S3ObjectStore(createS3Client(cfg), cfg.bucket);
}

/** In-memory ObjectStore used by unit tests (no network, no credentials). */
export class MemoryObjectStore implements ObjectStore {
  readonly objects = new Map<string, Buffer>();

  async putFile(key: string, filePath: string, _size: number): Promise<void> {
    const fs = await import('node:fs/promises');
    this.objects.set(key, await fs.readFile(filePath));
  }

  async putBuffer(key: string, buf: Buffer) { this.objects.set(key, buf); }

  async getStream(key: string, range?: ObjectRange) {
    const buf = this.objects.get(key);
    if (!buf) throw Object.assign(new Error('Object not found'), { status: 404 });
    const start = range ? range.start : 0;
    const end = range ? range.end : buf.length - 1;
    const slice = buf.subarray(start, end + 1);
    return { stream: Readable.from(slice), contentLength: slice.length, totalSize: buf.length };
  }

  async head(key: string) {
    const buf = this.objects.get(key);
    return buf ? { size: buf.length } : null;
  }

  async delete(keys: string[]) { for (const k of keys) this.objects.delete(k); }

  async copy(srcKey: string, destKey: string) {
    const buf = this.objects.get(srcKey);
    if (!buf) throw Object.assign(new Error('Object not found'), { status: 404 });
    this.objects.set(destKey, Buffer.from(buf));
  }
}
