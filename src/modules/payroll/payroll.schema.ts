import { z } from 'zod';
import { paginationQuerySchema } from '../../shared/pagination/pagination.js';
import {
  entityStatusSchema,
  isoDateSchema,
  paymentMethodSchema,
} from '../../shared/types/common.js';

export const salaryMonthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format.');

export const employeeCodeParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
});

export const entryNoParamSchema = z.object({
  entryNo: z.string().trim().min(1).max(40),
});

export const listEmployeesQuerySchema = paginationQuerySchema.extend({
  month: salaryMonthSchema.optional(),
  branchCode: z.string().trim().max(24).optional(),
  status: z.enum(['all', 'Active', 'Inactive']).optional().default('all'),
  balance: z.enum(['all', 'payable', 'overdrawn', 'exceeded']).optional().default('all'),
});

export const employeeLedgerQuerySchema = paginationQuerySchema.extend({
  month: salaryMonthSchema.optional(),
  type: z
    .enum(['all', 'Opening', 'Salary', 'Cash Payout', 'In-Kind Goods', 'Bonus', 'Deduction'])
    .optional()
    .default('all'),
});

const optionalPhoneSchema = z
  .string()
  .trim()
  .max(30)
  .nullable()
  .optional()
  .transform((v) => v ?? '')
  .refine((v) => v === '' || v.length >= 5, {
    error: 'Phone number must be at least 5 characters when provided.',
  });

export const createEmployeeSchema = z.object({
  name: z.string().trim().min(2, 'Employee name is required.').max(140),
  designation: z.string().trim().min(2, 'Role / Designation is required.').max(100),
  branchCode: z.string().trim().max(24).optional().nullable(),
  phone: optionalPhoneSchema,
  cnic: z.string().trim().max(24).optional().nullable(),
  address: z.string().trim().max(240).optional().default(''),
  joiningDate: isoDateSchema.optional(),
  agreedSalary: z.coerce.number().min(0, 'Agreed salary cannot be negative.').max(99_999_999),
  openingBalanceType: z.enum(['payable', 'advance']).default('payable'),
  openingBalance: z.coerce.number().min(0).max(99_999_999).default(0),
  openingDate: isoDateSchema.optional(),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateEmployeeSchema = z.object({
  name: z.string().trim().min(2, 'Employee name is required.').max(140),
  designation: z.string().trim().min(2, 'Role / Designation is required.').max(100),
  branchCode: z.string().trim().max(24).optional().nullable(),
  phone: optionalPhoneSchema,
  cnic: z.string().trim().max(24).optional().nullable(),
  address: z.string().trim().max(240).optional().default(''),
  joiningDate: isoDateSchema.optional(),
  agreedSalary: z.coerce.number().min(0, 'Agreed salary cannot be negative.').max(99_999_999),
  openingBalanceType: z.enum(['payable', 'advance']).optional(),
  openingBalance: z.coerce.number().min(0).max(99_999_999).optional(),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const recordPayoutSchema = z.object({
  amount: z.coerce.number().positive('Payout amount must be greater than zero.').max(99_999_999),
  date: isoDateSchema,
  salaryMonth: salaryMonthSchema.optional(),
  method: paymentMethodSchema.default('Cash'),
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const recordInKindSchema = z
  .object({
    source: z.enum(['aarat', 'store', 'manual']),
    commodityCode: z.string().trim().max(32).optional(),
    productCode: z.string().trim().max(32).optional(),
    itemName: z.string().trim().max(160).optional().default(''),
    qty: z.coerce.number().positive('Quantity must be greater than zero.').max(1_000_000),
    unit: z.string().trim().min(1).max(24).default('Bag'),
    valueAmount: z.coerce.number().min(0, 'Value cannot be negative.').max(99_999_999),
    date: isoDateSchema,
    salaryMonth: salaryMonthSchema.optional(),
    reference: z.string().trim().max(120).optional().default(''),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.source === 'aarat') {
      if (!data.commodityCode) {
        ctx.addIssue({
          code: 'custom',
          path: ['commodityCode'],
          message: 'Select a grain/commodity for Aarat stock issue.',
        });
      }
      if (data.unit !== 'Mann' && data.unit !== 'kg') {
        ctx.addIssue({
          code: 'custom',
          path: ['unit'],
          message: 'Aarat commodity unit must be Mann or kg.',
        });
      }
    } else if (data.source === 'store') {
      if (!data.productCode) {
        ctx.addIssue({
          code: 'custom',
          path: ['productCode'],
          message: 'Select a Store product.',
        });
      }
    } else if (!data.itemName || data.itemName.trim().length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['itemName'],
        message: 'Enter item name for manual in-kind issue.',
      });
    }
  });

export const recordAdjustmentSchema = z.object({
  type: z.enum(['Bonus', 'Deduction']),
  amount: z.coerce.number().positive('Amount must be greater than zero.').max(99_999_999),
  date: isoDateSchema,
  salaryMonth: salaryMonthSchema.optional(),
  description: z.string().trim().min(2, 'Reason / description is required.').max(240),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const postMonthlySalariesSchema = z.object({
  salaryMonth: salaryMonthSchema,
  date: isoDateSchema,
  items: z
    .array(
      z.object({
        employeeCode: z.string().trim().min(1).max(40),
        amount: z.coerce.number().min(0).max(99_999_999),
        bonus: z.coerce.number().min(0).max(99_999_999).optional().default(0),
        deduction: z.coerce.number().min(0).max(99_999_999).optional().default(0),
        notes: z.string().trim().max(500).optional().nullable(),
      }),
    )
    .min(1, 'Select at least one employee to post salary.'),
});

export const updatePayrollEntrySchema = z.object({
  amount: z.coerce.number().min(0).max(99_999_999),
  date: isoDateSchema,
  salaryMonth: salaryMonthSchema,
  method: paymentMethodSchema.optional().nullable(),
  reference: z.string().trim().max(120).optional().default(''),
  description: z.string().trim().min(2).max(280).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;
export type RecordPayoutInput = z.infer<typeof recordPayoutSchema>;
export type RecordInKindInput = z.infer<typeof recordInKindSchema>;
export type RecordAdjustmentInput = z.infer<typeof recordAdjustmentSchema>;
export type PostMonthlySalariesInput = z.infer<typeof postMonthlySalariesSchema>;
export type UpdatePayrollEntryInput = z.infer<typeof updatePayrollEntrySchema>;
