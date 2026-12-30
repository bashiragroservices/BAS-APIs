import { z } from 'zod';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { isoDateSchema, paymentMethodSchema } from '../../../shared/types/common.js';

export const aaratSaleIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export const saveAaratSaleSchema = z
  .object({
    isoDate: isoDateSchema.optional(),
    date: z.string().trim().optional(),
    isWalkIn: z.boolean().optional().default(false),
    customerCode: z.string().trim().max(40).optional().default(''),
    customerName: z.string().trim().max(140).optional().default(''),
    customerPhone: z.string().trim().max(30).optional().default(''),
    commodityCode: z.string().trim().min(1, 'Commodity is required.').max(32),
    qty: z.coerce.number().positive('Quantity must be greater than zero.').max(999_999_999),
    unit: z.enum(['Mann', 'kg']).default('Mann'),
    ratePerUnit: z.coerce.number().positive('Rate per unit must be greater than zero.').max(999_999_999),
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

export const listAaratSalesQuerySchema = paginationQuerySchema.extend({
  commodity: z.string().trim().max(140).optional().default('all'),
  customer: z.string().trim().max(140).optional().default('all'),
  paymentStatus: z.string().trim().max(40).optional().default('all'),
  status: z.string().trim().max(40).optional().default('all'),
  sortBy: z.enum(['newest', 'highest', 'remaining']).optional().default('newest'),
});

export type SaveAaratSaleInput = z.infer<typeof saveAaratSaleSchema>;
export type AaratSalePaymentInput = z.infer<typeof aaratSalePaymentSchema>;
export type ReverseAaratSaleInput = z.infer<typeof reverseAaratSaleSchema>;
