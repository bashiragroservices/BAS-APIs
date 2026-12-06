import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { env } from '../../config/env.js';
import { captureExceptionSafe } from '../../config/sentry.js';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

interface PgErrorShape {
  code?: string;
  constraint?: string;
}

function isMalformedJsonError(err: unknown): boolean {
  return (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: unknown }).status === 400
  );
}

function getPgCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as PgErrorShape).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next): void => {
  const requestIdHeader = res.getHeader('x-request-id');
  const requestId =
    typeof requestIdHeader === 'string'
      ? requestIdHeader
      : typeof req.id === 'string' || typeof req.id === 'number'
        ? String(req.id)
        : undefined;

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(requestId ? { requestId } : {}),
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        ...(requestId ? { requestId } : {}),
        details: err.issues.map((i) => ({
          field: i.path.map((s) => String(s)).join('.') || 'root',
          message: i.message,
        })),
      },
    });
    return;
  }

  if (isMalformedJsonError(err)) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request payload',
        ...(requestId ? { requestId } : {}),
      },
    });
    return;
  }

  const pgCode = getPgCode(err);
  if (pgCode === '23505') {
    res.status(409).json({
      error: {
        code: 'DUPLICATE_RESOURCE',
        message: 'A record with the same unique identifier already exists.',
        ...(requestId ? { requestId } : {}),
      },
    });
    return;
  }
  if (pgCode === '23503' || pgCode === '23514' || pgCode === '22P02') {
    res.status(400).json({
      error: {
        code: 'DATABASE_CONSTRAINT_ERROR',
        message: 'Operation violates a data integrity constraint.',
        ...(requestId ? { requestId } : {}),
      },
    });
    return;
  }
  if (pgCode === '40P01' || pgCode === '40001') {
    res.status(409).json({
      error: {
        code: 'CONCURRENCY_CONFLICT',
        message: 'Concurrent transaction conflict detected. Please retry the operation.',
        ...(requestId ? { requestId } : {}),
      },
    });
    return;
  }

  logger.error(
    {
      err: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : err,
      requestId,
      method: req.method,
      path: req.originalUrl,
    },
    'Unhandled application error',
  );

  captureExceptionSafe(err, {
    requestId,
    method: req.method,
    path: req.originalUrl,
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message:
        env.nodeEnv === 'production' || !(err instanceof Error)
          ? 'An unexpected internal error occurred.'
          : err.message,
      ...(requestId ? { requestId } : {}),
    },
  });
};
