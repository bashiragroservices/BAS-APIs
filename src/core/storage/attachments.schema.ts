import { z } from 'zod';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_SIZE_BYTES,
} from './fileValidation.js';

export const ATTACHMENT_ENTITY_TYPES = [
  'store_purchase',
  'store_sale',
  'aarat_purchase',
  'aarat_sale',
  'supplier_payment',
  'customer_payment',
  'farmer_payment',
] as const;

export const entityTypeSchema = z.enum(ATTACHMENT_ENTITY_TYPES);
export type AttachmentEntityType = z.infer<typeof entityTypeSchema>;

export const requestUploadUrlSchema = z.object({
  entityType: entityTypeSchema,
  entityId: z.uuid('entityId must be a valid UUID.'),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(MAX_ATTACHMENT_SIZE_BYTES),
});

export const confirmUploadSchema = z.object({
  entityType: entityTypeSchema,
  entityId: z.uuid('entityId must be a valid UUID.'),
  objectKey: z.string().trim().min(10).max(512),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(MAX_ATTACHMENT_SIZE_BYTES),
});

export const listAttachmentsQuerySchema = z.object({
  entityType: entityTypeSchema,
  entityId: z.uuid('entityId must be a valid UUID.'),
});

export const attachmentIdParamSchema = z.object({
  id: z.uuid('Attachment id must be a valid UUID.'),
});

export type RequestUploadUrlInput = z.infer<typeof requestUploadUrlSchema>;
export type ConfirmUploadInput = z.infer<typeof confirmUploadSchema>;
export type ListAttachmentsQuery = z.infer<typeof listAttachmentsQuerySchema>;
