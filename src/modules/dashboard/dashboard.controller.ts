import type { Request, Response } from 'express';
import { getValidatedQuery } from '../../core/middleware/validate.js';
import { dashboardQuerySchema } from './dashboard.schema.js';
import { defaultDashboardService, type DashboardService } from './dashboard.service.js';

export class DashboardController {
  private readonly service: DashboardService;

  constructor(service: DashboardService = defaultDashboardService) {
    this.service = service;
  }

  getSnapshot = async (_req: Request, res: Response): Promise<void> => {
    const query = getValidatedQuery(res, dashboardQuerySchema);
    const snapshot = await this.service.getSnapshot(query);
    res.status(200).json(snapshot);
  };

  listNotifications = async (_req: Request, res: Response): Promise<void> => {
    const items = await this.service.listNotifications();
    res.status(200).json(items);
  };

  markAllRead = async (_req: Request, res: Response): Promise<void> => {
    await this.service.markAllNotificationsRead();
    res.status(204).send();
  };
}
