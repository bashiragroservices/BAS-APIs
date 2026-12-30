import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { customers } from './customers.schema.js';

export const aaratFarmers = pgTable(
  'aarat_farmers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 24 }).notNull().unique(),
    initials: varchar('initials', { length: 8 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    fatherName: varchar('father_name', { length: 140 }),
    cnic: varchar('cnic', { length: 24 }),
    phone: varchar('phone', { length: 30 }).notNull(),
    village: varchar('village', { length: 180 }).notNull(),
    tehsil: varchar('tehsil', { length: 120 }),
    openingBalance: numeric('opening_balance', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    currentPayable: numeric('current_payable', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    lastPurchaseDate: timestamp('last_purchase_date', { withTimezone: true }),
    status: varchar('status', { length: 16 }).notNull().default('Active'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('aarat_farmers_open_non_neg', sql`${table.openingBalance} >= 0`),
    check('aarat_farmers_status_check', sql`${table.status} IN ('Active', 'Inactive')`),
    index('aarat_farmers_name_idx').on(table.name),
  ],
);

export const aaratCommodities = pgTable(
  'aarat_commodities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 32 }).notNull().unique(),
    name: varchar('name', { length: 140 }).notNull(),
    variety: varchar('variety', { length: 140 }).notNull(),
    category: varchar('category', { length: 40 }).notNull(),
    kgPerMann: numeric('kg_per_mann', { precision: 10, scale: 3 }).notNull().default('40.000'),
    availMann: numeric('avail_mann', { precision: 14, scale: 4 }).notNull().default('0.0000'),
    minAlertMann: numeric('min_alert_mann', { precision: 14, scale: 4 })
      .notNull()
      .default('0.0000'),
    avgRatePerMann: numeric('avg_rate_per_mann', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    refSaleRatePerMann: numeric('ref_sale_rate_per_mann', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    description: text('description'),
    status: varchar('status', { length: 16 }).notNull().default('Active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('aarat_cmd_kg_mann_pos', sql`${table.kgPerMann} > 0`),
    check('aarat_cmd_avail_non_neg', sql`${table.availMann} >= 0`),
    check('aarat_cmd_min_non_neg', sql`${table.minAlertMann} >= 0`),
    check('aarat_cmd_status_check', sql`${table.status} IN ('Active', 'Inactive')`),
    index('aarat_cmd_category_idx').on(table.category),
  ],
);

export const aaratCommodityMovements = pgTable(
  'aarat_commodity_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    movementNo: varchar('movement_no', { length: 32 }).notNull().unique(),
    commodityId: uuid('commodity_id')
      .notNull()
      .references(() => aaratCommodities.id, { onDelete: 'restrict' }),
    commodityCode: varchar('commodity_code', { length: 32 }).notNull(),
    movementDate: date('movement_date').notNull(),
    referenceNo: varchar('reference_no', { length: 40 }).notNull(),
    type: varchar('type', { length: 24 }).notNull(),
    partyOrDescription: varchar('party_or_description', { length: 240 }).notNull(),
    qtyChangeMann: numeric('qty_change_mann', { precision: 14, scale: 4 }).notNull(),
    balanceAfterMann: numeric('balance_after_mann', { precision: 14, scale: 4 }).notNull(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('aarat_mov_bal_non_neg', sql`${table.balanceAfterMann} >= 0`),
    check(
      'aarat_mov_type_check',
      sql`${table.type} IN ('Aarat Purchase', 'Aarat Sale', 'Adjustment', 'Reversal', 'Opening', 'Payroll')`,
    ),
    index('aarat_mov_cmd_idx').on(table.commodityId, table.createdAt),
    index('aarat_mov_ref_idx').on(table.referenceNo),
  ],
);

export const aaratPurchases = pgTable(
  'aarat_purchases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    purchaseNo: varchar('purchase_no', { length: 32 }).notNull().unique(),
    purchaseDate: date('purchase_date').notNull(),
    farmerId: uuid('farmer_id')
      .notNull()
      .references(() => aaratFarmers.id, { onDelete: 'restrict' }),
    farmerCode: varchar('farmer_code', { length: 24 }).notNull(),
    farmerName: varchar('farmer_name', { length: 140 }).notNull(),
    village: varchar('village', { length: 180 }).notNull(),
    phone: varchar('phone', { length: 30 }).notNull(),
    commodityId: uuid('commodity_id')
      .notNull()
      .references(() => aaratCommodities.id, { onDelete: 'restrict' }),
    commodityCode: varchar('commodity_code', { length: 32 }).notNull(),
    commodityName: varchar('commodity_name', { length: 140 }).notNull(),
    grossWeightKg: numeric('gross_weight_kg', { precision: 14, scale: 3 }).notNull(),
    bardanaKg: numeric('bardana_kg', { precision: 14, scale: 3 }).notNull().default('0.000'),
    netWeightKg: numeric('net_weight_kg', { precision: 14, scale: 3 }).notNull(),
    kgPerMann: numeric('kg_per_mann', { precision: 10, scale: 3 }).notNull().default('40.000'),
    ratePer40Kg: numeric('rate_per_40kg', { precision: 14, scale: 2 }).notNull(),
    grossAmount: numeric('gross_amount', { precision: 14, scale: 2 }).notNull(),
    totalDeductions: numeric('total_deductions', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    netPayable: numeric('net_payable', { precision: 14, scale: 2 }).notNull(),
    advanceAdjusted: numeric('advance_adjusted', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    paidAmount: numeric('paid_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    status: varchar('status', { length: 16 }).notNull().default('Draft'),
    vehicleRef: varchar('vehicle_ref', { length: 80 }),
    lotRef: varchar('lot_ref', { length: 80 }),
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
    check('aarat_pur_gross_wt_pos', sql`${table.grossWeightKg} > 0`),
    check('aarat_pur_bardana_non_neg', sql`${table.bardanaKg} >= 0`),
    check('aarat_pur_net_wt_pos', sql`${table.netWeightKg} > 0`),
    check('aarat_pur_net_pay_non_neg', sql`${table.netPayable} >= 0`),
    check('aarat_pur_adv_non_neg', sql`${table.advanceAdjusted} >= 0`),
    check('aarat_pur_paid_non_neg', sql`${table.paidAmount} >= 0`),
    check(
      'aarat_pur_sett_lte_net',
      sql`${table.paidAmount} + ${table.advanceAdjusted} <= ${table.netPayable}`,
    ),
    check('aarat_pur_status_check', sql`${table.status} IN ('Draft', 'Posted', 'Reversed')`),
    index('aarat_pur_farmer_idx').on(table.farmerId),
    index('aarat_pur_commodity_idx').on(table.commodityId),
    index('aarat_pur_date_idx').on(table.purchaseDate),
  ],
);

export const aaratPurchaseDeductions = pgTable(
  'aarat_purchase_deductions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => aaratPurchases.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 80 }).notNull(),
    description: varchar('description', { length: 240 }).notNull().default(''),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  },
  (table) => [
    check('aarat_ded_non_neg', sql`${table.amount} >= 0`),
    index('aarat_ded_purchase_idx').on(table.purchaseId),
  ],
);

export const aaratSales = pgTable(
  'aarat_sales',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    saleNo: varchar('sale_no', { length: 32 }).notNull().unique(),
    saleDate: date('sale_date').notNull(),
    isWalkIn: boolean('is_walk_in').notNull().default(false),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'restrict' }),
    customerCode: varchar('customer_code', { length: 24 }).notNull(),
    customerName: varchar('customer_name', { length: 140 }).notNull(),
    customerPhone: varchar('customer_phone', { length: 30 }).notNull().default(''),
    commodityId: uuid('commodity_id')
      .notNull()
      .references(() => aaratCommodities.id, { onDelete: 'restrict' }),
    commodityCode: varchar('commodity_code', { length: 32 }).notNull(),
    commodityName: varchar('commodity_name', { length: 140 }).notNull(),
    qty: numeric('qty', { precision: 14, scale: 4 }).notNull(),
    unit: varchar('unit', { length: 12 }).notNull(),
    qtyInMann: numeric('qty_in_mann', { precision: 14, scale: 4 }).notNull(),
    ratePerUnit: numeric('rate_per_unit', { precision: 14, scale: 2 }).notNull(),
    discount: numeric('discount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    shippingFee: numeric('shipping_fee', { precision: 14, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull(),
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
    check('aarat_sale_qty_pos', sql`${table.qty} > 0`),
    check('aarat_sale_unit_check', sql`${table.unit} IN ('Mann', 'kg')`),
    check('aarat_sale_ship_non_neg', sql`${table.shippingFee} >= 0`),
    check('aarat_sale_total_non_neg', sql`${table.totalAmount} >= 0`),
    check('aarat_sale_adv_non_neg', sql`${table.advanceApplied} >= 0`),
    check('aarat_sale_rec_non_neg', sql`${table.receivedAmount} >= 0`),
    check('aarat_sale_rec_lte_total', sql`${table.receivedAmount} <= ${table.totalAmount}`),
    check('aarat_sale_status_check', sql`${table.status} IN ('Draft', 'Posted', 'Reversed')`),
    index('aarat_sale_customer_idx').on(table.customerId),
    index('aarat_sale_commodity_idx').on(table.commodityId),
    index('aarat_sale_date_idx').on(table.saleDate),
  ],
);

export const aaratFarmerPayments = pgTable(
  'aarat_farmer_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentNo: varchar('payment_no', { length: 32 }).notNull().unique(),
    farmerId: uuid('farmer_id')
      .notNull()
      .references(() => aaratFarmers.id, { onDelete: 'restrict' }),
    purchaseId: uuid('purchase_id').references(() => aaratPurchases.id, { onDelete: 'restrict' }),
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
    check('aarat_frm_pay_pos', sql`${table.amount} > 0`),
    index('aarat_frm_pay_farmer_idx').on(table.farmerId),
    index('aarat_frm_pay_purchase_idx').on(table.purchaseId),
  ],
);

export const aaratCustomerPayments = pgTable(
  'aarat_customer_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentNo: varchar('payment_no', { length: 32 }).notNull().unique(),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'restrict' }),
    saleId: uuid('sale_id').references(() => aaratSales.id, { onDelete: 'restrict' }),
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
    check('aarat_cust_pay_pos', sql`${table.amount} > 0`),
    index('aarat_cust_pay_customer_idx').on(table.customerId),
    index('aarat_cust_pay_sale_idx').on(table.saleId),
  ],
);

export const aaratFarmerKhataEntries = pgTable(
  'aarat_farmer_khata_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    farmerId: uuid('farmer_id')
      .notNull()
      .references(() => aaratFarmers.id, { onDelete: 'restrict' }),
    entryDate: date('entry_date').notNull(),
    referenceNo: varchar('reference_no', { length: 40 }).notNull(),
    entryType: varchar('entry_type', { length: 24 }).notNull(),
    description: varchar('description', { length: 240 }).notNull(),
    deductions: numeric('deductions', { precision: 14, scale: 2 }).notNull().default('0.00'),
    debit: numeric('debit', { precision: 14, scale: 2 }).notNull().default('0.00'),
    credit: numeric('credit', { precision: 14, scale: 2 }).notNull().default('0.00'),
    runningBalance: numeric('running_balance', { precision: 14, scale: 2 }).notNull(),
    method: varchar('method', { length: 40 }),
    recordedByName: varchar('recorded_by_name', { length: 120 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('aarat_frm_khata_debit_non_neg', sql`${table.debit} >= 0`),
    check('aarat_frm_khata_credit_non_neg', sql`${table.credit} >= 0`),
    index('aarat_frm_khata_frm_idx').on(table.farmerId, table.createdAt),
  ],
);

export const aaratCustomerKhataEntries = pgTable(
  'aarat_customer_khata_entries',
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
    check('aarat_cust_khata_debit_non_neg', sql`${table.debit} >= 0`),
    check('aarat_cust_khata_credit_non_neg', sql`${table.credit} >= 0`),
    index('aarat_cust_khata_cust_idx').on(table.customerId, table.createdAt),
  ],
);
