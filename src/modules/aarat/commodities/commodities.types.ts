import type { EntityStatus } from '../../../shared/types/common.js';

export type CommodityCategory =
  | 'Rice / Paddy'
  | 'Grains'
  | 'Fiber'
  | 'Oilseeds'
  | 'Pulses / Beans';

export type CommodityMovementType =
  | 'Aarat Purchase'
  | 'Aarat Sale'
  | 'Adjustment'
  | 'Reversal'
  | 'Opening'
  | 'Payroll';

export interface CommodityDto {
  code: string;
  name: string;
  variety: string;
  category: CommodityCategory;
  kgPerMann: number;
  availMann: number;
  openingMann?: number;
  openingDate?: string;
  minAlertMann: number;
  avgRatePerMann: number;
  refSaleRatePerMann: number;
  description?: string;
  status: EntityStatus;
}

export interface CommodityListSummary {
  count: number;
  totalVal: number;
  totalMann: number;
  lowCount: number;
}

export interface CommodityMovementSummary {
  openTotal: number;
  inTotal: number;
  outTotal: number;
  adjTotal: number;
  months: string[];
}

export interface CommodityMovementDto {
  id: string;
  commodityCode: string;
  date: string;
  reference: string;
  type: CommodityMovementType;
  partyOrDescription: string;
  qtyChangeMann: number;
  balanceAfterMann: number;
}

export interface StoredCommodity {
  id: string;
  code: string;
  name: string;
  variety: string;
  category: CommodityCategory;
  kgPerMann: string;
  availMann: string;
  minAlertMann: string;
  avgRatePerMann: string;
  refSaleRatePerMann: string;
  description: string | null;
  status: EntityStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCommodityRecordInput {
  code: string;
  name: string;
  variety: string;
  category: CommodityCategory;
  kgPerMann: string;
  availMann: string;
  minAlertMann: string;
  avgRatePerMann: string;
  refSaleRatePerMann: string;
  description: string | null;
  status: EntityStatus;
}

export interface UpdateCommodityMetadataInput {
  name: string;
  variety: string;
  category: CommodityCategory;
  kgPerMann: string;
  minAlertMann: string;
  avgRatePerMann: string;
  refSaleRatePerMann: string;
  description: string | null;
  status: EntityStatus;
}

export interface CreateCommodityMovementInput {
  movementNo: string;
  commodityId: string;
  commodityCode: string;
  movementDate: string;
  referenceNo: string;
  type: CommodityMovementType;
  partyOrDescription: string;
  qtyChangeMann: string;
  balanceAfterMann: string;
  createdByUserId: string;
}
