import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError.js';
import { defaultAuthService, type AuthService } from './auth.service.js';
import type { AuthenticatedContext } from './auth.types.js';

export const ACCESS_COOKIE_NAME = 'ba_access_token';
export const REFRESH_COOKIE_NAME = 'ba_refresh_token';

const AUTH_LOCALS_KEY = 'authContext';

export function readCookie(req: Request, cookieName: string): string | undefined {
  const rawCookies: unknown = req.cookies;
  if (typeof rawCookies !== 'object' || rawCookies === null) {
    return undefined;
  }
  const value = (rawCookies as Record<string, unknown>)[cookieName];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.header('authorization');
  if (header) {
    const [scheme, token] = header.split(/\s+/);
    if (scheme?.toLowerCase() === 'bearer' && token) {
      return token;
    }
  }
  return readCookie(req, ACCESS_COOKIE_NAME);
}

export function createRequireAuthMiddleware(authService: AuthService = defaultAuthService) {
  return async function requireAuth(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const token = extractBearerToken(req);
    if (!token) {
      next(new UnauthorizedError('Authentication required.'));
      return;
    }

    try {
      const context = await authService.verifyAccessContext(token);
      (res.locals as Record<string, unknown>)[AUTH_LOCALS_KEY] = context;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export const requireAuth = createRequireAuthMiddleware();

export function getAuthContext(res: Response): AuthenticatedContext {
  const context = (res.locals as Record<string, unknown>)[AUTH_LOCALS_KEY] as
    | AuthenticatedContext
    | undefined;
  if (!context) {
    throw new UnauthorizedError('Authentication context missing.');
  }
  return context;
}
