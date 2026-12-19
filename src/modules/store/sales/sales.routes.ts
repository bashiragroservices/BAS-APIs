import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { SalesController } from './sales.controller.js';
import {
  reverseSaleSchema,
  saleIdParamSchema,
  salePaymentSchema,
  saveSaleSchema,
} from './sales.schema.js';
import { defaultSalesService, type SalesService } from './sales.service.js';

export function createStoreSalesRouter(service: SalesService = defaultSalesService): Router {
  const router = Router();
  const controller = new SalesController(service);

  router.use(requireAuth);

  router.get('/', validateQuery(paginationQuerySchema), controller.list);
  router.post('/', optionalIdempotency, validateBody(saveSaleSchema), controller.create);
  router.get('/:id', validateParams(saleIdParamSchema), controller.getOne);
  router.put(
    '/:id',
    optionalIdempotency,
    validateParams(saleIdParamSchema),
    validateBody(saveSaleSchema),
    controller.update,
  );
  router.post(
    '/:id/payments',
    optionalIdempotency,
    validateParams(saleIdParamSchema),
    validateBody(salePaymentSchema),
    controller.receivePayment,
  );
  router.post(
    '/:id/reverse',
    optionalIdempotency,
    validateParams(saleIdParamSchema),
    validateBody(reverseSaleSchema),
    controller.reverse,
  );
  router.delete('/:id', validateParams(saleIdParamSchema), controller.remove);

  return router;
}

export const storeSalesRouter = createStoreSalesRouter();
