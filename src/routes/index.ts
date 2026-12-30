import { Router } from 'express';
import { authRouter } from '../core/auth/auth.routes.js';
import { attachmentsRouter } from '../core/storage/attachments.routes.js';
import { aaratRouter } from '../modules/aarat/aarat.routes.js';
import { dashboardRouter, notificationsRouter } from '../modules/dashboard/dashboard.routes.js';
import { payrollRouter } from '../modules/payroll/payroll.routes.js';
import { branchesRouter } from '../modules/branches/branches.routes.js';
import { storeKhataRouter } from '../modules/store/khata/khata.routes.js';
import { storeStockRouter } from '../modules/store/products/products.routes.js';
import { storePurchasesRouter } from '../modules/store/purchases/purchases.routes.js';
import { storeSalesRouter } from '../modules/store/sales/sales.routes.js';

export const apiV1Router = Router();

apiV1Router.get('/', (_req, res) => {
  res.status(200).json({
    service: 'bashir-agro-backend',
    apiVersion: 'v1',
    status: 'active',
  });
});

apiV1Router.use('/auth', authRouter);
apiV1Router.use('/attachments', attachmentsRouter);
apiV1Router.use('/stock', storeStockRouter);
apiV1Router.use('/purchases', storePurchasesRouter);
apiV1Router.use('/sales', storeSalesRouter);
apiV1Router.use('/khata', storeKhataRouter);
apiV1Router.use('/aarat', aaratRouter);
apiV1Router.use('/payroll', payrollRouter);
apiV1Router.use('/branches', branchesRouter);
apiV1Router.use('/dashboard', dashboardRouter);
apiV1Router.use('/notifications', notificationsRouter);
