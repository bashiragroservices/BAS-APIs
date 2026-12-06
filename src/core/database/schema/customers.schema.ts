import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Shared customer identity across Agriculture Store and Aarat Trading.
 * Financial balances (`storeBalance` and `aaratBalance`) and ledger tables remain strictly isolated.
 */
export const customers = pgTable(
  'customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 24 }).notNull().unique(),
    initials: varchar('initials', { length: 8 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    phone: varchar('phone', { length: 30 }).notNull(),
    address: varchar('address', { length: 240 }).notNull().default(''),
    openingStoreBalance: numeric('opening_store_balance', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    openingAaratBalance: numeric('opening_aarat_balance', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    storeBalance: numeric('store_balance', { precision: 14, scale: 2 }).notNull().default('0.00'),
    aaratBalance: numeric('aarat_balance', { precision: 14, scale: 2 }).notNull().default('0.00'),
    lastTxDate: timestamp('last_tx_date', { withTimezone: true }),
    status: varchar('status', { length: 16 }).notNull().default('Active'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('customers_store_bal_non_neg', sql`${table.storeBalance} >= 0`),
    check('customers_aarat_bal_non_neg', sql`${table.aaratBalance} >= 0`),
    check('customers_open_store_non_neg', sql`${table.openingStoreBalance} >= 0`),
    check('customers_open_aarat_non_neg', sql`${table.openingAaratBalance} >= 0`),
    check('customers_status_check', sql`${table.status} IN ('Active', 'Inactive')`),
    index('customers_name_idx').on(table.name),
    index('customers_phone_idx').on(table.phone),
  ],
);
