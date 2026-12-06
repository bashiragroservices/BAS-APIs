import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { ValidationError } from '../errors/AppError.js';

function formatZodIssues(error: { issues: Array<{ path: PropertyKey[]; message: string }> }): Array<{
  field: string;
  message: string;
}> {
  return error.issues.map((issue) => ({
    field: issue.path.map((segment) => String(segment)).join('.') || 'root',
    message: issue.message,
  }));
}

export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(new ValidationError('Invalid request body', formatZodIssues(parsed.error)));
      return;
    }
    req.body = parsed.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(new ValidationError('Invalid query parameters', formatZodIssues(parsed.error)));
      return;
    }
    res.locals['validatedQuery'] = parsed.data;
    next();
  };
}

export function validateParams<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      next(new ValidationError('Invalid route parameters', formatZodIssues(parsed.error)));
      return;
    }
    res.locals['validatedParams'] = parsed.data;
    next();
  };
}

export function getValidatedQuery<T>(res: Response, _schema: ZodType<T>): T {
  return res.locals['validatedQuery'] as T;
}

export function getValidatedParams<T>(res: Response, _schema: ZodType<T>): T {
  return res.locals['validatedParams'] as T;
}
