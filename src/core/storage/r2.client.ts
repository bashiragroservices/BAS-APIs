import crypto from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env.js';
import { ServiceUnavailableError } from '../errors/AppError.js';

export interface StorageObjectMetadata {
  sizeBytes: number;
  contentType: string | undefined;
}

export interface StorageObjectAdapter {
  createPresignedUploadUrl(params: {
    objectKey: string;
    mimeType: string;
    expiresInSeconds: number;
  }): Promise<string>;
  createPresignedDownloadUrl(params: {
    objectKey: string;
    fileName: string;
    expiresInSeconds: number;
  }): Promise<string>;
  headObject(objectKey: string): Promise<StorageObjectMetadata | null>;
  readHeaderAndChecksum(objectKey: string, headerLength: number): Promise<{
    headerBytes: Uint8Array;
    checksumSha256: string;
  }>;
  deleteObject(objectKey: string): Promise<void>;
}

let cachedClient: S3Client | null = null;

function getR2Config(): { bucket: string; client: S3Client } {
  const bucket = env.r2BucketName;
  const accessKeyId = env.r2AccessKeyId;
  const secretAccessKey = env.r2SecretAccessKey;
  const endpoint =
    env.r2Endpoint ??
    (env.r2AccountId ? `https://${env.r2AccountId}.r2.cloudflarestorage.com` : undefined);

  if (!bucket || !accessKeyId || !secretAccessKey || !endpoint) {
    throw new ServiceUnavailableError('Cloudflare R2 object storage is not configured.');
  }

  if (!cachedClient) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  return { bucket, client: cachedClient };
}

export class CloudflareR2Adapter implements StorageObjectAdapter {
  async createPresignedUploadUrl(params: {
    objectKey: string;
    mimeType: string;
    expiresInSeconds: number;
  }): Promise<string> {
    const { bucket, client } = getR2Config();
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: params.objectKey,
      ContentType: params.mimeType,
    });
    return getSignedUrl(client, command, { expiresIn: params.expiresInSeconds });
  }

  async createPresignedDownloadUrl(params: {
    objectKey: string;
    fileName: string;
    expiresInSeconds: number;
  }): Promise<string> {
    const { bucket, client } = getR2Config();
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: params.objectKey,
      ResponseContentDisposition: `inline; filename="${params.fileName.replace(/"/g, '')}"`,
    });
    return getSignedUrl(client, command, { expiresIn: params.expiresInSeconds });
  }

  async headObject(objectKey: string): Promise<StorageObjectMetadata | null> {
    const { bucket, client } = getR2Config();
    try {
      const response = await client.send(
        new HeadObjectCommand({
          Bucket: bucket,
          Key: objectKey,
        }),
      );
      return {
        sizeBytes: response.ContentLength ?? 0,
        contentType: response.ContentType,
      };
    } catch {
      return null;
    }
  }

  async readHeaderAndChecksum(objectKey: string, headerLength: number): Promise<{
    headerBytes: Uint8Array;
    checksumSha256: string;
  }> {
    const { bucket, client } = getR2Config();
    const response = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: objectKey,
      }),
    );

    if (!response.Body) {
      return {
        headerBytes: new Uint8Array(),
        checksumSha256: crypto.createHash('sha256').digest('hex'),
      };
    }

    const bytes = await response.Body.transformToByteArray();
    const checksumSha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    return {
      headerBytes: bytes.slice(0, headerLength),
      checksumSha256,
    };
  }

  async deleteObject(objectKey: string): Promise<void> {
    const { bucket, client } = getR2Config();
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: objectKey,
      }),
    );
  }
}

export const defaultStorageAdapter = new CloudflareR2Adapter();
