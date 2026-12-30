import type { EntityStatus } from '../../../shared/types/common.js';

export type ProductCategory =
  | 'Seeds'
  | 'Fertilizers'
  | 'Pesticides'
  | 'Micronutrients'
  | 'Equipment';

export type StockMovementType =
  | 'Purchase'
  | 'Sale'
  | 'Adjustment'
  | 'Reversal'
  | 'Opening'
  | 'Payroll'
  | 'Aarat Advance'
  | 'Branch Dispatch'
  | 'Branch Return';

export interface ProductDto {
  id: string;
  code: string;
  name: string;
  category: ProductCategory;
  brand: string;
  packing: string;
  unit: string;
  availableQty: number;
  openingQty?: number;
  openingDate?: string;
  minStock: number;
  purchasePrice: number;
  salePrice: number;
  status: EntityStatus;
}

export interface ProductListSummary {
  count: number;
  totalValue: number;
  lowStock: number;
  outOfStock: number;
  brands: string[];
}

export interface StockMovementSummary {
  totalIn: number;
  totalOut: number;
  netChange: number;
  months: string[];
}

export interface StockMovementDto {
  id: string;
  productCode: string;
  date: string;
  reference: string;
  type: StockMovementType;
  partyOrDescription: string;
  qtyIn: number;
  qtyOut: number;
  balanceAfter: number;
}

export interface StoredProduct {
  id: string;
  code: string;
  name: string;
  category: ProductCategory;
  brand: string;
  packing: string;
  unit: string;
  availableQty: string;
  minStock: string;
  purchasePrice: string;
  salePrice: string;
  status: EntityStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateProductRecordInput {
  code: string;
  name: string;
  category: ProductCategory;
  brand: string;
  packing: string;
  unit: string;
  availableQty: string;
  minStock: string;
  purchasePrice: string;
  salePrice: string;
  status: EntityStatus;
}

export interface UpdateProductMetadataInput {
  name: string;
  category: ProductCategory;
  brand: string;
  packing: string;
  unit: string;
  minStock: string;
  purchasePrice: string;
  salePrice: string;
  status: EntityStatus;
}

export interface CreateStockMovementInput {
  movementNo: string;
  productId: string;
  productCode: string;
  movementDate: string;
  referenceNo: string;
  type: StockMovementType;
  partyOrDescription: string;
  qtyIn: string;
  qtyOut: string;
  balanceAfter: string;
  createdByUserId: string;
}
