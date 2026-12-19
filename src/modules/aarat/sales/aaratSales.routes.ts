import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { AaratSalesController } from './aaratSales.controller.js';
import {
  aaratSaleIdParamSchema,
  aaratSalePaymentSchema,
  reverseAaratSaleSchema,
  saveAaratSaleSchema,
} from './aaratSales.schema.js';
import { defaultAaratSalesService, type AaratSalesService } from './aaratSales.service.js';

export function createAaratSalesRouter(
  service: AaratSalesService = defaultAaratSalesService,
): Router {
  const router = Router();
  const controller = new AaratSalesController(service);

  router.use(requireAuth);

  router.get('/', validateQuery(paginationQuerySchema), controller.list);
  router.post('/', optionalIdempotency, validateBody(saveAaratSaleSchema), controller.create);
  router.get('/:id', validateParams(aaratSaleIdParamSchema), controller.getOne);
  router.put(
    '/:id',
    optionalIdempotency,
    validateParams(aaratSaleIdParamSchema),
    validateBody(saveAaratSaleSchema),
    controller.update,
  );
  router.post(
    '/:id/payments',
    optionalIdempotency,
    validateParams(aaratSaleIdParamSchema),
    validateBody(aaratSalePaymentSchema),
    controller.receivePayment,
  );
  router.post(
    '/:id/reverse',
    optionalIdempotency,
    validateParams(aaratSaleIdParamSchema),
    validateBody(reverseAaratSaleSchema),
    controller.reverse,
  );
  router.delete('/:id', validateParams(aaratSaleIdParamSchema), controller.remove);

  return router;
}

export const aaratSalesRouter = createAaratSalesRouter();
