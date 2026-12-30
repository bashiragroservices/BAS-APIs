import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { resolvePaginationParams } from '../../../shared/pagination/pagination.js';
import {
  customerCodeParamSchema,
  customerLedgerQuerySchema,
  customerPaymentIdParamSchema,
  listCustomersQuerySchema,
  type CreateCustomerInput,
  type ReceiveCustomerPaymentInput,
  type UpdateCustomerInput,
  type UpdateCustomerPaymentInput,
} from './customers.schema.js';
import { defaultCustomersService, type CustomersService } from './customers.service.js';

export class CustomersController {
  private readonly service: CustomersService;

  constructor(service: CustomersService = defaultCustomersService) {
    this.service = service;
  }

  list = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listCustomersQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listPaginated({
        page: p.page,
        limit: p.limit ?? 10,
        offset: p.offset,
        search: query.search,
        division: query.division,
        balance: query.balance,
        status: query.status,
        date: query.date,
      });
      res.status(200).json(result);
      return;
    }
    const items = await this.service.list({
      search: query.search,
      limit: p.numericLimit,
      offset: p.offset,
    });
    res.status(200).json(items);
  };

  getOne = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, customerCodeParamSchema);
    const customer = await this.service.getByCodeOrName(params.code);
    res.status(200).json(customer);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as CreateCustomerInput;
    const created = await this.service.create(input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, customerCodeParamSchema);
    const input = req.body as UpdateCustomerInput;
    const updated = await this.service.update(params.code, input, auth.user.name);
    res.status(200).json(updated);
  };

  toggleStatus = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, customerCodeParamSchema);
    const updated = await this.service.toggleStatus(params.code);
    res.status(200).json(updated);
  };

  receivePayment = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, customerCodeParamSchema);
    const input = req.body as ReceiveCustomerPaymentInput;
    const updated = await this.service.receivePayment(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  getLedger = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, customerCodeParamSchema);
    const query = getValidatedQuery(res, customerLedgerQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.getLedgerPaginated(params.code, {
        division: query.division,
        from: query.from,
        to: query.to,
        type: query.type,
        search: query.search,
        page: p.page,
        limit: p.limit ?? 10,
      });
      res.status(200).json(result);
      return;
    }
    const entries = await this.service.getLedger(params.code, query.division);
    res.status(200).json(entries);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, customerCodeParamSchema);
    const result = await this.service.deleteCustomer(params.code);
    res.status(200).json(result);
  };

  updatePayment = async (req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, customerPaymentIdParamSchema);
    const input = req.body as UpdateCustomerPaymentInput;
    const updated = await this.service.updatePayment(params.code, params.paymentNo, input);
    res.status(200).json(updated);
  };

  deletePayment = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, customerPaymentIdParamSchema);
    const updated = await this.service.deletePayment(params.code, params.paymentNo);
    res.status(200).json(updated);
  };
}
