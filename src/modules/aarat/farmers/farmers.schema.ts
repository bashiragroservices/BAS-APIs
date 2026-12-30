import { z } from 'zod';
import {
  entityStatusSchema,
  isoDateSchema,
  paymentMethodSchema,
} from '../../../shared/types/common.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';

export const farmerCodeParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
});

export const farmerAdvanceNoParamSchema = z.object({
  advanceNo: z.string().trim().min(1).max(32),
});

export const createFarmerSchema = z.object({
  code: z.string().trim().min(1).max(24).optional(),
  name: z.string().trim().min(2, 'Farmer name is required.').max(140),
  fatherName: z.string().trim().max(140).optional().nullable(),
  cnic: z.string().trim().max(24).optional().nullable(),
  phone: z.string().trim().min(5, 'Phone number is required.').max(30),
  village: z.string().trim().min(2, 'Village is required.').max(180),
  tehsil: z.string().trim().max(120).optional().nullable(),
  openingBalanceType: z.enum(['payable', 'advance']).default('payable'),
  openingBalance: z.coerce.number().min(0).max(999_999_999).default(0),
  openingDate: isoDateSchema.optional(),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const farmerPaymentIdParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
  paymentNo: z.string().trim().min(1).max(32),
});

export const updateFarmerSchema = z.object({
  name: z.string().trim().min(2).max(140),
  fatherName: z.string().trim().max(140).optional().nullable(),
  cnic: z.string().trim().max(24).optional().nullable(),
  phone: z.string().trim().min(5).max(30),
  village: z.string().trim().min(2).max(180),
  tehsil: z.string().trim().max(120).optional().nullable(),
  openingBalanceType: z.enum(['payable', 'advance']).optional(),
  openingBalance: z.coerce.number().min(0).max(999_999_999).optional(),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const makeFarmerPaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const farmerAdvanceItemInputSchema = z
  .object({
    source: z.enum(['store', 'manual']).default('store'),
    productCode: z.string().trim().max(32).optional().default(''),
    itemName: z.string().trim().max(160).optional().default(''),
    category: z.string().trim().max(40).optional().default('Other'),
    packing: z.string().trim().max(60).optional().default(''),
    unit: z.string().trim().min(1).max(24).default('Bag'),
    qty: z.coerce.number().positive('Item quantity must be greater than zero.').max(999_999_999),
    unitRate: z.coerce.number().min(0, 'Rate cannot be negative.').max(999_999_999),
  })
  .superRefine((item, ctx) => {
    if (item.source === 'store' && !item.productCode.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['productCode'],
        message: 'Select a Store product (Seed / Fertilizer / Pesticide).',
      });
    }
    if (item.source === 'manual' && item.itemName.trim().length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['itemName'],
        message: 'Enter an item description for manual advance item.',
      });
    }
  });

export const saveFarmerAdvanceSchema = z
  .object({
    date: isoDateSchema,
    seasonLabel: z.string().trim().max(80).optional().default(''),
    cashAmount: z.coerce.number().min(0, 'Cash amount cannot be negative.').max(999_999_999).default(0),
    paymentMethod: paymentMethodSchema.default('Cash'),
    reference: z.string().trim().max(120).optional().default(''),
    notes: z.string().trim().max(1000).optional().nullable(),
    items: z.array(farmerAdvanceItemInputSchema).max(50).optional().default([]),
  })
  .superRefine((val, ctx) => {
    const hasCash = val.cashAmount > 0;
    const hasItems = val.items.length > 0;
    if (!hasCash && !hasItems) {
      ctx.addIssue({
        code: 'custom',
        path: ['cashAmount'],
        message: 'Provide either a cash advance amount or at least one Store/input item.',
      });
    }
  });

export const recordFarmerRecoverySchema = z.object({
  amount: z.coerce.number().positive('Recovery amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema.default('Cash'),
  reference: z.string().trim().max(120).optional().default(''),
  seasonLabel: z.string().trim().max(80).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const listFarmersQuerySchema = paginationQuerySchema.extend({
  balance: z.enum(['all', 'advance', 'due', 'zero']).optional().default('all'),
  status: z.enum(['all', 'Active', 'Inactive']).optional().default('all'),
  date: z.string().trim().max(20).optional(),
});

export const farmerLedgerQuerySchema = paginationQuerySchema.extend({
  from: z.string().trim().max(20).optional(),
  to: z.string().trim().max(20).optional(),
  type: z.string().trim().max(40).optional().default('all'),
});

export type CreateFarmerInput = z.infer<typeof createFarmerSchema>;
export type UpdateFarmerInput = z.infer<typeof updateFarmerSchema>;
export type MakeFarmerPaymentInput = z.infer<typeof makeFarmerPaymentSchema>;
export type SaveFarmerAdvanceInput = z.infer<typeof saveFarmerAdvanceSchema>;
export type RecordFarmerRecoveryInput = z.infer<typeof recordFarmerRecoverySchema>;
