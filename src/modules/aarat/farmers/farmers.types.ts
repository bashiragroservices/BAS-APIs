import type { EntityStatus, PaymentMethod } from '../../../shared/types/common.js';
import type { KhataLedgerEntryDto } from '../../store/suppliers/suppliers.types.js';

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
  currentPayable: number;
  lastPurchase: string;
  isoDate: string;
  status: EntityStatus;
  notes?: string;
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
  entryType: 'Opening' | 'Purchase' | 'Payment' | 'Reversal' | 'Adjustment';
  description: string;
  deductions: string;
  debit: string;
  credit: string;
  runningBalance: string;
  method: string | null;
  recordedByName: string;
}

export type FarmerLedgerEntryDto = KhataLedgerEntryDto;
