import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { resolvePaginationParams } from '../../../shared/pagination/pagination.js';
import {
  listPurchasesQuerySchema,
  purchaseIdParamSchema,
  type PurchasePaymentInput,
  type ReversePurchaseInput,
  type SavePurchaseInput,
} from './purchases.schema.js';
import { defaultPurchasesService, type PurchasesService } from './purchases.service.js';

export class PurchasesController {
  private readonly service: PurchasesService;

  constructor(service: PurchasesService = defaultPurchasesService) {
    this.service = service;
  }

  list = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listPurchasesQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listPaginated({
        page: p.page,
        limit: p.limit ?? 10,
        search: query.search,
        supplier: query.supplier,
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
    const params = getValidatedParams(res, purchaseIdParamSchema);
    const record = await this.service.getById(params.id);
    res.status(200).json(record);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as SavePurchaseInput;
    const created = await this.service.create(input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, purchaseIdParamSchema);
    const input = req.body as SavePurchaseInput;
    const updated = await this.service.updateDraftOrPost(params.id, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  makePayment = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, purchaseIdParamSchema);
    const input = req.body as PurchasePaymentInput;
    const updated = await this.service.makePayment(params.id, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  reverse = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, purchaseIdParamSchema);
    const input = (req.body ?? {}) as ReversePurchaseInput;
    const updated = await this.service.reverse(
      params.id,
      input.reason ?? 'Owner reversed purchase document',
      { userId: auth.userId, userName: auth.user.name },
    );
    res.status(200).json(updated);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, purchaseIdParamSchema);
    const result = await this.service.deletePurchase(params.id, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(result);
  };
}
