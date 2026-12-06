import { Router } from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { optionalIdempotency } from '../middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { AttachmentsController } from './attachments.controller.js';
import {
  attachmentIdParamSchema,
  confirmUploadSchema,
  listAttachmentsQuerySchema,
  requestUploadUrlSchema,
} from './attachments.schema.js';
import { defaultAttachmentsService, type AttachmentsService } from './attachments.service.js';

export function createAttachmentsRouter(
  service: AttachmentsService = defaultAttachmentsService,
): Router {
  const router = Router();
  const controller = new AttachmentsController(service);

  router.use(requireAuth);

  router.post(
    '/upload-url',
    validateBody(requestUploadUrlSchema),
    controller.requestUploadUrl,
  );
  router.post(
    '/confirm',
    optionalIdempotency,
    validateBody(confirmUploadSchema),
    controller.confirmUpload,
  );
  router.get('/', validateQuery(listAttachmentsQuerySchema), controller.list);
  router.get(
    '/:id/download-url',
    validateParams(attachmentIdParamSchema),
    controller.downloadUrl,
  );
  router.delete('/:id', validateParams(attachmentIdParamSchema), controller.remove);

  return router;
}

export const attachmentsRouter = createAttachmentsRouter();
