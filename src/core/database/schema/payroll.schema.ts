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
import { aaratCommodities } from './aarat.schema.js';
import { branches } from './branches.schema.js';
import { users } from './core.schema.js';
import { storeProducts } from './store.schema.js';

/**
 * Staff & Payroll Khata module.
 * Sign convention on `currentBalance`:
 *   > 0  => Payable owed to employee (earned salary not yet drawn)
 *   = 0  => Settled
 *   < 0  => Excess / Overdrawn advance (employee drew more than earned/agreed salary)
 */
export const payrollEmployees = pgTable(
  'payroll_employees',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 24 }).notNull().unique(),
    initials: varchar('initials', { length: 8 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    designation: varchar('designation', { length: 100 }).notNull().default('Staff'),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    branchCode: varchar('branch_code', { length: 24 }),
    phone: varchar('phone', { length: 30 }).notNull().default(''),
    cnic: varchar('cnic', { length: 24 }),
    address: varchar('address', { length: 240 }).notNull().default(''),
    joiningDate: date('joining_date').notNull(),
    agreedSalary: numeric('agreed_salary', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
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
    check('payroll_emp_agreed_non_neg', sql`${table.agreedSalary} >= 0`),
    check('payroll_emp_status_check', sql`${table.status} IN ('Active', 'Inactive')`),
    index('payroll_emp_name_idx').on(table.name),
    index('payroll_emp_branch_idx').on(table.branchId),
  ],
);

export const payrollEntries = pgTable(
  'payroll_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    entryNo: varchar('entry_no', { length: 32 }).notNull().unique(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => payrollEmployees.id, { onDelete: 'restrict' }),
    entryDate: date('entry_date').notNull(),
    salaryMonth: varchar('salary_month', { length: 7 }).notNull(),
    entryType: varchar('entry_type', { length: 24 }).notNull(),
    description: varchar('description', { length: 280 }).notNull(),
    paymentMethod: varchar('payment_method', { length: 40 }),
    reference: varchar('reference', { length: 120 }).notNull().default(''),

    inKindSource: varchar('in_kind_source', { length: 16 }),
    commodityId: uuid('commodity_id').references(() => aaratCommodities.id, {
      onDelete: 'restrict',
    }),
    commodityCode: varchar('commodity_code', { length: 32 }),
    productId: uuid('product_id').references(() => storeProducts.id, {
      onDelete: 'restrict',
    }),
    productCode: varchar('product_code', { length: 32 }),
    itemName: varchar('item_name', { length: 160 }),
    itemQty: numeric('item_qty', { precision: 14, scale: 4 }),
    itemUnit: varchar('item_unit', { length: 24 }),
    qtyInMann: numeric('qty_in_mann', { precision: 14, scale: 4 }),

    credit: numeric('credit', { precision: 14, scale: 2 }).notNull().default('0.00'),
    debit: numeric('debit', { precision: 14, scale: 2 }).notNull().default('0.00'),
    runningBalance: numeric('running_balance', { precision: 14, scale: 2 }).notNull(),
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
      'payroll_entry_type_check',
      sql`${table.entryType} IN ('Opening', 'Salary', 'Cash Payout', 'In-Kind Goods', 'Bonus', 'Deduction')`,
    ),
    check(
      'payroll_entry_source_check',
      sql`${table.inKindSource} IS NULL OR ${table.inKindSource} IN ('aarat', 'store', 'manual')`,
    ),
    check('payroll_entry_credit_non_neg', sql`${table.credit} >= 0`),
    check('payroll_entry_debit_non_neg', sql`${table.debit} >= 0`),
    index('payroll_entries_emp_idx').on(table.employeeId, table.entryDate, table.createdAt),
    index('payroll_entries_month_idx').on(table.salaryMonth),
  ],
);
