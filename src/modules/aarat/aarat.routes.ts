import { Router } from 'express';
import { requireAuth } from '../../core/auth/auth.middleware.js';
import { aaratCommoditiesRouter } from './commodities/commodities.routes.js';
import { aaratFarmersRouter } from './farmers/farmers.routes.js';
import { aaratPurchasesRouter } from './purchases/aaratPurchases.routes.js';
import { aaratSalesRouter } from './sales/aaratSales.routes.js';

export function createAaratRouter(): Router {
  const router = Router();

  router.use(requireAuth);
  router.use('/farmers', aaratFarmersRouter);
  router.use('/commodities', aaratCommoditiesRouter);
  router.use('/purchases', aaratPurchasesRouter);
  router.use('/sales', aaratSalesRouter);

  return router;
}

export const aaratRouter = createAaratRouter();
