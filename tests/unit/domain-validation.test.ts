import { describe, expect, it } from 'vitest';
import { adjustCommoditySchema, saveCommoditySchema } from '../../src/modules/aarat/commodities/commodities.schema.js';
import { saveAaratPurchaseSchema } from '../../src/modules/aarat/purchases/aaratPurchases.schema.js';
import { saveAaratSaleSchema } from '../../src/modules/aarat/sales/aaratSales.schema.js';
import {
  receiveCustomerPaymentSchema,
  updateCustomerSchema,
} from '../../src/modules/store/customers/customers.schema.js';
import { adjustStockSchema, createProductSchema } from '../../src/modules/store/products/products.schema.js';
import { savePurchaseSchema } from '../../src/modules/store/purchases/purchases.schema.js';
import { saveSaleSchema } from '../../src/modules/store/sales/sales.schema.js';
import { updateSupplierSchema } from '../../src/modules/store/suppliers/suppliers.schema.js';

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
        availableQty: 10,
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
        availMann: 20,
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
});
