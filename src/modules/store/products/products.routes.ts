import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { ProductsController } from './products.controller.js';
import {
  addOpeningStockSchema,
  adjustStockSchema,
  createProductSchema,
  listProductMovementsQuerySchema,
  listProductsQuerySchema,
  productCodeParamSchema,
  productMovementParamSchema,
  updateProductSchema,
  updateStockAdjustmentSchema,
} from './products.schema.js';
import { defaultProductsService, type ProductsService } from './products.service.js';

export function createStoreStockRouter(
  service: ProductsService = defaultProductsService,
): Router {
  const router = Router();
  const controller = new ProductsController(service);

  router.use(requireAuth);

  router.get('/products', validateQuery(listProductsQuerySchema), controller.listProducts);
  router.post(
    '/products',
    optionalIdempotency,
    validateBody(createProductSchema),
    controller.createProduct,
  );
  router.put('/products', validateBody(updateProductSchema), controller.updateProduct);
  router.get('/products/:code', validateParams(productCodeParamSchema), controller.getProduct);
  router.get(
    '/products/:code/movements',
    validateParams(productCodeParamSchema),
    validateQuery(listProductMovementsQuerySchema),
    controller.listProductMovements,
  );
  router.post(
    '/products/:code/opening-stock',
    optionalIdempotency,
    validateParams(productCodeParamSchema),
    validateBody(addOpeningStockSchema),
    controller.addOpeningStock,
  );
  router.post(
    '/products/:code/adjust',
    optionalIdempotency,
    validateParams(productCodeParamSchema),
    validateBody(adjustStockSchema),
    controller.adjustStock,
  );
  router.patch(
    '/products/:code/toggle-status',
    validateParams(productCodeParamSchema),
    controller.toggleStatus,
  );
  router.delete(
    '/products/:code',
    validateParams(productCodeParamSchema),
    controller.deleteProduct,
  );
  router.put(
    '/products/:code/movements/:movementNo',
    validateParams(productMovementParamSchema),
    validateBody(updateStockAdjustmentSchema),
    controller.updateAdjustment,
  );
  router.delete(
    '/products/:code/movements/:movementNo',
    validateParams(productMovementParamSchema),
    controller.deleteAdjustment,
  );
  router.get('/movements', validateQuery(listProductMovementsQuerySchema), controller.listAllMovements);

  return router;
}

export const storeStockRouter = createStoreStockRouter();
