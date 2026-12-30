import type { EntityStatus, PaymentMethod } from '../../../shared/types/common.js';

export interface SupplierDto {
  code: string;
  initials: string;
  name: string;
  contactPerson: string | null;
  phone: string;
  address: string;
  openingBalance: number;
  currentBalance: number;
  lastTx: string;
  isoDate: string;
  status: EntityStatus;
  notes: string | null;
}

export interface SupplierListSummary {
  total: number;
  totalPayables: number;
  totalAdvances: number;
  withBalance: number;
  settled: number;
}

export interface SupplierLedgerSummary {
  totalPurchases: number;
  totalPayments: number;
  sumDebit: number;
  sumCredit: number;
  closingBalance: number;
}

export interface StoredSupplier {
  id: string;
  code: string;
  initials: string;
  name: string;
  contactPerson: string | null;
  phone: string;
  address: string;
  openingBalance: string;
  currentBalance: string;
  lastTxDate: Date | null;
  status: EntityStatus;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface KhataLedgerEntryDto {
  id: string;
  partyCode: string;
  partyType: 'customer' | 'supplier' | 'farmer';
  division?: 'Agriculture Store' | 'Aarat Trading';
  date: string;
  isoDate: string;
  reference: string;
  type:
    | 'Opening'
    | 'Purchase'
    | 'Sale'
    | 'Cash Given'
    | 'Payment'
    | 'Reversal'
    | 'Adjustment'
    | 'Cash Advance'
    | 'Items Advance'
    | 'Cash Recovery';
  description: string;
  deductions?: number;
  debit: number;
  credit: number;
  runningBalance: number;
  method?: string;
  recordedBy: string;
}

export interface CreateSupplierRecordInput {
  code: string;
  initials: string;
  name: string;
  contactPerson: string | null;
  phone: string;
  address: string;
  openingBalance: string;
  currentBalance: string;
  lastTxDate: Date | null;
  status: EntityStatus;
  notes: string | null;
}

export interface UpdateSupplierRecordInput {
  initials: string;
  name: string;
  contactPerson: string | null;
  phone: string;
  address: string;
  status: EntityStatus;
  notes: string | null;
}

export interface CreateSupplierPaymentInput {
  paymentNo: string;
  supplierId: string;
  purchaseId: string | null;
  paymentDate: string;
  amount: string;
  method: PaymentMethod;
  reference: string;
  notes: string | null;
  recordedByUserId: string;
  recordedByName: string;
}

export interface CreateSupplierKhataEntryInput {
  supplierId: string;
  entryDate: string;
  referenceNo: string;
  entryType: 'Opening' | 'Purchase' | 'Payment' | 'Reversal' | 'Adjustment';
  description: string;
  debit: string;
  credit: string;
  runningBalance: string;
  method: string | null;
  recordedByName: string;
}
