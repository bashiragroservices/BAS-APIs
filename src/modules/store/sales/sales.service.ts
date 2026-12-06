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
    customerCode: header.customerCode,
    customerName: header.customerName,
    customerPhone: header.customerPhone,
    itemsCount: header.itemsCount,
    items: items.map(mapSaleItemDto),
    subtotal: toMoneyNumber(header.subtotal),
    discount: toMoneyNumber(header.discount),
    totalAmount: toMoneyNumber(header.totalAmount),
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
}): { subtotalStr: string; discountStr: string; totalAmountStr: string } {
  const grossSubtotalDec = sumMoney(params.grossLines);
  const sumLineDiscountsDec = sumMoney(params.lineDiscounts);
  const inputDiscountStr = toDbMoney(params.clientDiscount, 'discount');
  const inputDiscountDec = parseDecimal(inputDiscountStr);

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

  return {
    subtotalStr: toDbMoney(grossSubtotalDec),
    discountStr: toDbMoney(combinedDiscountDec),
    totalAmountStr: toDbMoney(subMoney(grossSubtotalDec, combinedDiscountDec)),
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
      if (existing.status !== 'Draft') {
        throw new ConflictError(
          `Sale ${existing.saleNo} is ${existing.status} and cannot be edited. Reverse and create a replacement invoice instead.`,
        );
      }

      return this.persistAndMaybePost(tx, txSalesRepo, existing.id, existing.saleNo, input, actor);
    });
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

    const customerLookup = await txCustomersRepo.findByCodeOrName(input.customerCode);
    if (!customerLookup) {
      throw new NotFoundError(`Customer "${input.customerCode}" not found.`);
    }
    const customer = await txCustomersRepo.findByIdForUpdate(customerLookup.id);
    if (!customer) {
      throw new NotFoundError('Customer not found.');
    }
    if (input.status === 'Posted' && customer.status !== 'Active') {
      throw new ConflictError(`Customer ${customer.code} is Inactive.`);
    }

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
    const { subtotalStr, discountStr: headerDiscountStr, totalAmountStr } =
      computeStoreSaleSummary({
        grossLines: grossLineTotals,
        lineDiscounts,
        clientDiscount: input.discount,
        clientSubtotalHint: input.subtotal,
      });

    if (input.status === 'Draft') {
      const draftData = {
        saleDate,
        customerId: customer.id,
        customerCode: customer.code,
        customerName: customer.name,
        customerPhone: customer.phone,
        itemsCount: computedItems.length,
        subtotal: subtotalStr,
        discount: headerDiscountStr,
        totalAmount: totalAmountStr,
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

    const receivedAmountStr = toDbMoney(input.receivedAmount, 'receivedAmount');
    if (compareDecimal(receivedAmountStr, totalAmountStr) > 0) {
      throw new ValidationError(
        `Received amount (PKR ${receivedAmountStr}) cannot exceed invoice total (PKR ${totalAmountStr}).`,
      );
    }

    const postedData = {
      saleDate,
      customerId: customer.id,
      customerCode: customer.code,
      customerName: customer.name,
      customerPhone: customer.phone,
      itemsCount: computedItems.length,
      subtotal: subtotalStr,
      discount: headerDiscountStr,
      totalAmount: totalAmountStr,
      receivedAmount: receivedAmountStr,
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
        partyOrDescription: customer.name,
        qtyIn: '0.000',
        qtyOut: item.qty,
        balanceAfter: nextQtyStr,
        createdByUserId: actor.userId,
      });
    }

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
    if (compareDecimal(receivedAmountStr, 0) > 0) {
      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.paymentReference || paymentNo;
      finalStoreBalance = toDbMoney(subMoney(balanceAfterInvoice, receivedAmountStr));

      await txCustomersRepo.createStorePayment({
        paymentNo,
        customerId: customer.id,
        saleId: saved.header.id,
        paymentDate: saleDate,
        amount: receivedAmountStr,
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
        credit: receivedAmountStr,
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
      const customer = await txCustomersRepo.findByIdForUpdate(header.customerId);
      if (!customer) {
        throw new NotFoundError('Customer not found.');
      }
      if (compareDecimal(amountStr, customer.storeBalance) > 0) {
        throw new ConflictError('Payment exceeds current Store customer receivable balance.');
      }

      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.reference || paymentNo;

      await txCustomersRepo.createStorePayment({
        paymentNo,
        customerId: customer.id,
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

      const customer = await txCustomersRepo.findByIdForUpdate(header.customerId);
      if (!customer) {
        throw new NotFoundError('Customer not found.');
      }

      const unreceived = subMoney(header.totalAmount, header.receivedAmount);
      if (compareDecimal(unreceived, customer.storeBalance) > 0) {
        throw new ConflictError(
          `Cannot reverse ${header.saleNo}: customer Store balance is lower than the unpaid invoice portion.`,
        );
      }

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

      if (compareDecimal(unreceived, 0) > 0) {
        const unreceivedStr = toDbMoney(unreceived);
        const nextCustBal = toDbMoney(subMoney(customer.storeBalance, unreceivedStr));
        await txCustomersRepo.createStoreKhataEntry({
          customerId: customer.id,
          entryDate: todayIso,
          referenceNo: header.saleNo,
          entryType: 'Reversal',
          description: `Reversal of sale ${header.saleNo}: ${reason}`,
          debit: '0.00',
          credit: unreceivedStr,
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
}

export const defaultSalesService = new SalesService();
