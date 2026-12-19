import { Decimal } from 'decimal.js';
import { ValidationError } from '../../core/errors/AppError.js';

export const MoneyDecimal = Decimal.clone({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DecimalInput = string | number | Decimal;

export function parseDecimal(value: DecimalInput, fieldName = 'amount'): Decimal {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new ValidationError(`${fieldName} must be a finite number.`);
  }
  try {
    const d = new MoneyDecimal(value);
    if (!d.isFinite()) {
      throw new ValidationError(`${fieldName} must be finite.`);
    }
    return d;
  } catch (error) {
    if (error instanceof ValidationError) {
      throw error;
    }
    throw new ValidationError(`${fieldName} is not a valid decimal number.`);
  }
}

export function formatFixed(value: DecimalInput, decimalPlaces: number, fieldName = 'value'): string {
  return parseDecimal(value, fieldName).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP).toFixed(decimalPlaces);
}

export function toDbMoney(value: DecimalInput, fieldName = 'amount'): string {
  return formatFixed(value, 2, fieldName);
}

export function toDbQty(value: DecimalInput, fieldName = 'quantity'): string {
  return formatFixed(value, 3, fieldName);
}

export function toDbWeight(value: DecimalInput, fieldName = 'weight'): string {
  return formatFixed(value, 3, fieldName);
}

export function toDbMann(value: DecimalInput, fieldName = 'mann'): string {
  return formatFixed(value, 4, fieldName);
}

export function toMoneyNumber(value: DecimalInput, fieldName = 'amount'): number {
  return Number(toDbMoney(value, fieldName));
}

export function toQtyNumber(value: DecimalInput, fieldName = 'quantity'): number {
  return Number(toDbQty(value, fieldName));
}

export function toMannNumber(value: DecimalInput, fieldName = 'mann'): number {
  return Number(toDbMann(value, fieldName));
}

export function addMoney(a: DecimalInput, b: DecimalInput): Decimal {
  return parseDecimal(a, 'left').plus(parseDecimal(b, 'right')).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function subMoney(a: DecimalInput, b: DecimalInput): Decimal {
  return parseDecimal(a, 'left').minus(parseDecimal(b, 'right')).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function mulMoney(a: DecimalInput, b: DecimalInput): Decimal {
  return parseDecimal(a, 'left').times(parseDecimal(b, 'right')).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function sumMoney(values: readonly DecimalInput[]): Decimal {
  let total = new MoneyDecimal(0);
  for (const val of values) {
    total = total.plus(parseDecimal(val, 'lineItem'));
  }
  return total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function compareDecimal(a: DecimalInput, b: DecimalInput): number {
  return parseDecimal(a, 'left').comparedTo(parseDecimal(b, 'right'));
}

export function calculateWeightedAverageCost(
  existingQty: DecimalInput,
  existingAvgCost: DecimalInput,
  incomingQty: DecimalInput,
  incomingUnitCost: DecimalInput,
): Decimal {
  const curQty = parseDecimal(existingQty, 'existingQty');
  const curAvg = parseDecimal(existingAvgCost, 'existingAvgCost');
  const addQty = parseDecimal(incomingQty, 'incomingQty');
  const addCost = parseDecimal(incomingUnitCost, 'incomingUnitCost');

  if (addQty.lte(0)) {
    throw new ValidationError('Incoming quantity must be positive for weighted average calculation.');
  }

  if (curQty.lte(0)) {
    return addCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  const totalQty = curQty.plus(addQty);
  const totalValue = curQty.times(curAvg).plus(addQty.times(addCost));
  return totalValue.div(totalQty).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function revertWeightedAverageCost(
  currentQty: DecimalInput,
  currentAvgCost: DecimalInput,
  removedQty: DecimalInput,
  removedUnitCost: DecimalInput,
): Decimal {
  const curQty = parseDecimal(currentQty, 'currentQty');
  const curAvg = parseDecimal(currentAvgCost, 'currentAvgCost');
  const remQty = parseDecimal(removedQty, 'removedQty');
  const remCost = parseDecimal(removedUnitCost, 'removedUnitCost');

  const remainingQty = curQty.minus(remQty);
  if (remainingQty.lte(0)) {
    return curAvg.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  const remainingValue = curQty.times(curAvg).minus(remQty.times(remCost));
  if (remainingValue.lt(0)) {
    return curAvg.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  return remainingValue.div(remainingQty).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function reconcileWeightedAverageCostAfterEdit(
  currentQty: DecimalInput,
  currentAvgCost: DecimalInput,
  oldQty: DecimalInput,
  oldUnitCost: DecimalInput,
  newQty: DecimalInput,
  newUnitCost: DecimalInput,
): Decimal {
  const curQty = parseDecimal(currentQty, 'currentQty');
  const remQty = parseDecimal(oldQty, 'oldQty');
  const addQty = parseDecimal(newQty, 'newQty');

  const preEditQty = curQty.minus(remQty);
  const preEditAvg =
    remQty.gt(0) && preEditQty.gt(0)
      ? revertWeightedAverageCost(curQty, currentAvgCost, remQty, oldUnitCost)
      : parseDecimal(currentAvgCost, 'currentAvgCost');

  if (addQty.lte(0)) {
    return preEditAvg.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  if (preEditQty.lte(0)) {
    return parseDecimal(newUnitCost, 'newUnitCost').toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  return calculateWeightedAverageCost(preEditQty, preEditAvg, addQty, newUnitCost);
}

export function convertKgToMann(weightKg: DecimalInput, kgPerMann: DecimalInput = 40): Decimal {
  const kg = parseDecimal(weightKg, 'weightKg');
  const perMann = parseDecimal(kgPerMann, 'kgPerMann');
  if (perMann.lte(0)) {
    throw new ValidationError('kgPerMann must be greater than zero.');
  }
  return kg.div(perMann).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}

export function convertMannToKg(mann: DecimalInput, kgPerMann: DecimalInput = 40): Decimal {
  const m = parseDecimal(mann, 'mann');
  const perMann = parseDecimal(kgPerMann, 'kgPerMann');
  if (perMann.lte(0)) {
    throw new ValidationError('kgPerMann must be greater than zero.');
  }
  return m.times(perMann).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function calculateAaratGrossAmount(netWeightKg: DecimalInput, ratePer40Kg: DecimalInput): Decimal {
  const net = parseDecimal(netWeightKg, 'netWeightKg');
  const rate = parseDecimal(ratePer40Kg, 'ratePer40Kg');
  return net.div(40).times(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}
