import type { EntityStatus, PaymentMethod } from '../../shared/types/common.js';

export type BranchTransferDirection = 'dispatch' | 'request';
export type BranchTransferStatus = 'Pending' | 'Fulfilled' | 'Cancelled';
export type BranchKhataEntryType =
  | 'Opening'
  | 'Stock Dispatch'
  | 'Stock Return'
  | 'Payment'
  | 'Adjustment'
  | 'Reversal';

export interface BranchDto {
  code: string;
  initials: string;
  name: string;
  managerName: string;
  phone: string;
  address: string;
  openingBalance: number;
  currentBalance: number;
  lastTx: string;
  isoDate: string;
  status: EntityStatus;
  notes: string | null;
  stockItemsCount: number;
  stockTotalQty: number;
  stockTotalValue: number;
  pendingRequestsCount: number;
  staffCount: number;
  monthlyPayrollTotal: number;
}

export interface BranchListSummary {
  totalBranches: number;
  activeCount: number;
  stockValue: number;
  totalReceivable: number;
  totalMonthlyPayroll: number;
  dueBranchesCount: number;
}

export interface BranchStockBalanceDto {
  id: string;
  branchCode: string;
  branchName: string;
  managerName: string;
  branchPhone: string;
  productCode: string;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  availableQty: number;
  avgUnitRate: number;
  stockValue: number;
  lastTransferDate: string;
}

export interface BranchTransferItemDto {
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

export interface BranchTransferDto {
  id: string;
  transferNo: string;
  branchCode: string;
  branchName: string;
  direction: BranchTransferDirection;
  date: string;
  isoDate: string;
  status: BranchTransferStatus;
  itemsCount: number;
  totalAmount: number;
  reason?: string;
  notes?: string;
  items: BranchTransferItemDto[];
}

export interface BranchPaymentDto {
  id: string;
  branchCode: string;
  branchName: string;
  date: string;
  isoDate: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  notes?: string;
  recordedBy: string;
}

export interface BranchKhataEntryDto {
  id: string;
  branchCode: string;
  date: string;
  isoDate: string;
  reference: string;
  type: BranchKhataEntryType;
  description: string;
  debit: number;
  credit: number;
  runningBalance: number;
  method?: string;
  recordedBy: string;
}

export interface StoredBranch {
  id: string;
  code: string;
  initials: string;
  name: string;
  managerName: string;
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

export interface StoredBranchStockBalance {
  id: string;
  branchId: string;
  productId: string;
  productCode: string;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  availableQty: string;
  avgUnitRate: string;
  lastTransferDate: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredBranchTransfer {
  id: string;
  transferNo: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  direction: BranchTransferDirection;
  transferDate: string;
  status: BranchTransferStatus;
  itemsCount: number;
  totalAmount: string;
  reason: string | null;
  notes: string | null;
  fulfilledAt: Date | null;
  cancelledAt: Date | null;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredBranchTransferItem {
  id: string;
  transferId: string;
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
