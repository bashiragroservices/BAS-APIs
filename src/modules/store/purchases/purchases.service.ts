import type { DbExecutor } from '../../../core/database/db.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors/AppError.js';
import {
  addMoney,
  calculateWeightedAverageCost,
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
import { DrizzleProductsRepository } from '../products/products.repository.js';
import type { StoredProduct } from '../products/products.types.js';
import { DrizzleSuppliersRepository } from '../suppliers/suppliers.repository.js';
import {
  defaultPurchasesRepository,
  DrizzlePurchasesRepository,
  type SavePurchaseItemData,
} from './purchases.repository.js';
import type {
  PurchasePaymentInput,
  SavePurchaseInput,
} from './purchases.schema.js';
import type {
  PurchaseItemDto,
  PurchasePaymentDto,
  PurchaseRecordDto,
  StoredPurchaseHeader,
  StoredPurchaseItem,
  StoredPurchasePayment,
} from './purchases.types.js';

function mapPurchaseItemDto(item: StoredPurchaseItem): PurchaseItemDto {
  return {
    id: item.id,
    productCode: item.productCode,
    productName: item.productName,
    category: item.category,
    packing: item.packing,
    unit: item.unit,
    qty: toQtyNumber(item.qty),
    rate: toMoneyNumber(item.rate),
    lineTotal: toMoneyNumber(item.lineTotal),
  };
}

function mapPurchasePaymentDto(payment: StoredPurchasePayment): PurchasePaymentDto {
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

function toPurchaseDto(
  header: StoredPurchaseHeader,
  items: StoredPurchaseItem[],
  payments: StoredPurchasePayment[],
): PurchaseRecordDto {
  return {
    id: header.purchaseNo,
    date: formatDisplayDate(header.purchaseDate),
    isoDate: header.purchaseDate,
    supplierCode: header.supplierCode,
    supplierName: header.supplierName,
    supplierPhone: header.supplierPhone,
    itemsCount: header.itemsCount,
    items: items.map(mapPurchaseItemDto),
    subtotal: toMoneyNumber(header.subtotal),
    otherCharges: toMoneyNumber(header.otherCharges),
    totalAmount: toMoneyNumber(header.totalAmount),
    paidAmount: toMoneyNumber(header.paidAmount),
    status: header.status,
    ...(header.notes ? { notes: header.notes } : {}),
    payments: payments.map(mapPurchasePaymentDto),
  };
}

export class PurchasesService {
  private readonly repo: DrizzlePurchasesRepository;

  constructor(repo: DrizzlePurchasesRepository = defaultPurchasesRepository) {
    this.repo = repo;
  }

  async list(options?: { limit?: number; offset?: number }): Promise<PurchaseRecordDto[]> {
    const { headers, itemsByPurchaseId, paymentsByPurchaseId } = await this.repo.list(options);
    return headers.map((h) =>
      toPurchaseDto(
        h,
        itemsByPurchaseId.get(h.id) ?? [],
        paymentsByPurchaseId.get(h.id) ?? [],
      ),
    );
  }

  async getById(idOrNo: string): Promise<PurchaseRecordDto> {
    const found = await this.repo.findByIdOrNo(idOrNo);
    if (!found) {
      throw new NotFoundError('Purchase record not found.');
    }
    return toPurchaseDto(found.header, found.items, found.payments);
  }

  async create(
    input: SavePurchaseInput,
    actor: { userId: string; userName: string },
  ): Promise<PurchaseRecordDto> {
    return this.repo.withTransaction(async (tx, txPurchasesRepo) => {
      const purchaseNo = await nextDocumentSequence(tx, 'PUR', { padLength: 4 });
      return this.persistAndMaybePost(tx, txPurchasesRepo, null, purchaseNo, input, actor);
    });
  }

  async updateDraftOrPost(
    idOrNo: string,
    input: SavePurchaseInput,
    actor: { userId: string; userName: string },
  ): Promise<PurchaseRecordDto> {
    return this.repo.withTransaction(async (tx, txPurchasesRepo) => {
      const existing = await txPurchasesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!existing) {
        throw new NotFoundError('Purchase record not found.');
      }
      if (existing.status !== 'Draft') {
        throw new ConflictError(
          `Purchase ${existing.purchaseNo} is ${existing.status} and cannot be edited. Reverse and create a replacement document instead.`,
        );
      }

      return this.persistAndMaybePost(
        tx,
        txPurchasesRepo,
        existing.id,
        existing.purchaseNo,
        input,
        actor,
      );
    });
  }

  private async persistAndMaybePost(
    tx: DbExecutor,
    txPurchasesRepo: DrizzlePurchasesRepository,
    existingPurchaseId: string | null,
    purchaseNo: string,
    input: SavePurchaseInput,
    actor: { userId: string; userName: string },
  ): Promise<PurchaseRecordDto> {
    const txSuppliersRepo = new DrizzleSuppliersRepository(tx);
    const txProductsRepo = new DrizzleProductsRepository(tx);

    const supplierLookup = await txSuppliersRepo.findByCodeOrName(input.supplierCode);
    if (!supplierLookup) {
      throw new NotFoundError(`Supplier "${input.supplierCode}" not found.`);
    }
    const supplier = await txSuppliersRepo.findByIdForUpdate(supplierLookup.id);
    if (!supplier) {
      throw new NotFoundError('Supplier not found.');
    }
    if (input.status === 'Posted' && supplier.status !== 'Active') {
      throw new ConflictError(`Supplier ${supplier.code} is Inactive and cannot receive posted purchases.`);
    }

    const requestedCodes = input.items.map((item) => item.productCode.trim().toUpperCase());
    const lockedProducts = await txProductsRepo.findByCodesForUpdate(requestedCodes);
    const productByCode = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productByCode.set(p.code.toUpperCase(), p);
    }

    const computedItems: SavePurchaseItemData[] = [];
    const lineTotals: string[] = [];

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
      const lineTotalStr = toDbMoney(mulMoney(qtyStr, rateStr));

      lineTotals.push(lineTotalStr);
      computedItems.push({
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        category: product.category,
        packing: product.packing,
        unit: product.unit,
        qty: qtyStr,
        rate: rateStr,
        lineTotal: lineTotalStr,
      });
    }

    const purchaseDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const subtotalStr = toDbMoney(sumMoney(lineTotals));
    const otherChargesStr = toDbMoney(input.otherCharges, 'otherCharges');
    const totalAmountDec = addMoney(subtotalStr, otherChargesStr);
    if (totalAmountDec.lt(0)) {
      throw new ValidationError(
        `Net discount in otherCharges (${otherChargesStr}) cannot exceed purchase subtotal (${subtotalStr}).`,
      );
    }
    const totalAmountStr = toDbMoney(totalAmountDec);

    if (input.status === 'Draft') {
      const draftHeaderData = {
        purchaseDate,
        supplierId: supplier.id,
        supplierCode: supplier.code,
        supplierName: supplier.name,
        supplierPhone: supplier.phone,
        itemsCount: computedItems.length,
        subtotal: subtotalStr,
        otherCharges: otherChargesStr,
        totalAmount: totalAmountStr,
        paidAmount: '0.00',
        status: 'Draft' as const,
        notes: input.notes ?? null,
        postedAt: null,
      };

      const saved =
        existingPurchaseId === null
          ? await txPurchasesRepo.createHeaderAndItems(
              { ...draftHeaderData, purchaseNo, createdByUserId: actor.userId },
              computedItems,
            )
          : await txPurchasesRepo.replaceDraftHeaderAndItems(
              existingPurchaseId,
              draftHeaderData,
              computedItems,
            );

      return toPurchaseDto(saved.header, saved.items, []);
    }

    // Status === 'Posted': atomic stock + weighted average cost + supplier Khata posting
    const paidAmountStr = toDbMoney(input.paidAmount, 'paidAmount');
    if (compareDecimal(paidAmountStr, totalAmountStr) > 0) {
      throw new ValidationError(
        `Paid amount (PKR ${paidAmountStr}) cannot exceed purchase total (PKR ${totalAmountStr}).`,
      );
    }

    const now = new Date();
    const postedHeaderData = {
      purchaseDate,
      supplierId: supplier.id,
      supplierCode: supplier.code,
      supplierName: supplier.name,
      supplierPhone: supplier.phone,
      itemsCount: computedItems.length,
      subtotal: subtotalStr,
      otherCharges: otherChargesStr,
      totalAmount: totalAmountStr,
      paidAmount: paidAmountStr,
      status: 'Posted' as const,
      notes: input.notes ?? null,
      postedAt: now,
    };

    const saved =
      existingPurchaseId === null
        ? await txPurchasesRepo.createHeaderAndItems(
            { ...postedHeaderData, purchaseNo, createdByUserId: actor.userId },
            computedItems,
          )
        : await txPurchasesRepo.replaceDraftHeaderAndItems(
            existingPurchaseId,
            postedHeaderData,
            computedItems,
          );

    // Apply stock increases & weighted average purchase price sequentially per line
    for (const item of computedItems) {
      const currentProduct = productByCode.get(item.productCode.toUpperCase());
      if (!currentProduct) continue;

      const nextQtyDec = parseDecimal(currentProduct.availableQty).plus(parseDecimal(item.qty));
      const nextQtyStr = toDbQty(nextQtyDec);
      const nextAvgPriceStr = toDbMoney(
        calculateWeightedAverageCost(
          currentProduct.availableQty,
          currentProduct.purchasePrice,
          item.qty,
          item.rate,
        ),
      );

      const updatedProduct = await txProductsRepo.updateStockAndPurchasePrice(
        currentProduct.id,
        nextQtyStr,
        nextAvgPriceStr,
      );
      productByCode.set(updatedProduct.code.toUpperCase(), updatedProduct);

      const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
      await txProductsRepo.createMovement({
        movementNo,
        productId: currentProduct.id,
        productCode: currentProduct.code,
        movementDate: purchaseDate,
        referenceNo: purchaseNo,
        type: 'Purchase',
        partyOrDescription: supplier.name,
        qtyIn: item.qty,
        qtyOut: '0.000',
        balanceAfter: nextQtyStr,
        createdByUserId: actor.userId,
      });
    }

    // Supplier Khata credit for full bill
    const balanceAfterBill = toDbMoney(addMoney(supplier.currentBalance, totalAmountStr));
    await txSuppliersRepo.createKhataEntry({
      supplierId: supplier.id,
      entryDate: purchaseDate,
      referenceNo: purchaseNo,
      entryType: 'Purchase',
      description: `Store purchase ${purchaseNo} (${String(computedItems.length)} items)`,
      debit: '0.00',
      credit: totalAmountStr,
      runningBalance: balanceAfterBill,
      method: null,
      recordedByName: actor.userName,
    });

    let finalSupplierBalance = balanceAfterBill;

    // Optional immediate payment
    if (compareDecimal(paidAmountStr, 0) > 0) {
      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.paymentReference || paymentNo;
      finalSupplierBalance = toDbMoney(subMoney(balanceAfterBill, paidAmountStr));

      await txSuppliersRepo.createPayment({
        paymentNo,
        supplierId: supplier.id,
        purchaseId: saved.header.id,
        paymentDate: purchaseDate,
        amount: paidAmountStr,
        method: input.paymentMethod,
        reference: ref,
        notes: `Initial payment for ${purchaseNo}`,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      await txSuppliersRepo.createKhataEntry({
        supplierId: supplier.id,
        entryDate: purchaseDate,
        referenceNo: ref,
        entryType: 'Payment',
        description: `Payment against ${purchaseNo} via ${input.paymentMethod}`,
        debit: paidAmountStr,
        credit: '0.00',
        runningBalance: finalSupplierBalance,
        method: input.paymentMethod,
        recordedByName: actor.userName,
      });
    }

    await txSuppliersRepo.updateBalanceAndLastTx(
      supplier.id,
      finalSupplierBalance,
      new Date(`${purchaseDate}T12:00:00Z`),
    );

    const payments = await txPurchasesRepo.listPaymentsByPurchaseId(saved.header.id);
    return toPurchaseDto(saved.header, saved.items, payments);
  }

  async makePayment(
    idOrNo: string,
    input: PurchasePaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<PurchaseRecordDto> {
    const amountStr = toDbMoney(input.amount, 'amount');

    return this.repo.withTransaction(async (tx, txPurchasesRepo) => {
      const header = await txPurchasesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Purchase record not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(`Payments can only be recorded for Posted purchases (current: ${header.status}).`);
      }

      const remainingOnBill = subMoney(header.totalAmount, header.paidAmount);
      if (compareDecimal(amountStr, remainingOnBill) > 0) {
        throw new ConflictError(
          `Payment of PKR ${amountStr} exceeds remaining bill balance of PKR ${toDbMoney(remainingOnBill)}.`,
        );
      }

      const txSuppliersRepo = new DrizzleSuppliersRepository(tx);
      const supplier = await txSuppliersRepo.findByIdForUpdate(header.supplierId);
      if (!supplier) {
        throw new NotFoundError('Supplier not found.');
      }
      if (compareDecimal(amountStr, supplier.currentBalance) > 0) {
        throw new ConflictError('Payment exceeds current supplier payable balance.');
      }

      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.reference || paymentNo;

      await txSuppliersRepo.createPayment({
        paymentNo,
        supplierId: supplier.id,
        purchaseId: header.id,
        paymentDate: input.date,
        amount: amountStr,
        method: input.method,
        reference: ref,
        notes: input.notes ?? null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      const nextPaidStr = toDbMoney(addMoney(header.paidAmount, amountStr));
      const updatedHeader = await txPurchasesRepo.updatePaidAmount(header.id, nextPaidStr);

      const nextSupplierBal = toDbMoney(subMoney(supplier.currentBalance, amountStr));
      await txSuppliersRepo.createKhataEntry({
        supplierId: supplier.id,
        entryDate: input.date,
        referenceNo: ref,
        entryType: 'Payment',
        description: `Payment against ${header.purchaseNo} via ${input.method}`,
        debit: amountStr,
        credit: '0.00',
        runningBalance: nextSupplierBal,
        method: input.method,
        recordedByName: actor.userName,
      });

      await txSuppliersRepo.updateBalanceAndLastTx(
        supplier.id,
        nextSupplierBal,
        new Date(`${input.date}T12:00:00Z`),
      );

      const [items, payments] = await Promise.all([
        txPurchasesRepo.listItemsByPurchaseId(header.id),
        txPurchasesRepo.listPaymentsByPurchaseId(header.id),
      ]);

      return toPurchaseDto(updatedHeader, items, payments);
    });
  }

  async reverse(
    idOrNo: string,
    reason: string,
    actor: { userId: string; userName: string },
  ): Promise<PurchaseRecordDto> {
    return this.repo.withTransaction(async (tx, txPurchasesRepo) => {
      const header = await txPurchasesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Purchase record not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(`Only Posted purchases can be reversed (current: ${header.status}).`);
      }

      const items = await txPurchasesRepo.listItemsByPurchaseId(header.id);
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const txSuppliersRepo = new DrizzleSuppliersRepository(tx);

      const supplier = await txSuppliersRepo.findByIdForUpdate(header.supplierId);
      if (!supplier) {
        throw new NotFoundError('Supplier not found.');
      }

      const lockedProducts = await txProductsRepo.findByCodesForUpdate(
        items.map((item) => item.productCode),
      );
      const productByCode = new Map<string, StoredProduct>();
      for (const p of lockedProducts) {
        productByCode.set(p.code.toUpperCase(), p);
      }

      // Check cumulative stock per product before mutating
      const qtyByCode = new Map<string, ReturnType<typeof parseDecimal>>();
      for (const item of items) {
        const key = item.productCode.toUpperCase();
        const prev = qtyByCode.get(key) ?? parseDecimal(0);
        qtyByCode.set(key, prev.plus(parseDecimal(item.qty)));
      }
      for (const [code, requiredQty] of qtyByCode.entries()) {
        const prod = productByCode.get(code);
        if (!prod || parseDecimal(prod.availableQty).lt(requiredQty)) {
          throw new ConflictError(
            `Cannot reverse purchase ${header.purchaseNo}: stock for ${code} has already been consumed or adjusted.`,
          );
        }
      }

      const unpaidAmount = subMoney(header.totalAmount, header.paidAmount);
      if (compareDecimal(unpaidAmount, supplier.currentBalance) > 0) {
        throw new ConflictError(
          `Cannot reverse ${header.purchaseNo}: supplier payable balance is lower than the unpaid invoice amount.`,
        );
      }

      const todayIso = toIsoDate(new Date());
      for (const item of items) {
        const prod = productByCode.get(item.productCode.toUpperCase());
        if (!prod) continue;
        const nextQtyStr = toDbQty(parseDecimal(prod.availableQty).minus(parseDecimal(item.qty)));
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
          referenceNo: header.purchaseNo,
          type: 'Reversal',
          partyOrDescription: `Reversal of ${header.purchaseNo}: ${reason}`,
          qtyIn: '0.000',
          qtyOut: item.qty,
          balanceAfter: nextQtyStr,
          createdByUserId: actor.userId,
        });
      }

      if (compareDecimal(unpaidAmount, 0) > 0) {
        const unpaidStr = toDbMoney(unpaidAmount);
        const nextSupplierBal = toDbMoney(subMoney(supplier.currentBalance, unpaidStr));
        await txSuppliersRepo.createKhataEntry({
          supplierId: supplier.id,
          entryDate: todayIso,
          referenceNo: header.purchaseNo,
          entryType: 'Reversal',
          description: `Reversal of purchase ${header.purchaseNo}: ${reason}`,
          debit: unpaidStr,
          credit: '0.00',
          runningBalance: nextSupplierBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txSuppliersRepo.updateBalanceAndLastTx(supplier.id, nextSupplierBal, new Date());
      }

      const reversedHeader = await txPurchasesRepo.markReversed(header.id, reason, new Date());
      const payments = await txPurchasesRepo.listPaymentsByPurchaseId(header.id);
      return toPurchaseDto(reversedHeader, items, payments);
    });
  }
}

export const defaultPurchasesService = new PurchasesService();
