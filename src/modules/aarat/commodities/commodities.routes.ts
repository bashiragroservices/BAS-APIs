import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { CommoditiesController } from './commodities.controller.js';
import {
  addCommodityOpeningStockSchema,
  adjustCommoditySchema,
  commodityCodeParamSchema,
  commodityMovementParamSchema,
  listCommoditiesQuerySchema,
  listCommodityMovementsQuerySchema,
  saveCommoditySchema,
  updateCommodityAdjustmentSchema,
} from './commodities.schema.js';
import { defaultCommoditiesService, type CommoditiesService } from './commodities.service.js';

export function createAaratCommoditiesRouter(
  service: CommoditiesService = defaultCommoditiesService,
): Router {
  const router = Router();
  const controller = new CommoditiesController(service);

  router.use(requireAuth);

  router.get('/', validateQuery(listCommoditiesQuerySchema), controller.list);
  router.post('/', optionalIdempotency, validateBody(saveCommoditySchema), controller.save);
  router.get('/movements', validateQuery(listCommodityMovementsQuerySchema), controller.listAllMovements);
  router.get('/:code', validateParams(commodityCodeParamSchema), controller.getOne);
  router.put(
    '/:code',
    validateParams(commodityCodeParamSchema),
    validateBody(saveCommoditySchema),
    controller.updateByCode,
  );
  router.delete('/:code', validateParams(commodityCodeParamSchema), controller.remove);
  router.get(
    '/:code/movements',
    validateParams(commodityCodeParamSchema),
    validateQuery(listCommodityMovementsQuerySchema),
    controller.listCommodityMovements,
  );
  router.post(
    '/:code/opening-stock',
    optionalIdempotency,
    validateParams(commodityCodeParamSchema),
    validateBody(addCommodityOpeningStockSchema),
    controller.addOpeningStock,
  );
  router.post(
    '/:code/adjust',
    optionalIdempotency,
    validateParams(commodityCodeParamSchema),
    validateBody(adjustCommoditySchema),
    controller.adjust,
  );
  router.put(
    '/:code/movements/:movementNo',
    validateParams(commodityMovementParamSchema),
    validateBody(updateCommodityAdjustmentSchema),
    controller.updateAdjustment,
  );
  router.delete(
    '/:code/movements/:movementNo',
    validateParams(commodityMovementParamSchema),
    controller.deleteAdjustment,
  );

  return router;
}

export const aaratCommoditiesRouter = createAaratCommoditiesRouter();
