import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './core.schema.js';
import { storeProducts } from './store.schema.js';

/**
 * Branch Management & Inter-Branch Stock Transfer module.
 * Sign convention on `currentBalance`:
 *   > 0 => Branch owes Head Office for dispatched stock (Receivable from Branch)
 *   < 0 => Advance / Excess credit remitted or returned by Branch
 *   = 0 => Settled
 */
export const branches = pgTable(
  'branches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 24 }).notNull().unique(),
    initials: varchar('initials', { length: 8 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    managerName: varchar('manager_name', { length: 140 }).notNull().default(''),
    phone: varchar('phone', { length: 30 }).notNull().default(''),
    address: varchar('address', { length: 240 }).notNull().default(''),
    openingBalance: numeric('opening_balance', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    currentBalance: numeric('current_balance', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    lastTxDate: timestamp('last_tx_date', { withTimezone: true }),
    status: varchar('status', { length: 16 }).notNull().default('Active'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('branches_status_check', sql`${table.status} IN ('Active', 'Inactive')`),
    index('branches_name_idx').on(table.name),
  ],
);

export const branchStockBalances = pgTable(
  'branch_stock_balances',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => storeProducts.id, { onDelete: 'restrict' }),
    productCode: varchar('product_code', { length: 32 }).notNull(),
    productName: varchar('product_name', { length: 140 }).notNull(),
    category: varchar('category', { length: 40 }).notNull(),
    packing: varchar('packing', { length: 60 }).notNull(),
    unit: varchar('unit', { length: 24 }).notNull(),
    availableQty: numeric('available_qty', { precision: 14, scale: 3 })
      .notNull()
      .default('0.000'),
    avgUnitRate: numeric('avg_unit_rate', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    lastTransferDate: date('last_transfer_date'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('branch_stock_qty_non_neg', sql`${table.availableQty} >= 0`),
    check('branch_stock_rate_non_neg', sql`${table.avgUnitRate} >= 0`),
    uniqueIndex('branch_stock_branch_prod_uidx').on(table.branchId, table.productId),
    index('branch_stock_prod_idx').on(table.productId),
  ],
);

export const branchStockTransfers = pgTable(
  'branch_stock_transfers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    transferNo: varchar('transfer_no', { length: 32 }).notNull().unique(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    branchCode: varchar('branch_code', { length: 24 }).notNull(),
    branchName: varchar('branch_name', { length: 140 }).notNull(),
    direction: varchar('direction', { length: 16 }).notNull(),
    transferDate: date('transfer_date').notNull(),
    status: varchar('status', { length: 16 }).notNull().default('Fulfilled'),
    itemsCount: integer('items_count').notNull().default(0),
    totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    reason: varchar('reason', { length: 240 }),
    notes: text('notes'),
    fulfilledAt: timestamp('fulfilled_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('branch_tr_dir_check', sql`${table.direction} IN ('dispatch', 'request')`),
    check('branch_tr_status_check', sql`${table.status} IN ('Pending', 'Fulfilled', 'Cancelled')`),
    check('branch_tr_total_non_neg', sql`${table.totalAmount} >= 0`),
    index('branch_tr_branch_idx').on(table.branchId, table.transferDate),
    index('branch_tr_status_idx').on(table.status),
  ],
);

export const branchStockTransferItems = pgTable(
  'branch_stock_transfer_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    transferId: uuid('transfer_id')
      .notNull()
      .references(() => branchStockTransfers.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => storeProducts.id, { onDelete: 'restrict' }),
    productCode: varchar('product_code', { length: 32 }).notNull(),
    productName: varchar('product_name', { length: 140 }).notNull(),
    category: varchar('category', { length: 40 }).notNull(),
    packing: varchar('packing', { length: 60 }).notNull(),
    unit: varchar('unit', { length: 24 }).notNull(),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    rate: numeric('rate', { precision: 14, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull(),
  },
  (table) => [
    check('branch_tr_item_qty_pos', sql`${table.qty} > 0`),
    check('branch_tr_item_rate_non_neg', sql`${table.rate} >= 0`),
    index('branch_tr_items_tr_idx').on(table.transferId),
  ],
);

export const branchPayments = pgTable(
  'branch_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentNo: varchar('payment_no', { length: 32 }).notNull().unique(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    paymentDate: date('payment_date').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    method: varchar('method', { length: 40 }).notNull(),
    reference: varchar('reference', { length: 120 }).notNull().default(''),
    notes: text('notes'),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    recordedByName: varchar('recorded_by_name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('branch_pay_pos', sql`${table.amount} > 0`),
    index('branch_pay_branch_idx').on(table.branchId, table.paymentDate),
  ],
);

export const branchKhataEntries = pgTable(
  'branch_khata_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    entryDate: date('entry_date').notNull(),
    referenceNo: varchar('reference_no', { length: 40 }).notNull(),
    entryType: varchar('entry_type', { length: 24 }).notNull(),
    description: varchar('description', { length: 240 }).notNull(),
    debit: numeric('debit', { precision: 14, scale: 2 }).notNull().default('0.00'),
    credit: numeric('credit', { precision: 14, scale: 2 }).notNull().default('0.00'),
    runningBalance: numeric('running_balance', { precision: 14, scale: 2 }).notNull(),
    method: varchar('method', { length: 40 }),
    recordedByName: varchar('recorded_by_name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('branch_khata_debit_non_neg', sql`${table.debit} >= 0`),
    check('branch_khata_credit_non_neg', sql`${table.credit} >= 0`),
    check(
      'branch_khata_type_check',
      sql`${table.entryType} IN ('Opening', 'Stock Dispatch', 'Stock Return', 'Payment', 'Adjustment', 'Reversal')`,
    ),
    index('branch_khata_branch_idx').on(table.branchId, table.entryDate, table.createdAt),
  ],
);
