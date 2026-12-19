import type { Request, Response } from 'express';
import { getAuthContext } from '../../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../../core/middleware/validate.js';
import { computeOffset, paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import {
  farmerCodeParamSchema,
  farmerPaymentIdParamSchema,
  type CreateFarmerInput,
  type MakeFarmerPaymentInput,
  type UpdateFarmerInput,
} from './farmers.schema.js';
import { defaultFarmersService, type FarmersService } from './farmers.service.js';

export class FarmersController {
  private readonly service: FarmersService;

  constructor(service: FarmersService = defaultFarmersService) {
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
    const params = getValidatedParams(res, farmerCodeParamSchema);
    const farmer = await this.service.getByCode(params.code);
    res.status(200).json(farmer);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as CreateFarmerInput;
    const created = await this.service.create(input, auth.user.name);
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, farmerCodeParamSchema);
    const input = req.body as UpdateFarmerInput;
    const updated = await this.service.update(params.code, input, auth.user.name);
    res.status(200).json(updated);
  };

  makePayment = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, farmerCodeParamSchema);
    const input = req.body as MakeFarmerPaymentInput;
    const updated = await this.service.makePayment(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  getLedger = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, farmerCodeParamSchema);
    const entries = await this.service.getLedger(params.code);
    res.status(200).json(entries);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, farmerCodeParamSchema);
    const result = await this.service.deleteFarmer(params.code);
    res.status(200).json(result);
  };

  updatePayment = async (req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, farmerPaymentIdParamSchema);
    const input = req.body as MakeFarmerPaymentInput;
    const updated = await this.service.updatePayment(params.code, params.paymentNo, input);
    res.status(200).json(updated);
  };

  deletePayment = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, farmerPaymentIdParamSchema);
    const updated = await this.service.deletePayment(params.code, params.paymentNo);
    res.status(200).json(updated);
  };
}
