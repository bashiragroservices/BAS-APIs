import { describe, expect, it } from 'vitest';
import {
  buildPaginatedResult,
  paginateArray,
  paginationQuerySchema,
  resolvePaginationParams,
} from '../../src/shared/pagination/pagination.js';

describe('Server-side pagination utilities', () => {
  it('accepts numeric page sizes above 200 and "all"', () => {
    const allQuery = paginationQuerySchema.parse({ page: '2', limit: 'all', paginated: 'true' });
    expect(allQuery.limit).toBe('all');
    expect(allQuery.paginated).toBe(true);

    const resolvedAll = resolvePaginationParams(allQuery);
    expect(resolvedAll).toEqual({
      paginated: true,
      page: 1,
      limit: 'all',
      numericLimit: undefined,
      offset: 0,
    });

    const p100 = paginationQuerySchema.parse({ page: '3', limit: '100', paginated: 'true' });
    const resolved100 = resolvePaginationParams(p100);
    expect(resolved100).toEqual({
      paginated: true,
      page: 3,
      limit: 100,
      numericLimit: 100,
      offset: 200,
    });
  });

  it('omits SQL truncation limit when paginated is omitted and limit is omitted', () => {
    const defaultQuery = paginationQuerySchema.parse({});
    const resolved = resolvePaginationParams(defaultQuery);
    expect(resolved).toEqual({
      paginated: false,
      page: 1,
      limit: undefined,
      numericLimit: undefined,
      offset: 0,
    });
  });

  it('paginates arrays accurately across numeric pages and "all"', () => {
    const rows = Array.from({ length: 135 }, (_, i) => i + 1);

    const page2 = paginateArray(rows, { page: 2, limit: 100 });
    expect(page2.items).toHaveLength(35);
    expect(page2.items[0]).toBe(101);
    expect(page2.total).toBe(135);
    expect(page2.totalPages).toBe(2);

    const all = paginateArray(rows, { page: 1, limit: 'all' });
    expect(all.items).toHaveLength(135);
    expect(all.totalPages).toBe(1);
    expect(all.limit).toBe('all');

    const clamped = buildPaginatedResult(rows.slice(0, 10), 25, 99, 10);
    expect(clamped.page).toBe(3);
    expect(clamped.totalPages).toBe(3);
  });
});
