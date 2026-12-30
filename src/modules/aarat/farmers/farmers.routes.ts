import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../../core/middleware/validate.js';
import { FarmersController } from './farmers.controller.js';
import {
  createFarmerSchema,
  farmerAdvanceNoParamSchema,
  farmerCodeParamSchema,
  farmerPaymentIdParamSchema,
  listFarmersQuerySchema,
  makeFarmerPaymentSchema,
  recordFarmerRecoverySchema,
  saveFarmerAdvanceSchema,
  updateFarmerSchema,
} from './farmers.schema.js';
import { defaultFarmersService, type FarmersService } from './farmers.service.js';

export function createAaratFarmersRouter(service: FarmersService = defaultFarmersRepositoryDefault): Router {
  const router = Router();
  const controller = new FarmersController(service);

  router.use(requireAuth);

  router.get('/', validateQuery(listFarmersQuerySchema), controller.list);
  router.get('/advances', controller.listAllAdvances);
  router.post('/', optionalIdempotency, validateBody(createFarmerSchema), controller.create);
  router.put(
    '/advances/:advanceNo',
    validateParams(farmerAdvanceNoParamSchema),
    validateBody(saveFarmerAdvanceSchema),
    controller.updateAdvance,
  );
  router.delete(
    '/advances/:advanceNo',
    validateParams(farmerAdvanceNoParamSchema),
    controller.deleteAdvance,
  );
  router.get('/:code', validateParams(farmerCodeParamSchema), controller.getOne);
  router.get('/:code/advances', validateParams(farmerCodeParamSchema), controller.listFarmerAdvances);
  router.post(
    '/:code/advances',
    optionalIdempotency,
    validateParams(farmerCodeParamSchema),
    validateBody(saveFarmerAdvanceSchema),
    controller.recordAdvance,
  );
  router.post(
    '/:code/recovery',
    optionalIdempotency,
    validateParams(farmerCodeParamSchema),
    validateBody(recordFarmerRecoverySchema),
    controller.recordCashRecovery,
  );
  router.put(
    '/:code',
    validateParams(farmerCodeParamSchema),
    validateBody(updateFarmerSchema),
    controller.update,
  );
  router.post(
    '/:code/payments',
    optionalIdempotency,
    validateParams(farmerCodeParamSchema),
    validateBody(makeFarmerPaymentSchema),
    controller.makePayment,
  );
  router.delete('/:code', validateParams(farmerCodeParamSchema), controller.remove);
  router.put(
    '/:code/payments/:paymentNo',
    validateParams(farmerPaymentIdParamSchema),
    validateBody(makeFarmerPaymentSchema),
    controller.updatePayment,
  );
  router.delete(
    '/:code/payments/:paymentNo',
    validateParams(farmerPaymentIdParamSchema),
    controller.deletePayment,
  );

  return router;
}

const defaultFarmersRepositoryDefault = defaultFarmersService;

export const aaratFarmersRouter = createAaratFarmersRouter();
