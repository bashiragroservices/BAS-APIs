import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { resolvePaginationParams } from '../../../shared/pagination/pagination.js';
import {
  aaratPurchaseIdParamSchema,
  listAaratPurchasesQuerySchema,
  type AaratPurchasePaymentInput,
  type ReverseAaratPurchaseInput,
  type SaveAaratPurchaseInput,
} from './aaratPurchases.schema.js';
import {
  defaultAaratPurchasesService,
  type AaratPurchasesService,
} from './aaratPurchases.service.js';

export class AaratPurchasesController {
  private readonly service: AaratPurchasesService;

  constructor(service: AaratPurchasesService = defaultAaratPurchasesService) {
    this.service = service;
  }

  list = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listAaratPurchasesQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listPaginated({
        page: p.page,
        limit: p.limit ?? 10,
        search: query.search,
        commodity: query.commodity,
        farmer: query.farmer,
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
    const params = getValidatedParams(res, aaratPurchaseIdParamSchema);
    const record = await this.service.getById(params.id);
    res.status(200).json(record);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as SaveAaratPurchaseInput;
    const created = await this.service.create(input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, aaratPurchaseIdParamSchema);
    const input = req.body as SaveAaratPurchaseInput;
    const updated = await this.service.updateDraftOrPost(params.id, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  makePayment = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, aaratPurchaseIdParamSchema);
    const input = req.body as AaratPurchasePaymentInput;
    const updated = await this.service.makePayment(params.id, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  reverse = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, aaratPurchaseIdParamSchema);
    const input = (req.body ?? {}) as ReverseAaratPurchaseInput;
    const updated = await this.service.reverse(
      params.id,
      input.reason ?? 'Owner reversed Aarat purchase',
      { userId: auth.userId, userName: auth.user.name },
    );
    res.status(200).json(updated);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, aaratPurchaseIdParamSchema);
    const result = await this.service.deleteAaratPurchase(params.id, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(result);
  };
}
