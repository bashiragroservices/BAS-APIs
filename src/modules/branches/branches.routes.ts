import { Router } from 'express';
import { requireAuth } from '../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../core/middleware/validate.js';
import { BranchesController } from './branches.controller.js';
import {
  branchCodeParamSchema,
  branchPaymentParamSchema,
  branchPaymentSchema,
  branchStockAvailabilityQuerySchema,
  branchTransferParamSchema,
  createBranchSchema,
  createBranchTransferSchema,
  listBranchesQuerySchema,
  listBranchTransfersQuerySchema,
  updateBranchSchema,
} from './branches.schema.js';
import { defaultBranchesService, type BranchesService } from './branches.service.js';

export function createBranchesRouter(service: BranchesService = defaultBranchesService): Router {
  const router = Router();
  const controller = new BranchesController(service);

  router.use(requireAuth);

  // Static routes first so they don't collide with /:code
  router.get(
    '/stock-availability',
    validateQuery(branchStockAvailabilityQuerySchema),
    controller.getStockAvailability,
  );
  router.get(
    '/transfers',
    validateQuery(listBranchTransfersQuerySchema),
    controller.listAllTransfers,
  );
  router.post(
    '/transfers/:transferNo/fulfill',
    validateParams(branchTransferParamSchema),
    controller.fulfillTransfer,
  );
  router.post(
    '/transfers/:transferNo/cancel',
    validateParams(branchTransferParamSchema),
    controller.cancelTransfer,
  );
  router.delete(
    '/transfers/:transferNo',
    validateParams(branchTransferParamSchema),
    controller.deleteTransfer,
  );

  // Branch collection & entity CRUD
  router.get('/', validateQuery(listBranchesQuerySchema), controller.list);
  router.post('/', optionalIdempotency, validateBody(createBranchSchema), controller.create);
  router.get('/:code', validateParams(branchCodeParamSchema), controller.getByCode);
  router.put(
    '/:code',
    validateParams(branchCodeParamSchema),
    validateBody(updateBranchSchema),
    controller.update,
  );
  router.patch(
    '/:code/toggle-status',
    validateParams(branchCodeParamSchema),
    controller.toggleStatus,
  );
  router.delete('/:code', validateParams(branchCodeParamSchema), controller.remove);

  // Branch inventory, dispatches & requests
  router.get('/:code/stock', validateParams(branchCodeParamSchema), controller.getBranchStock);
  router.get(
    '/:code/transfers',
    validateParams(branchCodeParamSchema),
    validateQuery(listBranchTransfersQuerySchema),
    controller.listBranchTransfers,
  );
  router.post(
    '/:code/dispatches',
    optionalIdempotency,
    validateParams(branchCodeParamSchema),
    validateBody(createBranchTransferSchema),
    controller.dispatchStock,
  );
  router.post(
    '/:code/requests',
    optionalIdempotency,
    validateParams(branchCodeParamSchema),
    validateBody(createBranchTransferSchema),
    controller.requestStock,
  );

  // Branch financial Khata & remittances
  router.get('/:code/ledger', validateParams(branchCodeParamSchema), controller.listLedger);
  router.get('/:code/payments', validateParams(branchCodeParamSchema), controller.listPayments);
  router.post(
    '/:code/payments',
    optionalIdempotency,
    validateParams(branchCodeParamSchema),
    validateBody(branchPaymentSchema),
    controller.recordPayment,
  );
  router.put(
    '/:code/payments/:paymentNo',
    validateParams(branchPaymentParamSchema),
    validateBody(branchPaymentSchema),
    controller.updatePayment,
  );
  router.delete(
    '/:code/payments/:paymentNo',
    validateParams(branchPaymentParamSchema),
    controller.deletePayment,
  );

  return router;
}

export const branchesRouter = createBranchesRouter();
