import { describe, expect, it } from 'vitest';
import { purchasePaymentSchema, savePurchaseSchema } from '../../src/modules/store/purchases/purchases.schema.js';
import { computeStoreSaleSummary } from '../../src/modules/store/sales/sales.service.js';
import { isoDateSchema, resolveDocumentIsoDate } from '../../src/shared/types/common.js';

describe('Frontend-backend compatibility normalization & invariants', () => {
  it('accepts both YYYY-MM-DD and DD MMM YYYY calendar dates and rejects invalid dates', () => {
    expect(isoDateSchema.parse('2026-12-05')).toBe('2026-12-05');
    expect(isoDateSchema.parse('03 Dec 2026')).toBe('2026-12-03');
    expect(isoDateSchema.parse('5 Jan 2026')).toBe('2026-01-05');

    expect(isoDateSchema.safeParse('31 Feb 2026').success).toBe(false);
    expect(isoDateSchema.safeParse('2026-13-01').success).toBe(false);
    expect(isoDateSchema.safeParse('not-a-date').success).toBe(false);

    expect(
      purchasePaymentSchema.parse({
        amount: 5000,
        date: '03 Dec 2026',
        method: 'Cash',
        reference: 'PAY-1',
      }).date,
    ).toBe('2026-12-03');

    expect(resolveDocumentIsoDate(undefined, '03 Dec 2026')).toBe('2026-12-03');
  });

  it('allows negative otherCharges on Store purchases representing net discount', () => {
    const parsed = savePurchaseSchema.safeParse({
      supplierCode: 'SUP-001',
      items: [{ productCode: 'PRD-101', qty: 10, rate: 4500 }],
      otherCharges: -1500,
      paidAmount: 0,
      status: 'Posted',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.otherCharges).toBe(-1500);
    }
  });

  it('computes Option A Store Sale totals without double-subtracting line discounts', () => {
    // Case 1: SaleFormPage sends subtotal = gross (2000) and discount = lineDiscount (100) + overallDiscount (50) = 150
    const frontendResult = computeStoreSaleSummary({
      grossLines: ['2000.00'],
      lineDiscounts: ['100.00'],
      clientDiscount: 150,
      clientSubtotalHint: 2000,
    });
    expect(frontendResult).toEqual({
      subtotalStr: '2000.00',
      discountStr: '150.00',
      shippingFeeStr: '0.00',
      goodsTotalStr: '1850.00',
      cashGivenStr: '0.00',
      totalAmountStr: '1850.00',
    });

    // Case 2: Direct API caller omits subtotal and passes extra overall discount (50) alongside lineDiscount (100)
    const directApiResult = computeStoreSaleSummary({
      grossLines: ['2000.00'],
      lineDiscounts: ['100.00'],
      clientDiscount: 50,
    });
    expect(directApiResult).toEqual({
      subtotalStr: '2000.00',
      discountStr: '150.00',
      shippingFeeStr: '0.00',
      goodsTotalStr: '1850.00',
      cashGivenStr: '0.00',
      totalAmountStr: '1850.00',
    });

    // Case 3: Includes shippingFee and cashGiven cleanly in totalAmountStr while keeping goodsTotalStr separate
    const withCashGivenResult = computeStoreSaleSummary({
      grossLines: ['2000.00'],
      lineDiscounts: ['0.00'],
      clientDiscount: 0,
      shippingFee: 250,
      cashGiven: 5000,
    });
    expect(withCashGivenResult).toEqual({
      subtotalStr: '2000.00',
      discountStr: '0.00',
      shippingFeeStr: '250.00',
      goodsTotalStr: '2250.00',
      cashGivenStr: '5000.00',
      totalAmountStr: '7250.00',
    });

    // Case 3: Rejects total discount exceeding gross subtotal
    expect(() =>
      computeStoreSaleSummary({
        grossLines: ['1000.00'],
        lineDiscounts: ['100.00'],
        clientDiscount: 1200,
        clientSubtotalHint: 1000,
      }),
    ).toThrow(/exceed/i);
  });
});
