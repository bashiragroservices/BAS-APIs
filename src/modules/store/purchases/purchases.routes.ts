import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { PurchasesController } from './purchases.controller.js';
import {
  purchaseIdParamSchema,
  purchasePaymentSchema,
  reversePurchaseSchema,
  savePurchaseSchema,
} from './purchases.schema.js';
import { defaultPurchasesService, type PurchasesService } from './purchases.service.js';

export function createStorePurchasesRouter(
  service: PurchasesService = defaultPurchasesService,
): Router {
  const router = Router();
  const controller = new PurchasesController(service);

  router.use(requireAuth);

  router.get('/', validateQuery(paginationQuerySchema), controller.list);
  router.post('/', optionalIdempotency, validateBody(savePurchaseSchema), controller.create);
  router.get('/:id', validateParams(purchaseIdParamSchema), controller.getOne);
  router.put(
    '/:id',
    optionalIdempotency,
    validateParams(purchaseIdParamSchema),
    validateBody(savePurchaseSchema),
    controller.update,
  );
  router.post(
    '/:id/payments',
    optionalIdempotency,
    validateParams(purchaseIdParamSchema),
    validateBody(purchasePaymentSchema),
    controller.makePayment,
  );
  router.post(
    '/:id/reverse',
    optionalIdempotency,
    validateParams(purchaseIdParamSchema),
    validateBody(reversePurchaseSchema),
    controller.reverse,
  );
  router.delete('/:id', validateParams(purchaseIdParamSchema), controller.remove);

  return router;
}

export const storePurchasesRouter = createStorePurchasesRouter();
