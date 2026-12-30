import { z } from 'zod';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { isoDateSchema, paymentMethodSchema } from '../../../shared/types/common.js';

export const purchaseIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export const purchaseLineInputSchema = z.object({
  productCode: z.string().trim().min(1, 'Product code is required.').max(32),
  qty: z.coerce.number().positive('Quantity must be greater than zero.').max(999_999_999),
  rate: z.coerce.number().min(0, 'Rate cannot be negative.').max(999_999_999),
});

export const savePurchaseSchema = z.object({
  isoDate: isoDateSchema.optional(),
  date: z.string().trim().optional(),
  supplierCode: z.string().trim().min(1, 'Supplier is required.').max(40),
  items: z.array(purchaseLineInputSchema).min(1, 'At least one line item is required.').max(100),
  otherCharges: z.coerce.number().min(-999_999_999).max(999_999_999).optional().default(0),
  paidAmount: z.coerce.number().min(0).max(999_999_999).optional().default(0),
  paymentMethod: paymentMethodSchema.optional().default('Cash'),
  paymentReference: z.string().trim().max(120).optional().default(''),
  status: z.enum(['Draft', 'Posted']).default('Posted'),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const purchasePaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const reversePurchaseSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .optional()
  .default({});

export const listPurchasesQuerySchema = paginationQuerySchema.extend({
  supplier: z.string().trim().max(140).optional().default('all'),
  paymentStatus: z.string().trim().max(40).optional().default('all'),
  status: z.string().trim().max(40).optional().default('all'),
  sortBy: z.enum(['default', 'total-desc', 'remaining-desc']).optional().default('default'),
});

export type SavePurchaseInput = z.infer<typeof savePurchaseSchema>;
export type PurchasePaymentInput = z.infer<typeof purchasePaymentSchema>;
export type ReversePurchaseInput = z.infer<typeof reversePurchaseSchema>;
