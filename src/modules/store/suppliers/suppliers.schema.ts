import { z } from 'zod';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import {
  entityStatusSchema,
  isoDateSchema,
  paymentMethodSchema,
} from '../../../shared/types/common.js';

export const supplierCodeParamSchema = z.object({
  codeOrName: z.string().trim().min(1).max(140),
});

export const supplierPaymentParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
});

export const createSupplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name is required.').max(140),
  contactPerson: z.string().trim().max(120).optional().default(''),
  phone: z.string().trim().min(5, 'Phone number is required.').max(30),
  address: z.string().trim().max(240).optional().default(''),
  openingBalanceType: z.enum(['payable', 'advance']).default('payable'),
  openingBalance: z.coerce.number().min(0).max(999_999_999).default(0),
  openingDate: isoDateSchema.optional(),
  advancePaymentMethod: paymentMethodSchema.optional().default('Cash'),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const supplierPaymentIdParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
  paymentNo: z.string().trim().min(1).max(32),
});

export const updateSupplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name is required.').max(140),
  contactPerson: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().min(5, 'Phone number is required.').max(30),
  address: z.string().trim().max(240).optional().default(''),
  openingBalance: z.coerce.number().min(0).max(999_999_999).optional(),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const makeSupplierPaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const listSuppliersQuerySchema = paginationQuerySchema.extend({
  balance: z.enum(['all', 'outstanding', 'advance', 'zero']).optional().default('all'),
  status: z.enum(['all', 'Active', 'Inactive']).optional().default('all'),
  date: z.string().trim().max(20).optional(),
});

export const supplierLedgerQuerySchema = paginationQuerySchema.extend({
  from: z.string().trim().max(20).optional(),
  to: z.string().trim().max(20).optional(),
  type: z.string().trim().max(40).optional().default('all'),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export type MakeSupplierPaymentInput = z.infer<typeof makeSupplierPaymentSchema>;
