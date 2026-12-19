import { Router } from 'express';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { CustomersController } from './customers.controller.js';
import {
  createCustomerSchema,
  customerCodeParamSchema,
  customerLedgerQuerySchema,
  customerPaymentIdParamSchema,
  receiveCustomerPaymentSchema,
  updateCustomerPaymentSchema,
  updateCustomerSchema,
} from './customers.schema.js';
import { defaultCustomersService, type CustomersService } from './customers.service.js';

export function createCustomersRouter(
  service: CustomersService = defaultCustomersService,
): Router {
  const router = Router();
  const controller = new CustomersController(service);

  router.get('/', validateQuery(paginationQuerySchema), controller.list);
  router.post('/', optionalIdempotency, validateBody(createCustomerSchema), controller.create);
  router.get('/:code', validateParams(customerCodeParamSchema), controller.getOne);
  router.put(
    '/:code',
    validateParams(customerCodeParamSchema),
    validateBody(updateCustomerSchema),
    controller.update,
  );
  router.patch(
    '/:code/toggle-status',
    validateParams(customerCodeParamSchema),
    controller.toggleStatus,
  );
  router.post(
    '/:code/payments',
    optionalIdempotency,
    validateParams(customerCodeParamSchema),
    validateBody(receiveCustomerPaymentSchema),
    controller.receivePayment,
  );
  router.get(
    '/:code/ledger',
    validateParams(customerCodeParamSchema),
    validateQuery(customerLedgerQuerySchema),
    controller.getLedger,
  );
  router.delete('/:code', validateParams(customerCodeParamSchema), controller.remove);
  router.put(
    '/:code/payments/:paymentNo',
    validateParams(customerPaymentIdParamSchema),
    validateBody(updateCustomerPaymentSchema),
    controller.updatePayment,
  );
  router.delete(
    '/:code/payments/:paymentNo',
    validateParams(customerPaymentIdParamSchema),
    controller.deletePayment,
  );

  return router;
}
