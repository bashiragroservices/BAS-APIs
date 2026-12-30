import { describe, expect, it } from 'vitest';
import { adjustCommoditySchema, saveCommoditySchema } from '../../src/modules/aarat/commodities/commodities.schema.js';
import {
  createFarmerSchema,
  recordFarmerRecoverySchema,
  saveFarmerAdvanceSchema,
} from '../../src/modules/aarat/farmers/farmers.schema.js';
import { saveAaratPurchaseSchema } from '../../src/modules/aarat/purchases/aaratPurchases.schema.js';
import { saveAaratSaleSchema } from '../../src/modules/aarat/sales/aaratSales.schema.js';
import {
  createCustomerSchema,
  receiveCustomerPaymentSchema,
  updateCustomerSchema,
} from '../../src/modules/store/customers/customers.schema.js';
import { adjustStockSchema, createProductSchema } from '../../src/modules/store/products/products.schema.js';
import {
  branchPaymentSchema,
  createBranchSchema,
  createBranchTransferSchema,
} from '../../src/modules/branches/branches.schema.js';
import { savePurchaseSchema } from '../../src/modules/store/purchases/purchases.schema.js';
import { saveSaleSchema } from '../../src/modules/store/sales/sales.schema.js';
import {
  createSupplierSchema,
  updateSupplierSchema,
} from '../../src/modules/store/suppliers/suppliers.schema.js';
import {
  createEmployeeSchema,
  postMonthlySalariesSchema,
  recordAdjustmentSchema,
  recordInKindSchema,
  recordPayoutSchema,
} from '../../src/modules/payroll/payroll.schema.js';

describe('Domain Zod validation schemas', () => {
  it('enforces valid Store product & stock adjustment payloads', () => {
    expect(
      createProductSchema.safeParse({
        name: 'Urea 50kg',
        category: 'Fertilizers',
        brand: 'Engro',
        packing: '50 kg Bag',
        unit: 'Bag',
        purchasePrice: 4400,
        salePrice: 4650,
      }).success,
    ).toBe(true);

    expect(
      createProductSchema.safeParse({
        name: 'Urea 50kg',
        category: 'InvalidCat',
        brand: 'Engro',
        packing: '50 kg Bag',
        unit: 'Bag',
        purchasePrice: -10,
        salePrice: 4650,
      }).success,
    ).toBe(false);

    expect(
      adjustStockSchema.safeParse({
        mode: 'Reduce Stock (−)',
        qty: 5,
        reason: 'Damaged bags write-off',
      }).success,
    ).toBe(true);

    expect(
      adjustStockSchema.safeParse({
        mode: 'Add Stock (+)',
        qty: 5,
        reason: 'Manual addition',
      }).success,
    ).toBe(false);

    expect(
      createProductSchema.safeParse({
        name: 'New Seed',
        category: 'Seeds',
        brand: 'Kissan',
        packing: '50 kg Bag',
        unit: 'Bag',
        openingQty: 10,
        purchasePrice: 5000,
        salePrice: 5500,
      }).success,
    ).toBe(true);

    expect(
      createProductSchema.safeParse({
        name: 'New Seed',
        category: 'Seeds',
        brand: 'Kissan',
        packing: '50 kg Bag',
        unit: 'Bag',
        openingQty: -5,
        purchasePrice: 5000,
        salePrice: 5500,
      }).success,
    ).toBe(false);

    expect(
      adjustCommoditySchema.safeParse({
        mode: 'Add Stock (+)',
        qtyMann: 5,
        reason: 'Manual addition',
      }).success,
    ).toBe(false);

    expect(
      saveCommoditySchema.safeParse({
        name: 'Basmati Paddy',
        variety: 'Super Kernel',
        category: 'Rice / Paddy',
        kgPerMann: 40,
        openingMann: 20,
      }).success,
    ).toBe(true);

    expect(
      saveCommoditySchema.safeParse({
        name: 'Basmati Paddy',
        variety: 'Super Kernel',
        category: 'Rice / Paddy',
        kgPerMann: 40,
        openingMann: -3,
      }).success,
    ).toBe(false);

    expect(
      updateSupplierSchema.safeParse({
        name: 'Engro Agro',
        contactPerson: 'Mian Tariq',
        phone: '0300-4128901',
        address: 'Grain Market Road, Okara',
        status: 'Active',
        notes: 'Updated details',
      }).success,
    ).toBe(true);

    expect(
      updateCustomerSchema.safeParse({
        name: 'Chaudhary Aslam',
        phone: '0301-7654321',
        address: 'Chak 22/GD, Okara',
        status: 'Active',
        notes: 'VIP buyer',
      }).success,
    ).toBe(true);
  });

  it('requires at least one line item for Store purchases and sales', () => {
    expect(
      savePurchaseSchema.safeParse({
        supplierCode: 'SUP-001',
        items: [],
      }).success,
    ).toBe(false);

    expect(
      saveSaleSchema.safeParse({
        customerCode: 'CUS-001',
        items: [{ productCode: 'PRD-101', qty: 2, rate: 4650 }],
        discount: 0,
        status: 'Posted',
      }).success,
    ).toBe(true);
  });

  it('requires explicit division for customer payments', () => {
    const parsed = receiveCustomerPaymentSchema.parse({
      amount: 10000,
      date: '2026-12-04',
      method: 'Cash',
      division: 'Aarat Trading',
      reference: 'REC-001',
    });
    expect(parsed.division).toBe('Aarat Trading');
  });

  it('validates Aarat purchase, commodity, and sale inputs', () => {
    expect(
      saveAaratPurchaseSchema.safeParse({
        farmerCode: 'FRM-001',
        commodityCode: 'CMD-101',
        grossWeightKg: 2000,
        bardanaKg: 40,
        ratePer40Kg: 3900,
        deductions: [{ type: 'Commission', amount: 1500 }],
        status: 'Posted',
      }).success,
    ).toBe(true);

    expect(
      saveAaratPurchaseSchema.safeParse({
        farmerCode: 'FRM-001',
        commodityCode: 'CMD-101',
        grossWeightKg: -10,
        bardanaKg: 0,
        ratePer40Kg: 3900,
      }).success,
    ).toBe(false);

    expect(
      saveCommoditySchema.safeParse({
        name: 'Basmati Paddy',
        variety: 'Super Kernel',
        category: 'Rice / Paddy',
        kgPerMann: 40,
      }).success,
    ).toBe(true);

    expect(
      saveAaratSaleSchema.safeParse({
        customerCode: 'CUS-001',
        commodityCode: 'CMD-101',
        qty: 50,
        unit: 'Mann',
        ratePerUnit: 4200,
      }).success,
    ).toBe(true);
  });

  it('allows optional customer phone number and validates shipping fee & advance applied on invoices', () => {
    const noPhone = createCustomerSchema.safeParse({
      name: 'Walk-in Buyer',
      address: 'Daska',
    });
    expect(noPhone.success).toBe(true);
    if (noPhone.success) {
      expect(noPhone.data.phone).toBe('');
    }

    expect(
      createCustomerSchema.safeParse({
        name: 'Short Phone Buyer',
        phone: '123',
      }).success,
    ).toBe(false);

    expect(
      saveSaleSchema.safeParse({
        customerCode: 'CUS-001',
        items: [{ productCode: 'PRD-101', qty: 2, rate: 5000 }],
        shippingFee: 850,
        advanceApplied: 2000,
        status: 'Posted',
      }).success,
    ).toBe(true);

    expect(
      saveSaleSchema.safeParse({
        customerCode: 'CUS-001',
        items: [{ productCode: 'PRD-101', qty: 2, rate: 5000 }],
        shippingFee: -100,
      }).success,
    ).toBe(false);

    expect(
      saveAaratSaleSchema.safeParse({
        customerCode: 'CUS-001',
        commodityCode: 'CMD-101',
        qty: 20,
        unit: 'Mann',
        ratePerUnit: 4000,
        shippingFee: 2500,
        advanceApplied: 10000,
      }).success,
    ).toBe(true);
  });

  it('supports Walk-in Store and Aarat sales with optional name & phone while requiring customerCode otherwise', () => {
    const storeWalkIn = saveSaleSchema.safeParse({
      isWalkIn: true,
      items: [{ productCode: 'PRD-101', qty: 3, rate: 4500 }],
      receivedAmount: 13500,
      status: 'Posted',
    });
    expect(storeWalkIn.success).toBe(true);
    if (storeWalkIn.success) {
      expect(storeWalkIn.data.isWalkIn).toBe(true);
      expect(storeWalkIn.data.customerName).toBe('');
      expect(storeWalkIn.data.customerPhone).toBe('');
    }

    expect(
      saveSaleSchema.safeParse({
        isWalkIn: false,
        items: [{ productCode: 'PRD-101', qty: 3, rate: 4500 }],
      }).success,
    ).toBe(false);

    const aaratWalkIn = saveAaratSaleSchema.safeParse({
      isWalkIn: true,
      customerName: 'Cash Buyer',
      customerPhone: '',
      commodityCode: 'CMD-101',
      qty: 10,
      unit: 'Mann',
      ratePerUnit: 4200,
      receivedAmount: 42000,
      status: 'Posted',
    });
    expect(aaratWalkIn.success).toBe(true);
    if (aaratWalkIn.success) {
      expect(aaratWalkIn.data.isWalkIn).toBe(true);
      expect(aaratWalkIn.data.customerName).toBe('Cash Buyer');
    }

    expect(
      saveAaratSaleSchema.safeParse({
        isWalkIn: false,
        commodityCode: 'CMD-101',
        qty: 10,
        unit: 'Mann',
        ratePerUnit: 4200,
      }).success,
    ).toBe(false);
  });

  it('supports opening balance vs advance payment selection when creating customers and suppliers', () => {
    const custAdv = createCustomerSchema.safeParse({
      name: 'Advance Customer',
      address: 'Daska',
      openingBalanceType: 'advance',
      openingBalance: 15000,
      openingAaratBalance: 5000,
      advancePaymentMethod: 'Bank Transfer',
    });
    expect(custAdv.success).toBe(true);
    if (custAdv.success) {
      expect(custAdv.data.openingBalanceType).toBe('advance');
      expect(custAdv.data.advancePaymentMethod).toBe('Bank Transfer');
    }

    const supAdv = createSupplierSchema.safeParse({
      name: 'Advance Supplier',
      phone: '0300-5551234',
      address: 'Lahore',
      openingBalanceType: 'advance',
      openingBalance: 40000,
      advancePaymentMethod: 'Cash',
    });
    expect(supAdv.success).toBe(true);
    if (supAdv.success) {
      expect(supAdv.data.openingBalanceType).toBe('advance');
      expect(supAdv.data.advancePaymentMethod).toBe('Cash');
    }
  });

  it('validates Employee Payroll schemas for payable/advance opening, uncapped payouts, and in-kind issues', () => {
    const empPayable = createEmployeeSchema.safeParse({
      name: 'Tariq Mahmood',
      designation: 'Munshi',
      phone: '0300-1112233',
      agreedSalary: 35000,
      openingBalanceType: 'payable',
      openingBalance: 5000,
    });
    expect(empPayable.success).toBe(true);

    const empAdvance = createEmployeeSchema.safeParse({
      name: 'Sajid Ali',
      designation: 'Driver',
      phone: '',
      agreedSalary: 30000,
      openingBalanceType: 'advance',
      openingBalance: 12000,
    });
    expect(empAdvance.success).toBe(true);

    // Uncapped payout (can exceed agreedSalary)
    expect(
      recordPayoutSchema.safeParse({
        amount: 65000,
        date: '2026-12-20',
        salaryMonth: '2026-12',
        method: 'Cash',
        reference: 'Emergency advance',
      }).success,
    ).toBe(true);

    // In-kind Aarat wheat/rice bag requires commodityCode & Mann/kg unit
    expect(
      recordInKindSchema.safeParse({
        source: 'aarat',
        commodityCode: 'COM-001',
        qty: 50,
        unit: 'kg',
        valueAmount: 4800,
        date: '2026-12-20',
      }).success,
    ).toBe(true);

    expect(
      recordInKindSchema.safeParse({
        source: 'aarat',
        commodityCode: 'COM-001',
        qty: 1,
        unit: 'Bag',
        valueAmount: 4800,
        date: '2026-12-20',
      }).success,
    ).toBe(false);

    // In-kind Store product & Manual custom item
    expect(
      recordInKindSchema.safeParse({
        source: 'store',
        productCode: 'PRD-001',
        qty: 2,
        unit: 'Bag',
        valueAmount: 9000,
        date: '2026-12-20',
      }).success,
    ).toBe(true);

    expect(
      recordInKindSchema.safeParse({
        source: 'manual',
        itemName: '50kg Wheat Bag (Home)',
        qty: 1,
        unit: 'Bag',
        valueAmount: 4500,
        date: '2026-12-20',
      }).success,
    ).toBe(true);

    expect(
      recordInKindSchema.safeParse({
        source: 'manual',
        itemName: '',
        qty: 1,
        unit: 'Bag',
        valueAmount: 4500,
        date: '2026-12-20',
      }).success,
    ).toBe(false);

    // Monthly salary batch & adjustments
    expect(
      postMonthlySalariesSchema.safeParse({
        salaryMonth: '2026-12',
        date: '2026-12-30',
        items: [{ employeeCode: 'EMP-001', amount: 35000, bonus: 2000, deduction: 500 }],
      }).success,
    ).toBe(true);

    expect(
      recordAdjustmentSchema.safeParse({
        type: 'Bonus',
        amount: 3000,
        date: '2026-12-25',
        description: 'Harvest overtime bonus',
      }).success,
    ).toBe(true);
  });

  it('validates Arhat Farmer Advances (Cash + Store Seed/Fertilizer/Pesticide), Recovery, and Unified Store+Aarat Sales', () => {
    const frmAdvOpen = createFarmerSchema.safeParse({
      name: 'Haji Boota',
      phone: '0300-4455661',
      village: 'Chak 18/GD',
      openingBalanceType: 'advance',
      openingBalance: 45000,
    });
    expect(frmAdvOpen.success).toBe(true);

    // Mixed Cash + Store Seed & Fertilizer advance
    expect(
      saveFarmerAdvanceSchema.safeParse({
        date: '2026-12-20',
        seasonLabel: 'Wheat 2026',
        cashAmount: 25000,
        paymentMethod: 'Cash',
        items: [
          {
            source: 'store',
            productCode: 'PRD-001',
            unit: 'Bag',
            qty: 4,
            unitRate: 4650,
          },
          {
            source: 'manual',
            itemName: 'Tractor Ploughing Rent',
            unit: 'Acre',
            qty: 3,
            unitRate: 2500,
          },
        ],
      }).success,
    ).toBe(true);

    // Reject empty advance slip (neither cash nor items)
    expect(
      saveFarmerAdvanceSchema.safeParse({
        date: '2026-12-20',
        cashAmount: 0,
        items: [],
      }).success,
    ).toBe(false);

    // Cash recovery from over-advanced farmer
    expect(
      recordFarmerRecoverySchema.safeParse({
        amount: 10000,
        date: '2026-12-25',
        method: 'Cash',
        reference: 'REC-01',
      }).success,
    ).toBe(true);

    // Unified Sale containing both Store Product & Aarat Crop
    expect(
      saveSaleSchema.safeParse({
        isoDate: '2026-12-28',
        customerCode: 'CUS-001',
        items: [
          { itemSource: 'store', productCode: 'PRD-001', qty: 5, unit: 'Bag', rate: 4650 },
          { itemSource: 'aarat', commodityCode: 'CMD-101', qty: 80, unit: 'Mann', rate: 4300 },
        ],
        shippingFee: 1500,
        receivedAmount: 200000,
        status: 'Posted',
      }).success,
    ).toBe(true);

    // Reject invalid unit on Aarat crop sale line
    expect(
      saveSaleSchema.safeParse({
        isoDate: '2026-12-28',
        isWalkIn: true,
        items: [{ itemSource: 'aarat', commodityCode: 'CMD-101', qty: 10, unit: 'Bag', rate: 4000 }],
      }).success,
    ).toBe(false);

    // Farmer sale (Store / Aarat items taken by an Aarat Farmer)
    expect(
      saveSaleSchema.safeParse({
        isoDate: '2026-12-29',
        buyerType: 'farmer',
        farmerCode: 'FRM-001',
        items: [
          { itemSource: 'store', productCode: 'PRD-001', qty: 3, unit: 'Bag', rate: 4650 },
        ],
        receivedAmount: 2000,
        status: 'Posted',
      }).success,
    ).toBe(true);

    // Reject Farmer sale missing farmerCode
    expect(
      saveSaleSchema.safeParse({
        isoDate: '2026-12-29',
        buyerType: 'farmer',
        items: [
          { itemSource: 'store', productCode: 'PRD-001', qty: 1, unit: 'Bag', rate: 4650 },
        ],
      }).success,
    ).toBe(false);

    // Cash-only issuance to Farmer from Sale form (0 items + cashGiven > 0)
    expect(
      saveSaleSchema.safeParse({
        isoDate: '2026-12-30',
        buyerType: 'farmer',
        farmerCode: 'FRM-001',
        items: [],
        cashGiven: 15000,
        cashGivenNotes: 'Wheat harvest advance',
        status: 'Posted',
      }).success,
    ).toBe(true);

    // Customer sale with items + cash given together
    expect(
      saveSaleSchema.safeParse({
        isoDate: '2026-12-30',
        buyerType: 'customer',
        customerCode: 'CUS-001',
        items: [{ itemSource: 'store', productCode: 'PRD-001', qty: 2, unit: 'Bag', rate: 4650 }],
        cashGiven: 3000,
        cashGivenNotes: 'Urgent diesel expense',
        status: 'Posted',
      }).success,
    ).toBe(true);

    // Reject cashGiven on Walk-in sale (requires Khata account)
    expect(
      saveSaleSchema.safeParse({
        isoDate: '2026-12-30',
        buyerType: 'walkin',
        items: [],
        cashGiven: 1000,
      }).success,
    ).toBe(false);
  });

  it('validates Branch Management creation, transfers/requests, and payments', () => {
    expect(
      createBranchSchema.safeParse({
        name: 'Chak 18 Outlet',
        managerName: 'Muhammad Zubair',
        phone: '0300-5551234',
        address: 'Chak 18 SB, Sargodha',
        openingBalanceType: 'receivable',
        openingBalance: 25000,
      }).success,
    ).toBe(true);

    expect(
      createBranchTransferSchema.safeParse({
        date: '2026-12-30',
        fulfillNow: true,
        items: [{ productCode: 'PRD-001', qty: 10, rate: 4500 }],
        reason: 'Customer urgent order at Main Store',
      }).success,
    ).toBe(true);

    expect(
      createBranchTransferSchema.safeParse({
        date: '2026-12-30',
        fulfillNow: false,
        items: [],
      }).success,
    ).toBe(false);

    expect(
      branchPaymentSchema.safeParse({
        amount: 30000,
        date: '2026-12-30',
        method: 'Bank Transfer',
        reference: 'HBL-442',
      }).success,
    ).toBe(true);
  });
});
