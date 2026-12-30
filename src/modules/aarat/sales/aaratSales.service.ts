import type { DbExecutor } from '../../../core/database/db.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors/AppError.js';
import {
  addMoney,
  compareDecimal,
  convertKgToMann,
  mulMoney,
  parseDecimal,
  subMoney,
  sumMoney,
  toDbMann,
  toDbMoney,
  toMannNumber,
  toMoneyNumber,
} from '../../../shared/money/money.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
import {
  paginateArray,
  type PageSizeLimit,
  type PaginatedResult,
} from '../../../shared/pagination/pagination.js';
import { formatDisplayDate, resolveDocumentIsoDate, toIsoDate } from '../../../shared/types/common.js';
import { DrizzleCustomersRepository } from '../../store/customers/customers.repository.js';
import type { StoredCustomer } from '../../store/customers/customers.types.js';
import { DrizzleCommoditiesRepository } from '../commodities/commodities.repository.js';
import type { AaratPaymentDto } from '../purchases/aaratPurchases.types.js';
import {
  defaultAaratSalesRepository,
  DrizzleAaratSalesRepository,
} from './aaratSales.repository.js';
import type { AaratSalePaymentInput, SaveAaratSaleInput } from './aaratSales.schema.js';
import type {
  AaratSaleDto,
  AaratSaleListSummary,
  StoredAaratCustomerPayment,
  StoredAaratSaleHeader,
} from './aaratSales.types.js';

function mapPayment(p: StoredAaratCustomerPayment): AaratPaymentDto {
  return {
    id: p.paymentNo,
    date: formatDisplayDate(p.paymentDate),
    reference: p.reference,
    method: p.method,
    amount: toMoneyNumber(p.amount),
    recordedBy: p.recordedByName,
    ...(p.notes ? { notes: p.notes } : {}),
  };
}

function toAaratSaleDto(
  header: StoredAaratSaleHeader,
  payments: StoredAaratCustomerPayment[],
): AaratSaleDto {
  return {
    id: header.saleNo,
    date: formatDisplayDate(header.saleDate),
    isoDate: header.saleDate,
    isWalkIn: header.isWalkIn,
    customerCode: header.customerCode,
    customerName: header.customerName,
    customerPhone: header.customerPhone,
    commodityCode: header.commodityCode,
    commodityName: header.commodityName,
    qty: toMannNumber(header.qty),
    unit: header.unit,
    qtyInMann: toMannNumber(header.qtyInMann),
    ratePerUnit: toMoneyNumber(header.ratePerUnit),
    discount: toMoneyNumber(header.discount),
    shippingFee: toMoneyNumber(header.shippingFee),
    totalAmount: toMoneyNumber(header.totalAmount),
    advanceApplied: toMoneyNumber(header.advanceApplied),
    receivedAmount: toMoneyNumber(header.receivedAmount),
    status: header.status,
    ...(header.dispatchRef ? { dispatchRef: header.dispatchRef } : {}),
    ...(header.notes ? { notes: header.notes } : {}),
    payments: payments.map(mapPayment),
  };
}

async function resolveAaratSaleCustomer(
  txCustomersRepo: DrizzleCustomersRepository,
  input: SaveAaratSaleInput,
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

export class AaratSalesService {
  private readonly repo: DrizzleAaratSalesRepository;

  constructor(repo: DrizzleAaratSalesRepository = defaultAaratSalesRepository) {
    this.repo = repo;
  }

  async list(options?: {
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<AaratSaleDto[]> {
    const { headers, paymentsBySaleId } = await this.repo.list(options);
    return headers.map((h) => toAaratSaleDto(h, paymentsBySaleId.get(h.id) ?? []));
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    commodity?: string | undefined;
    customer?: string | undefined;
    paymentStatus?: string | undefined;
    status?: string | undefined;
    sortBy?: 'newest' | 'highest' | 'remaining' | undefined;
  }): Promise<PaginatedResult<AaratSaleDto, AaratSaleListSummary>> {
    const all = await this.list();
    const active = all.filter((s) => s.status !== 'Reversed');
    const total = active.reduce((acc, s) => acc + s.totalAmount, 0);
    const received = active.reduce((acc, s) => acc + s.receivedAmount, 0);
    const totalMann = active.reduce((acc, s) => acc + s.qtyInMann, 0);

    const summary: AaratSaleListSummary = {
      total,
      received,
      remaining: Math.max(0, total - received),
      totalMann,
      totalKg: Math.round(totalMann * 40),
      commodities: Array.from(new Set(all.map((s) => s.commodityName))),
      customers: Array.from(new Set(all.map((s) => s.customerName))),
    };

    const getPayStatus = (s: AaratSaleDto) => {
      const rem = Math.max(0, s.totalAmount - s.receivedAmount);
      if (s.receivedAmount === 0) return 'Unpaid';
      if (rem === 0) return 'Paid';
      return 'Partially Paid';
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const cmd = options.commodity ?? 'all';
    const cust = options.customer ?? 'all';
    const payFilter = options.paymentStatus ?? 'all';
    const stFilter = options.status ?? 'all';

    let filtered = all.filter((s) => {
      const ps = getPayStatus(s);
      const okQ =
        !q ||
        s.id.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        s.commodityName.toLowerCase().includes(q);
      const okC = cmd === 'all' || s.commodityName === cmd;
      const okCu = cust === 'all' || s.customerName === cust;
      const okP = payFilter === 'all' || ps === payFilter;
      const okS = stFilter === 'all' || s.status === stFilter;
      return okQ && okC && okCu && okP && okS;
    });

    if (options.sortBy === 'highest') {
      filtered = [...filtered].sort((a, b) => b.totalAmount - a.totalAmount);
    } else if (options.sortBy === 'remaining') {
      filtered = [...filtered].sort(
        (a, b) => b.totalAmount - b.receivedAmount - (a.totalAmount - a.receivedAmount),
      );
    }

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async getById(idOrNo: string): Promise<AaratSaleDto> {
    const found = await this.repo.findByIdOrNo(idOrNo);
    if (!found) {
      throw new NotFoundError('Aarat sale invoice not found.');
    }
    return toAaratSaleDto(found.header, found.payments);
  }

  async create(
    input: SaveAaratSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratSaleDto> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const saleNo = await nextDocumentSequence(tx, 'AAR', { padLength: 4 });
      return this.persistAndMaybePost(tx, txRepo, null, saleNo, input, actor);
    });
  }

  async updateDraftOrPost(
    idOrNo: string,
    input: SaveAaratSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratSaleDto> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const existing = await txRepo.findByIdOrNoForUpdate(idOrNo);
      if (!existing) {
        throw new NotFoundError('Aarat sale invoice not found.');
      }
      if (existing.status === 'Reversed') {
        throw new ConflictError(`Aarat sale ${existing.saleNo} is Reversed and cannot be edited.`);
      }
      if (existing.status === 'Posted') {
        return this.editPostedAaratSale(tx, txRepo, existing, input, actor);
      }
      return this.persistAndMaybePost(tx, txRepo, existing.id, existing.saleNo, input, actor);
    });
  }

  private async editPostedAaratSale(
    tx: DbExecutor,
    txSalesRepo: DrizzleAaratSalesRepository,
    existing: StoredAaratSaleHeader,
    input: SaveAaratSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratSaleDto> {
    if (input.status === 'Draft') {
      throw new ConflictError(
        `Posted Aarat sale ${existing.saleNo} cannot be changed back to Draft. Reverse or delete it instead.`,
      );
    }

    const txCustomersRepo = new DrizzleCustomersRepository(tx);
    const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

    const {
      customer: newCustomer,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
    } = await resolveAaratSaleCustomer(txCustomersRepo, input, true);

    const customerChanged = (newCustomer?.id ?? null) !== (existing.customerId ?? null);
    if (customerChanged && parseDecimal(existing.receivedAmount).gt(0)) {
      throw new ConflictError(
        `Cannot change customer on ${existing.saleNo} because payments (PKR ${existing.receivedAmount}) are already recorded.`,
      );
    }

    const newCommodity = await txCommoditiesRepo.findByCodeForUpdate(input.commodityCode);
    if (!newCommodity) {
      throw new NotFoundError(`Commodity "${input.commodityCode}" not found.`);
    }
    if (newCommodity.status !== 'Active') {
      throw new ConflictError(`Commodity ${newCommodity.code} is Inactive.`);
    }

    const commodityChanged = newCommodity.id !== existing.commodityId;
    const oldCommodity = commodityChanged
      ? await txCommoditiesRepo.findByIdForUpdate(existing.commodityId)
      : newCommodity;
    if (!oldCommodity) {
      throw new NotFoundError('Original commodity not found.');
    }

    const qtyDec = parseDecimal(input.qty, 'qty');
    const qtyStr = toDbMann(qtyDec);
    const qtyInMannDec =
      input.unit === 'Mann' ? qtyDec : convertKgToMann(qtyDec, newCommodity.kgPerMann);
    const qtyInMannStr = toDbMann(qtyInMannDec);

    const rateStr = toDbMoney(input.ratePerUnit, 'ratePerUnit');
    const grossDec = mulMoney(qtyDec, rateStr);
    const discountStr = toDbMoney(input.discount, 'discount');
    if (compareDecimal(discountStr, grossDec) > 0) {
      throw new ValidationError(
        `Discount (PKR ${discountStr}) cannot exceed gross sale amount (PKR ${toDbMoney(grossDec)}).`,
      );
    }
    const shippingFeeStr = toDbMoney(input.shippingFee, 'shippingFee');
    const totalAmountStr = toDbMoney(addMoney(subMoney(grossDec, discountStr), shippingFeeStr));

    if (parseDecimal(totalAmountStr).lt(parseDecimal(existing.receivedAmount))) {
      throw new ConflictError(
        `Total amount (PKR ${totalAmountStr}) cannot be less than already received amount (PKR ${existing.receivedAmount}).`,
      );
    }

    const oldQtyInMann = parseDecimal(existing.qtyInMann);
    if (commodityChanged) {
      if (parseDecimal(newCommodity.availMann).lt(qtyInMannDec)) {
        throw new ConflictError(
          `Insufficient commodity stock for ${newCommodity.code}. Available: ${newCommodity.availMann} Mann, requested: ${qtyInMannStr} Mann.`,
        );
      }
    } else {
      const availAfter = parseDecimal(oldCommodity.availMann).plus(oldQtyInMann).minus(qtyInMannDec);
      if (availAfter.lt(0)) {
        throw new ConflictError(
          `Insufficient commodity stock for ${oldCommodity.code}. Available including this sale: ${toDbMann(parseDecimal(oldCommodity.availMann).plus(oldQtyInMann))} Mann, requested: ${qtyInMannStr} Mann.`,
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

    const saleDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const commodityDisplayName = `${newCommodity.name} — ${newCommodity.variety}`;

    // Reconcile commodity stock
    if (commodityChanged) {
      const nextOldAvail = toDbMann(parseDecimal(oldCommodity.availMann).plus(oldQtyInMann));
      await txCommoditiesRepo.updateStockAndAvgRate(
        oldCommodity.id,
        nextOldAvail,
        oldCommodity.avgRatePerMann,
      );
      const oldMovNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
      await txCommoditiesRepo.createMovement({
        movementNo: oldMovNo,
        commodityId: oldCommodity.id,
        commodityCode: oldCommodity.code,
        movementDate: saleDate,
        referenceNo: existing.saleNo,
        type: 'Reversal',
        partyOrDescription: `Commodity changed on ${existing.saleNo} -> ${newCommodity.code}`,
        qtyChangeMann: toDbMann(oldQtyInMann),
        balanceAfterMann: nextOldAvail,
        createdByUserId: actor.userId,
      });

      const nextNewAvail = toDbMann(parseDecimal(newCommodity.availMann).minus(qtyInMannDec));
      await txCommoditiesRepo.updateStockAndAvgRate(
        newCommodity.id,
        nextNewAvail,
        newCommodity.avgRatePerMann,
      );
      const newMovNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
      await txCommoditiesRepo.createMovement({
        movementNo: newMovNo,
        commodityId: newCommodity.id,
        commodityCode: newCommodity.code,
        movementDate: saleDate,
        referenceNo: existing.saleNo,
        type: 'Aarat Sale',
        partyOrDescription: `${partyName} (${qtyInMannStr} Mann)`,
        qtyChangeMann: toDbMann(qtyInMannDec.neg()),
        balanceAfterMann: nextNewAvail,
        createdByUserId: actor.userId,
      });
    } else {
      const nextAvail = toDbMann(
        parseDecimal(oldCommodity.availMann).plus(oldQtyInMann).minus(qtyInMannDec),
      );
      await txCommoditiesRepo.updateStockAndAvgRate(
        oldCommodity.id,
        nextAvail,
        oldCommodity.avgRatePerMann,
      );
      const stockDelta = oldQtyInMann.minus(qtyInMannDec);
      if (!stockDelta.isZero()) {
        const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
        await txCommoditiesRepo.createMovement({
          movementNo: movNo,
          commodityId: oldCommodity.id,
          commodityCode: oldCommodity.code,
          movementDate: saleDate,
          referenceNo: existing.saleNo,
          type: 'Adjustment',
          partyOrDescription: `Aarat sale edited — ${partyName} (${qtyInMannStr} Mann)`,
          qtyChangeMann: toDbMann(stockDelta),
          balanceAfterMann: nextAvail,
          createdByUserId: actor.userId,
        });
      }
    }

    const saved = await txSalesRepo.updateDraft(existing.id, {
      saleDate,
      isWalkIn: input.isWalkIn,
      customerId: newCustomer?.id ?? null,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
      commodityId: newCommodity.id,
      commodityCode: newCommodity.code,
      commodityName: commodityDisplayName,
      qty: qtyStr,
      unit: input.unit,
      qtyInMann: qtyInMannStr,
      ratePerUnit: rateStr,
      discount: discountStr,
      shippingFee: shippingFeeStr,
      totalAmount: totalAmountStr,
      advanceApplied: existing.advanceApplied,
      receivedAmount: existing.receivedAmount,
      status: 'Posted',
      dispatchRef: input.dispatchRef ?? null,
      notes: input.notes ?? null,
      postedAt: existing.postedAt ?? new Date(),
    });

    const txTime = new Date(`${saleDate}T12:00:00Z`);
    if (customerChanged) {
      if (oldCustomer) {
        const nextOldBal = toDbMoney(subMoney(oldCustomer.aaratBalance, existing.totalAmount));
        await txCustomersRepo.createAaratKhataEntry({
          customerId: oldCustomer.id,
          entryDate: saleDate,
          referenceNo: existing.saleNo,
          entryType: 'Reversal',
          description: `Aarat sale ${existing.saleNo} reassigned to ${partyName}`,
          debit: '0.00',
          credit: existing.totalAmount,
          runningBalance: nextOldBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txCustomersRepo.updateAaratBalance(oldCustomer.id, nextOldBal, txTime);
      }

      if (newCustomer) {
        const nextNewBal = toDbMoney(addMoney(newCustomer.aaratBalance, totalAmountStr));
        await txCustomersRepo.createAaratKhataEntry({
          customerId: newCustomer.id,
          entryDate: saleDate,
          referenceNo: existing.saleNo,
          entryType: 'Sale',
          description: `Aarat commodity sale ${existing.saleNo} — ${newCommodity.name} (${qtyInMannStr} Mann)`,
          debit: totalAmountStr,
          credit: '0.00',
          runningBalance: nextNewBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txCustomersRepo.updateAaratBalance(newCustomer.id, nextNewBal, txTime);
      }
    } else if (oldCustomer && !deltaAmount.isZero()) {
      const nextBal = toDbMoney(addMoney(oldCustomer.aaratBalance, deltaAmount));
      await txCustomersRepo.createAaratKhataEntry({
        customerId: oldCustomer.id,
        entryDate: saleDate,
        referenceNo: existing.saleNo,
        entryType: 'Adjustment',
        description: `Edited Aarat sale ${existing.saleNo} (total ${existing.totalAmount} -> ${totalAmountStr})`,
        debit: deltaAmount.gt(0) ? toDbMoney(deltaAmount) : '0.00',
        credit: deltaAmount.lt(0) ? toDbMoney(deltaAmount.abs()) : '0.00',
        runningBalance: nextBal,
        method: null,
        recordedByName: actor.userName,
      });
      await txCustomersRepo.updateAaratBalance(oldCustomer.id, nextBal, txTime);
    }

    const payments = await txSalesRepo.listPaymentsBySaleId(saved.id);
    return toAaratSaleDto(saved, payments);
  }

  private async persistAndMaybePost(
    tx: DbExecutor,
    txSalesRepo: DrizzleAaratSalesRepository,
    existingSaleId: string | null,
    saleNo: string,
    input: SaveAaratSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratSaleDto> {
    const txCustomersRepo = new DrizzleCustomersRepository(tx);
    const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

    const {
      customer,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
    } = await resolveAaratSaleCustomer(txCustomersRepo, input, input.status === 'Posted');

    const commodity = await txCommoditiesRepo.findByCodeForUpdate(input.commodityCode);
    if (!commodity) {
      throw new NotFoundError(`Commodity "${input.commodityCode}" not found.`);
    }
    if (input.status === 'Posted' && commodity.status !== 'Active') {
      throw new ConflictError(`Commodity ${commodity.code} is Inactive.`);
    }

    const qtyDec = parseDecimal(input.qty, 'qty');
    const qtyStr = toDbMann(qtyDec);
    const qtyInMannDec =
      input.unit === 'Mann' ? qtyDec : convertKgToMann(qtyDec, commodity.kgPerMann);
    const qtyInMannStr = toDbMann(qtyInMannDec);

    const rateStr = toDbMoney(input.ratePerUnit, 'ratePerUnit');
    const grossDec = mulMoney(qtyDec, rateStr);
    const discountStr = toDbMoney(input.discount, 'discount');
    if (compareDecimal(discountStr, grossDec) > 0) {
      throw new ValidationError(
        `Discount (PKR ${discountStr}) cannot exceed gross sale amount (PKR ${toDbMoney(grossDec)}).`,
      );
    }

    const shippingFeeStr = toDbMoney(input.shippingFee, 'shippingFee');
    const totalAmountStr = toDbMoney(addMoney(subMoney(grossDec, discountStr), shippingFeeStr));
    const saleDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const commodityDisplayName = `${commodity.name} — ${commodity.variety}`;

    if (input.status === 'Draft') {
      const draftData = {
        saleDate,
        isWalkIn: input.isWalkIn,
        customerId: customer?.id ?? null,
        customerCode: partyCode,
        customerName: partyName,
        customerPhone: partyPhone,
        commodityId: commodity.id,
        commodityCode: commodity.code,
        commodityName: commodityDisplayName,
        qty: qtyStr,
        unit: input.unit,
        qtyInMann: qtyInMannStr,
        ratePerUnit: rateStr,
        discount: discountStr,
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
          ? await txSalesRepo.create({ ...draftData, saleNo, createdByUserId: actor.userId })
          : await txSalesRepo.updateDraft(existingSaleId, draftData);

      return toAaratSaleDto(saved, []);
    }

    // Status === 'Posted'
    if (parseDecimal(commodity.availMann).lt(qtyInMannDec)) {
      throw new ConflictError(
        `Insufficient commodity stock for ${commodity.code}. Available: ${commodity.availMann} Mann, requested: ${qtyInMannStr} Mann.`,
      );
    }

    const advanceAppliedStr = toDbMoney(input.advanceApplied, 'advanceApplied');
    if (input.isWalkIn && parseDecimal(advanceAppliedStr).gt(0)) {
      throw new ValidationError('Advance credit cannot be applied on a Walk-in Customer sale.');
    }
    const availableAdvanceDec =
      customer && parseDecimal(customer.aaratBalance).lt(0)
        ? parseDecimal(customer.aaratBalance).abs()
        : parseDecimal(0);
    if (parseDecimal(advanceAppliedStr).gt(availableAdvanceDec)) {
      throw new ConflictError(
        `Applied advance credit (PKR ${advanceAppliedStr}) exceeds available Aarat advance credit (PKR ${toDbMoney(availableAdvanceDec)}).`,
      );
    }

    const cashNowStr = toDbMoney(input.receivedAmount, 'receivedAmount');
    const totalSettledStr = toDbMoney(addMoney(advanceAppliedStr, cashNowStr));
    if (compareDecimal(totalSettledStr, totalAmountStr) > 0) {
      throw new ValidationError(
        `Applied advance + cash received (PKR ${totalSettledStr}) cannot exceed total amount (PKR ${totalAmountStr}).`,
      );
    }

    const postedData = {
      saleDate,
      isWalkIn: input.isWalkIn,
      customerId: customer?.id ?? null,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
      commodityId: commodity.id,
      commodityCode: commodity.code,
      commodityName: commodityDisplayName,
      qty: qtyStr,
      unit: input.unit,
      qtyInMann: qtyInMannStr,
      ratePerUnit: rateStr,
      discount: discountStr,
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
        ? await txSalesRepo.create({ ...postedData, saleNo, createdByUserId: actor.userId })
        : await txSalesRepo.updateDraft(existingSaleId, postedData);

    const nextAvailMann = toDbMann(parseDecimal(commodity.availMann).minus(qtyInMannDec));
    await txCommoditiesRepo.updateStockAndAvgRate(
      commodity.id,
      nextAvailMann,
      commodity.avgRatePerMann,
    );

    const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
    await txCommoditiesRepo.createMovement({
      movementNo: movNo,
      commodityId: commodity.id,
      commodityCode: commodity.code,
      movementDate: saleDate,
      referenceNo: saleNo,
      type: 'Aarat Sale',
      partyOrDescription: `${partyName} (${qtyInMannStr} Mann)`,
      qtyChangeMann: toDbMann(qtyInMannDec.neg()),
      balanceAfterMann: nextAvailMann,
      createdByUserId: actor.userId,
    });

    if (customer) {
      // Strictly update Customer Aarat Balance & Aarat Customer Khata (NEVER Store balance!)
      const balAfterSale = toDbMoney(addMoney(customer.aaratBalance, totalAmountStr));
      await txCustomersRepo.createAaratKhataEntry({
        customerId: customer.id,
        entryDate: saleDate,
        referenceNo: saleNo,
        entryType: 'Sale',
        description: `Aarat commodity sale ${saleNo} — ${commodity.name} (${qtyInMannStr} Mann)`,
        debit: totalAmountStr,
        credit: '0.00',
        runningBalance: balAfterSale,
        method: null,
        recordedByName: actor.userName,
      });

      let finalAaratBalance = balAfterSale;
      if (compareDecimal(cashNowStr, 0) > 0) {
        const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
        const ref = input.paymentReference || paymentNo;
        finalAaratBalance = toDbMoney(subMoney(balAfterSale, cashNowStr));

        await txCustomersRepo.createAaratPayment({
          paymentNo,
          customerId: customer.id,
          saleId: saved.id,
          paymentDate: saleDate,
          amount: cashNowStr,
          method: input.paymentMethod,
          reference: ref,
          notes: `Initial receipt for ${saleNo}`,
          recordedByUserId: actor.userId,
          recordedByName: actor.userName,
        });

        await txCustomersRepo.createAaratKhataEntry({
          customerId: customer.id,
          entryDate: saleDate,
          referenceNo: ref,
          entryType: 'Payment',
          description: `Aarat receipt for ${saleNo} via ${input.paymentMethod}`,
          debit: '0.00',
          credit: cashNowStr,
          runningBalance: finalAaratBalance,
          method: input.paymentMethod,
          recordedByName: actor.userName,
        });
      }

      await txCustomersRepo.updateAaratBalance(
        customer.id,
        finalAaratBalance,
        new Date(`${saleDate}T12:00:00Z`),
      );
    } else if (compareDecimal(cashNowStr, 0) > 0) {
      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.paymentReference || paymentNo;
      await txCustomersRepo.createAaratPayment({
        paymentNo,
        customerId: null,
        saleId: saved.id,
        paymentDate: saleDate,
        amount: cashNowStr,
        method: input.paymentMethod,
        reference: ref,
        notes: `Walk-in receipt for ${saleNo}`,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });
    }

    const payments = await txSalesRepo.listPaymentsBySaleId(saved.id);
    return toAaratSaleDto(saved, payments);
  }

  async receivePayment(
    idOrNo: string,
    input: AaratSalePaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratSaleDto> {
    const amountStr = toDbMoney(input.amount, 'amount');

    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Aarat sale invoice not found.');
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

      await txCustomersRepo.createAaratPayment({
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
        const nextAaratBal = toDbMoney(subMoney(customer.aaratBalance, amountStr));
        await txCustomersRepo.createAaratKhataEntry({
          customerId: customer.id,
          entryDate: input.date,
          referenceNo: ref,
          entryType: 'Payment',
          description: `Aarat receipt for ${header.saleNo} via ${input.method}`,
          debit: '0.00',
          credit: amountStr,
          runningBalance: nextAaratBal,
          method: input.method,
          recordedByName: actor.userName,
        });

        await txCustomersRepo.updateAaratBalance(
          customer.id,
          nextAaratBal,
          new Date(`${input.date}T12:00:00Z`),
        );
      }

      const payments = await txSalesRepo.listPaymentsBySaleId(header.id);
      return toAaratSaleDto(updatedHeader, payments);
    });
  }

  async reverse(
    idOrNo: string,
    reason: string,
    actor: { userId: string; userName: string },
  ): Promise<AaratSaleDto> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Aarat sale invoice not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(`Only Posted Aarat sales can be reversed (current: ${header.status}).`);
      }

      const txCustomersRepo = new DrizzleCustomersRepository(tx);
      const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

      const customer = header.customerId
        ? await txCustomersRepo.findByIdForUpdate(header.customerId)
        : null;
      if (header.customerId && !customer) {
        throw new NotFoundError('Customer not found.');
      }

      const commodity = await txCommoditiesRepo.findByIdForUpdate(header.commodityId);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }

      const unreceived = subMoney(header.totalAmount, header.receivedAmount);
      const creditToRestore = addMoney(unreceived, header.advanceApplied);

      const qtyInMannDec = parseDecimal(header.qtyInMann);
      const nextAvailMann = toDbMann(parseDecimal(commodity.availMann).plus(qtyInMannDec));
      await txCommoditiesRepo.updateStockAndAvgRate(
        commodity.id,
        nextAvailMann,
        commodity.avgRatePerMann,
      );

      const todayIso = toIsoDate(new Date());
      const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
      await txCommoditiesRepo.createMovement({
        movementNo: movNo,
        commodityId: commodity.id,
        commodityCode: commodity.code,
        movementDate: todayIso,
        referenceNo: header.saleNo,
        type: 'Reversal',
        partyOrDescription: `Reversal of ${header.saleNo}: ${reason}`,
        qtyChangeMann: toDbMann(qtyInMannDec),
        balanceAfterMann: nextAvailMann,
        createdByUserId: actor.userId,
      });

      if (customer && compareDecimal(creditToRestore, 0) > 0) {
        const creditStr = toDbMoney(creditToRestore);
        const nextAaratBal = toDbMoney(subMoney(customer.aaratBalance, creditStr));
        await txCustomersRepo.createAaratKhataEntry({
          customerId: customer.id,
          entryDate: todayIso,
          referenceNo: header.saleNo,
          entryType: 'Reversal',
          description: `Reversal of Aarat sale ${header.saleNo}: ${reason}`,
          debit: '0.00',
          credit: creditStr,
          runningBalance: nextAaratBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txCustomersRepo.updateAaratBalance(customer.id, nextAaratBal, new Date());
      }

      const reversedHeader = await txSalesRepo.markReversed(header.id, reason, new Date());
      const payments = await txSalesRepo.listPaymentsBySaleId(header.id);
      return toAaratSaleDto(reversedHeader, payments);
    });
  }

  async deleteAaratSale(
    idOrNo: string,
    actor: { userId: string; userName: string },
  ): Promise<{ deletedId: string }> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Aarat sale invoice not found.');
      }

      if (header.status === 'Draft') {
        await txSalesRepo.deleteById(header.id);
        return { deletedId: header.saleNo };
      }

      const txCustomersRepo = new DrizzleCustomersRepository(tx);
      const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

      const customer = header.customerId
        ? await txCustomersRepo.findByIdForUpdate(header.customerId)
        : null;
      if (header.customerId && !customer) {
        throw new NotFoundError('Customer not found.');
      }
      const commodity = await txCommoditiesRepo.findByIdForUpdate(header.commodityId);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }

      const existingPayments = await txSalesRepo.listPaymentsBySaleId(header.id);
      const totalDeletedCash = sumMoney(existingPayments.map((p) => p.amount));

      if (header.status === 'Posted') {
        const qtyInMannDec = parseDecimal(header.qtyInMann);
        const nextAvailMann = toDbMann(parseDecimal(commodity.availMann).plus(qtyInMannDec));
        await txCommoditiesRepo.updateStockAndAvgRate(
          commodity.id,
          nextAvailMann,
          commodity.avgRatePerMann,
        );

        if (customer) {
          const nextAaratBal = toDbMoney(
            addMoney(subMoney(customer.aaratBalance, header.totalAmount), totalDeletedCash),
          );
          await txCustomersRepo.updateAaratBalance(customer.id, nextAaratBal, new Date());
        }
      }

      const deletedPayRefs = await txCustomersRepo.deleteAaratPaymentsBySaleId(header.id);
      const removedMovements = await txCommoditiesRepo.tryDeleteMovementsByReference(
        [commodity.id],
        header.saleNo,
      );
      if (!removedMovements && header.status === 'Posted') {
        const refreshedCmd = await txCommoditiesRepo.findByIdForUpdate(commodity.id);
        const qtyInMannDec = parseDecimal(header.qtyInMann);
        const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
        await txCommoditiesRepo.createMovement({
          movementNo: movNo,
          commodityId: commodity.id,
          commodityCode: commodity.code,
          movementDate: toIsoDate(new Date()),
          referenceNo: header.saleNo,
          type: 'Reversal',
          partyOrDescription: `Deleted Aarat sale ${header.saleNo}`,
          qtyChangeMann: toDbMann(qtyInMannDec),
          balanceAfterMann: refreshedCmd?.availMann ?? commodity.availMann,
          createdByUserId: actor.userId,
        });
      }

      if (customer) {
        await txCustomersRepo.deleteAaratKhataEntriesForDocument(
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

export const defaultAaratSalesService = new AaratSalesService();
