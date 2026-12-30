import type { EntityStatus, PaymentMethod } from '../../../shared/types/common.js';
import type { KhataLedgerEntryDto } from '../suppliers/suppliers.types.js';

export type CustomerDivision = 'Agriculture Store' | 'Aarat Trading';

export interface CustomerDto {
  code: string;
  initials: string;
  name: string;
  phone: string;
  address: string;
  openingStoreBalance: number;
  openingAaratBalance: number;
  storeBalance: number;
  aaratBalance: number;
  lastTx: string;
  isoDate: string;
  status: EntityStatus;
  notes: string | null;
}

export interface StoredCustomer {
  id: string;
  code: string;
  initials: string;
  name: string;
  phone: string;
  address: string;
  openingStoreBalance: string;
  openingAaratBalance: string;
  storeBalance: string;
  aaratBalance: string;
  lastTxDate: Date | null;
  status: EntityStatus;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCustomerRecordInput {
  code: string;
  initials: string;
  name: string;
  phone: string;
  address: string;
  openingStoreBalance: string;
  openingAaratBalance: string;
  storeBalance: string;
  aaratBalance: string;
  lastTxDate: Date | null;
  status: EntityStatus;
  notes: string | null;
}

export interface UpdateCustomerRecordInput {
  initials: string;
  name: string;
  phone: string;
  address: string;
  status: EntityStatus;
  notes: string | null;
}

export interface CreateCustomerPaymentRecord {
  paymentNo: string;
  customerId: string | null;
  saleId: string | null;
  paymentDate: string;
  amount: string;
  method: PaymentMethod;
  reference: string;
  notes: string | null;
  recordedByUserId: string;
  recordedByName: string;
}

export interface CreateCustomerKhataRecord {
  customerId: string;
  entryDate: string;
  referenceNo: string;
  entryType: 'Opening' | 'Sale' | 'Cash Given' | 'Payment' | 'Reversal' | 'Adjustment';
  description: string;
  debit: string;
  credit: string;
  runningBalance: string;
  method: string | null;
  recordedByName: string;
}

export interface CustomerListSummary {
  totalCustomers: number;
  totalReceivables: number;
  outstandingCount: number;
  zeroCount: number;
  totalAdvanceCredits: number;
}

export interface CustomerLedgerSummary {
  sumDebit: number;
  sumCredit: number;
  totalDebits: number;
  totalCredits: number;
  closingBalance: number;
}

export type CustomerLedgerEntryDto = KhataLedgerEntryDto & {
  division?: CustomerDivision;
};
