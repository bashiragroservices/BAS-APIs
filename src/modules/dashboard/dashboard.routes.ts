import { Router } from 'express';
import { requireAuth } from '../../core/auth/auth.middleware.js';
import { validateQuery } from '../../core/middleware/validate.js';
import { DashboardController } from './dashboard.controller.js';
import { dashboardQuerySchema } from './dashboard.schema.js';
import { defaultDashboardService, type DashboardService } from './dashboard.service.js';

export function createDashboardRouter(
  service: DashboardService = defaultDashboardService,
): Router {
  const router = Router();
  const controller = new DashboardController(service);

  router.use(requireAuth);
  router.get('/', validateQuery(dashboardQuerySchema), controller.getSnapshot);

  return router;
}

export function createNotificationsRouter(
  service: DashboardService = defaultDashboardService,
): Router {
  const router = Router();
  const controller = new DashboardController(service);

  router.use(requireAuth);
  router.get('/', controller.listNotifications);
  router.post('/read-all', controller.markAllRead);

  return router;
}

export const dashboardRouter = createDashboardRouter();
export const notificationsRouter = createNotificationsRouter();
