import { z } from 'zod';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import { isoDateSchema, paymentMethodSchema } from '../../../shared/types/common.js';

export const saleIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export const saleLineInputSchema = z
  .object({
    itemSource: z.enum(['store', 'aarat']).default('store'),
    itemCode: z.string().trim().max(32).optional().default(''),
    productCode: z.string().trim().max(32).optional().default(''),
    commodityCode: z.string().trim().max(32).optional().default(''),
    unit: z.string().trim().max(24).optional(),
    qty: z.coerce.number().positive('Quantity must be greater than zero.').max(999_999_999),
    rate: z.coerce.number().min(0, 'Rate cannot be negative.').max(999_999_999),
    discount: z.coerce.number().min(0, 'Line discount cannot be negative.').max(999_999_999).optional().default(0),
  })
  .superRefine((line, ctx) => {
    const resolvedCode =
      line.itemCode.trim() ||
      (line.itemSource === 'aarat' ? line.commodityCode.trim() : line.productCode.trim()) ||
      line.productCode.trim();
    if (!resolvedCode) {
      ctx.addIssue({
        code: 'custom',
        path: [line.itemSource === 'aarat' ? 'commodityCode' : 'productCode'],
        message:
          line.itemSource === 'aarat'
            ? 'Commodity code is required for Aarat crop lines.'
            : 'Product code is required for Store item lines.',
      });
    }
    if (line.itemSource === 'aarat' && line.unit && line.unit !== 'Mann' && line.unit !== 'kg') {
      ctx.addIssue({
        code: 'custom',
        path: ['unit'],
        message: 'Aarat commodity unit must be Mann or kg.',
      });
    }
  });

export const saveSaleSchema = z
  .object({
    isoDate: isoDateSchema.optional(),
    date: z.string().trim().optional(),
    buyerType: z.enum(['customer', 'walkin', 'farmer']).optional(),
    isWalkIn: z.boolean().optional().default(false),
    customerCode: z.string().trim().max(40).optional().default(''),
    farmerCode: z.string().trim().max(40).optional().default(''),
    customerName: z.string().trim().max(140).optional().default(''),
    customerPhone: z.string().trim().max(30).optional().default(''),
    items: z.array(saleLineInputSchema).max(100).optional().default([]),
    subtotal: z.coerce.number().min(0).max(999_999_999).optional(),
    discount: z.coerce.number().min(0).max(999_999_999).optional().default(0),
    shippingFee: z.coerce.number().min(0, 'Shipping fee cannot be negative.').max(999_999_999).optional().default(0),
    cashGiven: z.coerce.number().min(0, 'Cash given cannot be negative.').max(999_999_999).optional().default(0),
    cashGivenNotes: z.string().trim().max(240).optional().nullable(),
    advanceApplied: z.coerce.number().min(0, 'Advance applied cannot be negative.').max(999_999_999).optional().default(0),
    receivedAmount: z.coerce.number().min(0).max(999_999_999).optional().default(0),
    paymentMethod: paymentMethodSchema.optional().default('Cash'),
    paymentReference: z.string().trim().max(120).optional().default(''),
    status: z.enum(['Draft', 'Posted']).default('Posted'),
    dispatchRef: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    const resolvedType = val.buyerType ?? (val.isWalkIn ? 'walkin' : 'customer');
    if (resolvedType === 'customer' && !val.customerCode.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['customerCode'],
        message: 'Customer is required unless Walk-in Customer or Farmer is selected.',
      });
    }
    if (resolvedType === 'farmer' && !val.farmerCode.trim() && !val.customerCode.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['farmerCode'],
        message: 'Please select a Farmer for this sale.',
      });
    }
    if (val.items.length === 0 && val.cashGiven <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Add at least one sale item or enter a cash given amount.',
      });
    }
    if (resolvedType === 'walkin' && val.cashGiven > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['cashGiven'],
        message: 'Cash can only be issued to a registered Customer or Farmer with a Khata account.',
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

export const listSalesQuerySchema = paginationQuerySchema.extend({
  division: z.enum(['all', 'store', 'aarat', 'mixed']).optional().default('all'),
  customer: z.string().trim().max(140).optional().default('all'),
  paymentStatus: z.string().trim().max(40).optional().default('all'),
  status: z.string().trim().max(40).optional().default('all'),
  sortBy: z.enum(['newest', 'oldest', 'highest', 'lowest']).optional().default('newest'),
});

export type SaveSaleInput = z.infer<typeof saveSaleSchema>;
export type SalePaymentInput = z.infer<typeof salePaymentSchema>;
export type ReverseSaleInput = z.infer<typeof reverseSaleSchema>;
