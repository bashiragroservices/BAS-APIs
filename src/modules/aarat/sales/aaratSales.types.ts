import type { PaymentMethod } from '../../../shared/types/common.js';
import type { DocumentLifecycleStatus } from '../../store/purchases/purchases.types.js';
import type { AaratPaymentDto } from '../purchases/aaratPurchases.types.js';

export type AaratSaleUnit = 'Mann' | 'kg';

export interface AaratSaleDto {
  id: string;
  date: string;
  isoDate: string;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  commodityCode: string;
  commodityName: string;
  qty: number;
  unit: AaratSaleUnit;
  qtyInMann: number;
  ratePerUnit: number;
  discount: number;
  totalAmount: number;
  receivedAmount: number;
  status: DocumentLifecycleStatus;
  dispatchRef?: string;
  notes?: string;
  payments: AaratPaymentDto[];
}

export interface StoredAaratSaleHeader {
  id: string;
  saleNo: string;
  saleDate: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  commodityId: string;
  commodityCode: string;
  commodityName: string;
  qty: string;
  unit: AaratSaleUnit;
  qtyInMann: string;
  ratePerUnit: string;
  discount: string;
  totalAmount: string;
  receivedAmount: string;
  status: DocumentLifecycleStatus;
  dispatchRef: string | null;
  notes: string | null;
  postedAt: Date | null;
  reversedAt: Date | null;
  reversalReason: string | null;
  createdByUserId: string;
}

export interface StoredAaratCustomerPayment {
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
