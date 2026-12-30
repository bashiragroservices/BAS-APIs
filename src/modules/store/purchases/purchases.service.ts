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
  reconcileWeightedAverageCostAfterEdit,
  revertWeightedAverageCost,
  subMoney,
  sumMoney,
  toDbMoney,
  toDbQty,
  toMoneyNumber,
  toQtyNumber,
} from '../../../shared/money/money.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
import {
  paginateArray,
  type PageSizeLimit,
  type PaginatedResult,
} from '../../../shared/pagination/pagination.js';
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
  PurchaseListSummary,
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

  async list(options?: {
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<PurchaseRecordDto[]> {
    const { headers, itemsByPurchaseId, paymentsByPurchaseId } = await this.repo.list(options);
    return headers.map((h) =>
      toPurchaseDto(
        h,
        itemsByPurchaseId.get(h.id) ?? [],
        paymentsByPurchaseId.get(h.id) ?? [],
      ),
    );
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    supplier?: string | undefined;
    paymentStatus?: string | undefined;
    status?: string | undefined;
    sortBy?: 'default' | 'total-desc' | 'remaining-desc' | undefined;
  }): Promise<PaginatedResult<PurchaseRecordDto, PurchaseListSummary>> {
    const all = await this.list();
    const active = all.filter((p) => p.status !== 'Reversed');
    const totalSum = active.reduce((s, p) => s + p.totalAmount, 0);
    const paidSum = active.reduce((s, p) => s + p.paidAmount, 0);

    const summary: PurchaseListSummary = {
      total: totalSum,
      paid: paidSum,
      remaining: Math.max(0, totalSum - paidSum),
      count: all.length,
      suppliers: Array.from(new Set(all.map((p) => p.supplierName))),
    };

    const getPayStatus = (p: PurchaseRecordDto) => {
      const rem = Math.max(0, p.totalAmount - p.paidAmount);
      if (p.paidAmount === 0) return 'Unpaid';
      if (rem === 0) return 'Paid';
      return 'Partially Paid';
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const sup = options.supplier ?? 'all';
    const payFilter = options.paymentStatus ?? 'all';
    const stFilter = options.status ?? 'all';

    let filtered = all.filter((p) => {
      const pStatus = getPayStatus(p);
      const okQ =
        !q || p.id.toLowerCase().includes(q) || p.supplierName.toLowerCase().includes(q);
      const okSup = sup === 'all' || p.supplierName === sup;
      const okPay = payFilter === 'all' || pStatus === payFilter;
      const okSt =
        stFilter === 'all' ||
        (stFilter === 'Cancelled / Reversed' ? p.status === 'Reversed' : p.status === stFilter);
      return okQ && okSup && okPay && okSt;
    });

    if (options.sortBy === 'total-desc') {
      filtered = [...filtered].sort((a, b) => b.totalAmount - a.totalAmount);
    } else if (options.sortBy === 'remaining-desc') {
      filtered = [...filtered].sort(
        (a, b) => b.totalAmount - b.paidAmount - (a.totalAmount - a.paidAmount),
      );
    }

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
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
      if (existing.status === 'Reversed') {
        throw new ConflictError(
          `Purchase ${existing.purchaseNo} is Reversed and cannot be edited.`,
        );
      }
      if (existing.status === 'Posted') {
        return this.editPostedPurchase(tx, txPurchasesRepo, existing, input, actor);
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

  private async editPostedPurchase(
    tx: DbExecutor,
    txPurchasesRepo: DrizzlePurchasesRepository,
    existing: StoredPurchaseHeader,
    input: SavePurchaseInput,
    actor: { userId: string; userName: string },
  ): Promise<PurchaseRecordDto> {
    if (input.status === 'Draft') {
      throw new ConflictError(
        `Posted purchase ${existing.purchaseNo} cannot be changed back to Draft. Reverse or delete it instead.`,
      );
    }

    const txSuppliersRepo = new DrizzleSuppliersRepository(tx);
    const txProductsRepo = new DrizzleProductsRepository(tx);

    const supplierLookup = await txSuppliersRepo.findByCodeOrName(input.supplierCode);
    if (!supplierLookup) {
      throw new NotFoundError(`Supplier "${input.supplierCode}" not found.`);
    }
    const newSupplier = await txSuppliersRepo.findByIdForUpdate(supplierLookup.id);
    if (!newSupplier) {
      throw new NotFoundError('Supplier not found.');
    }
    if (newSupplier.status !== 'Active') {
      throw new ConflictError(`Supplier ${newSupplier.code} is Inactive and cannot receive posted purchases.`);
    }

    const supplierChanged = newSupplier.id !== existing.supplierId;
    if (supplierChanged && parseDecimal(existing.paidAmount).gt(0)) {
      throw new ConflictError(
        `Cannot change supplier on ${existing.purchaseNo} because payments (PKR ${existing.paidAmount}) are already recorded.`,
      );
    }

    const oldItems = await txPurchasesRepo.listItemsByPurchaseId(existing.id);
    const allCodes = [
      ...oldItems.map((i) => i.productCode.trim().toUpperCase()),
      ...input.items.map((i) => i.productCode.trim().toUpperCase()),
    ];
    const lockedProducts = await txProductsRepo.findByCodesForUpdate(allCodes);
    const productByCode = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productByCode.set(p.code.toUpperCase(), p);
    }

    const oldAgg = new Map<string, { qty: ReturnType<typeof parseDecimal>; value: ReturnType<typeof parseDecimal> }>();
    for (const item of oldItems) {
      const code = item.productCode.toUpperCase();
      const prev = oldAgg.get(code) ?? { qty: parseDecimal(0), value: parseDecimal(0) };
      oldAgg.set(code, {
        qty: prev.qty.plus(parseDecimal(item.qty)),
        value: prev.value.plus(mulMoney(item.qty, item.rate)),
      });
    }

    const computedItems: SavePurchaseItemData[] = [];
    const lineTotals: string[] = [];
    const newAgg = new Map<string, { qty: ReturnType<typeof parseDecimal>; value: ReturnType<typeof parseDecimal> }>();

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
      const lineTotalStr = toDbMoney(mulMoney(qtyStr, rateStr));
      lineTotals.push(lineTotalStr);

      const prev = newAgg.get(code) ?? { qty: parseDecimal(0), value: parseDecimal(0) };
      newAgg.set(code, {
        qty: prev.qty.plus(parseDecimal(qtyStr)),
        value: prev.value.plus(parseDecimal(lineTotalStr)),
      });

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

    if (totalAmountDec.lt(parseDecimal(existing.paidAmount))) {
      throw new ConflictError(
        `Purchase total (PKR ${totalAmountStr}) cannot be less than already paid amount (PKR ${existing.paidAmount}).`,
      );
    }

    const allUniqueCodes = [...new Set([...oldAgg.keys(), ...newAgg.keys()])];
    for (const code of allUniqueCodes) {
      const prod = productByCode.get(code);
      if (!prod) continue;
      const oldQty = oldAgg.get(code)?.qty ?? parseDecimal(0);
      const newQty = newAgg.get(code)?.qty ?? parseDecimal(0);
      const finalQty = parseDecimal(prod.availableQty).minus(oldQty).plus(newQty);
      if (finalQty.lt(0)) {
        throw new ConflictError(
          `Cannot edit purchase ${existing.purchaseNo}: stock for ${code} would drop below zero because existing stock has already been sold or adjusted.`,
        );
      }
    }

    const oldSupplier = supplierChanged
      ? await txSuppliersRepo.findByIdForUpdate(existing.supplierId)
      : newSupplier;
    if (!oldSupplier) {
      throw new NotFoundError('Original supplier not found.');
    }

    const deltaAmount = totalAmountDec.minus(parseDecimal(existing.totalAmount));
    if (supplierChanged) {
      if (compareDecimal(existing.totalAmount, oldSupplier.currentBalance) > 0) {
        throw new ConflictError(
          `Cannot reassign supplier on ${existing.purchaseNo}: original supplier balance is lower than the purchase total.`,
        );
      }
    } else if (!deltaAmount.isZero()) {
      const candidateBal = addMoney(oldSupplier.currentBalance, deltaAmount);
      if (candidateBal.lt(0)) {
        throw new ConflictError(
          `Cannot edit purchase ${existing.purchaseNo}: resulting supplier payable balance cannot be negative.`,
        );
      }
    }

    // Apply product stock & weighted average reconciliation
    for (const code of allUniqueCodes) {
      const prod = productByCode.get(code);
      if (!prod) continue;
      const oldEntry = oldAgg.get(code);
      const newEntry = newAgg.get(code);
      const oldQty = oldEntry?.qty ?? parseDecimal(0);
      const newQty = newEntry?.qty ?? parseDecimal(0);
      const oldAvg = oldQty.gt(0) && oldEntry ? oldEntry.value.div(oldQty) : parseDecimal(0);
      const newAvg = newQty.gt(0) && newEntry ? newEntry.value.div(newQty) : parseDecimal(0);

      const finalQty = parseDecimal(prod.availableQty).minus(oldQty).plus(newQty);
      const finalQtyStr = toDbQty(finalQty);
      const nextAvgPriceStr = toDbMoney(
        reconcileWeightedAverageCostAfterEdit(
          prod.availableQty,
          prod.purchasePrice,
          oldQty,
          oldAvg,
          newQty,
          newAvg,
        ),
      );

      await txProductsRepo.updateStockAndPurchasePrice(prod.id, finalQtyStr, nextAvgPriceStr);

      const qtyDiff = newQty.minus(oldQty);
      if (!qtyDiff.isZero()) {
        const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo,
          productId: prod.id,
          productCode: prod.code,
          movementDate: purchaseDate,
          referenceNo: existing.purchaseNo,
          type: 'Adjustment',
          partyOrDescription: `Purchase edited — ${newSupplier.name}`,
          qtyIn: qtyDiff.gt(0) ? toDbQty(qtyDiff) : '0.000',
          qtyOut: qtyDiff.lt(0) ? toDbQty(qtyDiff.abs()) : '0.000',
          balanceAfter: finalQtyStr,
          createdByUserId: actor.userId,
        });
      }
    }

    // Update header & items (preserving paidAmount & original postedAt)
    const saved = await txPurchasesRepo.replaceDraftHeaderAndItems(
      existing.id,
      {
        purchaseDate,
        supplierId: newSupplier.id,
        supplierCode: newSupplier.code,
        supplierName: newSupplier.name,
        supplierPhone: newSupplier.phone,
        itemsCount: computedItems.length,
        subtotal: subtotalStr,
        otherCharges: otherChargesStr,
        totalAmount: totalAmountStr,
        paidAmount: existing.paidAmount,
        status: 'Posted',
        notes: input.notes ?? null,
        postedAt: existing.postedAt ?? new Date(),
      },
      computedItems,
    );

    const txTime = new Date(`${purchaseDate}T12:00:00Z`);
    if (supplierChanged) {
      const nextOldBal = toDbMoney(subMoney(oldSupplier.currentBalance, existing.totalAmount));
      await txSuppliersRepo.createKhataEntry({
        supplierId: oldSupplier.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Reversal',
        description: `Purchase ${existing.purchaseNo} reassigned to ${newSupplier.name}`,
        debit: existing.totalAmount,
        credit: '0.00',
        runningBalance: nextOldBal,
        method: null,
        recordedByName: actor.userName,
      });
      await txSuppliersRepo.updateBalanceAndLastTx(oldSupplier.id, nextOldBal, txTime);

      const nextNewBal = toDbMoney(addMoney(newSupplier.currentBalance, totalAmountStr));
      await txSuppliersRepo.createKhataEntry({
        supplierId: newSupplier.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Purchase',
        description: `Store purchase ${existing.purchaseNo} (${String(computedItems.length)} items)`,
        debit: '0.00',
        credit: totalAmountStr,
        runningBalance: nextNewBal,
        method: null,
        recordedByName: actor.userName,
      });
      await txSuppliersRepo.updateBalanceAndLastTx(newSupplier.id, nextNewBal, txTime);
    } else if (!deltaAmount.isZero()) {
      const nextBal = toDbMoney(addMoney(oldSupplier.currentBalance, deltaAmount));
      await txSuppliersRepo.createKhataEntry({
        supplierId: oldSupplier.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Adjustment',
        description: `Edited purchase ${existing.purchaseNo} (total ${existing.totalAmount} -> ${totalAmountStr})`,
        debit: deltaAmount.lt(0) ? toDbMoney(deltaAmount.abs()) : '0.00',
        credit: deltaAmount.gt(0) ? toDbMoney(deltaAmount) : '0.00',
        runningBalance: nextBal,
        method: null,
        recordedByName: actor.userName,
      });
      await txSuppliersRepo.updateBalanceAndLastTx(oldSupplier.id, nextBal, txTime);
    }

    const payments = await txPurchasesRepo.listPaymentsByPurchaseId(saved.header.id);
    return toPurchaseDto(saved.header, saved.items, payments);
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

  async deletePurchase(
    idOrNo: string,
    actor: { userId: string; userName: string },
  ): Promise<{ deletedId: string }> {
    return this.repo.withTransaction(async (tx, txPurchasesRepo) => {
      const header = await txPurchasesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Purchase record not found.');
      }

      if (header.status === 'Draft') {
        await txPurchasesRepo.deleteById(header.id);
        return { deletedId: header.purchaseNo };
      }

      const items = await txPurchasesRepo.listItemsByPurchaseId(header.id);
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const txSuppliersRepo = new DrizzleSuppliersRepository(tx);

      const supplier = await txSuppliersRepo.findByIdForUpdate(header.supplierId);
      if (!supplier) {
        throw new NotFoundError('Supplier not found.');
      }

      const productIds: string[] = [];
      if (header.status === 'Posted') {
        const lockedProducts = await txProductsRepo.findByCodesForUpdate(
          items.map((item) => item.productCode),
        );
        const productByCode = new Map<string, StoredProduct>();
        for (const p of lockedProducts) {
          productByCode.set(p.code.toUpperCase(), p);
        }

        const aggByCode = new Map<string, { qty: ReturnType<typeof parseDecimal>; value: ReturnType<typeof parseDecimal> }>();
        for (const item of items) {
          const code = item.productCode.toUpperCase();
          const prev = aggByCode.get(code) ?? { qty: parseDecimal(0), value: parseDecimal(0) };
          aggByCode.set(code, {
            qty: prev.qty.plus(parseDecimal(item.qty)),
            value: prev.value.plus(mulMoney(item.qty, item.rate)),
          });
        }

        for (const [code, agg] of aggByCode.entries()) {
          const prod = productByCode.get(code);
          if (!prod || parseDecimal(prod.availableQty).lt(agg.qty)) {
            throw new ConflictError(
              `Cannot delete purchase ${header.purchaseNo}: stock for ${code} has already been consumed or adjusted.`,
            );
          }
          productIds.push(prod.id);
        }

        const unpaidAmount = subMoney(header.totalAmount, header.paidAmount);

        for (const [code, agg] of aggByCode.entries()) {
          const prod = productByCode.get(code);
          if (!prod) continue;
          const nextQtyStr = toDbQty(parseDecimal(prod.availableQty).minus(agg.qty));
          const avgRemovedRate = agg.qty.gt(0) ? agg.value.div(agg.qty) : parseDecimal(0);
          const nextPriceStr = toDbMoney(
            revertWeightedAverageCost(prod.availableQty, prod.purchasePrice, agg.qty, avgRemovedRate),
          );
          await txProductsRepo.updateStockAndPurchasePrice(prod.id, nextQtyStr, nextPriceStr);
        }

        const nextSupplierBal = toDbMoney(subMoney(supplier.currentBalance, unpaidAmount));
        await txSuppliersRepo.updateBalanceAndLastTx(supplier.id, nextSupplierBal, new Date());
      } else {
        // Reversed: check if payments were recorded prior to reversal and revert paidAmount if any
        const lockedProducts = await txProductsRepo.findByCodesForUpdate(
          items.map((item) => item.productCode),
        );
        for (const p of lockedProducts) productIds.push(p.id);
      }

      const deletedPayRefs = await txSuppliersRepo.deletePaymentsByPurchaseId(header.id);
      const removedMovements = await txProductsRepo.tryDeleteMovementsByReference(
        productIds,
        header.purchaseNo,
      );
      if (!removedMovements && header.status === 'Posted') {
        const todayIso = toIsoDate(new Date());
        for (const item of items) {
          const prod = await txProductsRepo.findByCodeForUpdate(item.productCode);
          if (!prod) continue;
          const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
          await txProductsRepo.createMovement({
            movementNo,
            productId: prod.id,
            productCode: prod.code,
            movementDate: todayIso,
            referenceNo: header.purchaseNo,
            type: 'Reversal',
            partyOrDescription: `Deleted purchase ${header.purchaseNo}`,
            qtyIn: '0.000',
            qtyOut: item.qty,
            balanceAfter: prod.availableQty,
            createdByUserId: actor.userId,
          });
        }
      }

      await txSuppliersRepo.deleteKhataEntriesForDocument(
        supplier.id,
        header.purchaseNo,
        deletedPayRefs,
      );
      await txPurchasesRepo.deleteById(header.id);

      return { deletedId: header.purchaseNo };
    });
  }
}

export const defaultPurchasesService = new PurchasesService();
