import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { getAuthContext } from '../auth/auth.middleware.js';
import { getDb } from '../database/db.js';
import { idempotencyKeys } from '../database/schema/index.js';
import { BadRequestError, ConflictError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

export interface StoredIdempotencyRecord {
  key: string;
  route: string;
  userId: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
  expiresAt: Date;
}

export interface IdempotencyStore {
  findValid(key: string, userId: string, now: Date): Promise<StoredIdempotencyRecord | null>;
  save(record: StoredIdempotencyRecord): Promise<void>;
}

class DrizzleIdempotencyStore implements IdempotencyStore {
  async findValid(
    key: string,
    userId: string,
    now: Date,
  ): Promise<StoredIdempotencyRecord | null> {
    const db = getDb();
    const rows = await db
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.key, key),
          eq(idempotencyKeys.userId, userId),
          gt(idempotencyKeys.expiresAt, now),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) {
      return null;
    }
    return {
      key: row.key,
      route: row.route,
      userId: row.userId,
      requestHash: row.requestHash,
      statusCode: row.statusCode,
      responseBody: row.responseBody,
      expiresAt: row.expiresAt,
    };
  }

  async save(record: StoredIdempotencyRecord): Promise<void> {
    const db = getDb();
    await db
      .insert(idempotencyKeys)
      .values({
        key: record.key,
        route: record.route,
        userId: record.userId,
        requestHash: record.requestHash,
        statusCode: record.statusCode,
        responseBody: record.responseBody,
        expiresAt: record.expiresAt,
      })
      .onConflictDoNothing({ target: idempotencyKeys.key });
  }
}

const defaultStore = new DrizzleIdempotencyStore();

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

export function computeRequestFingerprint(
  method: string,
  routePath: string,
  body: unknown,
): string {
  const payload = `${method.toUpperCase()}:${routePath}:${stableStringify(body ?? null)}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export function createIdempotencyMiddleware(options?: {
  required?: boolean;
  store?: IdempotencyStore;
}) {
  const required = options?.required ?? false;
  const store = options?.store ?? defaultStore;

  return async function idempotencyMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const rawKey = req.header('idempotency-key')?.trim();

    if (!rawKey) {
      if (required) {
        next(new BadRequestError('Idempotency-Key header is required for this request.'));
        return;
      }
      next();
      return;
    }

    if (rawKey.length < 8 || rawKey.length > 128) {
      next(new BadRequestError('Idempotency-Key must be between 8 and 128 characters.'));
      return;
    }

    const auth = getAuthContext(res);
    const route = `${req.baseUrl}${req.path}`;
    const scopedKey = `${auth.userId}:${rawKey}`;
    const requestHash = computeRequestFingerprint(req.method, route, req.body);
    const now = new Date();

    const existing = await store.findValid(scopedKey, auth.userId, now);
    if (existing) {
      if (existing.route !== route || existing.requestHash !== requestHash) {
        next(
          new ConflictError(
            'Idempotency-Key was already used with a different request route or payload.',
          ),
        );
        return;
      }
      res.setHeader('Idempotency-Replayed', 'true');
      res.status(existing.statusCode).json(existing.responseBody);
      return;
    }

    const originalJson = res.json.bind(res);
    let capturedBody: unknown;
    let captured = false;

    res.json = ((body: unknown) => {
      capturedBody = body;
      captured = true;
      return originalJson(body);
    }) as Response['json'];

    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const responseToPersist = captured ? capturedBody : { ok: true };
        void store
          .save({
            key: scopedKey,
            route,
            userId: auth.userId,
            requestHash,
            statusCode: res.statusCode,
            responseBody: responseToPersist,
            expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
          })
          .catch((error: unknown) => {
            logger.warn({ err: error, route }, 'Failed to persist idempotency key record');
          });
      }
    });

    next();
  };
}

export const optionalIdempotency = createIdempotencyMiddleware({ required: false });
export const requiredIdempotency = createIdempotencyMiddleware({ required: true });
