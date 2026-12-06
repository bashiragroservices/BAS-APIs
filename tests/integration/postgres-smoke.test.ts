import { describe, expect, it } from 'vitest';
import { getPool } from '../../src/core/database/client.js';

const hasTestDatabase = Boolean(process.env['TEST_DATABASE_URL']);

describe.runIf(hasTestDatabase)('PostgreSQL live schema & transaction smoke', () => {
  it('connects to TEST_DATABASE_URL and verifies core tables exist', async () => {
    const pool = getPool();
    const res = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN (
           'users', 'user_sessions', 'customers',
           'store_products', 'store_purchases', 'store_sales',
           'aarat_farmers', 'aarat_commodities', 'aarat_purchases', 'aarat_sales'
         )`,
    );
    expect(Number(res.rows[0]?.count ?? 0)).toBe(10);
  });
});
