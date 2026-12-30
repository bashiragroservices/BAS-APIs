import { z } from 'zod';
import { entityStatusSchema } from '../../../shared/types/common.js';
import { paginationQuerySchema } from '../../../shared/pagination/pagination.js';

export const productCategorySchema = z.enum([
  'Seeds',
  'Fertilizers',
  'Pesticides',
  'Micronutrients',
  'Equipment',
]);

export const productCodeParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
});

export const createProductSchema = z.object({
  code: z.string().trim().min(2).max(32).optional(),
  name: z.string().trim().min(2, 'Product name is required.').max(140),
  category: productCategorySchema,
  brand: z.string().trim().min(1, 'Brand is required.').max(100),
  packing: z.string().trim().min(1, 'Packing is required.').max(60),
  unit: z.string().trim().min(1, 'Unit is required.').max(24),
  availableQty: z.coerce.number().min(0).max(0, 'Direct stock addition is disabled. Products always start at 0 stock.').default(0),
  minStock: z.coerce.number().min(0).max(999_999_999).default(0),
  purchasePrice: z.coerce.number().min(0).max(999_999_999),
  salePrice: z.coerce.number().min(0).max(999_999_999),
  status: entityStatusSchema.default('Active'),
});

export const updateProductSchema = z.object({
  code: z.string().trim().min(2).max(32),
  name: z.string().trim().min(2).max(140),
  category: productCategorySchema,
  brand: z.string().trim().min(1).max(100),
  packing: z.string().trim().min(1).max(60),
  unit: z.string().trim().min(1).max(24),
  minStock: z.coerce.number().min(0).max(999_999_999),
  purchasePrice: z.coerce.number().min(0).max(999_999_999),
  salePrice: z.coerce.number().min(0).max(999_999_999),
  status: entityStatusSchema.default('Active'),
  isEdit: z.boolean().optional(),
});

export const adjustStockSchema = z.object({
  mode: z.enum(['Reduce Stock (−)', 'Reduce Stock (-)']),
  qty: z.coerce.number().positive('Reduction quantity must be greater than zero.').max(999_999_999),
  reason: z.string().trim().min(2, 'Adjustment reason is required.').max(240),
});

export const productMovementParamSchema = z.object({
  code: z.string().trim().min(1).max(40),
  movementNo: z.string().trim().min(1).max(32),
});

export const updateStockAdjustmentSchema = z.object({
  qty: z.coerce.number().positive('Reduction quantity must be greater than zero.').max(999_999_999),
  reason: z.string().trim().min(2, 'Adjustment reason is required.').max(240),
});

export const listProductsQuerySchema = paginationQuerySchema.extend({
  category: z.string().trim().max(40).optional().default('all'),
  status: z.string().trim().max(40).optional().default('all'),
  brand: z.string().trim().max(100).optional().default('all'),
  sortBy: z.enum(['default', 'name-asc', 'stock-asc', 'price-desc']).optional().default('default'),
});

export const listProductMovementsQuerySchema = paginationQuerySchema.extend({
  type: z.string().trim().max(40).optional().default('all'),
  date: z.string().trim().max(40).optional().default('all'),
  period: z.string().trim().max(20).optional().default('all'),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
export type UpdateStockAdjustmentInput = z.infer<typeof updateStockAdjustmentSchema>;
