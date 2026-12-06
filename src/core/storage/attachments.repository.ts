import { and, desc, eq } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../database/db.js';
import { attachments } from '../database/schema/index.js';

export interface AttachmentRecord {
  id: string;
  entityType: string;
  entityId: string;
  uploadedByUserId: string;
  objectKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  createdAt: Date;
}

export interface CreateAttachmentInput {
  entityType: string;
  entityId: string;
  uploadedByUserId: string;
  objectKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
}

export interface AttachmentsRepository {
  create(input: CreateAttachmentInput): Promise<AttachmentRecord>;
  findById(id: string): Promise<AttachmentRecord | null>;
  findByObjectKey(objectKey: string): Promise<AttachmentRecord | null>;
  listByEntity(entityType: string, entityId: string): Promise<AttachmentRecord[]>;
  deleteById(id: string): Promise<void>;
}

function toRecord(row: typeof attachments.$inferSelect): AttachmentRecord {
  return {
    id: row.id,
    entityType: row.entityType,
    entityId: row.entityId,
    uploadedByUserId: row.uploadedByUserId,
    objectKey: row.objectKey,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    checksumSha256: row.checksumSha256,
    createdAt: row.createdAt,
  };
}

export class DrizzleAttachmentsRepository implements AttachmentsRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  private get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async create(input: CreateAttachmentInput): Promise<AttachmentRecord> {
    const rows = await this.db
      .insert(attachments)
      .values({
        entityType: input.entityType,
        entityId: input.entityId,
        uploadedByUserId: input.uploadedByUserId,
        objectKey: input.objectKey,
        fileName: input.fileName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        checksumSha256: input.checksumSha256,
      })
      .returning();

    const row = rows[0];
    if (!row) {
      throw new Error('Failed to create attachment metadata record.');
    }
    return toRecord(row);
  }

  async findById(id: string): Promise<AttachmentRecord | null> {
    const rows = await this.db
      .select()
      .from(attachments)
      .where(eq(attachments.id, id))
      .limit(1);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async findByObjectKey(objectKey: string): Promise<AttachmentRecord | null> {
    const rows = await this.db
      .select()
      .from(attachments)
      .where(eq(attachments.objectKey, objectKey))
      .limit(1);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async listByEntity(entityType: string, entityId: string): Promise<AttachmentRecord[]> {
    const rows = await this.db
      .select()
      .from(attachments)
      .where(
        and(eq(attachments.entityType, entityType), eq(attachments.entityId, entityId)),
      )
      .orderBy(desc(attachments.createdAt))
      .limit(100);
    return rows.map(toRecord);
  }

  async deleteById(id: string): Promise<void> {
    await this.db.delete(attachments).where(eq(attachments.id, id));
  }
}

export const defaultAttachmentsRepository = new DrizzleAttachmentsRepository();
