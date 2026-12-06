import crypto from 'node:crypto';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError.js';
import {
  defaultAttachmentsRepository,
  type AttachmentRecord,
  type AttachmentsRepository,
} from './attachments.repository.js';
import type {
  ConfirmUploadInput,
  RequestUploadUrlInput,
} from './attachments.schema.js';
import {
  MAX_ATTACHMENT_SIZE_BYTES,
  sanitizeFileName,
  validateExtensionMatchesMime,
  validateMagicBytes,
} from './fileValidation.js';
import { defaultStorageAdapter, type StorageObjectAdapter } from './r2.client.js';

const PRESIGN_UPLOAD_TTL_SECONDS = 180;
const PRESIGN_DOWNLOAD_TTL_SECONDS = 300;
const OBJECT_KEY_ROOT = 'bashir-agro';

export class AttachmentsService {
  private readonly repo: AttachmentsRepository;
  private readonly storage: StorageObjectAdapter;

  constructor(
    repo: AttachmentsRepository = defaultAttachmentsRepository,
    storage: StorageObjectAdapter = defaultStorageAdapter,
  ) {
    this.repo = repo;
    this.storage = storage;
  }

  async requestUploadUrl(input: RequestUploadUrlInput): Promise<{
    uploadUrl: string;
    objectKey: string;
    expiresInSeconds: number;
    sanitizedFileName: string;
  }> {
    const sanitizedFileName = sanitizeFileName(input.fileName);
    validateExtensionMatchesMime(sanitizedFileName, input.mimeType);

    const objectKey = `${OBJECT_KEY_ROOT}/${input.entityType}/${input.entityId}/${crypto.randomUUID()}-${sanitizedFileName}`;

    const uploadUrl = await this.storage.createPresignedUploadUrl({
      objectKey,
      mimeType: input.mimeType,
      expiresInSeconds: PRESIGN_UPLOAD_TTL_SECONDS,
    });

    return {
      uploadUrl,
      objectKey,
      expiresInSeconds: PRESIGN_UPLOAD_TTL_SECONDS,
      sanitizedFileName,
    };
  }

  async confirmUpload(userId: string, input: ConfirmUploadInput): Promise<AttachmentRecord> {
    const expectedPrefix = `${OBJECT_KEY_ROOT}/${input.entityType}/${input.entityId}/`;
    if (!input.objectKey.startsWith(expectedPrefix) || input.objectKey.includes('..')) {
      throw new ValidationError('Invalid objectKey scope for the specified entity.');
    }

    const sanitizedFileName = sanitizeFileName(input.fileName);
    validateExtensionMatchesMime(sanitizedFileName, input.mimeType);

    const existing = await this.repo.findByObjectKey(input.objectKey);
    if (existing) {
      throw new ConflictError('Attachment objectKey has already been registered.');
    }

    const metadata = await this.storage.headObject(input.objectKey);
    if (!metadata) {
      throw new NotFoundError('Uploaded file was not found in private storage.');
    }

    if (metadata.sizeBytes <= 0 || metadata.sizeBytes > MAX_ATTACHMENT_SIZE_BYTES) {
      await this.storage.deleteObject(input.objectKey).catch(() => undefined);
      throw new ValidationError('Uploaded object size exceeds allowed limit.');
    }

    const { headerBytes, checksumSha256 } = await this.storage.readHeaderAndChecksum(
      input.objectKey,
      16,
    );
    if (!validateMagicBytes(headerBytes, input.mimeType)) {
      await this.storage.deleteObject(input.objectKey).catch(() => undefined);
      throw new ValidationError(
        `Uploaded file signature does not match declared MIME type "${input.mimeType}".`,
      );
    }

    return this.repo.create({
      entityType: input.entityType,
      entityId: input.entityId,
      uploadedByUserId: userId,
      objectKey: input.objectKey,
      fileName: sanitizedFileName,
      mimeType: input.mimeType,
      sizeBytes: metadata.sizeBytes,
      checksumSha256,
    });
  }

  async listForEntity(entityType: string, entityId: string): Promise<AttachmentRecord[]> {
    return this.repo.listByEntity(entityType, entityId);
  }

  async getSignedDownloadUrl(attachmentId: string): Promise<{
    attachment: AttachmentRecord;
    downloadUrl: string;
    expiresInSeconds: number;
  }> {
    const attachment = await this.repo.findById(attachmentId);
    if (!attachment) {
      throw new NotFoundError('Attachment not found.');
    }

    const downloadUrl = await this.storage.createPresignedDownloadUrl({
      objectKey: attachment.objectKey,
      fileName: attachment.fileName,
      expiresInSeconds: PRESIGN_DOWNLOAD_TTL_SECONDS,
    });

    return {
      attachment,
      downloadUrl,
      expiresInSeconds: PRESIGN_DOWNLOAD_TTL_SECONDS,
    };
  }

  async deleteAttachment(attachmentId: string): Promise<void> {
    const attachment = await this.repo.findById(attachmentId);
    if (!attachment) {
      throw new NotFoundError('Attachment not found.');
    }

    await this.storage.deleteObject(attachment.objectKey);
    await this.repo.deleteById(attachmentId);
  }
}

export const defaultAttachmentsService = new AttachmentsService();
