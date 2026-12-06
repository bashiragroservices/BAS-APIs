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
  toDbMann,
  toDbMoney,
  toMannNumber,
  toMoneyNumber,
} from '../../../shared/money/money.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
import { formatDisplayDate, resolveDocumentIsoDate, toIsoDate } from '../../../shared/types/common.js';
import { DrizzleCustomersRepository } from '../../store/customers/customers.repository.js';
import { DrizzleCommoditiesRepository } from '../commodities/commodities.repository.js';
import type { AaratPaymentDto } from '../purchases/aaratPurchases.types.js';
import {
  defaultAaratSalesRepository,
  DrizzleAaratSalesRepository,
} from './aaratSales.repository.js';
import type { AaratSalePaymentInput, SaveAaratSaleInput } from './aaratSales.schema.js';
import type {
  AaratSaleDto,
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
    totalAmount: toMoneyNumber(header.totalAmount),
    receivedAmount: toMoneyNumber(header.receivedAmount),
    status: header.status,
    ...(header.dispatchRef ? { dispatchRef: header.dispatchRef } : {}),
    ...(header.notes ? { notes: header.notes } : {}),
    payments: payments.map(mapPayment),
  };
}

export class AaratSalesService {
  private readonly repo: DrizzleAaratSalesRepository;

  constructor(repo: DrizzleAaratSalesRepository = defaultAaratSalesRepository) {
    this.repo = repo;
  }

  async list(options?: { limit?: number; offset?: number }): Promise<AaratSaleDto[]> {
    const { headers, paymentsBySaleId } = await this.repo.list(options);
    return headers.map((h) => toAaratSaleDto(h, paymentsBySaleId.get(h.id) ?? []));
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
      if (existing.status !== 'Draft') {
        throw new ConflictError(
          `Aarat sale ${existing.saleNo} is ${existing.status} and cannot be edited. Reverse and create a replacement invoice instead.`,
        );
      }
      return this.persistAndMaybePost(tx, txRepo, existing.id, existing.saleNo, input, actor);
    });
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

    const totalAmountStr = toDbMoney(subMoney(grossDec, discountStr));
    const saleDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const commodityDisplayName = `${commodity.name} — ${commodity.variety}`;

    if (input.status === 'Draft') {
      const draftData = {
        saleDate,
        customerId: customer.id,
        customerCode: customer.code,
        customerName: customer.name,
        customerPhone: customer.phone,
        commodityId: commodity.id,
        commodityCode: commodity.code,
        commodityName: commodityDisplayName,
        qty: qtyStr,
        unit: input.unit,
        qtyInMann: qtyInMannStr,
        ratePerUnit: rateStr,
        discount: discountStr,
        totalAmount: totalAmountStr,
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

    const receivedAmountStr = toDbMoney(input.receivedAmount, 'receivedAmount');
    if (compareDecimal(receivedAmountStr, totalAmountStr) > 0) {
      throw new ValidationError(
        `Received amount (PKR ${receivedAmountStr}) cannot exceed total amount (PKR ${totalAmountStr}).`,
      );
    }

    const postedData = {
      saleDate,
      customerId: customer.id,
      customerCode: customer.code,
      customerName: customer.name,
      customerPhone: customer.phone,
      commodityId: commodity.id,
      commodityCode: commodity.code,
      commodityName: commodityDisplayName,
      qty: qtyStr,
      unit: input.unit,
      qtyInMann: qtyInMannStr,
      ratePerUnit: rateStr,
      discount: discountStr,
      totalAmount: totalAmountStr,
      receivedAmount: receivedAmountStr,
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
      partyOrDescription: `${customer.name} (${qtyInMannStr} Mann)`,
      qtyChangeMann: toDbMann(qtyInMannDec.neg()),
      balanceAfterMann: nextAvailMann,
      createdByUserId: actor.userId,
    });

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
    if (compareDecimal(receivedAmountStr, 0) > 0) {
      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.paymentReference || paymentNo;
      finalAaratBalance = toDbMoney(subMoney(balAfterSale, receivedAmountStr));

      await txCustomersRepo.createAaratPayment({
        paymentNo,
        customerId: customer.id,
        saleId: saved.id,
        paymentDate: saleDate,
        amount: receivedAmountStr,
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
        credit: receivedAmountStr,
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
      const customer = await txCustomersRepo.findByIdForUpdate(header.customerId);
      if (!customer) {
        throw new NotFoundError('Customer not found.');
      }
      if (compareDecimal(amountStr, customer.aaratBalance) > 0) {
        throw new ConflictError('Payment exceeds current Aarat customer receivable balance.');
      }

      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.reference || paymentNo;

      await txCustomersRepo.createAaratPayment({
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

      const customer = await txCustomersRepo.findByIdForUpdate(header.customerId);
      if (!customer) {
        throw new NotFoundError('Customer not found.');
      }

      const commodity = await txCommoditiesRepo.findByIdForUpdate(header.commodityId);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }

      const unreceived = subMoney(header.totalAmount, header.receivedAmount);
      if (compareDecimal(unreceived, customer.aaratBalance) > 0) {
        throw new ConflictError(
          `Cannot reverse ${header.saleNo}: customer Aarat balance is lower than unpaid invoice portion.`,
        );
      }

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

      if (compareDecimal(unreceived, 0) > 0) {
        const unreceivedStr = toDbMoney(unreceived);
        const nextAaratBal = toDbMoney(subMoney(customer.aaratBalance, unreceivedStr));
        await txCustomersRepo.createAaratKhataEntry({
          customerId: customer.id,
          entryDate: todayIso,
          referenceNo: header.saleNo,
          entryType: 'Reversal',
          description: `Reversal of Aarat sale ${header.saleNo}: ${reason}`,
          debit: '0.00',
          credit: unreceivedStr,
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
}

export const defaultAaratSalesService = new AaratSalesService();
