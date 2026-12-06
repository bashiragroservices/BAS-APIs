import { z } from 'zod';
import { isoDateSchema, paymentMethodSchema } from '../../../shared/types/common.js';

export const aaratSaleIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export const saveAaratSaleSchema = z.object({
  isoDate: isoDateSchema.optional(),
  date: z.string().trim().optional(),
  customerCode: z.string().trim().min(1, 'Customer is required.').max(40),
  commodityCode: z.string().trim().min(1, 'Commodity is required.').max(32),
  qty: z.coerce.number().positive('Quantity must be greater than zero.').max(999_999_999),
  unit: z.enum(['Mann', 'kg']).default('Mann'),
  ratePerUnit: z.coerce.number().positive('Rate per unit must be greater than zero.').max(999_999_999),
  discount: z.coerce.number().min(0).max(999_999_999).optional().default(0),
  receivedAmount: z.coerce.number().min(0).max(999_999_999).optional().default(0),
  paymentMethod: paymentMethodSchema.optional().default('Cash'),
  paymentReference: z.string().trim().max(120).optional().default(''),
  status: z.enum(['Draft', 'Posted']).default('Posted'),
  dispatchRef: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const aaratSalePaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const reverseAaratSaleSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .optional()
  .default({});

export type SaveAaratSaleInput = z.infer<typeof saveAaratSaleSchema>;
export type AaratSalePaymentInput = z.infer<typeof aaratSalePaymentSchema>;
export type ReverseAaratSaleInput = z.infer<typeof reverseAaratSaleSchema>;
