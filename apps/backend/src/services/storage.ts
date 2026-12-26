import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { type Tx } from '../db';
import type { Env } from '../env';
import { ApiError } from '../http/errors';
import { Upload } from '../models/delivery';
import type { Vault } from './crypto';
import { safeEqual } from './crypto';

export const MAX_UPLOAD = 8 * 1024 * 1024;
const HEAD_BYTES = 16;
const PUT_SECONDS = 600;
const GET_SECONDS = 300;

export interface Storage {
  /** Only a file of exactly this type and size is accepted. */
  putUrl(key: string, contentType: string, size: number): Promise<string>;
  getUrl(key: string): Promise<string>;
  /** Null if it was never sent. */
  size(key: string): Promise<number | null>;
  /** The first bytes, which say what the file really is. */
  head(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  put(key: string, data: Buffer, contentType: string): Promise<void>;
}

class S3Storage implements Storage {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {}
  putUrl(Key: string, ContentType: string, ContentLength: number) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key, ContentType, ContentLength }),
      { expiresIn: PUT_SECONDS, signableHeaders: new Set(['content-type', 'content-length', 'host']) },
    );
  }
  getUrl(Key: string) {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key }), {
      expiresIn: GET_SECONDS,
    });
  }
  async size(Key: string) {
    try {
      return (await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key }))).ContentLength ?? 0;
    } catch (err) {
      if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }
  async head(Key: string) {
    const { Body } = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key, Range: `bytes=0-${HEAD_BYTES - 1}` }),
    );
    return Buffer.from(await Body!.transformToByteArray());
  }
  async remove(Key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key }));
  }
  async get(Key: string) {
    const { Body } = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key }));
    return Buffer.from(await Body!.transformToByteArray());
  }
  async put(Key: string, Body: Buffer, ContentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key, Body, ContentType }));
  }
}

/** Development without a bucket: files on disk behind the same kind of short-lived signed link. */
export class DiskStorage implements Storage {
  constructor(
    private readonly folder: string,
    private readonly origin: string,
    private readonly vault: Vault,
  ) {}
  private sign(action: 'get' | 'put', key: string, extra: string, seconds: number) {
    const until = Date.now() + seconds * 1000;
    const signature = this.vault.hash('file-link', [action, key, extra, until].join('|'));
    return `${this.origin}/v1/files/${key}?${new URLSearchParams({ until: String(until), extra, signature })}`;
  }
  check(action: 'get' | 'put', key: string, query: Record<string, unknown>): boolean {
    const { until, extra, signature } = query;
    if (typeof until !== 'string' || typeof extra !== 'string' || typeof signature !== 'string') return false;
    return (
      Number(until) > Date.now() &&
      safeEqual(signature, this.vault.hash('file-link', [action, key, extra, until].join('|')))
    );
  }
  path = (key: string) => join(this.folder, key);
  putUrl = async (key: string, type: string, size: number) =>
    this.sign('put', key, `${type}:${size}`, PUT_SECONDS);
  getUrl = async (key: string) => this.sign('get', key, '', GET_SECONDS);
  size = async (key: string) =>
    stat(this.path(key)).then(
      (s) => s.size,
      () => null,
    );
  head = async (key: string) => {
    const file = await open(this.path(key));
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  };
  remove = (key: string) => rm(this.path(key), { force: true });
  read = (key: string) => createReadStream(this.path(key));
  get = (key: string) => readFile(this.path(key));
  async put(key: string, data: Buffer) {
    await mkdir(dirname(this.path(key)), { recursive: true });
    await writeFile(this.path(key), data);
  }
}

export function createStorage(env: Env, vault: Vault): Storage {
  if (env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY && env.S3_SECRET_KEY)
    return new S3Storage(
      new S3Client({
        endpoint: env.S3_ENDPOINT,
        region: env.S3_REGION,
        forcePathStyle: true,
        credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
        requestChecksumCalculation: 'WHEN_REQUIRED',
      }),
      env.S3_BUCKET,
    );
  return new DiskStorage(env.UPLOAD_DIR, env.PUBLIC_API_URL ?? `http://localhost:${env.PORT}`, vault);
}

export const FILE_KEY =
  /^(document|product|proof|evidence)\/[0-9a-f]{24}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;

/** The label on an upload is only what the sender claims. These are the marks each kind of file starts with. */
const LOOKS_LIKE: Record<string, (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  'application/pdf': (b) => b.toString('latin1', 0, 5) === '%PDF-',
};

/** Confirms the file really arrived and belongs to this person, then marks it used. */
export async function attachFile(
  storage: Storage,
  key: string,
  purpose: 'document' | 'product' | 'proof' | 'evidence',
  accountId: string,
  session?: Tx,
): Promise<string> {
  const upload = await Upload.findOne({ key, purpose, accountId });
  if (!upload) throw new ApiError(400, 'BAD_FILE', 'Send that photo again.');
  if (purpose === 'proof' && upload.attached) throw usedPhoto();
  if ((await storage.size(key)) !== upload.size)
    throw new ApiError(409, 'NOT_UPLOADED', 'The photo didn’t finish sending. Try again.');
  if (!LOOKS_LIKE[upload.contentType]?.(await storage.head(key)))
    throw new ApiError(400, 'BAD_FILE', 'That file isn’t a photo or PDF we can read. Choose another.');
  // A proof photo is used up together with the delivery it is for: see `spendProof`.
  if (purpose !== 'proof')
    await Upload.updateOne({ id: upload.id }, { $set: { attached: true } }, session ? { session } : {});
  return key;
}

const usedPhoto = () =>
  new ApiError(409, 'PHOTO_USED', 'That photo was already used for another delivery. Take a new one.');
/** One photo shows one delivery. Two at the same moment take turns, and the second is refused. */
export async function spendProof(key: string, session: Tx): Promise<void> {
  const spent = await Upload.updateOne(
    { key, purpose: 'proof', attached: false },
    { $set: { attached: true } },
    { session },
  );
  if (!spent.matchedCount) throw usedPhoto();
}
