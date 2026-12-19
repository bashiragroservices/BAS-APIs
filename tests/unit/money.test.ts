import { describe, expect, it } from 'vitest';
import {
  addMoney,
  calculateAaratGrossAmount,
  calculateWeightedAverageCost,
  convertKgToMann,
  convertMannToKg,
  mulMoney,
  reconcileWeightedAverageCostAfterEdit,
  revertWeightedAverageCost,
  subMoney,
  sumMoney,
  toDbMann,
  toDbMoney,
  toDbWeight,
  toMoneyNumber,
} from '../../src/shared/money/money.js';

describe('Financial & decimal.js helpers', () => {
  it('avoids IEEE-754 floating point drift in currency math', () => {
    expect(toDbMoney(addMoney(0.1, 0.2))).toBe('0.30');
    expect(toDbMoney(subMoney(1000.1, 0.2))).toBe('999.90');
    expect(toDbMoney(mulMoney('3.335', 1))).toBe('3.34'); // ROUND_HALF_UP
    expect(toMoneyNumber(sumMoney(['12500.45', '499.55', '0.10']))).toBe(13000.1);
  });

  it('computes weighted average inventory cost deterministically', () => {
    // Existing: 100 units @ 5000 = 500,000; Incoming: 50 units @ 5600 = 280,000 -> 780,000 / 150 = 5200.00
    const avg = calculateWeightedAverageCost('100', '5000', '50', '5600');
    expect(toDbMoney(avg)).toBe('5200.00');

    // Fractional averaging rounds half-up cleanly
    const fractionalAvg = calculateWeightedAverageCost('1', '100', '2', '101');
    expect(toDbMoney(fractionalAvg)).toBe('100.67');

    // Zero or negative existing stock takes incoming cost cleanly
    expect(toDbMoney(calculateWeightedAverageCost('0', '9999', '10', '4250'))).toBe('4250.00');
  });

  it('converts between kg and 40kg Mann accurately and calculates Aarat gross amount', () => {
    expect(toDbMann(convertKgToMann(1000, 40))).toBe('25.0000');
    expect(toDbWeight(convertMannToKg(25, 40))).toBe('1000.000');
    expect(toDbMoney(calculateAaratGrossAmount('1860', '3920'))).toBe('182280.00');
  });

  it('rejects non-finite and invalid numeric inputs', () => {
    expect(() => toDbMoney(Number.NaN)).toThrow();
    expect(() => toDbMoney(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => toDbMoney('not-a-number')).toThrow();
  });

  it('reverts weighted average cost cleanly when a purchase is deleted or reversed', () => {
    // Reverse of earlier 100@5000 + 50@5600 = 150@5200 -> removing 50@5600 returns 5000.00
    expect(toDbMoney(revertWeightedAverageCost('150', '5200', '50', '5600'))).toBe('5000.00');
    // Removing entire stock falls back safely to current avg
    expect(toDbMoney(revertWeightedAverageCost('50', '5200', '50', '5600'))).toBe('5200.00');
  });

  it('reconciles weighted average cost cleanly after editing a posted purchase', () => {
    // 150@5200 had 50@5600 edited to 50@5900 -> (100*5000 + 50*5900) / 150 = 5300.00
    expect(
      toDbMoney(reconcileWeightedAverageCostAfterEdit('150', '5200', '50', '5600', '50', '5900')),
    ).toBe('5300.00');

    // Removing a line item (newQty = 0) restores pre-edit average 5000.00
    expect(
      toDbMoney(reconcileWeightedAverageCostAfterEdit('150', '5200', '50', '5600', '0', '0')),
    ).toBe('5000.00');

    // Adding an item when prior stock had 0 of that batch adopts the new unit cost
    expect(
      toDbMoney(reconcileWeightedAverageCostAfterEdit('0', '4000', '0', '0', '25', '4800')),
    ).toBe('4800.00');
  });
});
