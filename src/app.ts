import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import { env } from './config/env.js';
import { ForbiddenError } from './core/errors/AppError.js';
import { errorHandler } from './core/middleware/errorHandler.js';
import { notFoundHandler } from './core/middleware/notFoundHandler.js';
import { apiRateLimiter } from './core/middleware/rateLimit.js';
import { httpLogger } from './core/utils/logger.js';
import { healthRouter } from './routes/health.routes.js';
import { apiV1Router } from './routes/index.js';
import { createRequire } from 'node:module';
import type { RequestHandler } from 'express';
import type { HelmetOptions } from 'helmet';

const require = createRequire(import.meta.url);

const helmet = require('helmet') as (
  options?: HelmetOptions
) => RequestHandler;
export function createApp(): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new ForbiddenError(`Origin not allowed by CORS policy: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key'],
    }),
  );

  app.use(httpLogger);
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use('/health', healthRouter);
  app.use('/api/v1', apiRateLimiter, apiV1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
