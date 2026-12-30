import { z } from 'zod';

export type PageSizeLimit = number | 'all';

export const pageSizeInputSchema = z
  .union([z.literal('all'), z.literal('ALL'), z.coerce.number().int().min(1).max(10000)])
  .optional()
  .transform((v): PageSizeLimit | undefined => {
    if (v === undefined) return undefined;
    if (v === 'all' || v === 'ALL') return 'all';
    return v;
  });

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: pageSizeInputSchema,
  search: z.string().trim().max(120).optional(),
  sortBy: z.string().trim().max(64).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  paginated: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface PaginatedResult<T, S = undefined> {
  items: T[];
  total: number;
  page: number;
  limit: PageSizeLimit;
  totalPages: number;
  summary?: S;
}

export interface ResolvedPagination {
  paginated: boolean;
  page: number;
  limit: PageSizeLimit | undefined;
  numericLimit: number | undefined;
  offset: number;
}

/**
 * Resolves effective pagination behavior for list endpoints:
 * - When `paginated=true` and `limit` is `'all'`, fetches all rows (no SQL limit).
 * - When `paginated=true` and `limit` is omitted, defaults to 10 rows per page.
 * - When `paginated` is false/omitted and `limit` is omitted, returns all rows so
 *   dropdowns, dashboard alerts, and search bars are never truncated at 100 entries.
 */
export function resolvePaginationParams(query: {
  page?: number | undefined;
  limit?: PageSizeLimit | undefined;
  paginated?: boolean | undefined;
}): ResolvedPagination {
  const paginated = Boolean(query.paginated);
  const page = Math.max(1, query.page ?? 1);

  if (paginated) {
    if (query.limit === 'all') {
      return {
        paginated: true,
        page: 1,
        limit: 'all',
        numericLimit: undefined,
        offset: 0,
      };
    }
    const numLimit = typeof query.limit === 'number' ? query.limit : 10;
    return {
      paginated: true,
      page,
      limit: numLimit,
      numericLimit: numLimit,
      offset: computeOffset(page, numLimit),
    };
  }

  if (query.limit === 'all' || query.limit === undefined) {
    return {
      paginated: false,
      page: 1,
      limit: undefined,
      numericLimit: undefined,
      offset: 0,
    };
  }

  return {
    paginated: false,
    page,
    limit: query.limit,
    numericLimit: query.limit,
    offset: computeOffset(page, query.limit),
  };
}

export function buildPaginatedResult<T, S = undefined>(
  items: T[],
  total: number,
  page: number,
  limit: PageSizeLimit,
  summary?: S,
): PaginatedResult<T, S> {
  if (limit === 'all') {
    return {
      items,
      total,
      page: 1,
      limit: 'all',
      totalPages: 1,
      ...(summary !== undefined ? { summary } : {}),
    };
  }
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  return {
    items,
    total,
    page: safePage,
    limit,
    totalPages,
    ...(summary !== undefined ? { summary } : {}),
  };
}

export function paginateArray<T, S = undefined>(
  allItems: T[],
  options: { page?: number | undefined; limit?: PageSizeLimit | undefined },
  summary?: S,
): PaginatedResult<T, S> {
  const total = allItems.length;
  const page = Math.max(1, options.page ?? 1);
  if (options.limit === 'all') {
    return buildPaginatedResult(allItems, total, 1, 'all', summary);
  }
  const numericLimit = typeof options.limit === 'number' ? options.limit : 10;
  const totalPages = Math.max(1, Math.ceil(total / numericLimit));
  const safePage = Math.min(page, totalPages);
  const offset = computeOffset(safePage, numericLimit);
  return buildPaginatedResult(
    allItems.slice(offset, offset + numericLimit),
    total,
    safePage,
    numericLimit,
    summary,
  );
}

export function computeOffset(page: number, limit: number): number {
  return Math.max(0, (page - 1) * limit);
}
