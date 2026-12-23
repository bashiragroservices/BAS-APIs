import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { computeOffset, paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import {
  supplierCodeParamSchema,
  supplierPaymentIdParamSchema,
  supplierPaymentParamSchema,
  type CreateSupplierInput,
  type MakeSupplierPaymentInput,
  type UpdateSupplierInput,
} from './suppliers.schema.js';
import { defaultSuppliersService, type SuppliersService } from './suppliers.service.js';

export class SuppliersController {
  private readonly service: SuppliersService;

  constructor(service: SuppliersService = defaultSuppliersService) {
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
    const params = getValidatedParams(res, supplierCodeParamSchema);
    const supplier = await this.service.getByCodeOrName(params.codeOrName);
    res.status(200).json(supplier);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as CreateSupplierInput;
    const created = await this.service.create(input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, supplierPaymentParamSchema);
    const input = req.body as UpdateSupplierInput;
    const updated = await this.service.update(params.code, input, auth.user.name);
    res.status(200).json(updated);
  };

  toggleStatus = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, supplierPaymentParamSchema);
    const updated = await this.service.toggleStatus(params.code);
    res.status(200).json(updated);
  };

  makePayment = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, supplierPaymentParamSchema);
    const input = req.body as MakeSupplierPaymentInput;
    const updated = await this.service.makePayment(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  getLedger = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, supplierPaymentParamSchema);
    const entries = await this.service.getLedger(params.code);
    res.status(200).json(entries);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, supplierPaymentParamSchema);
    const result = await this.service.deleteSupplier(params.code);
    res.status(200).json(result);
  };

  updatePayment = async (req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, supplierPaymentIdParamSchema);
    const input = req.body as MakeSupplierPaymentInput;
    const updated = await this.service.updatePayment(params.code, params.paymentNo, input);
    res.status(200).json(updated);
  };

  deletePayment = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, supplierPaymentIdParamSchema);
    const updated = await this.service.deletePayment(params.code, params.paymentNo);
    res.status(200).json(updated);
  };
}
