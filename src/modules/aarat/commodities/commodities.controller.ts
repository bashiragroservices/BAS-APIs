import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { resolvePaginationParams } from '../../../shared/pagination/pagination.js';
import {
  commodityCodeParamSchema,
  commodityMovementParamSchema,
  listCommoditiesQuerySchema,
  listCommodityMovementsQuerySchema,
  type AddCommodityOpeningStockInput,
  type AdjustCommodityInput,
  type SaveCommodityInput,
  type UpdateCommodityAdjustmentInput,
} from './commodities.schema.js';
import { defaultCommoditiesService, type CommoditiesService } from './commodities.service.js';

export class CommoditiesController {
  private readonly service: CommoditiesService;

  constructor(service: CommoditiesService = defaultCommoditiesService) {
    this.service = service;
  }

  list = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listCommoditiesQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listPaginated({
        page: p.page,
        limit: p.limit ?? 10,
        search: query.search,
        category: query.category,
        status: query.status,
        sortBy: query.sortBy,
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
    const params = getValidatedParams(res, commodityCodeParamSchema);
    const item = await this.service.getByCode(params.code);
    res.status(200).json(item);
  };

  listAllMovements = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listCommodityMovementsQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listMovementsPaginated({
        page: p.page,
        limit: p.limit ?? 10,
        search: query.search,
        type: query.type,
        date: query.date,
      });
      res.status(200).json(result);
      return;
    }
    const items = await this.service.listMovements({
      limit: p.numericLimit,
      offset: p.offset,
    });
    res.status(200).json(items);
  };

  listCommodityMovements = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, commodityCodeParamSchema);
    const query = getValidatedQuery(res, listCommodityMovementsQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listMovementsPaginated({
        commodityCode: params.code,
        page: p.page,
        limit: p.limit ?? 10,
        search: query.search,
        type: query.type,
        date: query.date,
      });
      res.status(200).json(result);
      return;
    }
    const items = await this.service.listMovements({
      commodityCode: params.code,
      limit: p.numericLimit,
      offset: p.offset,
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

  addOpeningStock = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, commodityCodeParamSchema);
    const input = req.body as AddCommodityOpeningStockInput;
    const updated = await this.service.recordOpeningStock(params.code, input, auth.userId);
    res.status(200).json(updated);
  };

  updateByCode = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, commodityCodeParamSchema);
    const input = req.body as SaveCommodityInput;
    const saved = await this.service.save({ ...input, code: params.code }, auth.userId);
    res.status(200).json(saved);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, commodityCodeParamSchema);
    const result = await this.service.deleteCommodity(params.code);
    res.status(200).json(result);
  };

  updateAdjustment = async (req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, commodityMovementParamSchema);
    const input = req.body as UpdateCommodityAdjustmentInput;
    const updated = await this.service.updateAdjustment(params.code, params.movementNo, input);
    res.status(200).json(updated);
  };

  deleteAdjustment = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, commodityMovementParamSchema);
    const updated = await this.service.deleteAdjustment(params.code, params.movementNo);
    res.status(200).json(updated);
  };
}
