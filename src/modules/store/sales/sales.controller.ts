import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { resolvePaginationParams } from '../../../shared/pagination/pagination.js';
import {
  listSalesQuerySchema,
  saleIdParamSchema,
  type ReverseSaleInput,
  type SalePaymentInput,
  type SaveSaleInput,
} from './sales.schema.js';
import { defaultSalesService, type SalesService } from './sales.service.js';

export class SalesController {
  private readonly service: SalesService;

  constructor(service: SalesService = defaultSalesService) {
    this.service = service;
  }

  list = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listSalesQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listPaginated({
        page: p.page,
        limit: p.limit ?? 10,
        search: query.search,
        division: query.division,
        customer: query.customer,
        paymentStatus: query.paymentStatus,
        status: query.status,
        sortBy: query.sortBy,
      });
      res.status(200).json(result);
      return;
    }
    const items = await this.service.list({
      limit: p.numericLimit,
      offset: p.offset,
    });
    res.status(200).json(items);
  };

  getOne = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, saleIdParamSchema);
    const record = await this.service.getById(params.id);
    res.status(200).json(record);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as SaveSaleInput;
    const created = await this.service.create(input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, saleIdParamSchema);
    const input = req.body as SaveSaleInput;
    const updated = await this.service.updateDraftOrPost(params.id, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  receivePayment = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, saleIdParamSchema);
    const input = req.body as SalePaymentInput;
    const updated = await this.service.receivePayment(params.id, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  reverse = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, saleIdParamSchema);
    const input = (req.body ?? {}) as ReverseSaleInput;
    const updated = await this.service.reverse(
      params.id,
      input.reason ?? 'Owner reversed sale invoice',
      { userId: auth.userId, userName: auth.user.name },
    );
    res.status(200).json(updated);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, saleIdParamSchema);
    const result = await this.service.deleteSale(params.id, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(result);
  };
}
