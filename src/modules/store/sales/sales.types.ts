import type { PaymentMethod } from '../../../shared/types/common.js';
import type { DocumentLifecycleStatus } from '../purchases/purchases.types.js';

export interface SaleItemDto {
  id: string;
  productCode: string;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  qty: number;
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
  isWalkIn: boolean;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  itemsCount: number;
  items: SaleItemDto[];
  subtotal: number;
  discount: number;
  shippingFee: number;
  totalAmount: number;
  advanceApplied: number;
  receivedAmount: number;
  status: DocumentLifecycleStatus;
  dispatchRef?: string;
  notes?: string;
  payments: SalePaymentDto[];
}

export interface StoredSaleHeader {
  id: string;
  saleNo: string;
  saleDate: string;
  isWalkIn: boolean;
  customerId: string | null;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  itemsCount: number;
  subtotal: string;
  discount: string;
  shippingFee: string;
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
  productId: string;
  productCode: string;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  qty: string;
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
