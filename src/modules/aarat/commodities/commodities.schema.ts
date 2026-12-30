import { z } from 'zod';
import { entityStatusSchema, isoDateSchema } from '../../../shared/types/common.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';

export const commodityCategorySchema = z.enum([
  'Rice / Paddy',
  'Grains',
  'Fiber',
  'Oilseeds',
  'Pulses / Beans',
]);

export const commodityCodeParamSchema = z.object({
  code: z.string().trim().min(1).max(32),
});

export const saveCommoditySchema = z.object({
  code: z.string().trim().min(2).max(32).optional(),
  name: z.string().trim().min(2, 'Commodity name is required.').max(140),
  variety: z.string().trim().min(1, 'Variety is required.').max(140),
  category: commodityCategorySchema,
  kgPerMann: z.coerce.number().positive('kgPerMann must be greater than zero.').max(1000).default(40),
  availMann: z.coerce.number().min(0).max(999_999_999).default(0),
  openingMann: z.coerce.number().min(0).max(999_999_999).optional(),
  openingDate: isoDateSchema.optional(),
  minAlertMann: z.coerce.number().min(0).max(999_999_999).default(0),
  avgRatePerMann: z.coerce.number().min(0).max(999_999_999).default(0),
  refSaleRatePerMann: z.coerce.number().min(0).max(999_999_999).default(0),
  description: z.string().trim().max(1000).optional().nullable(),
  status: entityStatusSchema.default('Active'),
});

export const addCommodityOpeningStockSchema = z.object({
  qtyMann: z.coerce.number().positive('Opening quantity (Mann) must be greater than zero.').max(999_999_999),
  ratePerMann: z.coerce.number().min(0, 'Rate cannot be negative.').max(999_999_999).optional(),
  date: isoDateSchema,
  notes: z.string().trim().max(240).optional().default(''),
});

export const adjustCommoditySchema = z.object({
  mode: z.enum(['Reduce Stock (−)', 'Reduce Stock (-)']),
  qtyMann: z.coerce.number().positive('Reduction quantity must be greater than zero.').max(999_999_999),
  reason: z.string().trim().min(2, 'Adjustment reason is required.').max(240),
});

export const commodityMovementParamSchema = z.object({
  code: z.string().trim().min(1).max(32),
  movementNo: z.string().trim().min(1).max(32),
});

export const updateCommodityAdjustmentSchema = z.object({
  qtyMann: z.coerce.number().positive('Reduction quantity must be greater than zero.').max(999_999_999),
  reason: z.string().trim().min(2, 'Adjustment reason is required.').max(240),
});

export const listCommoditiesQuerySchema = paginationQuerySchema.extend({
  category: z.string().trim().max(60).optional().default('all'),
  status: z.string().trim().max(40).optional().default('all'),
  sortBy: z.enum(['default', 'name-asc', 'stock-asc', 'value-desc']).optional().default('default'),
});

export const listCommodityMovementsQuerySchema = paginationQuerySchema.extend({
  type: z.string().trim().max(40).optional().default('all'),
  date: z.string().trim().max(40).optional().default('all'),
});

export type SaveCommodityInput = z.infer<typeof saveCommoditySchema>;
export type AddCommodityOpeningStockInput = z.infer<typeof addCommodityOpeningStockSchema>;
export type AdjustCommodityInput = z.infer<typeof adjustCommoditySchema>;
export type UpdateCommodityAdjustmentInput = z.infer<typeof updateCommodityAdjustmentSchema>;
