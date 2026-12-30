import { Router } from 'express';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { SuppliersController } from './suppliers.controller.js';
import {
  createSupplierSchema,
  listSuppliersQuerySchema,
  makeSupplierPaymentSchema,
  supplierCodeParamSchema,
  supplierLedgerQuerySchema,
  supplierPaymentIdParamSchema,
  supplierPaymentParamSchema,
  updateSupplierSchema,
} from './suppliers.schema.js';
import { defaultSuppliersService, type SuppliersService } from './suppliers.service.js';

export function createSuppliersRouter(service: SuppliersService = defaultSuppliersService): Router {
  const router = Router();
  const controller = new SuppliersController(service);

  router.get('/', validateQuery(listSuppliersQuerySchema), controller.list);
  router.post('/', optionalIdempotency, validateBody(createSupplierSchema), controller.create);
  router.get('/:codeOrName', validateParams(supplierCodeParamSchema), controller.getOne);
  router.put(
    '/:code',
    validateParams(supplierPaymentParamSchema),
    validateBody(updateSupplierSchema),
    controller.update,
  );
  router.patch(
    '/:code/toggle-status',
    validateParams(supplierPaymentParamSchema),
    controller.toggleStatus,
  );
  router.post(
    '/:code/payments',
    optionalIdempotency,
    validateParams(supplierPaymentParamSchema),
    validateBody(makeSupplierPaymentSchema),
    controller.makePayment,
  );
  router.get(
    '/:code/ledger',
    validateParams(supplierPaymentParamSchema),
    validateQuery(supplierLedgerQuerySchema),
    controller.getLedger,
  );
  router.delete('/:code', validateParams(supplierPaymentParamSchema), controller.remove);
  router.put(
    '/:code/payments/:paymentNo',
    validateParams(supplierPaymentIdParamSchema),
    validateBody(makeSupplierPaymentSchema),
    controller.updatePayment,
  );
  router.delete(
    '/:code/payments/:paymentNo',
    validateParams(supplierPaymentIdParamSchema),
    controller.deletePayment,
  );

  return router;
}
