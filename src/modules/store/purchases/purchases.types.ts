import type { PaymentMethod } from '../../../shared/types/common.js';

export type DocumentLifecycleStatus = 'Draft' | 'Posted' | 'Reversed';

export interface PurchaseItemDto {
  id: string;
  productCode: string;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  qty: number;
  rate: number;
  lineTotal: number;
}

export interface PurchasePaymentDto {
  id: string;
  date: string;
  reference: string;
  method: PaymentMethod;
  amount: number;
  recordedBy: string;
  notes?: string;
}

export interface PurchaseRecordDto {
  id: string;
  date: string;
  isoDate: string;
  supplierCode: string;
  supplierName: string;
  supplierPhone: string;
  itemsCount: number;
  items: PurchaseItemDto[];
  subtotal: number;
  otherCharges: number;
  totalAmount: number;
  paidAmount: number;
  status: DocumentLifecycleStatus;
  notes?: string;
  payments: PurchasePaymentDto[];
}

export interface PurchaseListSummary {
  total: number;
  paid: number;
  remaining: number;
  count: number;
  suppliers: string[];
}

export interface StoredPurchaseHeader {
  id: string;
  purchaseNo: string;
  purchaseDate: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierPhone: string;
  itemsCount: number;
  subtotal: string;
  otherCharges: string;
  totalAmount: string;
  paidAmount: string;
  status: DocumentLifecycleStatus;
  notes: string | null;
  postedAt: Date | null;
  reversedAt: Date | null;
  reversalReason: string | null;
  createdByUserId: string;
}

export interface StoredPurchaseItem {
  id: string;
  purchaseId: string;
  productId: string;
  productCode: string;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  qty: string;
  rate: string;
  lineTotal: string;
}

export interface StoredPurchasePayment {
  id: string;
  paymentNo: string;
  purchaseId: string | null;
  paymentDate: string;
  amount: string;
  method: PaymentMethod;
  reference: string;
  notes: string | null;
  recordedByName: string;
}
