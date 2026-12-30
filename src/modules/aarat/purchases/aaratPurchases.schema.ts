import { z } from 'zod';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { isoDateSchema, paymentMethodSchema } from '../../../shared/types/common.js';

export const aaratPurchaseIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export const aaratDeductionInputSchema = z.object({
  type: z.string().trim().min(1, 'Deduction type is required.').max(80),
  description: z.string().trim().max(240).optional().default(''),
  amount: z.coerce.number().min(0, 'Deduction amount cannot be negative.').max(999_999_999),
});

export const saveAaratPurchaseSchema = z.object({
  isoDate: isoDateSchema.optional(),
  date: z.string().trim().optional(),
  farmerCode: z.string().trim().min(1, 'Farmer is required.').max(40),
  commodityCode: z.string().trim().min(1, 'Commodity is required.').max(32),
  grossWeightKg: z.coerce.number().positive('Gross weight must be positive.').max(999_999_999),
  bardanaKg: z.coerce.number().min(0, 'Bardana weight cannot be negative.').max(999_999_999).default(0),
  ratePer40Kg: z.coerce.number().positive('Rate per 40kg must be positive.').max(999_999_999),
  deductions: z.array(aaratDeductionInputSchema).max(50).optional().default([]),
  adjustAgainstAdvance: z.boolean().optional().default(true),
  paidAmount: z.coerce.number().min(0).max(999_999_999).optional().default(0),
  paymentMethod: paymentMethodSchema.optional().default('Cash'),
  paymentReference: z.string().trim().max(120).optional().default(''),
  status: z.enum(['Draft', 'Posted']).default('Posted'),
  vehicleRef: z.string().trim().max(80).optional().nullable(),
  lotRef: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const aaratPurchasePaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const reverseAaratPurchaseSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .optional()
  .default({});

export const listAaratPurchasesQuerySchema = paginationQuerySchema.extend({
  commodity: z.string().trim().max(140).optional().default('all'),
  farmer: z.string().trim().max(140).optional().default('all'),
  paymentStatus: z.string().trim().max(40).optional().default('all'),
  status: z.string().trim().max(40).optional().default('all'),
  sortBy: z.enum(['default', 'net-desc', 'rem-desc']).optional().default('default'),
});

export type SaveAaratPurchaseInput = z.infer<typeof saveAaratPurchaseSchema>;
export type AaratPurchasePaymentInput = z.infer<typeof aaratPurchasePaymentSchema>;
export type ReverseAaratPurchaseInput = z.infer<typeof reverseAaratPurchaseSchema>;
