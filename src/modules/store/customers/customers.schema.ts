import { z } from 'zod';
import {
  entityStatusSchema,
  isoDateSchema,
  paymentMethodSchema,
} from '../../../shared/types/common.js';

export const customerCodeParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
});

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required.').max(140),
  phone: z.string().trim().min(5, 'Phone number is required.').max(30),
  address: z.string().trim().max(240).optional().default(''),
  openingBalance: z.coerce.number().min(0).max(999_999_999).default(0),
  openingAaratBalance: z.coerce.number().min(0).max(999_999_999).optional().default(0),
  openingDate: isoDateSchema.optional(),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required.').max(140),
  phone: z.string().trim().min(5, 'Phone number is required.').max(30),
  address: z.string().trim().max(240).optional().default(''),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const receiveCustomerPaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema,
  division: z.enum(['Agriculture Store', 'Aarat Trading']).default('Agriculture Store'),
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const customerLedgerQuerySchema = z.object({
  division: z.enum(['store', 'aarat', 'all']).optional().default('all'),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type ReceiveCustomerPaymentInput = z.infer<typeof receiveCustomerPaymentSchema>;
