import { z } from 'zod';
import { isoDateSchema, paymentMethodSchema } from '../../../shared/types/common.js';

export const saleIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export const saleLineInputSchema = z.object({
  productCode: z.string().trim().min(1, 'Product code is required.').max(32),
  qty: z.coerce.number().positive('Quantity must be greater than zero.').max(999_999_999),
  rate: z.coerce.number().min(0, 'Rate cannot be negative.').max(999_999_999),
  discount: z.coerce.number().min(0, 'Line discount cannot be negative.').max(999_999_999).optional().default(0),
});

export const saveSaleSchema = z
  .object({
    isoDate: isoDateSchema.optional(),
    date: z.string().trim().optional(),
    isWalkIn: z.boolean().optional().default(false),
    customerCode: z.string().trim().max(40).optional().default(''),
    customerName: z.string().trim().max(140).optional().default(''),
    customerPhone: z.string().trim().max(30).optional().default(''),
    items: z.array(saleLineInputSchema).min(1, 'At least one sale item is required.').max(100),
    subtotal: z.coerce.number().min(0).max(999_999_999).optional(),
    discount: z.coerce.number().min(0).max(999_999_999).optional().default(0),
    shippingFee: z.coerce.number().min(0, 'Shipping fee cannot be negative.').max(999_999_999).optional().default(0),
    advanceApplied: z.coerce.number().min(0, 'Advance applied cannot be negative.').max(999_999_999).optional().default(0),
    receivedAmount: z.coerce.number().min(0).max(999_999_999).optional().default(0),
    paymentMethod: paymentMethodSchema.optional().default('Cash'),
    paymentReference: z.string().trim().max(120).optional().default(''),
    status: z.enum(['Draft', 'Posted']).default('Posted'),
    dispatchRef: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (!val.isWalkIn && !val.customerCode.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['customerCode'],
        message: 'Customer is required unless Walk-in Customer is selected.',
      });
    }
  });

export const salePaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const reverseSaleSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .optional()
  .default({});

export type SaveSaleInput = z.infer<typeof saveSaleSchema>;
export type SalePaymentInput = z.infer<typeof salePaymentSchema>;
export type ReverseSaleInput = z.infer<typeof reverseSaleSchema>;
