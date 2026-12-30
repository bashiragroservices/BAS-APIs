import type { Request, Response } from 'express';
import { getAuthContext } from '../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../core/middleware/validate.js';
import { resolvePaginationParams } from '../../shared/pagination/pagination.js';
import {
  employeeCodeParamSchema,
  employeeLedgerQuerySchema,
  entryNoParamSchema,
  listEmployeesQuerySchema,
  type CreateEmployeeInput,
  type PostMonthlySalariesInput,
  type RecordAdjustmentInput,
  type RecordInKindInput,
  type RecordPayoutInput,
  type UpdateEmployeeInput,
  type UpdatePayrollEntryInput,
} from './payroll.schema.js';
import { defaultPayrollService, type PayrollService } from './payroll.service.js';

export class PayrollController {
  private readonly service: PayrollService;

  constructor(service: PayrollService = defaultPayrollService) {
    this.service = service;
  }

  listEmployees = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listEmployeesQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listEmployeesPaginated({
        page: p.page,
        limit: p.limit ?? 10,
        search: query.search,
        month: query.month,
        branchCode: query.branchCode,
        status: query.status,
        balance: query.balance,
      });
      res.status(200).json(result);
      return;
    }
    const items = await this.service.listEmployees({
      ...(query.search !== undefined ? { search: query.search } : {}),
      ...(query.month !== undefined ? { month: query.month } : {}),
      ...(query.branchCode !== undefined ? { branchCode: query.branchCode } : {}),
    });
    res.status(200).json(items);
  };

  getEmployee = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, employeeCodeParamSchema);
    const query = getValidatedQuery(res, listEmployeesQuerySchema);
    const emp = await this.service.getEmployee(params.code, query.month);
    res.status(200).json(emp);
  };

  createEmployee = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as CreateEmployeeInput;
    const created = await this.service.createEmployee(input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  updateEmployee = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, employeeCodeParamSchema);
    const input = req.body as UpdateEmployeeInput;
    const updated = await this.service.updateEmployee(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  toggleStatus = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, employeeCodeParamSchema);
    const updated = await this.service.toggleStatus(params.code);
    res.status(200).json(updated);
  };

  deleteEmployee = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, employeeCodeParamSchema);
    const result = await this.service.deleteEmployee(params.code);
    res.status(200).json(result);
  };

  listLedger = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, employeeCodeParamSchema);
    const query = getValidatedQuery(res, employeeLedgerQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listLedgerPaginated(params.code, {
        month: query.month,
        type: query.type,
        search: query.search,
        page: p.page,
        limit: p.limit ?? 10,
      });
      res.status(200).json(result);
      return;
    }
    const entries = await this.service.listLedger(params.code, {
      ...(query.month !== undefined ? { month: query.month } : {}),
      type: query.type,
    });
    res.status(200).json(entries);
  };

  recordPayout = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, employeeCodeParamSchema);
    const input = req.body as RecordPayoutInput;
    const entry = await this.service.recordPayout(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(entry);
  };

  recordInKind = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, employeeCodeParamSchema);
    const input = req.body as RecordInKindInput;
    const entry = await this.service.recordInKind(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(entry);
  };

  recordAdjustment = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, employeeCodeParamSchema);
    const input = req.body as RecordAdjustmentInput;
    const entry = await this.service.recordAdjustment(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(entry);
  };

  postMonthlySalaries = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as PostMonthlySalariesInput;
    const result = await this.service.postMonthlySalaries(input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(result);
  };

  updateEntry = async (req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, entryNoParamSchema);
    const input = req.body as UpdatePayrollEntryInput;
    const updated = await this.service.updateEntry(params.entryNo, input);
    res.status(200).json(updated);
  };

  deleteEntry = async (_req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, entryNoParamSchema);
    const result = await this.service.deleteEntry(params.entryNo, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(result);
  };
}
