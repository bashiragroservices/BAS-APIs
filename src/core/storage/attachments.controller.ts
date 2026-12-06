import type { Request, Response } from 'express';
import { getAuthContext } from '../auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../middleware/validate.js';
import {
  attachmentIdParamSchema,
  listAttachmentsQuerySchema,
  type ConfirmUploadInput,
  type RequestUploadUrlInput,
} from './attachments.schema.js';
import { defaultAttachmentsService, type AttachmentsService } from './attachments.service.js';

export class AttachmentsController {
  private readonly service: AttachmentsService;

  constructor(service: AttachmentsService = defaultAttachmentsService) {
    this.service = service;
  }

  requestUploadUrl = async (req: Request, res: Response): Promise<void> => {
    const input = req.body as RequestUploadUrlInput;
    const result = await this.service.requestUploadUrl(input);
    res.status(200).json(result);
  };

  confirmUpload = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as ConfirmUploadInput;
    const record = await this.service.confirmUpload(auth.userId, input);
    res.status(201).json(record);
  };

  list = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listAttachmentsQuerySchema);
    const records = await this.service.listForEntity(query.entityType, query.entityId);
    res.status(200).json(records);
  };

  downloadUrl = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, attachmentIdParamSchema);
    const result = await this.service.getSignedDownloadUrl(params.id);
    res.status(200).json(result);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, attachmentIdParamSchema);
    await this.service.deleteAttachment(params.id);
    res.status(204).send();
  };
}
