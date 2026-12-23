import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { computeOffset, paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import {
  customerCodeParamSchema,
  customerLedgerQuerySchema,
  customerPaymentIdParamSchema,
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
    const query = getValidatedQuery(res, paginationQuerySchema);
    const items = await this.service.list({
      search: query.search,
      limit: query.limit,
      offset: computeOffset(query.page, query.limit),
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
