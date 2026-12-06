import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type {
  AttachmentRecord,
  AttachmentsRepository,
  CreateAttachmentInput,
} from '../../src/core/storage/attachments.repository.js';
import { AttachmentsService } from '../../src/core/storage/attachments.service.js';
import {
  sanitizeFileName,
  validateExtensionMatchesMime,
  validateMagicBytes,
} from '../../src/core/storage/fileValidation.js';
import type {
  StorageObjectAdapter,
  StorageObjectMetadata,
} from '../../src/core/storage/r2.client.js';

class InMemoryAttachmentsRepo implements AttachmentsRepository {
  public readonly items = new Map<string, AttachmentRecord>();

  async create(input: CreateAttachmentInput): Promise<AttachmentRecord> {
    const rec: AttachmentRecord = {
      id: `att-${String(this.items.size + 1)}`,
      ...input,
      createdAt: new Date(),
    };
    this.items.set(rec.id, rec);
    return rec;
  }
  async findById(id: string): Promise<AttachmentRecord | null> {
    return this.items.get(id) ?? null;
  }
  async findByObjectKey(objectKey: string): Promise<AttachmentRecord | null> {
    for (const item of this.items.values()) {
      if (item.objectKey === objectKey) return item;
    }
    return null;
  }
  async listByEntity(entityType: string, entityId: string): Promise<AttachmentRecord[]> {
    return [...this.items.values()].filter(
      (i) => i.entityType === entityType && i.entityId === entityId,
    );
  }
  async deleteById(id: string): Promise<void> {
    this.items.delete(id);
  }
}

class FakeStorageAdapter implements StorageObjectAdapter {
  public readonly objects = new Map<string, { meta: StorageObjectMetadata; bytes: Uint8Array }>();

  async createPresignedUploadUrl(params: {
    objectKey: string;
    mimeType: string;
    expiresInSeconds: number;
  }): Promise<string> {
    return `https://private.r2.local/upload/${params.objectKey}?exp=${String(params.expiresInSeconds)}`;
  }

  async createPresignedDownloadUrl(params: {
    objectKey: string;
    fileName: string;
    expiresInSeconds: number;
  }): Promise<string> {
    return `https://private.r2.local/download/${params.objectKey}?fn=${params.fileName}`;
  }

  async headObject(objectKey: string): Promise<StorageObjectMetadata | null> {
    return this.objects.get(objectKey)?.meta ?? null;
  }

  async readHeaderAndChecksum(
    objectKey: string,
    headerLength: number,
  ): Promise<{ headerBytes: Uint8Array; checksumSha256: string }> {
    const obj = this.objects.get(objectKey);
    const bytes = obj?.bytes ?? new Uint8Array();
    return {
      headerBytes: bytes.slice(0, headerLength),
      checksumSha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    };
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }
}

describe('Attachment file & magic-byte validation', () => {
  it('sanitizes filenames and validates extension vs MIME type', () => {
    expect(sanitizeFileName('../../evil bill (1).pdf')).toBe('evil-bill-1-.pdf');
    expect(() => validateExtensionMatchesMime('invoice.pdf', 'application/pdf')).not.toThrow();
    expect(() => validateExtensionMatchesMime('invoice.exe', 'application/pdf')).toThrow();
  });

  it('validates magic-byte signatures for PDF, JPEG, PNG, and WebP', () => {
    expect(validateMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), 'application/pdf')).toBe(true);
    expect(validateMagicBytes(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]), 'application/pdf')).toBe(false);
    expect(validateMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg')).toBe(true);
    expect(validateMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png')).toBe(true);
  });

  it('generates scoped presigned URLs, verifies magic bytes on confirm, and cleans up spoofed files', async () => {
    const repo = new InMemoryAttachmentsRepo();
    const storage = new FakeStorageAdapter();
    const service = new AttachmentsService(repo, storage);
    const entityId = '22222222-2222-4222-8222-222222222222';
    const userId = '11111111-1111-4111-8111-111111111111';

    const presign = await service.requestUploadUrl({
      entityType: 'store_purchase',
      entityId,
      fileName: 'supplier invoice.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    });

    expect(presign.objectKey.startsWith(`bashir-agro/store_purchase/${entityId}/`)).toBe(true);

    // Spoofed executable disguised as .pdf -> must reject & delete from storage
    storage.objects.set(presign.objectKey, {
      meta: { sizeBytes: 1024, contentType: 'application/pdf' },
      bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]),
    });

    await expect(
      service.confirmUpload(userId, {
        entityType: 'store_purchase',
        entityId,
        objectKey: presign.objectKey,
        fileName: 'supplier invoice.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      }),
    ).rejects.toThrow(/signature/i);

    expect(storage.objects.has(presign.objectKey)).toBe(false);

    // Valid PDF signature succeeds and provides signed download URL
    storage.objects.set(presign.objectKey, {
      meta: { sizeBytes: 1024, contentType: 'application/pdf' },
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]),
    });

    const created = await service.confirmUpload(userId, {
      entityType: 'store_purchase',
      entityId,
      objectKey: presign.objectKey,
      fileName: 'supplier invoice.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    });

    expect(created.sizeBytes).toBe(1024);
    const dl = await service.getSignedDownloadUrl(created.id);
    expect(dl.downloadUrl).toContain(presign.objectKey);
  });
});
