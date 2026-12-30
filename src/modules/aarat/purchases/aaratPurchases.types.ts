import type { PaymentMethod } from '../../../shared/types/common.js';
import type { DocumentLifecycleStatus } from '../../store/purchases/purchases.types.js';

export interface AaratDeductionDto {
  id: string;
  type: string;
  description: string;
  amount: number;
}

export interface AaratPaymentDto {
  id: string;
  date: string;
  reference: string;
  method: PaymentMethod;
  amount: number;
  recordedBy: string;
  notes?: string;
}

export interface AaratPurchaseDto {
  id: string;
  date: string;
  isoDate: string;
  farmerCode: string;
  farmerName: string;
  village: string;
  phone: string;
  commodityCode: string;
  commodityName: string;
  grossWeightKg: number;
  bardanaKg: number;
  netWeightKg: number;
  ratePer40Kg: number;
  grossAmount: number;
  deductions: AaratDeductionDto[];
  totalDeductions: number;
  netPayable: number;
  advanceAdjusted: number;
  paidAmount: number;
  status: DocumentLifecycleStatus;
  vehicleRef?: string;
  lotRef?: string;
  notes?: string;
  payments: AaratPaymentDto[];
}

export interface AaratPurchaseListSummary {
  totalNet: number;
  totalPaid: number;
  remaining: number;
  totalNetMann: number;
  commodities: string[];
  farmers: string[];
}

export interface StoredAaratPurchaseHeader {
  id: string;
  purchaseNo: string;
  purchaseDate: string;
  farmerId: string;
  farmerCode: string;
  farmerName: string;
  village: string;
  phone: string;
  commodityId: string;
  commodityCode: string;
  commodityName: string;
  grossWeightKg: string;
  bardanaKg: string;
  netWeightKg: string;
  kgPerMann: string;
  ratePer40Kg: string;
  grossAmount: string;
  totalDeductions: string;
  netPayable: string;
  advanceAdjusted: string;
  paidAmount: string;
  status: DocumentLifecycleStatus;
  vehicleRef: string | null;
  lotRef: string | null;
  notes: string | null;
  postedAt: Date | null;
  reversedAt: Date | null;
  reversalReason: string | null;
  createdByUserId: string;
}

export interface StoredAaratDeduction {
  id: string;
  purchaseId: string;
  type: string;
  description: string;
  amount: string;
}

export interface StoredAaratFarmerPayment {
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
