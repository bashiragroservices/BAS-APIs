import { z } from 'zod';
import { paginationQuerySchema } from '../../shared/pagination/pagination.js';
import {
  entityStatusSchema,
  isoDateSchema,
  paymentMethodSchema,
} from '../../shared/types/common.js';

export const branchCodeParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
});

export const branchTransferParamSchema = z.object({
  transferNo: z.string().trim().min(1).max(40),
});

export const branchPaymentParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
  paymentNo: z.string().trim().min(1).max(40),
});

export const listBranchesQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['all', 'Active', 'Inactive']).optional().default('all'),
  dueOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const branchStockAvailabilityQuerySchema = z.object({
  productCode: z.string().trim().max(40).optional(),
});

export const listBranchTransfersQuerySchema = z.object({
  direction: z.enum(['all', 'dispatch', 'request']).optional().default('all'),
  status: z.enum(['all', 'Pending', 'Fulfilled', 'Cancelled']).optional().default('all'),
  branchCode: z.string().trim().max(40).optional(),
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

export const createBranchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name is required.').max(140),
  managerName: z.string().trim().max(140).optional().default(''),
  phone: optionalPhoneSchema,
  address: z.string().trim().min(2, 'Branch city / address is required.').max(240),
  openingBalanceType: z.enum(['receivable', 'advance']).default('receivable'),
  openingBalance: z.coerce.number().min(0).max(99_999_999).default(0),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateBranchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name is required.').max(140),
  managerName: z.string().trim().max(140).optional().default(''),
  phone: optionalPhoneSchema,
  address: z.string().trim().min(2, 'Branch city / address is required.').max(240),
  openingBalanceType: z.enum(['receivable', 'advance']).optional(),
  openingBalance: z.coerce.number().min(0).max(99_999_999).optional(),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const branchTransferLineSchema = z.object({
  productCode: z.string().trim().min(1, 'Product is required.').max(32),
  qty: z.coerce.number().positive('Quantity must be greater than zero.').max(1_000_000),
  rate: z.coerce.number().min(0, 'Rate cannot be negative.').max(99_999_999).optional(),
});

export const createBranchTransferSchema = z.object({
  date: isoDateSchema,
  fulfillNow: z.boolean().optional().default(true),
  items: z.array(branchTransferLineSchema).min(1, 'Select at least one product.').max(100),
  reason: z.string().trim().max(240).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const branchPaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(99_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema.default('Cash'),
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
export type CreateBranchTransferInput = z.infer<typeof createBranchTransferSchema>;
export type BranchPaymentInput = z.infer<typeof branchPaymentSchema>;
