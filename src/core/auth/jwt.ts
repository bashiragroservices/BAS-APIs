import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { ServiceUnavailableError, UnauthorizedError } from '../errors/AppError.js';
import type { AccessTokenClaims } from './auth.types.js';

const JWT_ISSUER = 'bashir-agro-api';
const JWT_AUDIENCE = 'bashir-agro-app';

function resolveJwtSecret(secret?: string): string {
  const value = secret ?? env.jwtAccessSecret;
  if (!value || value.length < 32) {
    throw new ServiceUnavailableError('Authentication signing secret is not configured.');
  }
  return value;
}

const DURATION_UNITS_MS: Record<string, number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

export function parseDurationToMs(rawTtl: string): number {
  const trimmed = rawTtl.trim();
  const match = /^(\d+)(s|m|h|d)?$/i.exec(trimmed);
  if (!match?.[1]) {
    throw new Error(`Invalid duration format: ${rawTtl}`);
  }
  const value = Number(match[1]);
  const unitKey = (match[2] ?? 's').toLowerCase();
  const unitMs = DURATION_UNITS_MS[unitKey];
  if (!Number.isFinite(value) || value <= 0 || !unitMs) {
    throw new Error(`Invalid duration value: ${rawTtl}`);
  }
  return value * unitMs;
}

export function signAccessToken(
  claims: Omit<AccessTokenClaims, 'type'>,
  options?: { secret?: string | undefined; ttl?: string },
): { token: string; maxAgeMs: number } {
  const secret = resolveJwtSecret(options?.secret);
  const maxAgeMs = parseDurationToMs(options?.ttl ?? env.jwtAccessTtl);
  const expiresInSeconds = Math.max(1, Math.floor(maxAgeMs / 1000));

  const payload: AccessTokenClaims = {
    sub: claims.sub,
    sid: claims.sid,
    role: claims.role,
    type: 'access',
  };

  const token = jwt.sign(payload, secret, {
    algorithm: 'HS256',
    expiresIn: expiresInSeconds,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });

  return { token, maxAgeMs };
}

export function verifyAccessToken(token: string, secretOverride?: string): AccessTokenClaims {
  const secret = resolveJwtSecret(secretOverride);
  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (typeof decoded !== 'object') {
      throw new UnauthorizedError('Invalid access token payload.');
    }

    const record = decoded as Record<string, unknown>;
    const sub = record['sub'];
    const sid = record['sid'];
    const role = record['role'];
    const type = record['type'];

    if (
      typeof sub !== 'string' ||
      typeof sid !== 'string' ||
      role !== 'Owner' ||
      type !== 'access'
    ) {
      throw new UnauthorizedError('Invalid access token claims.');
    }

    return { sub, sid, role, type };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    throw new UnauthorizedError('Invalid or expired access token.');
  }
}
