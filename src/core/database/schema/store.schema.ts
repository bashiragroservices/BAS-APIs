import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './core.schema.js';
import { customers } from './customers.schema.js';
import { aaratCommodities, aaratFarmers } from './aarat.schema.js';

export const storeSuppliers = pgTable(
  'store_suppliers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 24 }).notNull().unique(),
    initials: varchar('initials', { length: 8 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    contactPerson: varchar('contact_person', { length: 120 }),
    phone: varchar('phone', { length: 30 }).notNull(),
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
    check('store_suppliers_open_non_neg', sql`${table.openingBalance} >= 0`),
    check('store_suppliers_status_check', sql`${table.status} IN ('Active', 'Inactive')`),
    index('store_suppliers_name_idx').on(table.name),
  ],
);

export const storeProducts = pgTable(
  'store_products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 32 }).notNull().unique(),
    name: varchar('name', { length: 140 }).notNull(),
    category: varchar('category', { length: 40 }).notNull(),
    brand: varchar('brand', { length: 100 }).notNull(),
    packing: varchar('packing', { length: 60 }).notNull(),
    unit: varchar('unit', { length: 24 }).notNull(),
    availableQty: numeric('available_qty', { precision: 14, scale: 3 }).notNull().default('0.000'),
    minStock: numeric('min_stock', { precision: 14, scale: 3 }).notNull().default('0.000'),
    purchasePrice: numeric('purchase_price', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    salePrice: numeric('sale_price', { precision: 14, scale: 2 }).notNull().default('0.00'),
    status: varchar('status', { length: 16 }).notNull().default('Active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('store_products_qty_non_neg', sql`${table.availableQty} >= 0`),
    check('store_products_min_non_neg', sql`${table.minStock} >= 0`),
    check('store_products_pp_non_neg', sql`${table.purchasePrice} >= 0`),
    check('store_products_sp_non_neg', sql`${table.salePrice} >= 0`),
    check('store_products_status_check', sql`${table.status} IN ('Active', 'Inactive')`),
    index('store_products_category_idx').on(table.category),
    index('store_products_name_idx').on(table.name),
  ],
);

export const storeStockMovements = pgTable(
  'store_stock_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    movementNo: varchar('movement_no', { length: 32 }).notNull().unique(),
    productId: uuid('product_id')
      .notNull()
      .references(() => storeProducts.id, { onDelete: 'restrict' }),
    productCode: varchar('product_code', { length: 32 }).notNull(),
    movementDate: date('movement_date').notNull(),
    referenceNo: varchar('reference_no', { length: 40 }).notNull(),
    type: varchar('type', { length: 24 }).notNull(),
    partyOrDescription: varchar('party_or_description', { length: 240 }).notNull(),
    qtyIn: numeric('qty_in', { precision: 14, scale: 3 }).notNull().default('0.000'),
    qtyOut: numeric('qty_out', { precision: 14, scale: 3 }).notNull().default('0.000'),
    balanceAfter: numeric('balance_after', { precision: 14, scale: 3 }).notNull(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('store_mov_qty_in_non_neg', sql`${table.qtyIn} >= 0`),
    check('store_mov_qty_out_non_neg', sql`${table.qtyOut} >= 0`),
    check('store_mov_bal_non_neg', sql`${table.balanceAfter} >= 0`),
    check(
      'store_mov_type_check',
      sql`${table.type} IN ('Purchase', 'Sale', 'Adjustment', 'Reversal', 'Opening', 'Payroll', 'Aarat Advance', 'Branch Dispatch', 'Branch Return')`,
    ),
    index('store_mov_product_idx').on(table.productId, table.createdAt),
    index('store_mov_ref_idx').on(table.referenceNo),
  ],
);

export const storePurchases = pgTable(
  'store_purchases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    purchaseNo: varchar('purchase_no', { length: 32 }).notNull().unique(),
    purchaseDate: date('purchase_date').notNull(),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => storeSuppliers.id, { onDelete: 'restrict' }),
    supplierCode: varchar('supplier_code', { length: 24 }).notNull(),
    supplierName: varchar('supplier_name', { length: 140 }).notNull(),
    supplierPhone: varchar('supplier_phone', { length: 30 }).notNull(),
    itemsCount: integer('items_count').notNull().default(0),
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0.00'),
    otherCharges: numeric('other_charges', { precision: 14, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    paidAmount: numeric('paid_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    status: varchar('status', { length: 16 }).notNull().default('Draft'),
    notes: text('notes'),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversalReason: text('reversal_reason'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('store_pur_total_non_neg', sql`${table.totalAmount} >= 0`),
    check('store_pur_paid_non_neg', sql`${table.paidAmount} >= 0`),
    check('store_pur_paid_lte_total', sql`${table.paidAmount} <= ${table.totalAmount}`),
    check('store_pur_status_check', sql`${table.status} IN ('Draft', 'Posted', 'Reversed')`),
    index('store_pur_supplier_idx').on(table.supplierId),
    index('store_pur_date_idx').on(table.purchaseDate),
    index('store_pur_status_idx').on(table.status),
  ],
);

export const storePurchaseItems = pgTable(
  'store_purchase_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => storePurchases.id, { onDelete: 'cascade' }),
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
    check('store_pur_item_qty_pos', sql`${table.qty} > 0`),
    check('store_pur_item_rate_non_neg', sql`${table.rate} >= 0`),
    index('store_pur_items_purchase_idx').on(table.purchaseId),
  ],
);

export const storeSales = pgTable(
  'store_sales',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    saleNo: varchar('sale_no', { length: 32 }).notNull().unique(),
    saleDate: date('sale_date').notNull(),
    buyerType: varchar('buyer_type', { length: 16 }).notNull().default('customer'),
    isWalkIn: boolean('is_walk_in').notNull().default(false),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'restrict' }),
    farmerId: uuid('farmer_id').references(() => aaratFarmers.id, { onDelete: 'restrict' }),
    customerCode: varchar('customer_code', { length: 24 }).notNull(),
    customerName: varchar('customer_name', { length: 140 }).notNull(),
    customerPhone: varchar('customer_phone', { length: 30 }).notNull().default(''),
    itemsCount: integer('items_count').notNull().default(0),
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0.00'),
    discount: numeric('discount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    shippingFee: numeric('shipping_fee', { precision: 14, scale: 2 }).notNull().default('0.00'),
    cashGiven: numeric('cash_given', { precision: 14, scale: 2 }).notNull().default('0.00'),
    cashGivenNotes: varchar('cash_given_notes', { length: 240 }),
    totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    saleDivision: varchar('sale_division', { length: 16 }).notNull().default('store'),
    storePortion: numeric('store_portion', { precision: 14, scale: 2 }).notNull().default('0.00'),
    aaratPortion: numeric('aarat_portion', { precision: 14, scale: 2 }).notNull().default('0.00'),
    advanceApplied: numeric('advance_applied', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    receivedAmount: numeric('received_amount', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    status: varchar('status', { length: 16 }).notNull().default('Draft'),
    dispatchRef: varchar('dispatch_ref', { length: 120 }),
    notes: text('notes'),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversalReason: text('reversal_reason'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('store_sale_ship_non_neg', sql`${table.shippingFee} >= 0`),
    check('store_sale_cash_given_non_neg', sql`${table.cashGiven} >= 0`),
    check('store_sale_total_non_neg', sql`${table.totalAmount} >= 0`),
    check('store_sale_div_check', sql`${table.saleDivision} IN ('store', 'aarat', 'mixed')`),
    check('store_sale_store_portion_non_neg', sql`${table.storePortion} >= 0`),
    check('store_sale_aarat_portion_non_neg', sql`${table.aaratPortion} >= 0`),
    check('store_sale_adv_non_neg', sql`${table.advanceApplied} >= 0`),
    check('store_sale_rec_non_neg', sql`${table.receivedAmount} >= 0`),
    check('store_sale_rec_lte_total', sql`${table.receivedAmount} <= ${table.totalAmount}`),
    check('store_sale_status_check', sql`${table.status} IN ('Draft', 'Posted', 'Reversed')`),
    check('store_sale_buyer_type_check', sql`${table.buyerType} IN ('customer', 'walkin', 'farmer')`),
    index('store_sale_customer_idx').on(table.customerId),
    index('store_sale_farmer_idx').on(table.farmerId),
    index('store_sale_date_idx').on(table.saleDate),
    index('store_sale_status_idx').on(table.status),
  ],
);

export const storeSaleItems = pgTable(
  'store_sale_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => storeSales.id, { onDelete: 'cascade' }),
    itemSource: varchar('item_source', { length: 12 }).notNull().default('store'),
    productId: uuid('product_id').references(() => storeProducts.id, { onDelete: 'restrict' }),
    productCode: varchar('product_code', { length: 32 }).notNull(),
    commodityId: uuid('commodity_id').references(() => aaratCommodities.id, {
      onDelete: 'restrict',
    }),
    commodityCode: varchar('commodity_code', { length: 32 }),
    productName: varchar('product_name', { length: 140 }).notNull(),
    category: varchar('category', { length: 40 }).notNull(),
    packing: varchar('packing', { length: 60 }).notNull(),
    unit: varchar('unit', { length: 24 }).notNull(),
    qty: numeric('qty', { precision: 14, scale: 4 }).notNull(),
    qtyInMann: numeric('qty_in_mann', { precision: 14, scale: 4 }),
    rate: numeric('rate', { precision: 14, scale: 2 }).notNull(),
    discount: numeric('discount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull(),
  },
  (table) => [
    check('store_sale_item_source_check', sql`${table.itemSource} IN ('store', 'aarat')`),
    check(
      'store_sale_item_ref_check',
      sql`(${table.itemSource} = 'store' AND ${table.productId} IS NOT NULL) OR (${table.itemSource} = 'aarat' AND ${table.commodityId} IS NOT NULL AND ${table.unit} IN ('Mann', 'kg'))`,
    ),
    check('store_sale_item_qty_pos', sql`${table.qty} > 0`),
    check('store_sale_item_rate_non_neg', sql`${table.rate} >= 0`),
    index('store_sale_items_sale_idx').on(table.saleId),
    index('store_sale_items_cmd_idx').on(table.commodityId),
  ],
);

export const storeSupplierPayments = pgTable(
  'store_supplier_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentNo: varchar('payment_no', { length: 32 }).notNull().unique(),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => storeSuppliers.id, { onDelete: 'restrict' }),
    purchaseId: uuid('purchase_id').references(() => storePurchases.id, { onDelete: 'restrict' }),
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
    check('store_sup_pay_pos', sql`${table.amount} > 0`),
    index('store_sup_pay_supplier_idx').on(table.supplierId),
    index('store_sup_pay_purchase_idx').on(table.purchaseId),
  ],
);

export const storeCustomerPayments = pgTable(
  'store_customer_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentNo: varchar('payment_no', { length: 32 }).notNull().unique(),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'restrict' }),
    saleId: uuid('sale_id').references(() => storeSales.id, { onDelete: 'restrict' }),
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
    check('store_cust_pay_pos', sql`${table.amount} > 0`),
    index('store_cust_pay_customer_idx').on(table.customerId),
    index('store_cust_pay_sale_idx').on(table.saleId),
  ],
);

export const storeSupplierKhataEntries = pgTable(
  'store_supplier_khata_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => storeSuppliers.id, { onDelete: 'restrict' }),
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
    check('store_sup_khata_debit_non_neg', sql`${table.debit} >= 0`),
    check('store_sup_khata_credit_non_neg', sql`${table.credit} >= 0`),
    index('store_sup_khata_sup_idx').on(table.supplierId, table.createdAt),
  ],
);

export const storeCustomerKhataEntries = pgTable(
  'store_customer_khata_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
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
    check('store_cust_khata_debit_non_neg', sql`${table.debit} >= 0`),
    check('store_cust_khata_credit_non_neg', sql`${table.credit} >= 0`),
    index('store_cust_khata_cust_idx').on(table.customerId, table.createdAt),
  ],
);
