import type { z } from 'zod';
import { ApiError } from './api';

/** First problem for each field, from the same rules the server uses. */
export function problems(schema: z.ZodType, value: unknown): Record<string, string> {
  const result = schema.safeParse(value);
  if (result.success) return {};
  const found: Record<string, string> = {};
  for (const issue of result.error.issues) found[String(issue.path[0] ?? '')] ??= issue.message;
  return found;
}
/** What the server said about a field, once it has answered. */
export const fieldError = (error: unknown, field: string): string | undefined =>
  error instanceof ApiError ? error.fields[field]?.[0] : undefined;
