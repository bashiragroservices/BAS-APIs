import { Router } from 'express';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { AuthController } from './auth.controller.js';
import { createRequireAuthMiddleware } from './auth.middleware.js';
import { loginBodySchema } from './auth.schema.js';
import { defaultAuthService, type AuthService } from './auth.service.js';

export function createAuthRouter(authService: AuthService = defaultAuthService): Router {
  const router = Router();
  const controller = new AuthController(authService);
  const requireAuthMiddleware = createRequireAuthMiddleware(authService);

  router.post('/login', authRateLimiter, validateBody(loginBodySchema), controller.login);
  router.post('/refresh', authRateLimiter, controller.refresh);
  router.post('/logout', controller.logout);
  router.post('/revoke-all', requireAuthMiddleware, controller.revokeAll);
  router.get('/me', requireAuthMiddleware, controller.me);

  return router;
}

export const authRouter = createAuthRouter();
