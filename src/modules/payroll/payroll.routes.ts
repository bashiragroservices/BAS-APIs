import { Router } from 'express';
import { requireAuth } from '../../core/auth/auth.middleware.js';
import { optionalIdempotency } from '../../core/middleware/idempotency.js';
import { validateBody, validateParams, validateQuery } from '../../core/middleware/validate.js';
import { PayrollController } from './payroll.controller.js';
import {
  createEmployeeSchema,
  employeeCodeParamSchema,
  employeeLedgerQuerySchema,
  entryNoParamSchema,
  listEmployeesQuerySchema,
  postMonthlySalariesSchema,
  recordAdjustmentSchema,
  recordInKindSchema,
  recordPayoutSchema,
  updateEmployeeSchema,
  updatePayrollEntrySchema,
} from './payroll.schema.js';
import { defaultPayrollService, type PayrollService } from './payroll.service.js';

export function createPayrollRouter(service: PayrollService = defaultPayrollService): Router {
  const router = Router();
  const controller = new PayrollController(service);

  router.use(requireAuth);

  router.get('/employees', validateQuery(listEmployeesQuerySchema), controller.listEmployees);
  router.post(
    '/employees',
    optionalIdempotency,
    validateBody(createEmployeeSchema),
    controller.createEmployee,
  );
  router.get(
    '/employees/:code',
    validateParams(employeeCodeParamSchema),
    validateQuery(listEmployeesQuerySchema),
    controller.getEmployee,
  );
  router.put(
    '/employees/:code',
    validateParams(employeeCodeParamSchema),
    validateBody(updateEmployeeSchema),
    controller.updateEmployee,
  );
  router.patch(
    '/employees/:code/toggle-status',
    validateParams(employeeCodeParamSchema),
    controller.toggleStatus,
  );
  router.delete(
    '/employees/:code',
    validateParams(employeeCodeParamSchema),
    controller.deleteEmployee,
  );

  router.get(
    '/employees/:code/ledger',
    validateParams(employeeCodeParamSchema),
    validateQuery(employeeLedgerQuerySchema),
    controller.listLedger,
  );
  router.post(
    '/employees/:code/payout',
    optionalIdempotency,
    validateParams(employeeCodeParamSchema),
    validateBody(recordPayoutSchema),
    controller.recordPayout,
  );
  router.post(
    '/employees/:code/in-kind',
    optionalIdempotency,
    validateParams(employeeCodeParamSchema),
    validateBody(recordInKindSchema),
    controller.recordInKind,
  );
  router.post(
    '/employees/:code/adjustment',
    optionalIdempotency,
    validateParams(employeeCodeParamSchema),
    validateBody(recordAdjustmentSchema),
    controller.recordAdjustment,
  );

  router.post(
    '/salaries/post-month',
    optionalIdempotency,
    validateBody(postMonthlySalariesSchema),
    controller.postMonthlySalaries,
  );

  router.put(
    '/entries/:entryNo',
    validateParams(entryNoParamSchema),
    validateBody(updatePayrollEntrySchema),
    controller.updateEntry,
  );
  router.delete(
    '/entries/:entryNo',
    validateParams(entryNoParamSchema),
    controller.deleteEntry,
  );

  return router;
}

export const payrollRouter = createPayrollRouter();
