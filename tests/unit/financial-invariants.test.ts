import { describe, expect, it } from 'vitest';
import {
  calculateAaratGrossAmount,
  calculateWeightedAverageCost,
  convertKgToMann,
  mulMoney,
  subMoney,
  sumMoney,
  toDbMann,
  toDbMoney,
} from '../../src/shared/money/money.js';

describe('Accounting & Mandi weight calculation invariants', () => {
  it('computes Aarat purchase weighbridge settlement without floating drift', () => {
    const grossKg = 4580;
    const bardanaKg = 60;
    const netKg = grossKg - bardanaKg; // 4520 kg
    const ratePer40Kg = 3950.5;
    const mann = convertKgToMann(netKg, 40); // 113.0000 Mann
    const grossAmount = calculateAaratGrossAmount(netKg, ratePer40Kg);
    const totalDeductions = sumMoney([1250.25, 340.75, 110.0]);
    const netPayable = subMoney(grossAmount, totalDeductions);

    expect(toDbMann(mann)).toBe('113.0000');
    expect(toDbMoney(grossAmount)).toBe('446406.50');
    expect(toDbMoney(totalDeductions)).toBe('1701.00');
    expect(toDbMoney(netPayable)).toBe('444705.50');
  });

  it('maintains store line item + weighted average accuracy', () => {
    const line1 = subMoney(mulMoney(17, '4625.35'), '125.00');
    const line2 = mulMoney('12.5', '1840.20');
    const subtotal = sumMoney([line1, line2]);

    expect(toDbMoney(line1)).toBe('78505.95');
    expect(toDbMoney(line2)).toBe('23002.50');
    expect(toDbMoney(subtotal)).toBe('101508.45');

    const updatedAvg = calculateWeightedAverageCost('30', '4400.00', '20', '4700.00');
    expect(toDbMoney(updatedAvg)).toBe('4520.00');
  });
});
