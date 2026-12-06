import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { computeOffset, paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import {
  commodityCodeParamSchema,
  type AdjustCommodityInput,
  type SaveCommodityInput,
} from './commodities.schema.js';
import { defaultCommoditiesService, type CommoditiesService } from './commodities.service.js';

export class CommoditiesController {
  private readonly service: CommoditiesService;

  constructor(service: CommoditiesService = defaultCommoditiesService) {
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
    const params = getValidatedParams(res, commodityCodeParamSchema);
    const item = await this.service.getByCode(params.code);
    res.status(200).json(item);
  };

  listAllMovements = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, paginationQuerySchema);
    const items = await this.service.listMovements({
      limit: query.limit,
      offset: computeOffset(query.page, query.limit),
    });
    res.status(200).json(items);
  };

  listCommodityMovements = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, commodityCodeParamSchema);
    const query = getValidatedQuery(res, paginationQuerySchema);
    const items = await this.service.listMovements({
      commodityCode: params.code,
      limit: query.limit,
      offset: computeOffset(query.page, query.limit),
    });
    res.status(200).json(items);
  };

  save = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as SaveCommodityInput;
    const saved = await this.service.save(input, auth.userId);
    res.status(200).json(saved);
  };

  adjust = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, commodityCodeParamSchema);
    const input = req.body as AdjustCommodityInput;
    const updated = await this.service.adjustStock(params.code, input, auth.userId);
    res.status(200).json(updated);
  };
}
