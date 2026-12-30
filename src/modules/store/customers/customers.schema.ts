import { z } from 'zod';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';
import {
  entityStatusSchema,
  isoDateSchema,
  paymentMethodSchema,
} from '../../../shared/types/common.js';

export const customerCodeParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
});

const optionalCustomerPhoneSchema = z
  .string()
  .trim()
  .max(30)
  .nullable()
  .optional()
  .transform((val) => val ?? '')
  .refine((val) => val === '' || val.length >= 5, {
    error: 'Phone number must be at least 5 characters when provided.',
  });

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required.').max(140),
  phone: optionalCustomerPhoneSchema,
  address: z.string().trim().max(240).optional().default(''),
  openingBalanceType: z.enum(['opening', 'advance']).default('opening'),
  openingBalance: z.coerce.number().min(0).max(999_999_999).default(0),
  openingAaratBalance: z.coerce.number().min(0).max(999_999_999).optional().default(0),
  openingDate: isoDateSchema.optional(),
  advancePaymentMethod: paymentMethodSchema.optional().default('Cash'),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const customerPaymentIdParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
  paymentNo: z.string().trim().min(1).max(32),
});

export const updateCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required.').max(140),
  phone: optionalCustomerPhoneSchema,
  address: z.string().trim().max(240).optional().default(''),
  openingBalance: z.coerce.number().min(0).max(999_999_999).optional(),
  openingAaratBalance: z.coerce.number().min(0).max(999_999_999).optional(),
  status: entityStatusSchema.default('Active'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateCustomerPaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(999_999_999),
  date: isoDateSchema,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().default(''),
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

export const customerLedgerQuerySchema = paginationQuerySchema.extend({
  division: z.enum(['store', 'aarat', 'all']).optional().default('all'),
  from: z.string().trim().max(20).optional(),
  to: z.string().trim().max(20).optional(),
  type: z.string().trim().max(40).optional().default('all'),
});

export const listCustomersQuerySchema = paginationQuerySchema.extend({
  division: z.enum(['all', 'store', 'aarat']).optional().default('all'),
  balance: z.enum(['all', 'outstanding', 'advance', 'zero']).optional().default('all'),
  status: z.enum(['all', 'Active', 'Inactive']).optional().default('all'),
  date: z.string().trim().max(20).optional(),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type ReceiveCustomerPaymentInput = z.infer<typeof receiveCustomerPaymentSchema>;
export type UpdateCustomerPaymentInput = z.infer<typeof updateCustomerPaymentSchema>;
export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;
export type CustomerLedgerQuery = z.infer<typeof customerLedgerQuerySchema>;
