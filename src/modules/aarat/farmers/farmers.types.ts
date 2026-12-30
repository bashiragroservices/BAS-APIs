import type { EntityStatus, PaymentMethod } from '../../../shared/types/common.js';
import type { KhataLedgerEntryDto } from '../../store/suppliers/suppliers.types.js';

export type FarmerAdvanceType = 'Cash' | 'Store Items' | 'Mixed' | 'Cash Recovery';

export interface FarmerAdvanceItemDto {
  id: string;
  source: 'store' | 'manual';
  productCode: string;
  itemName: string;
  category: string;
  packing: string;
  unit: string;
  qty: number;
  unitRate: number;
  lineTotal: number;
}

export interface FarmerAdvanceDto {
  id: string;
  advanceNo: string;
  farmerCode: string;
  farmerName: string;
  date: string;
  isoDate: string;
  advanceType: FarmerAdvanceType;
  seasonLabel: string;
  cashAmount: number;
  itemsAmount: number;
  totalAmount: number;
  paymentMethod?: string;
  reference: string;
  notes?: string;
  recordedBy: string;
  items: FarmerAdvanceItemDto[];
}

export interface FarmerDto {
  code: string;
  initials: string;
  name: string;
  fatherName?: string;
  cnic?: string;
  phone: string;
  village: string;
  tehsil?: string;
  openingBalance: number;
  openingBalanceType?: 'payable' | 'advance';
  currentPayable: number;
  totalCashAdvanced: number;
  totalItemsAdvanced: number;
  lastPurchase: string;
  isoDate: string;
  status: EntityStatus;
  notes?: string;
}

export interface FarmerListSummary {
  count: number;
  totalAdvanceReceivable: number;
  totalPayable: number;
  totalAdvancedAllTime: number;
  advanceCount: number;
  dueCount: number;
}

export interface FarmerLedgerSummary {
  cropProceeds: number;
  sumDebit: number;
  sumCredit: number;
  closingBalance: number;
}

export interface StoredFarmer {
  id: string;
  code: string;
  initials: string;
  name: string;
  fatherName: string | null;
  cnic: string | null;
  phone: string;
  village: string;
  tehsil: string | null;
  openingBalance: string;
  currentPayable: string;
  lastPurchaseDate: Date | null;
  status: EntityStatus;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateFarmerRecordInput {
  code: string;
  initials: string;
  name: string;
  fatherName: string | null;
  cnic: string | null;
  phone: string;
  village: string;
  tehsil: string | null;
  openingBalance: string;
  currentPayable: string;
  lastPurchaseDate: Date | null;
  status: EntityStatus;
  notes: string | null;
}

export interface UpdateFarmerRecordInput {
  name: string;
  fatherName: string | null;
  cnic: string | null;
  phone: string;
  village: string;
  tehsil: string | null;
  status: EntityStatus;
  notes: string | null;
}

export interface CreateFarmerPaymentRecord {
  paymentNo: string;
  farmerId: string;
  purchaseId: string | null;
  paymentDate: string;
  amount: string;
  method: PaymentMethod;
  reference: string;
  notes: string | null;
  recordedByUserId: string;
  recordedByName: string;
}

export interface CreateFarmerKhataRecord {
  farmerId: string;
  entryDate: string;
  referenceNo: string;
  entryType:
    | 'Opening'
    | 'Purchase'
    | 'Payment'
    | 'Reversal'
    | 'Adjustment'
    | 'Cash Advance'
    | 'Items Advance'
    | 'Cash Recovery';
  description: string;
  deductions: string;
  debit: string;
  credit: string;
  runningBalance: string;
  method: string | null;
  recordedByName: string;
}

export interface StoredFarmerAdvance {
  id: string;
  advanceNo: string;
  farmerId: string;
  advanceDate: string;
  advanceType: FarmerAdvanceType;
  seasonLabel: string;
  cashAmount: string;
  itemsAmount: string;
  totalAmount: string;
  paymentMethod: string | null;
  reference: string;
  notes: string | null;
  recordedByUserId: string;
  recordedByName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredFarmerAdvanceItem {
  id: string;
  advanceId: string;
  source: 'store' | 'manual';
  productId: string | null;
  productCode: string;
  itemName: string;
  category: string;
  packing: string;
  unit: string;
  qty: string;
  unitRate: string;
  lineTotal: string;
}

export type FarmerLedgerEntryDto = KhataLedgerEntryDto;
