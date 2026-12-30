import { sql } from 'drizzle-orm';
import { closeDatabasePool } from '../src/core/database/client.js';
import { getDb } from '../src/core/database/db.js';
import { logger } from '../src/core/utils/logger.js';

/**
 * Truncates all transactional, stock, and party ledger tables while strictly preserving
 * login accounts (`users`) and active sessions (`user_sessions`) so the application starts empty
 * with only login intact.
 */
async function main(): Promise<void> {
  const db = getDb();

  await db.execute(sql.raw(`
    TRUNCATE TABLE
      branch_khata_entries,
      branch_payments,
      branch_stock_transfer_items,
      branch_stock_transfers,
      branch_stock_balances,
      payroll_entries,
      payroll_employees,
      branches,
      aarat_farmer_advance_items,
      aarat_farmer_advances,
      aarat_sales,
      aarat_purchase_deductions,
      aarat_purchases,
      aarat_commodity_movements,
      aarat_commodities,
      aarat_farmer_payments,
      aarat_farmer_khata_entries,
      aarat_farmers,
      aarat_customer_payments,
      aarat_customer_khata_entries,
      store_sale_items,
      store_sales,
      store_purchase_items,
      store_purchases,
      store_stock_movements,
      store_products,
      store_supplier_payments,
      store_supplier_khata_entries,
      store_suppliers,
      store_customer_payments,
      store_customer_khata_entries,
      customers,
      attachments,
      notifications,
      idempotency_keys,
      document_sequences
    RESTART IDENTITY CASCADE;
  `));

  const userRows = await db.execute(sql`SELECT COUNT(*)::int AS count FROM users`);
  logger.info(
    { preservedUsers: userRows.rows[0]?.count ?? 0 },
    'All business, stock, party, and ledger data cleared. Login accounts preserved.',
  );
}

main()
  .catch((error: unknown) => {
    logger.error({ err: error }, 'Business data reset failed.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabasePool();
  });
