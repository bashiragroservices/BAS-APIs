import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { computeOffset, paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import {
  productCodeParamSchema,
  productMovementParamSchema,
  type AdjustStockInput,
  type CreateProductInput,
  type UpdateProductInput,
  type UpdateStockAdjustmentInput,
} from './products.schema.js';
import { defaultProductsService, type ProductsService } from './products.service.js';

export class ProductsController {
  private readonly service: ProductsService;

  constructor(service: ProductsService = defaultProductsService) {
    this.service = service;
  }

  listProducts = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, paginationQuerySchema);
    const items = await this.service.listProducts({
      search: query.search,
      limit: query.limit,
      offset: computeOffset(query.page, query.limit),
    });
    res.status(200).json(items);
  };

  getProduct = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, productCodeParamSchema);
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

  listProductMovements = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, productCodeParamSchema);
    const query = getValidatedQuery(res, paginationQuerySchema);
    const items = await this.service.listMovements({
      productCode: params.code,
      limit: query.limit,
      offset: computeOffset(query.page, query.limit),
    });
    res.status(200).json(items);
  };

  createProduct = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as CreateProductInput;
    const created = await this.service.createProduct(input, auth.userId);
    res.status(201).json(created);
  };

  updateProduct = async (req: Request, res: Response): Promise<void> => {
    const input = req.body as UpdateProductInput;
    const updated = await this.service.updateProduct(input);
    res.status(200).json(updated);
  };

  adjustStock = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, productCodeParamSchema);
    const input = req.body as AdjustStockInput;
    const updated = await this.service.adjustStock(params.code, input, auth.userId);
    res.status(200).json(updated);
  };

  toggleStatus = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, productCodeParamSchema);
    const updated = await this.service.toggleStatus(params.code);
    res.status(200).json(updated);
  };

  deleteProduct = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, productCodeParamSchema);
    const result = await this.service.deleteProduct(params.code);
    res.status(200).json(result);
  };

  updateAdjustment = async (req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, productMovementParamSchema);
    const input = req.body as UpdateStockAdjustmentInput;
    const updated = await this.service.updateAdjustment(params.code, params.movementNo, input);
    res.status(200).json(updated);
  };

  deleteAdjustment = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, productMovementParamSchema);
    const updated = await this.service.deleteAdjustment(params.code, params.movementNo);
    res.status(200).json(updated);
  };
}
