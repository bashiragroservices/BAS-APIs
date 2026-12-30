import type { Request, Response } from 'express';
import { getAuthContext } from '../../core/auth/auth.middleware.js';
import { getValidatedParams, getValidatedQuery } from '../../core/middleware/validate.js';
import { resolvePaginationParams } from '../../shared/pagination/pagination.js';
import {
  branchCodeParamSchema,
  branchPaymentParamSchema,
  branchStockAvailabilityQuerySchema,
  branchTransferParamSchema,
  listBranchesQuerySchema,
  listBranchTransfersQuerySchema,
  type BranchPaymentInput,
  type CreateBranchInput,
  type CreateBranchTransferInput,
  type UpdateBranchInput,
} from './branches.schema.js';
import { defaultBranchesService, type BranchesService } from './branches.service.js';

export class BranchesController {
  private readonly service: BranchesService;

  constructor(service: BranchesService = defaultBranchesService) {
    this.service = service;
  }

  list = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listBranchesQuerySchema);
    const p = resolvePaginationParams(query);
    if (p.paginated) {
      const result = await this.service.listPaginated({
        page: p.page,
        limit: p.limit ?? 10,
        search: query.search,
        status: query.status,
        dueOnly: query.dueOnly,
      });
      res.status(200).json(result);
      return;
    }
    const items = await this.service.list(query.search);
    res.status(200).json(items);
  };

  getByCode = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchCodeParamSchema);
    const branch = await this.service.getByCode(params.code);
    res.status(200).json(branch);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const input = req.body as CreateBranchInput;
    const created = await this.service.create(input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, branchCodeParamSchema);
    const input = req.body as UpdateBranchInput;
    const updated = await this.service.update(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  toggleStatus = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchCodeParamSchema);
    const updated = await this.service.toggleStatus(params.code);
    res.status(200).json(updated);
  };

  remove = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchCodeParamSchema);
    const result = await this.service.remove(params.code);
    res.status(200).json(result);
  };

  getStockAvailability = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, branchStockAvailabilityQuerySchema);
    const items = await this.service.getStockAvailability(query.productCode);
    res.status(200).json(items);
  };

  getBranchStock = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchCodeParamSchema);
    const items = await this.service.getBranchStock(params.code);
    res.status(200).json(items);
  };

  listAllTransfers = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, listBranchTransfersQuerySchema);
    const items = await this.service.listTransfers({
      ...(query.branchCode ? { branchCode: query.branchCode } : {}),
      direction: query.direction,
      status: query.status,
    });
    res.status(200).json(items);
  };

  listBranchTransfers = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchCodeParamSchema);
    const query = getValidatedQuery(res, listBranchTransfersQuerySchema);
    const items = await this.service.listTransfers({
      branchCode: params.code,
      direction: query.direction,
      status: query.status,
    });
    res.status(200).json(items);
  };

  dispatchStock = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, branchCodeParamSchema);
    const input = req.body as CreateBranchTransferInput;
    const created = await this.service.createTransfer(params.code, 'dispatch', input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  requestStock = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, branchCodeParamSchema);
    const input = req.body as CreateBranchTransferInput;
    const created = await this.service.createTransfer(params.code, 'request', input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(created);
  };

  fulfillTransfer = async (_req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, branchTransferParamSchema);
    const updated = await this.service.fulfillTransfer(params.transferNo, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(updated);
  };

  cancelTransfer = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchTransferParamSchema);
    const updated = await this.service.cancelTransfer(params.transferNo);
    res.status(200).json(updated);
  };

  deleteTransfer = async (_req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, branchTransferParamSchema);
    const result = await this.service.deleteTransfer(params.transferNo, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(200).json(result);
  };

  listLedger = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchCodeParamSchema);
    const entries = await this.service.listKhataLedger(params.code);
    res.status(200).json(entries);
  };

  listPayments = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchCodeParamSchema);
    const payments = await this.service.listPayments(params.code);
    res.status(200).json(payments);
  };

  recordPayment = async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    const params = getValidatedParams(res, branchCodeParamSchema);
    const input = req.body as BranchPaymentInput;
    const result = await this.service.recordPayment(params.code, input, {
      userId: auth.userId,
      userName: auth.user.name,
    });
    res.status(201).json(result);
  };

  updatePayment = async (req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchPaymentParamSchema);
    const input = req.body as BranchPaymentInput;
    const updated = await this.service.updatePayment(params.code, params.paymentNo, input);
    res.status(200).json(updated);
  };

  deletePayment = async (_req: Request, res: Response): Promise<void> => {
    const params = getValidatedParams(res, branchPaymentParamSchema);
    const updated = await this.service.deletePayment(params.code, params.paymentNo);
    res.status(200).json(updated);
  };
}
