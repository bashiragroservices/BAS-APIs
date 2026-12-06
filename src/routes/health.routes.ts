import { Router } from 'express';
import { env } from '../config/env.js';
import { checkDatabaseHealth } from '../core/database/client.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'bashir-agro-backend',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

healthRouter.get('/ready', async (_req, res) => {
  const db = await checkDatabaseHealth();
  const statusCode = db.up ? 200 : 503;
  res.status(statusCode).json({
    status: db.up ? 'ready' : 'degraded',
    database: db.up ? 'up' : db.configured ? 'down' : 'unconfigured',
    ...(db.latencyMs !== undefined ? { latencyMs: db.latencyMs } : {}),
    timestamp: new Date().toISOString(),
  });
});
