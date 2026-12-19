import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { AaratPurchasesController } from './aaratPurchases.controller.js';
import {
  aaratPurchaseIdParamSchema,
  aaratPurchasePaymentSchema,
  reverseAaratPurchaseSchema,
  saveAaratPurchaseSchema,
} from './aaratPurchases.schema.js';
import {
  defaultAaratPurchasesService,
  type AaratPurchasesService,
} from './aaratPurchases.service.js';

export function createAaratPurchasesRouter(
  service: AaratPurchasesService = defaultAaratPurchasesService,
): Router {
  const router = Router();
  const controller = new AaratPurchasesController(service);

  router.use(requireAuth);

  router.get('/', validateQuery(paginationQuerySchema), controller.list);
  router.post(
    '/',
    optionalIdempotency,
    validateBody(saveAaratPurchaseSchema),
    controller.create,
  );
  router.get('/:id', validateParams(aaratPurchaseIdParamSchema), controller.getOne);
  router.put(
    '/:id',
    optionalIdempotency,
    validateParams(aaratPurchaseIdParamSchema),
    validateBody(saveAaratPurchaseSchema),
    controller.update,
  );
  router.post(
    '/:id/payments',
    optionalIdempotency,
    validateParams(aaratPurchaseIdParamSchema),
    validateBody(aaratPurchasePaymentSchema),
    controller.makePayment,
  );
  router.post(
    '/:id/reverse',
    optionalIdempotency,
    validateParams(aaratPurchaseIdParamSchema),
    validateBody(reverseAaratPurchaseSchema),
    controller.reverse,
  );
  router.delete('/:id', validateParams(aaratPurchaseIdParamSchema), controller.remove);

  return router;
}

export const aaratPurchasesRouter = createAaratPurchasesRouter();
