import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { FarmersController } from '../../aarat/farmers/farmers.controller.js';
import { farmerCodeParamSchema, farmerLedgerQuerySchema } from '../../aarat/farmers/farmers.schema.js';
import { createCustomersRouter } from '../customers/customers.routes.js';
import { createSuppliersRouter } from '../suppliers/suppliers.routes.js';

export function createStoreKhataRouter(): Router {
  const router = Router();
  const farmersController = new FarmersController();

  router.use(requireAuth);
  router.use('/customers', createCustomersRouter());
  router.use('/suppliers', createSuppliersRouter());
  router.get(
    '/farmers/:code/ledger',
    validateParams(farmerCodeParamSchema),
    validateQuery(farmerLedgerQuerySchema),
    farmersController.getLedger,
  );

  return router;
}

export const storeKhataRouter = createStoreKhataRouter();
