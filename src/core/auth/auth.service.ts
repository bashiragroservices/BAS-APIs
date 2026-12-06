import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { ForbiddenError, UnauthorizedError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';
import { defaultAuthRepository, type AuthRepository } from './auth.repository.js';
import type { LoginInput } from './auth.schema.js';
import type {
  AuthSessionResult,
  AuthUserDto,
  AuthenticatedContext,
  ClientMetadata,
  StoredUser,
} from './auth.types.js';
import { signAccessToken, verifyAccessToken } from './jwt.js';
import { generateRefreshToken, hashRefreshToken, verifyPassword } from './password.js';

export interface AuthServiceConfig {
  jwtAccessSecret: string | undefined;
  jwtAccessTtl: string;
  jwtRefreshTtlHours: number;
  sessionInactivityMinutes: number;
  sessionMaxLifetimeDays: number;
}

const ACTIVITY_TOUCH_INTERVAL_MS = 60_000;
const DUMMY_BCRYPT_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEeO9qJ5aD4rQ4K7bP3Y5lW2qR8H8sB1W6C';

function toAuthUserDto(user: StoredUser): AuthUserDto {
  return {
    id: user.id,
    name: user.name,
    identity: user.identity,
    role: user.role,
    avatarUrl: user.avatarUrl,
    branchName: user.branchName,
  };
}

export class AuthService {
  private readonly repo: AuthRepository;
  private readonly config: AuthServiceConfig;
  private readonly now: () => Date;

  constructor(
    repo: AuthRepository = defaultAuthRepository,
    config: AuthServiceConfig = {
      jwtAccessSecret: env.jwtAccessSecret,
      jwtAccessTtl: env.jwtAccessTtl,
      jwtRefreshTtlHours: env.jwtRefreshTtlHours,
      sessionInactivityMinutes: env.sessionInactivityMinutes,
      sessionMaxLifetimeDays: env.sessionMaxLifetimeDays,
    },
    nowFn: () => Date = () => new Date(),
  ) {
    this.repo = repo;
    this.config = config;
    this.now = nowFn;
  }

  async login(input: LoginInput, meta: ClientMetadata): Promise<AuthSessionResult> {
    const user = await this.repo.findUserByIdentity(input.identity);
    const candidateHash = user?.passwordHash ?? DUMMY_BCRYPT_HASH;
    const passwordMatches = await verifyPassword(input.password, candidateHash);

    if (!user || !passwordMatches) {
      throw new UnauthorizedError('Invalid credentials.');
    }

    if (!user.isActive) {
      throw new ForbiddenError('Account is disabled.');
    }

    const now = this.now();
    const maxLifetimeMs = this.config.sessionMaxLifetimeDays * 24 * 60 * 60 * 1000;
    const standardRefreshMs = this.config.jwtRefreshTtlHours * 60 * 60 * 1000;
    const sessionTtlMs = input.rememberMe
      ? maxLifetimeMs
      : Math.min(standardRefreshMs, maxLifetimeMs);
    const expiresAt = new Date(now.getTime() + sessionTtlMs);

    const rawRefreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const familyId = crypto.randomUUID();

    const session = await this.repo.withTransaction(async (txRepo) => {
      const created = await txRepo.createSession({
        userId: user.id,
        tokenHash,
        familyId,
        expiresAt,
        lastActivityAt: now,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      await txRepo.updateLastLogin(user.id, now);
      return created;
    });

    const { token: accessToken, maxAgeMs } = signAccessToken(
      { sub: user.id, sid: session.id, role: user.role },
      { secret: this.config.jwtAccessSecret, ttl: this.config.jwtAccessTtl },
    );

    return {
      user: toAuthUserDto(user),
      accessToken,
      accessTokenMaxAgeMs: maxAgeMs,
      refreshToken: rawRefreshToken,
      refreshTokenExpiresAt: expiresAt,
    };
  }

  async refresh(rawRefreshToken: string, meta: ClientMetadata): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedError('Refresh token is required.');
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    const now = this.now();
    const inactivityLimitMs = this.config.sessionInactivityMinutes * 60 * 1000;

    return this.repo.withTransaction(async (txRepo) => {
      const session = await txRepo.findSessionByTokenHashForUpdate(tokenHash);
      if (!session) {
        throw new UnauthorizedError('Invalid refresh session.');
      }

      // Reuse detection: any previously rotated or revoked token presented again invalidates the entire family.
      if (session.replacedBySessionId !== null || session.isRevoked) {
        await txRepo.revokeSessionFamily(session.familyId, 'refresh_token_reuse_detected', now);
        logger.warn(
          {
            userId: session.userId,
            sessionId: session.id,
            familyId: session.familyId,
          },
          'Refresh token reuse detected; revoked session family',
        );
        throw new UnauthorizedError('Session invalidated due to token reuse. Please sign in again.');
      }

      if (session.expiresAt.getTime() <= now.getTime()) {
        await txRepo.revokeSessionById(session.id, 'expired', now);
        throw new UnauthorizedError('Session expired. Please sign in again.');
      }

      if (now.getTime() - session.lastActivityAt.getTime() > inactivityLimitMs) {
        await txRepo.revokeSessionById(session.id, 'inactivity_timeout', now);
        throw new UnauthorizedError('Session expired due to inactivity. Please sign in again.');
      }

      const user = await txRepo.findUserById(session.userId);
      if (!user || !user.isActive) {
        await txRepo.revokeSessionFamily(session.familyId, 'user_inactive', now);
        throw new UnauthorizedError('Account is unavailable.');
      }

      const nextRawRefreshToken = generateRefreshToken();
      const nextTokenHash = hashRefreshToken(nextRawRefreshToken);

      const newSession = await txRepo.createSession({
        userId: user.id,
        tokenHash: nextTokenHash,
        familyId: session.familyId,
        expiresAt: session.expiresAt,
        lastActivityAt: now,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await txRepo.markSessionRotated(session.id, newSession.id, now);

      const { token: accessToken, maxAgeMs } = signAccessToken(
        { sub: user.id, sid: newSession.id, role: user.role },
        { secret: this.config.jwtAccessSecret, ttl: this.config.jwtAccessTtl },
      );

      return {
        user: toAuthUserDto(user),
        accessToken,
        accessTokenMaxAgeMs: maxAgeMs,
        refreshToken: nextRawRefreshToken,
        refreshTokenExpiresAt: session.expiresAt,
      };
    });
  }

  async logout(options: { sessionId?: string; rawRefreshToken?: string }): Promise<void> {
    const now = this.now();

    await this.repo.withTransaction(async (txRepo) => {
      if (options.rawRefreshToken) {
        const tokenHash = hashRefreshToken(options.rawRefreshToken);
        const session = await txRepo.findSessionByTokenHashForUpdate(tokenHash);
        if (session) {
          await txRepo.revokeSessionFamily(session.familyId, 'user_logout', now);
          return;
        }
      }

      if (options.sessionId) {
        const session = await txRepo.findSessionById(options.sessionId);
        if (session) {
          await txRepo.revokeSessionFamily(session.familyId, 'user_logout', now);
        }
      }
    });
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.repo.revokeAllUserSessions(userId, 'revoke_all_sessions', this.now());
  }

  async verifyAccessContext(accessToken: string): Promise<AuthenticatedContext> {
    const claims = verifyAccessToken(accessToken, this.config.jwtAccessSecret);
    const now = this.now();
    const inactivityLimitMs = this.config.sessionInactivityMinutes * 60 * 1000;

    const session = await this.repo.findSessionById(claims.sid);
    if (!session || session.userId !== claims.sub || session.isRevoked) {
      throw new UnauthorizedError('Session is no longer active.');
    }

    if (session.expiresAt.getTime() <= now.getTime()) {
      await this.repo.revokeSessionById(session.id, 'expired', now);
      throw new UnauthorizedError('Session has expired.');
    }

    if (now.getTime() - session.lastActivityAt.getTime() > inactivityLimitMs) {
      await this.repo.revokeSessionById(session.id, 'inactivity_timeout', now);
      throw new UnauthorizedError('Session expired due to inactivity.');
    }

    const user = await this.repo.findUserById(claims.sub);
    if (!user || !user.isActive) {
      throw new UnauthorizedError('Account is unavailable.');
    }

    if (now.getTime() - session.lastActivityAt.getTime() >= ACTIVITY_TOUCH_INTERVAL_MS) {
      await this.repo.touchSessionActivity(session.id, now);
    }

    return {
      userId: user.id,
      sessionId: session.id,
      role: user.role,
      user: toAuthUserDto(user),
    };
  }
}

export const defaultAuthService = new AuthService();
