import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { CommoditiesController } from './commodities.controller.js';
import {
  adjustCommoditySchema,
  commodityCodeParamSchema,
  saveCommoditySchema,
} from './commodities.schema.js';
import { defaultCommoditiesService, type CommoditiesService } from './commodities.service.js';

export function createAaratCommoditiesRouter(
  service: CommoditiesService = defaultCommoditiesService,
): Router {
  const router = Router();
  const controller = new CommoditiesController(service);

  router.use(requireAuth);

  router.get('/', validateQuery(paginationQuerySchema), controller.list);
  router.post('/', optionalIdempotency, validateBody(saveCommoditySchema), controller.save);
  router.get('/movements', validateQuery(paginationQuerySchema), controller.listAllMovements);
  router.get('/:code', validateParams(commodityCodeParamSchema), controller.getOne);
  router.get(
    '/:code/movements',
    validateParams(commodityCodeParamSchema),
    validateQuery(paginationQuerySchema),
    controller.listCommodityMovements,
  );
  router.post(
    '/:code/adjust',
    optionalIdempotency,
    validateParams(commodityCodeParamSchema),
    validateBody(adjustCommoditySchema),
    controller.adjust,
  );

  return router;
}

export const aaratCommoditiesRouter = createAaratCommoditiesRouter();
