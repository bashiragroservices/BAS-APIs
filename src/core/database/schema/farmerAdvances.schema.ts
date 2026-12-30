import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './core.schema.js';
import { aaratFarmers } from './aarat.schema.js';
import { storeProducts } from './store.schema.js';

export const aaratFarmerAdvances = pgTable(
  'aarat_farmer_advances',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    advanceNo: varchar('advance_no', { length: 32 }).notNull().unique(),
    farmerId: uuid('farmer_id')
      .notNull()
      .references(() => aaratFarmers.id, { onDelete: 'restrict' }),
    advanceDate: date('advance_date').notNull(),
    advanceType: varchar('advance_type', { length: 24 }).notNull(),
    seasonLabel: varchar('season_label', { length: 80 }).notNull().default(''),
    cashAmount: numeric('cash_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    itemsAmount: numeric('items_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull(),
    paymentMethod: varchar('payment_method', { length: 40 }),
    reference: varchar('reference', { length: 120 }).notNull().default(''),
    notes: text('notes'),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    recordedByName: varchar('recorded_by_name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'aarat_frm_adv_type_check',
      sql`${table.advanceType} IN ('Cash', 'Store Items', 'Mixed', 'Cash Recovery')`,
    ),
    check('aarat_frm_adv_cash_non_neg', sql`${table.cashAmount} >= 0`),
    check('aarat_frm_adv_items_non_neg', sql`${table.itemsAmount} >= 0`),
    check('aarat_frm_adv_total_pos', sql`${table.totalAmount} > 0`),
    index('aarat_frm_adv_farmer_idx').on(table.farmerId, table.advanceDate),
  ],
);

export const aaratFarmerAdvanceItems = pgTable(
  'aarat_farmer_advance_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    advanceId: uuid('advance_id')
      .notNull()
      .references(() => aaratFarmerAdvances.id, { onDelete: 'cascade' }),
    source: varchar('source', { length: 12 }).notNull().default('store'),
    productId: uuid('product_id').references(() => storeProducts.id, { onDelete: 'restrict' }),
    productCode: varchar('product_code', { length: 32 }).notNull().default(''),
    itemName: varchar('item_name', { length: 160 }).notNull(),
    category: varchar('category', { length: 40 }).notNull().default('Other'),
    packing: varchar('packing', { length: 60 }).notNull().default(''),
    unit: varchar('unit', { length: 24 }).notNull().default('Bag'),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    unitRate: numeric('unit_rate', { precision: 14, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull(),
  },
  (table) => [
    check('aarat_frm_adv_item_source_check', sql`${table.source} IN ('store', 'manual')`),
    check('aarat_frm_adv_item_qty_pos', sql`${table.qty} > 0`),
    check('aarat_frm_adv_item_rate_non_neg', sql`${table.unitRate} >= 0`),
    check('aarat_frm_adv_item_total_non_neg', sql`${table.lineTotal} >= 0`),
    index('aarat_frm_adv_item_adv_idx').on(table.advanceId),
    index('aarat_frm_adv_item_prod_idx').on(table.productId),
  ],
);
