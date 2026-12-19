import { z } from 'zod';
import {
  entityStatusSchema,
  isoDateSchema,
  paymentMethodSchema,
} from '../../../shared/types/common.js';

export const farmerCodeParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
});

export const createFarmerSchema = z.object({
  code: z.string().trim().min(1).max(24).optional(),
  name: z.string().trim().min(2, 'Farmer name is required.').max(140),
  fatherName: z.string().trim().max(140).optional().nullable(),
  cnic: z.string().trim().max(24).optional().nullable(),
  phone: z.string().trim().min(5, 'Phone number is required.').max(30),
  village: z.string().trim().min(2, 'Village is required.').max(180),
  tehsil: z.string().trim().max(120).optional().nullable(),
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

export type CreateFarmerInput = z.infer<typeof createFarmerSchema>;
export type UpdateFarmerInput = z.infer<typeof updateFarmerSchema>;
export type MakeFarmerPaymentInput = z.infer<typeof makeFarmerPaymentSchema>;
