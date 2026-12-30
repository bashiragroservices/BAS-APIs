import type { PaymentMethod } from '../../../shared/types/common.js';
import type { DocumentLifecycleStatus } from '../purchases/purchases.types.js';

export type SaleItemSource = 'store' | 'aarat';
export type SaleDivision = 'store' | 'aarat' | 'mixed';
export type SaleBuyerType = 'customer' | 'walkin' | 'farmer';

export interface SaleItemDto {
  id: string;
  itemSource: SaleItemSource;
  productCode: string;
  commodityCode?: string;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  qty: number;
  qtyInMann?: number;
  rate: number;
  discount: number;
  lineTotal: number;
}

export interface SalePaymentDto {
  id: string;
  date: string;
  reference: string;
  method: PaymentMethod;
  amount: number;
  recordedBy: string;
  notes?: string;
}

export interface SaleRecordDto {
  id: string;
  date: string;
  isoDate: string;
  buyerType: SaleBuyerType;
  isWalkIn: boolean;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  saleDivision: SaleDivision;
  storePortion: number;
  aaratPortion: number;
  itemsCount: number;
  items: SaleItemDto[];
  subtotal: number;
  discount: number;
  shippingFee: number;
  cashGiven: number;
  cashGivenNotes?: string;
  totalAmount: number;
  advanceApplied: number;
  receivedAmount: number;
  status: DocumentLifecycleStatus;
  dispatchRef?: string;
  notes?: string;
  payments: SalePaymentDto[];
}

export interface SaleListSummary {
  totalSales: number;
  totalReceived: number;
  outstanding: number;
  count: number;
  customers: string[];
}

export interface StoredSaleHeader {
  id: string;
  saleNo: string;
  saleDate: string;
  buyerType: SaleBuyerType;
  isWalkIn: boolean;
  customerId: string | null;
  farmerId: string | null;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  saleDivision: SaleDivision;
  storePortion: string;
  aaratPortion: string;
  itemsCount: number;
  subtotal: string;
  discount: string;
  shippingFee: string;
  cashGiven: string;
  cashGivenNotes: string | null;
  totalAmount: string;
  advanceApplied: string;
  receivedAmount: string;
  status: DocumentLifecycleStatus;
  dispatchRef: string | null;
  notes: string | null;
  postedAt: Date | null;
  reversedAt: Date | null;
  reversalReason: string | null;
  createdByUserId: string;
}

export interface StoredSaleItem {
  id: string;
  saleId: string;
  itemSource: SaleItemSource;
  productId: string | null;
  productCode: string;
  commodityId: string | null;
  commodityCode: string | null;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  qty: string;
  qtyInMann: string | null;
  rate: string;
  discount: string;
  lineTotal: string;
}

export interface StoredSalePayment {
  id: string;
  paymentNo: string;
  saleId: string | null;
  paymentDate: string;
  amount: string;
  method: PaymentMethod;
  reference: string;
  notes: string | null;
  recordedByName: string;
}
