import type { DbExecutor } from '../../../core/database/db.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors/AppError.js';
import {
  addMoney,
  compareDecimal,
  mulMoney,
  parseDecimal,
  subMoney,
  sumMoney,
  toDbMoney,
  toDbQty,
  toMoneyNumber,
  toQtyNumber,
} from '../../../shared/money/money.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
import { formatDisplayDate, resolveDocumentIsoDate, toIsoDate } from '../../../shared/types/common.js';
import { DrizzleCustomersRepository } from '../customers/customers.repository.js';
import type { StoredCustomer } from '../customers/customers.types.js';
import { DrizzleProductsRepository } from '../products/products.repository.js';
import type { StoredProduct } from '../products/products.types.js';
import {
  defaultSalesRepository,
  DrizzleSalesRepository,
  type SaveSaleItemData,
} from './sales.repository.js';
import type { SalePaymentInput, SaveSaleInput } from './sales.schema.js';
import type {
  SaleItemDto,
  SalePaymentDto,
  SaleRecordDto,
  StoredSaleHeader,
  StoredSaleItem,
  StoredSalePayment,
} from './sales.types.js';

function mapSaleItemDto(item: StoredSaleItem): SaleItemDto {
  return {
    id: item.id,
    productCode: item.productCode,
    productName: item.productName,
    category: item.category,
    packing: item.packing,
    unit: item.unit,
    qty: toQtyNumber(item.qty),
    rate: toMoneyNumber(item.rate),
    discount: toMoneyNumber(item.discount),
    lineTotal: toMoneyNumber(item.lineTotal),
  };
}

function mapSalePaymentDto(payment: StoredSalePayment): SalePaymentDto {
  return {
    id: payment.paymentNo,
    date: formatDisplayDate(payment.paymentDate),
    reference: payment.reference,
    method: payment.method,
    amount: toMoneyNumber(payment.amount),
    recordedBy: payment.recordedByName,
    ...(payment.notes ? { notes: payment.notes } : {}),
  };
}

function toSaleDto(
  header: StoredSaleHeader,
  items: StoredSaleItem[],
  payments: StoredSalePayment[],
): SaleRecordDto {
  return {
    id: header.saleNo,
    date: formatDisplayDate(header.saleDate),
    isoDate: header.saleDate,
    isWalkIn: header.isWalkIn,
    customerCode: header.customerCode,
    customerName: header.customerName,
    customerPhone: header.customerPhone,
    itemsCount: header.itemsCount,
    items: items.map(mapSaleItemDto),
    subtotal: toMoneyNumber(header.subtotal),
    discount: toMoneyNumber(header.discount),
    shippingFee: toMoneyNumber(header.shippingFee),
    totalAmount: toMoneyNumber(header.totalAmount),
    advanceApplied: toMoneyNumber(header.advanceApplied),
    receivedAmount: toMoneyNumber(header.receivedAmount),
    status: header.status,
    ...(header.dispatchRef ? { dispatchRef: header.dispatchRef } : {}),
    ...(header.notes ? { notes: header.notes } : {}),
    payments: payments.map(mapSalePaymentDto),
  };
}

export function computeStoreSaleSummary(params: {
  grossLines: string[];
  lineDiscounts: string[];
  clientDiscount: number;
  clientSubtotalHint?: number | undefined;
  shippingFee?: number | undefined;
}): { subtotalStr: string; discountStr: string; shippingFeeStr: string; totalAmountStr: string } {
  const grossSubtotalDec = sumMoney(params.grossLines);
  const sumLineDiscountsDec = sumMoney(params.lineDiscounts);
  const inputDiscountStr = toDbMoney(params.clientDiscount, 'discount');
  const inputDiscountDec = parseDecimal(inputDiscountStr);
  const shippingFeeStr = toDbMoney(params.shippingFee ?? 0, 'shippingFee');

  let combinedDiscountDec: ReturnType<typeof parseDecimal>;

  if (params.clientSubtotalHint !== undefined) {
    const hintStr = toDbMoney(params.clientSubtotalHint, 'subtotal');
    const hintDec = parseDecimal(hintStr);
    const matchesGross = hintDec.minus(grossSubtotalDec).abs().lte(1);

    if (matchesGross) {
      // Frontend SaleFormPage sends subtotal = sum(qty * rate) and discount = lineDiscounts + overallDiscount.
      if (inputDiscountDec.lt(sumLineDiscountsDec)) {
        throw new ValidationError(
          `Header discount (PKR ${inputDiscountStr}) cannot be less than sum of line discounts (PKR ${toDbMoney(sumLineDiscountsDec)}).`,
        );
      }
      combinedDiscountDec = inputDiscountDec;
    } else {
      // Caller sent net subtotal hint alongside overall extra discount.
      combinedDiscountDec = addMoney(sumLineDiscountsDec, inputDiscountDec);
    }
  } else {
    // Direct API caller without subtotal hint: treat discount as overall invoice discount on top of line discounts.
    combinedDiscountDec = addMoney(sumLineDiscountsDec, inputDiscountDec);
  }

  if (combinedDiscountDec.gt(grossSubtotalDec)) {
    throw new ValidationError(
      `Total discount (PKR ${toDbMoney(combinedDiscountDec)}) cannot exceed gross subtotal (PKR ${toDbMoney(grossSubtotalDec)}).`,
    );
  }

  const netBeforeShipping = subMoney(grossSubtotalDec, combinedDiscountDec);
  return {
    subtotalStr: toDbMoney(grossSubtotalDec),
    discountStr: toDbMoney(combinedDiscountDec),
    shippingFeeStr,
    totalAmountStr: toDbMoney(addMoney(netBeforeShipping, shippingFeeStr)),
  };
}

async function resolveSaleCustomer(
  txCustomersRepo: DrizzleCustomersRepository,
  input: SaveSaleInput,
  requireActive: boolean,
): Promise<{
  customer: StoredCustomer | null;
  customerCode: string;
  customerName: string;
  customerPhone: string;
}> {
  if (input.isWalkIn) {
    return {
      customer: null,
      customerCode: 'WALK-IN',
      customerName: input.customerName.trim() || 'Walk-in Customer',
      customerPhone: input.customerPhone.trim(),
    };
  }
  const code = input.customerCode;
  const customerLookup = await txCustomersRepo.findByCodeOrName(code);
  if (!customerLookup) {
    throw new NotFoundError(`Customer "${code}" not found.`);
  }
  const customer = await txCustomersRepo.findByIdForUpdate(customerLookup.id);
  if (!customer) {
    throw new NotFoundError('Customer not found.');
  }
  if (requireActive && customer.status !== 'Active') {
    throw new ConflictError(`Customer ${customer.code} is Inactive.`);
  }
  return {
    customer,
    customerCode: customer.code,
    customerName: customer.name,
    customerPhone: customer.phone,
  };
}

export class SalesService {
  private readonly repo: DrizzleSalesRepository;

  constructor(repo: DrizzleSalesRepository = defaultSalesRepository) {
    this.repo = repo;
  }

  async list(options?: { limit?: number; offset?: number }): Promise<SaleRecordDto[]> {
    const { headers, itemsBySaleId, paymentsBySaleId } = await this.repo.list(options);
    return headers.map((h) =>
      toSaleDto(h, itemsBySaleId.get(h.id) ?? [], paymentsBySaleId.get(h.id) ?? []),
    );
  }

  async getById(idOrNo: string): Promise<SaleRecordDto> {
    const found = await this.repo.findByIdOrNo(idOrNo);
    if (!found) {
      throw new NotFoundError('Sale invoice not found.');
    }
    return toSaleDto(found.header, found.items, found.payments);
  }

  async create(
    input: SaveSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const saleNo = await nextDocumentSequence(tx, 'INV', { padLength: 4 });
      return this.persistAndMaybePost(tx, txSalesRepo, null, saleNo, input, actor);
    });
  }

  async updateDraftOrPost(
    idOrNo: string,
    input: SaveSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const existing = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!existing) {
        throw new NotFoundError('Sale invoice not found.');
      }
      if (existing.status === 'Reversed') {
        throw new ConflictError(`Sale ${existing.saleNo} is Reversed and cannot be edited.`);
      }
      if (existing.status === 'Posted') {
        return this.editPostedSale(tx, txSalesRepo, existing, input, actor);
      }

      return this.persistAndMaybePost(tx, txSalesRepo, existing.id, existing.saleNo, input, actor);
    });
  }

  private async editPostedSale(
    tx: DbExecutor,
    txSalesRepo: DrizzleSalesRepository,
    existing: StoredSaleHeader,
    input: SaveSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    if (input.status === 'Draft') {
      throw new ConflictError(
        `Posted sale ${existing.saleNo} cannot be changed back to Draft. Reverse or delete it instead.`,
      );
    }

    const txCustomersRepo = new DrizzleCustomersRepository(tx);
    const txProductsRepo = new DrizzleProductsRepository(tx);

    const {
      customer: newCustomer,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
    } = await resolveSaleCustomer(txCustomersRepo, input, true);

    const customerChanged = (newCustomer?.id ?? null) !== (existing.customerId ?? null);
    if (customerChanged && parseDecimal(existing.receivedAmount).gt(0)) {
      throw new ConflictError(
        `Cannot change customer on ${existing.saleNo} because payments (PKR ${existing.receivedAmount}) are already recorded.`,
      );
    }

    const oldItems = await txSalesRepo.listItemsBySaleId(existing.id);
    const allCodes = [
      ...oldItems.map((i) => i.productCode.trim().toUpperCase()),
      ...input.items.map((i) => i.productCode.trim().toUpperCase()),
    ];
    const lockedProducts = await txProductsRepo.findByCodesForUpdate(allCodes);
    const productByCode = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productByCode.set(p.code.toUpperCase(), p);
    }

    const oldQtyByCode = new Map<string, ReturnType<typeof parseDecimal>>();
    for (const item of oldItems) {
      const code = item.productCode.toUpperCase();
      oldQtyByCode.set(code, (oldQtyByCode.get(code) ?? parseDecimal(0)).plus(parseDecimal(item.qty)));
    }

    const computedItems: SaveSaleItemData[] = [];
    const grossLineTotals: string[] = [];
    const lineDiscounts: string[] = [];
    const newQtyByCode = new Map<string, ReturnType<typeof parseDecimal>>();

    for (const line of input.items) {
      const code = line.productCode.trim().toUpperCase();
      const product = productByCode.get(code);
      if (!product) {
        throw new NotFoundError(`Product "${line.productCode}" not found.`);
      }
      if (product.status !== 'Active') {
        throw new ConflictError(`Product "${product.code}" is Inactive.`);
      }

      const qtyStr = toDbQty(line.qty, 'qty');
      const rateStr = toDbMoney(line.rate, 'rate');
      const lineDiscountStr = toDbMoney(line.discount, 'lineDiscount');
      const grossLine = mulMoney(qtyStr, rateStr);
      if (compareDecimal(lineDiscountStr, grossLine) > 0) {
        throw new ValidationError(`Discount for ${product.code} cannot exceed gross line amount.`);
      }

      const grossLineStr = toDbMoney(grossLine);
      const lineTotalStr = toDbMoney(subMoney(grossLineStr, lineDiscountStr));
      grossLineTotals.push(grossLineStr);
      lineDiscounts.push(lineDiscountStr);
      newQtyByCode.set(code, (newQtyByCode.get(code) ?? parseDecimal(0)).plus(parseDecimal(qtyStr)));

      computedItems.push({
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        category: product.category,
        packing: product.packing,
        unit: product.unit,
        qty: qtyStr,
        rate: rateStr,
        discount: lineDiscountStr,
        lineTotal: lineTotalStr,
      });
    }

    const saleDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const {
      subtotalStr,
      discountStr: headerDiscountStr,
      shippingFeeStr,
      totalAmountStr,
    } = computeStoreSaleSummary({
      grossLines: grossLineTotals,
      lineDiscounts,
      clientDiscount: input.discount,
      clientSubtotalHint: input.subtotal,
      shippingFee: input.shippingFee,
    });

    if (parseDecimal(totalAmountStr).lt(parseDecimal(existing.receivedAmount))) {
      throw new ConflictError(
        `Sale total (PKR ${totalAmountStr}) cannot be less than already received amount (PKR ${existing.receivedAmount}).`,
      );
    }

    const allUniqueCodes = [...new Set([...oldQtyByCode.keys(), ...newQtyByCode.keys()])];
    for (const code of allUniqueCodes) {
      const prod = productByCode.get(code);
      if (!prod) continue;
      const oldQty = oldQtyByCode.get(code) ?? parseDecimal(0);
      const newQty = newQtyByCode.get(code) ?? parseDecimal(0);
      const availableAfter = parseDecimal(prod.availableQty).plus(oldQty).minus(newQty);
      if (availableAfter.lt(0)) {
        throw new ConflictError(
          `Insufficient stock for ${code}. Available including existing invoice: ${toDbQty(parseDecimal(prod.availableQty).plus(oldQty))}, required: ${toDbQty(newQty)}.`,
        );
      }
    }

    const oldCustomer = customerChanged
      ? existing.customerId
        ? await txCustomersRepo.findByIdForUpdate(existing.customerId)
        : null
      : newCustomer;
    if (customerChanged && existing.customerId && !oldCustomer) {
      throw new NotFoundError('Original customer not found.');
    }

    const deltaAmount = parseDecimal(totalAmountStr).minus(parseDecimal(existing.totalAmount));

    // Reconcile stock quantities and append adjustment movement rows
    for (const code of allUniqueCodes) {
      const prod = productByCode.get(code);
      if (!prod) continue;
      const oldQty = oldQtyByCode.get(code) ?? parseDecimal(0);
      const newQty = newQtyByCode.get(code) ?? parseDecimal(0);
      const finalQtyStr = toDbQty(parseDecimal(prod.availableQty).plus(oldQty).minus(newQty));
      await txProductsRepo.updateStockAndPurchasePrice(prod.id, finalQtyStr, prod.purchasePrice);

      const stockDelta = oldQty.minus(newQty); // + means returned to stock, - means additional sold
      if (!stockDelta.isZero()) {
        const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo,
          productId: prod.id,
          productCode: prod.code,
          movementDate: saleDate,
          referenceNo: existing.saleNo,
          type: 'Adjustment',
          partyOrDescription: `Sale edited — ${partyName}`,
          qtyIn: stockDelta.gt(0) ? toDbQty(stockDelta) : '0.000',
          qtyOut: stockDelta.lt(0) ? toDbQty(stockDelta.abs()) : '0.000',
          balanceAfter: finalQtyStr,
          createdByUserId: actor.userId,
        });
      }
    }

    const saved = await txSalesRepo.replaceDraftHeaderAndItems(
      existing.id,
      {
        saleDate,
        isWalkIn: input.isWalkIn,
        customerId: newCustomer?.id ?? null,
        customerCode: partyCode,
        customerName: partyName,
        customerPhone: partyPhone,
        itemsCount: computedItems.length,
        subtotal: subtotalStr,
        discount: headerDiscountStr,
        shippingFee: shippingFeeStr,
        totalAmount: totalAmountStr,
        advanceApplied: existing.advanceApplied,
        receivedAmount: existing.receivedAmount,
        status: 'Posted',
        dispatchRef: input.dispatchRef ?? null,
        notes: input.notes ?? null,
        postedAt: existing.postedAt ?? new Date(),
      },
      computedItems,
    );

    const txTime = new Date(`${saleDate}T12:00:00Z`);
    if (customerChanged) {
      if (oldCustomer) {
        const nextOldBal = toDbMoney(subMoney(oldCustomer.storeBalance, existing.totalAmount));
        await txCustomersRepo.createStoreKhataEntry({
          customerId: oldCustomer.id,
          entryDate: saleDate,
          referenceNo: existing.saleNo,
          entryType: 'Reversal',
          description: `Sale ${existing.saleNo} reassigned to ${partyName}`,
          debit: '0.00',
          credit: existing.totalAmount,
          runningBalance: nextOldBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txCustomersRepo.updateStoreBalance(oldCustomer.id, nextOldBal, txTime);
      }

      if (newCustomer) {
        const nextNewBal = toDbMoney(addMoney(newCustomer.storeBalance, totalAmountStr));
        await txCustomersRepo.createStoreKhataEntry({
          customerId: newCustomer.id,
          entryDate: saleDate,
          referenceNo: existing.saleNo,
          entryType: 'Sale',
          description: `Store sale ${existing.saleNo} (${String(computedItems.length)} items)`,
          debit: totalAmountStr,
          credit: '0.00',
          runningBalance: nextNewBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txCustomersRepo.updateStoreBalance(newCustomer.id, nextNewBal, txTime);
      }
    } else if (oldCustomer && !deltaAmount.isZero()) {
      const nextBal = toDbMoney(addMoney(oldCustomer.storeBalance, deltaAmount));
      await txCustomersRepo.createStoreKhataEntry({
        customerId: oldCustomer.id,
        entryDate: saleDate,
        referenceNo: existing.saleNo,
        entryType: 'Adjustment',
        description: `Edited sale ${existing.saleNo} (total ${existing.totalAmount} -> ${totalAmountStr})`,
        debit: deltaAmount.gt(0) ? toDbMoney(deltaAmount) : '0.00',
        credit: deltaAmount.lt(0) ? toDbMoney(deltaAmount.abs()) : '0.00',
        runningBalance: nextBal,
        method: null,
        recordedByName: actor.userName,
      });
      await txCustomersRepo.updateStoreBalance(oldCustomer.id, nextBal, txTime);
    }

    const payments = await txSalesRepo.listPaymentsBySaleId(saved.header.id);
    return toSaleDto(saved.header, saved.items, payments);
  }

  private async persistAndMaybePost(
    tx: DbExecutor,
    txSalesRepo: DrizzleSalesRepository,
    existingSaleId: string | null,
    saleNo: string,
    input: SaveSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    const txCustomersRepo = new DrizzleCustomersRepository(tx);
    const txProductsRepo = new DrizzleProductsRepository(tx);

    const {
      customer,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
    } = await resolveSaleCustomer(txCustomersRepo, input, input.status === 'Posted');

    const requestedCodes = input.items.map((item) => item.productCode.trim().toUpperCase());
    const lockedProducts = await txProductsRepo.findByCodesForUpdate(requestedCodes);
    const productByCode = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productByCode.set(p.code.toUpperCase(), p);
    }

    const computedItems: SaveSaleItemData[] = [];
    const grossLineTotals: string[] = [];
    const lineDiscounts: string[] = [];
    const requiredByCode = new Map<string, ReturnType<typeof parseDecimal>>();

    for (const line of input.items) {
      const code = line.productCode.trim().toUpperCase();
      const product = productByCode.get(code);
      if (!product) {
        throw new NotFoundError(`Product "${line.productCode}" not found.`);
      }
      if (input.status === 'Posted' && product.status !== 'Active') {
        throw new ConflictError(`Product "${product.code}" is Inactive.`);
      }

      const qtyStr = toDbQty(line.qty, 'qty');
      const rateStr = toDbMoney(line.rate, 'rate');
      const lineDiscountStr = toDbMoney(line.discount, 'lineDiscount');
      const grossLine = mulMoney(qtyStr, rateStr);

      if (compareDecimal(lineDiscountStr, grossLine) > 0) {
        throw new ValidationError(
          `Discount for ${product.code} cannot exceed gross line amount.`,
        );
      }

      const grossLineStr = toDbMoney(grossLine);
      const lineTotalStr = toDbMoney(subMoney(grossLineStr, lineDiscountStr));
      grossLineTotals.push(grossLineStr);
      lineDiscounts.push(lineDiscountStr);

      const prevReq = requiredByCode.get(code) ?? parseDecimal(0);
      requiredByCode.set(code, prevReq.plus(parseDecimal(qtyStr)));

      computedItems.push({
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        category: product.category,
        packing: product.packing,
        unit: product.unit,
        qty: qtyStr,
        rate: rateStr,
        discount: lineDiscountStr,
        lineTotal: lineTotalStr,
      });
    }

    const saleDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const {
      subtotalStr,
      discountStr: headerDiscountStr,
      shippingFeeStr,
      totalAmountStr,
    } = computeStoreSaleSummary({
      grossLines: grossLineTotals,
      lineDiscounts,
      clientDiscount: input.discount,
      clientSubtotalHint: input.subtotal,
      shippingFee: input.shippingFee,
    });

    if (input.status === 'Draft') {
      const draftData = {
        saleDate,
        isWalkIn: input.isWalkIn,
        customerId: customer?.id ?? null,
        customerCode: partyCode,
        customerName: partyName,
        customerPhone: partyPhone,
        itemsCount: computedItems.length,
        subtotal: subtotalStr,
        discount: headerDiscountStr,
        shippingFee: shippingFeeStr,
        totalAmount: totalAmountStr,
        advanceApplied: '0.00',
        receivedAmount: '0.00',
        status: 'Draft' as const,
        dispatchRef: input.dispatchRef ?? null,
        notes: input.notes ?? null,
        postedAt: null,
      };

      const saved =
        existingSaleId === null
          ? await txSalesRepo.createHeaderAndItems(
              { ...draftData, saleNo, createdByUserId: actor.userId },
              computedItems,
            )
          : await txSalesRepo.replaceDraftHeaderAndItems(existingSaleId, draftData, computedItems);

      return toSaleDto(saved.header, saved.items, []);
    }

    // Status === 'Posted': validate stock availability before any mutation
    for (const [code, requiredQty] of requiredByCode.entries()) {
      const prod = productByCode.get(code);
      if (!prod || parseDecimal(prod.availableQty).lt(requiredQty)) {
        throw new ConflictError(
          `Insufficient stock for ${code}. Available: ${prod?.availableQty ?? '0.000'}, required: ${toDbQty(requiredQty)}.`,
        );
      }
    }

    const advanceAppliedStr = toDbMoney(input.advanceApplied, 'advanceApplied');
    if (input.isWalkIn && parseDecimal(advanceAppliedStr).gt(0)) {
      throw new ValidationError('Advance credit cannot be applied on a Walk-in Customer sale.');
    }
    const availableAdvanceDec =
      customer && parseDecimal(customer.storeBalance).lt(0)
        ? parseDecimal(customer.storeBalance).abs()
        : parseDecimal(0);
    if (parseDecimal(advanceAppliedStr).gt(availableAdvanceDec)) {
      throw new ConflictError(
        `Applied advance credit (PKR ${advanceAppliedStr}) exceeds available Store advance credit (PKR ${toDbMoney(availableAdvanceDec)}).`,
      );
    }

    const cashNowStr = toDbMoney(input.receivedAmount, 'receivedAmount');
    const totalSettledStr = toDbMoney(addMoney(advanceAppliedStr, cashNowStr));
    if (compareDecimal(totalSettledStr, totalAmountStr) > 0) {
      throw new ValidationError(
        `Applied advance + cash received (PKR ${totalSettledStr}) cannot exceed invoice total (PKR ${totalAmountStr}).`,
      );
    }

    const postedData = {
      saleDate,
      isWalkIn: input.isWalkIn,
      customerId: customer?.id ?? null,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
      itemsCount: computedItems.length,
      subtotal: subtotalStr,
      discount: headerDiscountStr,
      shippingFee: shippingFeeStr,
      totalAmount: totalAmountStr,
      advanceApplied: advanceAppliedStr,
      receivedAmount: totalSettledStr,
      status: 'Posted' as const,
      dispatchRef: input.dispatchRef ?? null,
      notes: input.notes ?? null,
      postedAt: new Date(),
    };

    const saved =
      existingSaleId === null
        ? await txSalesRepo.createHeaderAndItems(
            { ...postedData, saleNo, createdByUserId: actor.userId },
            computedItems,
          )
        : await txSalesRepo.replaceDraftHeaderAndItems(existingSaleId, postedData, computedItems);

    for (const item of computedItems) {
      const currentProduct = productByCode.get(item.productCode.toUpperCase());
      if (!currentProduct) continue;

      const nextQtyStr = toDbQty(
        parseDecimal(currentProduct.availableQty).minus(parseDecimal(item.qty)),
      );
      const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
        currentProduct.id,
        nextQtyStr,
        currentProduct.purchasePrice,
      );
      productByCode.set(updatedProd.code.toUpperCase(), updatedProd);

      const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
      await txProductsRepo.createMovement({
        movementNo,
        productId: currentProduct.id,
        productCode: currentProduct.code,
        movementDate: saleDate,
        referenceNo: saleNo,
        type: 'Sale',
        partyOrDescription: partyName,
        qtyIn: '0.000',
        qtyOut: item.qty,
        balanceAfter: nextQtyStr,
        createdByUserId: actor.userId,
      });
    }

    if (customer) {
      // Store customer Khata entry (Debit invoice total, Credit optional immediate payment)
      const balanceAfterInvoice = toDbMoney(addMoney(customer.storeBalance, totalAmountStr));
      await txCustomersRepo.createStoreKhataEntry({
        customerId: customer.id,
        entryDate: saleDate,
        referenceNo: saleNo,
        entryType: 'Sale',
        description: `Store sale ${saleNo} (${String(computedItems.length)} items)`,
        debit: totalAmountStr,
        credit: '0.00',
        runningBalance: balanceAfterInvoice,
        method: null,
        recordedByName: actor.userName,
      });

      let finalStoreBalance = balanceAfterInvoice;
      if (compareDecimal(cashNowStr, 0) > 0) {
        const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
        const ref = input.paymentReference || paymentNo;
        finalStoreBalance = toDbMoney(subMoney(balanceAfterInvoice, cashNowStr));

        await txCustomersRepo.createStorePayment({
          paymentNo,
          customerId: customer.id,
          saleId: saved.header.id,
          paymentDate: saleDate,
          amount: cashNowStr,
          method: input.paymentMethod,
          reference: ref,
          notes: `Initial receipt for ${saleNo}`,
          recordedByUserId: actor.userId,
          recordedByName: actor.userName,
        });

        await txCustomersRepo.createStoreKhataEntry({
          customerId: customer.id,
          entryDate: saleDate,
          referenceNo: ref,
          entryType: 'Payment',
          description: `Payment received for ${saleNo} via ${input.paymentMethod}`,
          debit: '0.00',
          credit: cashNowStr,
          runningBalance: finalStoreBalance,
          method: input.paymentMethod,
          recordedByName: actor.userName,
        });
      }

      await txCustomersRepo.updateStoreBalance(
        customer.id,
        finalStoreBalance,
        new Date(`${saleDate}T12:00:00Z`),
      );
    } else if (compareDecimal(cashNowStr, 0) > 0) {
      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.paymentReference || paymentNo;
      await txCustomersRepo.createStorePayment({
        paymentNo,
        customerId: null,
        saleId: saved.header.id,
        paymentDate: saleDate,
        amount: cashNowStr,
        method: input.paymentMethod,
        reference: ref,
        notes: `Walk-in receipt for ${saleNo}`,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });
    }

    const payments = await txSalesRepo.listPaymentsBySaleId(saved.header.id);
    return toSaleDto(saved.header, saved.items, payments);
  }

  async receivePayment(
    idOrNo: string,
    input: SalePaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    const amountStr = toDbMoney(input.amount, 'amount');

    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Sale invoice not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(
          `Payments can only be received for Posted invoices (current: ${header.status}).`,
        );
      }

      const remaining = subMoney(header.totalAmount, header.receivedAmount);
      if (compareDecimal(amountStr, remaining) > 0) {
        throw new ConflictError(
          `Payment of PKR ${amountStr} exceeds remaining invoice balance of PKR ${toDbMoney(remaining)}.`,
        );
      }

      const txCustomersRepo = new DrizzleCustomersRepository(tx);
      const customer = header.customerId
        ? await txCustomersRepo.findByIdForUpdate(header.customerId)
        : null;
      if (header.customerId && !customer) {
        throw new NotFoundError('Customer not found.');
      }

      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.reference || paymentNo;

      await txCustomersRepo.createStorePayment({
        paymentNo,
        customerId: customer?.id ?? null,
        saleId: header.id,
        paymentDate: input.date,
        amount: amountStr,
        method: input.method,
        reference: ref,
        notes: input.notes ?? null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      const nextReceived = toDbMoney(addMoney(header.receivedAmount, amountStr));
      const updatedHeader = await txSalesRepo.updateReceivedAmount(header.id, nextReceived);

      if (customer) {
        const nextCustBal = toDbMoney(subMoney(customer.storeBalance, amountStr));
        await txCustomersRepo.createStoreKhataEntry({
          customerId: customer.id,
          entryDate: input.date,
          referenceNo: ref,
          entryType: 'Payment',
          description: `Payment received for ${header.saleNo} via ${input.method}`,
          debit: '0.00',
          credit: amountStr,
          runningBalance: nextCustBal,
          method: input.method,
          recordedByName: actor.userName,
        });

        await txCustomersRepo.updateStoreBalance(
          customer.id,
          nextCustBal,
          new Date(`${input.date}T12:00:00Z`),
        );
      }

      const [items, payments] = await Promise.all([
        txSalesRepo.listItemsBySaleId(header.id),
        txSalesRepo.listPaymentsBySaleId(header.id),
      ]);

      return toSaleDto(updatedHeader, items, payments);
    });
  }

  async reverse(
    idOrNo: string,
    reason: string,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Sale invoice not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(`Only Posted invoices can be reversed (current: ${header.status}).`);
      }

      const items = await txSalesRepo.listItemsBySaleId(header.id);
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const txCustomersRepo = new DrizzleCustomersRepository(tx);

      const customer = header.customerId
        ? await txCustomersRepo.findByIdForUpdate(header.customerId)
        : null;
      if (header.customerId && !customer) {
        throw new NotFoundError('Customer not found.');
      }

      const unreceived = subMoney(header.totalAmount, header.receivedAmount);
      const creditToRestore = addMoney(unreceived, header.advanceApplied);

      const lockedProducts = await txProductsRepo.findByCodesForUpdate(
        items.map((i) => i.productCode),
      );
      const productByCode = new Map<string, StoredProduct>();
      for (const p of lockedProducts) {
        productByCode.set(p.code.toUpperCase(), p);
      }

      const todayIso = toIsoDate(new Date());
      for (const item of items) {
        const prod = productByCode.get(item.productCode.toUpperCase());
        if (!prod) continue;

        const nextQtyStr = toDbQty(parseDecimal(prod.availableQty).plus(parseDecimal(item.qty)));
        const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
          prod.id,
          nextQtyStr,
          prod.purchasePrice,
        );
        productByCode.set(updatedProd.code.toUpperCase(), updatedProd);

        const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo,
          productId: prod.id,
          productCode: prod.code,
          movementDate: todayIso,
          referenceNo: header.saleNo,
          type: 'Reversal',
          partyOrDescription: `Reversal of ${header.saleNo}: ${reason}`,
          qtyIn: item.qty,
          qtyOut: '0.000',
          balanceAfter: nextQtyStr,
          createdByUserId: actor.userId,
        });
      }

      if (customer && compareDecimal(creditToRestore, 0) > 0) {
        const creditStr = toDbMoney(creditToRestore);
        const nextCustBal = toDbMoney(subMoney(customer.storeBalance, creditStr));
        await txCustomersRepo.createStoreKhataEntry({
          customerId: customer.id,
          entryDate: todayIso,
          referenceNo: header.saleNo,
          entryType: 'Reversal',
          description: `Reversal of sale ${header.saleNo}: ${reason}`,
          debit: '0.00',
          credit: creditStr,
          runningBalance: nextCustBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txCustomersRepo.updateStoreBalance(customer.id, nextCustBal, new Date());
      }

      const reversedHeader = await txSalesRepo.markReversed(header.id, reason, new Date());
      const payments = await txSalesRepo.listPaymentsBySaleId(header.id);
      return toSaleDto(reversedHeader, items, payments);
    });
  }

  async deleteSale(
    idOrNo: string,
    actor: { userId: string; userName: string },
  ): Promise<{ deletedId: string }> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Sale invoice not found.');
      }

      if (header.status === 'Draft') {
        await txSalesRepo.deleteById(header.id);
        return { deletedId: header.saleNo };
      }

      const items = await txSalesRepo.listItemsBySaleId(header.id);
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const txCustomersRepo = new DrizzleCustomersRepository(tx);

      const customer = header.customerId
        ? await txCustomersRepo.findByIdForUpdate(header.customerId)
        : null;
      if (header.customerId && !customer) {
        throw new NotFoundError('Customer not found.');
      }

      const lockedProducts = await txProductsRepo.findByCodesForUpdate(
        items.map((i) => i.productCode),
      );
      const productByCode = new Map<string, StoredProduct>();
      const productIds: string[] = [];
      for (const p of lockedProducts) {
        productByCode.set(p.code.toUpperCase(), p);
        productIds.push(p.id);
      }

      const existingPayments = await txSalesRepo.listPaymentsBySaleId(header.id);
      const totalDeletedCash = sumMoney(existingPayments.map((p) => p.amount));

      if (header.status === 'Posted') {
        for (const item of items) {
          const prod = productByCode.get(item.productCode.toUpperCase());
          if (!prod) continue;
          const nextQtyStr = toDbQty(parseDecimal(prod.availableQty).plus(parseDecimal(item.qty)));
          const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
            prod.id,
            nextQtyStr,
            prod.purchasePrice,
          );
          productByCode.set(updatedProd.code.toUpperCase(), updatedProd);
        }

        if (customer) {
          const nextCustBal = toDbMoney(
            addMoney(subMoney(customer.storeBalance, header.totalAmount), totalDeletedCash),
          );
          await txCustomersRepo.updateStoreBalance(customer.id, nextCustBal, new Date());
        }
      }

      const deletedPayRefs = await txCustomersRepo.deleteStorePaymentsBySaleId(header.id);
      const removedMovements = await txProductsRepo.tryDeleteMovementsByReference(
        productIds,
        header.saleNo,
      );
      if (!removedMovements && header.status === 'Posted') {
        const todayIso = toIsoDate(new Date());
        for (const item of items) {
          const prod = productByCode.get(item.productCode.toUpperCase());
          if (!prod) continue;
          const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
          await txProductsRepo.createMovement({
            movementNo,
            productId: prod.id,
            productCode: prod.code,
            movementDate: todayIso,
            referenceNo: header.saleNo,
            type: 'Reversal',
            partyOrDescription: `Deleted sale ${header.saleNo}`,
            qtyIn: item.qty,
            qtyOut: '0.000',
            balanceAfter: prod.availableQty,
            createdByUserId: actor.userId,
          });
        }
      }

      if (customer) {
        await txCustomersRepo.deleteStoreKhataEntriesForDocument(
          customer.id,
          header.saleNo,
          deletedPayRefs,
        );
      }
      await txSalesRepo.deleteById(header.id);

      return { deletedId: header.saleNo };
    });
  }
}

export const defaultSalesService = new SalesService();
