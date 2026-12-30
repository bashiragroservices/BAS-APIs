import type { EntityStatus } from '../../shared/types/common.js';

export type PayrollEntryType =
  | 'Opening'
  | 'Salary'
  | 'Cash Payout'
  | 'In-Kind Goods'
  | 'Bonus'
  | 'Deduction';

export type InKindSource = 'aarat' | 'store' | 'manual';

export interface EmployeeDto {
  code: string;
  initials: string;
  name: string;
  designation: string;
  branchCode: string | null;
  branchName: string | null;
  phone: string;
  cnic: string | null;
  address: string;
  joiningDate: string;
  isoJoiningDate: string;
  agreedSalary: number;
  openingBalance: number;
  currentBalance: number;
  lastTx: string;
  isoDate: string;
  status: EntityStatus;
  notes: string | null;
  selectedMonth: string;
  monthCashDrawn: number;
  monthGoodsDrawn: number;
  monthTotalDrawn: number;
  monthSalaryPosted: number;
  monthBonus: number;
  monthDeduction: number;
  monthExceededBy: number;
  hasPostedMonthSalary: boolean;
}

export interface PayrollListSummary {
  totalEmployees: number;
  activeCount: number;
  agreedPayroll: number;
  monthDrawn: number;
  monthCash: number;
  monthGoods: number;
  totalPayable: number;
  totalOverdrawn: number;
  payableCount: number;
  exceededCount: number;
}

export interface PayrollLedgerSummary {
  sumCredit: number;
  sumDebit: number;
}

export interface PayrollEntryDto {
  id: string;
  entryNo: string;
  employeeCode: string;
  employeeName: string;
  date: string;
  isoDate: string;
  salaryMonth: string;
  type: PayrollEntryType;
  description: string;
  paymentMethod?: string;
  reference: string;
  inKindSource?: InKindSource;
  commodityCode?: string;
  productCode?: string;
  itemName?: string;
  itemQty?: number;
  itemUnit?: string;
  qtyInMann?: number;
  credit: number;
  debit: number;
  runningBalance: number;
  notes?: string;
  recordedBy: string;
}

export interface StoredEmployee {
  id: string;
  code: string;
  initials: string;
  name: string;
  designation: string;
  branchId: string | null;
  branchCode: string | null;
  phone: string;
  cnic: string | null;
  address: string;
  joiningDate: string;
  agreedSalary: string;
  openingBalance: string;
  currentBalance: string;
  lastTxDate: Date | null;
  status: EntityStatus;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredPayrollEntry {
  id: string;
  entryNo: string;
  employeeId: string;
  entryDate: string;
  salaryMonth: string;
  entryType: PayrollEntryType;
  description: string;
  paymentMethod: string | null;
  reference: string;
  inKindSource: InKindSource | null;
  commodityId: string | null;
  commodityCode: string | null;
  productId: string | null;
  productCode: string | null;
  itemName: string | null;
  itemQty: string | null;
  itemUnit: string | null;
  qtyInMann: string | null;
  credit: string;
  debit: string;
  runningBalance: string;
  notes: string | null;
  recordedByUserId: string;
  recordedByName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateEmployeeRecordInput {
  code: string;
  initials: string;
  name: string;
  designation: string;
  branchId: string | null;
  branchCode: string | null;
  phone: string;
  cnic: string | null;
  address: string;
  joiningDate: string;
  agreedSalary: string;
  openingBalance: string;
  currentBalance: string;
  lastTxDate: Date | null;
  status: EntityStatus;
  notes: string | null;
}

export interface UpdateEmployeeMetadataInput {
  initials: string;
  name: string;
  designation: string;
  branchId: string | null;
  branchCode: string | null;
  phone: string;
  cnic: string | null;
  address: string;
  joiningDate: string;
  agreedSalary: string;
  status: EntityStatus;
  notes: string | null;
}

export interface CreatePayrollEntryInput {
  entryNo: string;
  employeeId: string;
  entryDate: string;
  salaryMonth: string;
  entryType: PayrollEntryType;
  description: string;
  paymentMethod: string | null;
  reference: string;
  inKindSource: InKindSource | null;
  commodityId: string | null;
  commodityCode: string | null;
  productId: string | null;
  productCode: string | null;
  itemName: string | null;
  itemQty: string | null;
  itemUnit: string | null;
  qtyInMann: string | null;
  credit: string;
  debit: string;
  runningBalance: string;
  notes: string | null;
  recordedByUserId: string;
  recordedByName: string;
}
