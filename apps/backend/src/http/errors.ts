import type { ErrorResponse } from '@kiosk/validation';
import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import type { z } from 'zod';
import { isDbDown } from '../db';
import type { Report } from '../services/faults';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: { fields?: Record<string, string[]>; retryAfter?: number } = {},
  ) {
    super(message);
  }
}

export const unauthenticated = () => new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
export const forbidden = (message = 'You don’t have access to this.') =>
  new ApiError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Not found.') => new ApiError(404, 'NOT_FOUND', message);
export const tooMany = (retryAfter: number, message = 'Too many attempts. Try again later.') =>
  new ApiError(429, 'RATE_LIMITED', message, { retryAfter });

export function validationError(error: z.ZodError): ApiError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) (fields[issue.path.join('.') || '_'] ??= []).push(issue.message);
  return new ApiError(400, 'INVALID_REQUEST', 'Check the details and try again.', { fields });
}

export const notFoundHandler: RequestHandler = () => {
  throw notFound();
};

/** body-parser and similar errors carry a 4xx status and a type such as "entity.too.large". */
function fromHttpError(err: unknown): ApiError | null {
  const { status } = (err ?? {}) as { status?: unknown };
  if (status === 413) return new ApiError(413, 'TOO_LARGE', 'That request is too large.');
  if (typeof status === 'number' && status >= 400 && status < 500)
    return new ApiError(status, 'INVALID_REQUEST', 'That request could not be read.');
  return null;
}

export const createErrorHandler =
  (report: Report): ErrorRequestHandler =>
  (err: unknown, req: Request, res, next) => {
    if (res.headersSent) return next(err);
    const down = isDbDown(err);
    const known = down
      ? new ApiError(503, 'UNAVAILABLE', 'KIOSK is having trouble. Try again in a minute.', {
          retryAfter: 30,
        })
      : err instanceof ApiError
        ? err
        : fromHttpError(err);
    if (down) req.log.error({ err }, 'The database can’t be reached');
    if (!known) void report('server', err, { requestId: String(req.id) });
    const error = known ?? new ApiError(500, 'INTERNAL', 'Something went wrong. Try again.');
    if (error.extra.retryAfter) res.set('Retry-After', String(error.extra.retryAfter));
    const body: ErrorResponse = {
      error: { code: error.code, message: error.message, requestId: String(req.id), ...error.extra },
    };
    res.status(error.status).json(body);
  };
