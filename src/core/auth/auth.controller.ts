import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { UnauthorizedError } from '../errors/AppError.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  extractBearerToken,
  getAuthContext,
  readCookie,
} from './auth.middleware.js';
import type { LoginInput } from './auth.schema.js';
import { defaultAuthService, type AuthService } from './auth.service.js';
import type { AuthSessionResult, ClientMetadata } from './auth.types.js';

function getClientMetadata(req: Request): ClientMetadata {
  const userAgent = req.header('user-agent') ?? null;
  const ipAddress = req.ip ?? req.socket.remoteAddress ?? null;
  return { ipAddress, userAgent };
}

function setSessionCookies(res: Response, session: AuthSessionResult): void {
  res.cookie(ACCESS_COOKIE_NAME, session.accessToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1',
    maxAge: session.accessTokenMaxAgeMs,
  });

  res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1/auth',
    expires: session.refreshTokenExpiresAt,
  });
}

function clearSessionCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1',
  });

  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1/auth',
  });
}

export class AuthController {
  private readonly authService: AuthService;

  constructor(authService: AuthService = defaultAuthService) {
    this.authService = authService;
  }

  login = async (req: Request, res: Response): Promise<void> => {
    const input = req.body as LoginInput;
    const session = await this.authService.login(input, getClientMetadata(req));
    setSessionCookies(res, session);
    res.status(200).json({
      user: session.user,
      accessToken: session.accessToken,
    });
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    const rawRefreshToken = readCookie(req, REFRESH_COOKIE_NAME);
    if (!rawRefreshToken) {
      clearSessionCookies(res);
      throw new UnauthorizedError('Refresh token cookie is missing.');
    }

    try {
      const session = await this.authService.refresh(rawRefreshToken, getClientMetadata(req));
      setSessionCookies(res, session);
      res.status(200).json({
        user: session.user,
        accessToken: session.accessToken,
      });
    } catch (error) {
      clearSessionCookies(res);
      throw error;
    }
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const rawRefreshToken = readCookie(req, REFRESH_COOKIE_NAME);
    let sessionId: string | undefined;

    const accessToken = extractBearerToken(req);
    if (accessToken) {
      try {
        const ctx = await this.authService.verifyAccessContext(accessToken);
        sessionId = ctx.sessionId;
      } catch {
        // Ignore expired/invalid access token during logout; still clear cookies and revoke refresh cookie if present.
      }
    }

    await this.authService.logout({
      ...(sessionId ? { sessionId } : {}),
      ...(rawRefreshToken ? { rawRefreshToken } : {}),
    });

    clearSessionCookies(res);
    res.status(204).send();
  };

  revokeAll = async (_req: Request, res: Response): Promise<void> => {
    const auth = getAuthContext(res);
    await this.authService.revokeAllSessions(auth.userId);
    clearSessionCookies(res);
    res.status(204).send();
  };

  me = (_req: Request, res: Response): void => {
    const auth = getAuthContext(res);
    res.status(200).json(auth.user);
  };
}

export const defaultAuthController = new AuthController();
