import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors/AppError.js';
import {
  addMoney,
  compareDecimal,
  parseDecimal,
  subMoney,
  toDbMoney,
  toMoneyNumber,
} from '../../../shared/money/money.js';
import { DrizzleSalesRepository } from '../sales/sales.repository.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
import {
  deriveInitials,
  formatDisplayDate,
  toIsoDate,
} from '../../../shared/types/common.js';
import type { KhataLedgerEntryDto } from '../suppliers/suppliers.types.js';
import {
  defaultCustomersRepository,
  type CustomersRepository,
} from './customers.repository.js';
import {
  paginateArray,
  buildPaginatedResult,
  type PageSizeLimit,
  type PaginatedResult,
} from '../../../shared/pagination/pagination.js';
import type {
  CreateCustomerInput,
  ReceiveCustomerPaymentInput,
  UpdateCustomerInput,
  UpdateCustomerPaymentInput,
} from './customers.schema.js';
import type {
  CustomerDto,
  CustomerLedgerEntryDto,
  CustomerLedgerSummary,
  CustomerListSummary,
  StoredCustomer,
} from './customers.types.js';

export function toCustomerDto(row: StoredCustomer): CustomerDto {
  const effectiveDate = row.lastTxDate ?? row.createdAt;
  const isoDate = toIsoDate(effectiveDate);
  return {
    code: row.code,
    initials: row.initials,
    name: row.name,
    phone: row.phone,
    address: row.address,
    openingStoreBalance: toMoneyNumber(row.openingStoreBalance),
    openingAaratBalance: toMoneyNumber(row.openingAaratBalance),
    storeBalance: toMoneyNumber(row.storeBalance),
    aaratBalance: toMoneyNumber(row.aaratBalance),
    lastTx: formatDisplayDate(isoDate),
    isoDate,
    status: row.status,
    notes: row.notes,
  };
}

export class CustomersService {
  private readonly repo: CustomersRepository;

  constructor(repo: CustomersRepository = defaultCustomersRepository) {
    this.repo = repo;
  }

  async list(options?: {
    search?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<CustomerDto[]> {
    const rows = await this.repo.list(options);
    return rows.map(toCustomerDto);
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    offset: number;
    search?: string | undefined;
    division?: 'all' | 'store' | 'aarat' | undefined;
    balance?: 'all' | 'outstanding' | 'advance' | 'zero' | undefined;
    status?: 'all' | 'Active' | 'Inactive' | undefined;
    date?: string | undefined;
  }): Promise<PaginatedResult<CustomerDto, CustomerListSummary>> {
    const { rows, total, summary } = await this.repo.listPaginated({
      search: options.search,
      division: options.division,
      balance: options.balance,
      status: options.status,
      date: options.date,
      limit: options.limit === 'all' ? undefined : options.limit,
      offset: options.limit === 'all' ? 0 : options.offset,
    });
    return buildPaginatedResult(
      rows.map(toCustomerDto),
      total,
      options.page,
      options.limit,
      summary,
    );
  }

  async getByCodeOrName(codeOrName: string): Promise<CustomerDto> {
    const found = await this.repo.findByCodeOrName(codeOrName);
    if (!found) {
      throw new NotFoundError('Customer not found.');
    }
    return toCustomerDto(found);
  }

  async create(
    input: CreateCustomerInput,
    actorOrName: string | { userId: string; userName: string },
  ): Promise<CustomerDto> {
    const recordedByName = typeof actorOrName === 'string' ? actorOrName : actorOrName.userName;
    const recordedByUserId = typeof actorOrName === 'string' ? null : actorOrName.userId;

    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      const code = await nextDocumentSequence(db, 'CUS', { padLength: 3 });
      const openStoreStr = toDbMoney(input.openingBalance, 'openingBalance');
      const openAaratStr = toDbMoney(input.openingAaratBalance, 'openingAaratBalance');
      const now = new Date();
      const hasStoreAmount = compareDecimal(openStoreStr, 0) > 0;
      const hasAaratAmount = compareDecimal(openAaratStr, 0) > 0;
      const isAdvance = input.openingBalanceType === 'advance';
      const openingDate = input.openingDate ?? toIsoDate(now);
      const openingTs = new Date(`${openingDate}T12:00:00Z`);

      const initialStoreBalance = isAdvance
        ? hasStoreAmount
          ? toDbMoney(subMoney('0.00', openStoreStr))
          : '0.00'
        : openStoreStr;
      const initialAaratBalance = isAdvance
        ? hasAaratAmount
          ? toDbMoney(subMoney('0.00', openAaratStr))
          : '0.00'
        : openAaratStr;

      const created = await txRepo.create({
        code,
        initials: deriveInitials(input.name),
        name: input.name,
        phone: input.phone,
        address: input.address,
        openingStoreBalance: isAdvance ? '0.00' : openStoreStr,
        openingAaratBalance: isAdvance ? '0.00' : openAaratStr,
        storeBalance: initialStoreBalance,
        aaratBalance: initialAaratBalance,
        lastTxDate: hasStoreAmount || hasAaratAmount ? openingTs : null,
        status: input.status,
        notes: input.notes ?? null,
      });

      if (hasStoreAmount) {
        if (isAdvance) {
          if (!recordedByUserId) {
            throw new ValidationError('Authenticated user is required to record advance payments.');
          }
          const paymentNo = await nextDocumentSequence(db, 'PAY', { padLength: 4 });
          await txRepo.createStorePayment({
            paymentNo,
            customerId: created.id,
            saleId: null,
            paymentDate: openingDate,
            amount: openStoreStr,
            method: input.advancePaymentMethod,
            reference: paymentNo,
            notes: 'Initial customer advance credit',
            recordedByUserId,
            recordedByName,
          });
          await txRepo.createStoreKhataEntry({
            customerId: created.id,
            entryDate: openingDate,
            referenceNo: paymentNo,
            entryType: 'Payment',
            description: `Initial Store advance payment via ${input.advancePaymentMethod}`,
            debit: '0.00',
            credit: openStoreStr,
            runningBalance: initialStoreBalance,
            method: input.advancePaymentMethod,
            recordedByName,
          });
        } else {
          await txRepo.createStoreKhataEntry({
            customerId: created.id,
            entryDate: openingDate,
            referenceNo: code,
            entryType: 'Opening',
            description: 'Opening Agriculture Store balance',
            debit: openStoreStr,
            credit: '0.00',
            runningBalance: openStoreStr,
            method: null,
            recordedByName,
          });
        }
      }

      if (hasAaratAmount) {
        if (isAdvance) {
          if (!recordedByUserId) {
            throw new ValidationError('Authenticated user is required to record advance payments.');
          }
          const paymentNo = await nextDocumentSequence(db, 'PAY', { padLength: 4 });
          await txRepo.createAaratPayment({
            paymentNo,
            customerId: created.id,
            saleId: null,
            paymentDate: openingDate,
            amount: openAaratStr,
            method: input.advancePaymentMethod,
            reference: paymentNo,
            notes: 'Initial customer Aarat advance credit',
            recordedByUserId,
            recordedByName,
          });
          await txRepo.createAaratKhataEntry({
            customerId: created.id,
            entryDate: openingDate,
            referenceNo: paymentNo,
            entryType: 'Payment',
            description: `Initial Aarat advance payment via ${input.advancePaymentMethod}`,
            debit: '0.00',
            credit: openAaratStr,
            runningBalance: initialAaratBalance,
            method: input.advancePaymentMethod,
            recordedByName,
          });
        } else {
          await txRepo.createAaratKhataEntry({
            customerId: created.id,
            entryDate: openingDate,
            referenceNo: code,
            entryType: 'Opening',
            description: 'Opening Aarat Trading balance',
            debit: openAaratStr,
            credit: '0.00',
            runningBalance: openAaratStr,
            method: null,
            recordedByName,
          });
        }
      }

      return toCustomerDto(created);
    });
  }

  async update(code: string, input: UpdateCustomerInput, actorName = 'Owner'): Promise<CustomerDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) {
        throw new NotFoundError('Customer not found.');
      }

      let updated = await txRepo.updateMetadata(existing.id, {
        initials: deriveInitials(input.name),
        name: input.name,
        phone: input.phone,
        address: input.address,
        status: input.status,
        notes: input.notes ?? null,
      });

      const openingUpdates: {
        openingStoreBalance?: string;
        storeBalance?: string;
        openingAaratBalance?: string;
        aaratBalance?: string;
      } = {};

      if (input.openingBalance !== undefined) {
        const nextOpenStore = toDbMoney(input.openingBalance, 'openingBalance');
        const deltaStore = subMoney(nextOpenStore, existing.openingStoreBalance);
        if (!deltaStore.isZero()) {
          const nextStoreBal = addMoney(existing.storeBalance, deltaStore);
          openingUpdates.openingStoreBalance = nextOpenStore;
          openingUpdates.storeBalance = toDbMoney(nextStoreBal);
        }
      }

      if (input.openingAaratBalance !== undefined) {
        const nextOpenAarat = toDbMoney(input.openingAaratBalance, 'openingAaratBalance');
        const deltaAarat = subMoney(nextOpenAarat, existing.openingAaratBalance);
        if (!deltaAarat.isZero()) {
          const nextAaratBal = addMoney(existing.aaratBalance, deltaAarat);
          openingUpdates.openingAaratBalance = nextOpenAarat;
          openingUpdates.aaratBalance = toDbMoney(nextAaratBal);
        }
      }

      if (Object.keys(openingUpdates).length > 0) {
        updated = await txRepo.updateOpeningBalances(existing.id, openingUpdates, actorName);
      }

      return toCustomerDto(updated);
    });
  }

  async toggleStatus(code: string): Promise<CustomerDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) {
        throw new NotFoundError('Customer not found.');
      }

      const nextStatus = existing.status === 'Active' ? 'Inactive' : 'Active';
      const updated = await txRepo.updateMetadata(existing.id, {
        initials: existing.initials,
        name: existing.name,
        phone: existing.phone,
        address: existing.address,
        status: nextStatus,
        notes: existing.notes,
      });

      return toCustomerDto(updated);
    });
  }

  async receivePayment(
    code: string,
    input: ReceiveCustomerPaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<CustomerDto> {
    const amountStr = toDbMoney(input.amount, 'amount');

    return this.repo.withTransaction(async (txRepo) => {
      const customer = await txRepo.findByCodeForUpdate(code);
      if (!customer) {
        throw new NotFoundError('Customer not found.');
      }

      const db = txRepo.getDbExecutor();
      const txDate = new Date(`${input.date}T12:00:00Z`);

      if (input.division === 'Agriculture Store') {
        const salesRepo = new DrizzleSalesRepository(db);
        const openInvoices = await txRepo.listOpenPostedStoreSalesForUpdate(customer.id);
        let remainingAmount = parseDecimal(amountStr);
        let runningBalance = parseDecimal(customer.storeBalance);

        for (const inv of openInvoices) {
          if (remainingAmount.lte(0)) break;
          const invDue = subMoney(inv.totalAmount, inv.receivedAmount);
          if (invDue.lte(0)) continue;

          const alloc = remainingAmount.lte(invDue) ? remainingAmount : invDue;
          const allocStr = toDbMoney(alloc);
          const nextInvRec = toDbMoney(addMoney(inv.receivedAmount, allocStr));
          await salesRepo.updateReceivedAmount(inv.id, nextInvRec);

          const paymentNo = await nextDocumentSequence(db, 'PAY', { padLength: 4 });
          const ref = input.reference || paymentNo;
          runningBalance = subMoney(runningBalance, allocStr);

          await txRepo.createStorePayment({
            paymentNo,
            customerId: customer.id,
            saleId: inv.id,
            paymentDate: input.date,
            amount: allocStr,
            method: input.method,
            reference: ref,
            notes: input.notes ? `${input.notes} (${inv.saleNo})` : `Allocated to ${inv.saleNo}`,
            recordedByUserId: actor.userId,
            recordedByName: actor.userName,
          });

          await txRepo.createStoreKhataEntry({
            customerId: customer.id,
            entryDate: input.date,
            referenceNo: ref,
            entryType: 'Payment',
            description: `Payment received for ${inv.saleNo} via ${input.method}`,
            debit: '0.00',
            credit: allocStr,
            runningBalance: toDbMoney(runningBalance),
            method: input.method,
            recordedByName: actor.userName,
          });

          remainingAmount = subMoney(remainingAmount, alloc);
        }

        if (remainingAmount.gt(0)) {
          const remStr = toDbMoney(remainingAmount);
          const openingReceivable = runningBalance.gt(0) ? runningBalance : parseDecimal(0);
          runningBalance = subMoney(runningBalance, remStr);
          const paymentNo = await nextDocumentSequence(db, 'PAY', { padLength: 4 });
          const ref = input.reference || paymentNo;
          const description = openingReceivable.lte(0)
            ? `Advance payment credit via ${input.method}`
            : parseDecimal(remStr).gt(openingReceivable)
              ? `Opening settlement & advance credit via ${input.method}`
              : `Opening Store balance settlement via ${input.method}`;

          await txRepo.createStorePayment({
            paymentNo,
            customerId: customer.id,
            saleId: null,
            paymentDate: input.date,
            amount: remStr,
            method: input.method,
            reference: ref,
            notes: input.notes ?? (runningBalance.lt(0) ? 'Customer advance credit' : null),
            recordedByUserId: actor.userId,
            recordedByName: actor.userName,
          });

          await txRepo.createStoreKhataEntry({
            customerId: customer.id,
            entryDate: input.date,
            referenceNo: ref,
            entryType: 'Payment',
            description,
            debit: '0.00',
            credit: remStr,
            runningBalance: toDbMoney(runningBalance),
            method: input.method,
            recordedByName: actor.userName,
          });
        }

        const updated = await txRepo.updateStoreBalance(customer.id, toDbMoney(runningBalance), txDate);
        return toCustomerDto(updated);
      }

      // Division: Aarat Trading (strictly isolated balance & ledger, backed by unified store_sales)
      const salesRepo = new DrizzleSalesRepository(db);
      const openAaratInvoices = await txRepo.listOpenPostedAaratSalesForUpdate(customer.id);
      let remainingAmount = parseDecimal(amountStr);
      let runningBalance = parseDecimal(customer.aaratBalance);

      for (const inv of openAaratInvoices) {
        if (remainingAmount.lte(0)) break;
        const invDue = subMoney(inv.totalAmount, inv.receivedAmount);
        if (invDue.lte(0)) continue;

        const alloc = remainingAmount.lte(invDue) ? remainingAmount : invDue;
        const allocStr = toDbMoney(alloc);
        const nextInvRec = toDbMoney(addMoney(inv.receivedAmount, allocStr));
        await salesRepo.updateReceivedAmount(inv.id, nextInvRec);

        const paymentNo = await nextDocumentSequence(db, 'PAY', { padLength: 4 });
        const ref = input.reference || paymentNo;
        runningBalance = subMoney(runningBalance, allocStr);

        await txRepo.createStorePayment({
          paymentNo,
          customerId: customer.id,
          saleId: inv.id,
          paymentDate: input.date,
          amount: allocStr,
          method: input.method,
          reference: ref,
          notes: input.notes ? `${input.notes} (${inv.saleNo})` : `Allocated to ${inv.saleNo}`,
          recordedByUserId: actor.userId,
          recordedByName: actor.userName,
        });

        await txRepo.createAaratKhataEntry({
          customerId: customer.id,
          entryDate: input.date,
          referenceNo: ref,
          entryType: 'Payment',
          description: `Aarat receipt for ${inv.saleNo} via ${input.method}`,
          debit: '0.00',
          credit: allocStr,
          runningBalance: toDbMoney(runningBalance),
          method: input.method,
          recordedByName: actor.userName,
        });

        remainingAmount = subMoney(remainingAmount, alloc);
      }

      if (remainingAmount.gt(0)) {
        const remStr = toDbMoney(remainingAmount);
        const openingReceivable = runningBalance.gt(0) ? runningBalance : parseDecimal(0);
        runningBalance = subMoney(runningBalance, remStr);
        const paymentNo = await nextDocumentSequence(db, 'PAY', { padLength: 4 });
        const ref = input.reference || paymentNo;
        const description = openingReceivable.lte(0)
          ? `Aarat advance payment credit via ${input.method}`
          : parseDecimal(remStr).gt(openingReceivable)
            ? `Opening Aarat settlement & advance credit via ${input.method}`
            : `Opening Aarat balance settlement via ${input.method}`;

        await txRepo.createAaratPayment({
          paymentNo,
          customerId: customer.id,
          saleId: null,
          paymentDate: input.date,
          amount: remStr,
          method: input.method,
          reference: ref,
          notes: input.notes ?? (runningBalance.lt(0) ? 'Customer Aarat advance credit' : null),
          recordedByUserId: actor.userId,
          recordedByName: actor.userName,
        });

        await txRepo.createAaratKhataEntry({
          customerId: customer.id,
          entryDate: input.date,
          referenceNo: ref,
          entryType: 'Payment',
          description,
          debit: '0.00',
          credit: remStr,
          runningBalance: toDbMoney(runningBalance),
          method: input.method,
          recordedByName: actor.userName,
        });
      }

      const updated = await txRepo.updateAaratBalance(customer.id, toDbMoney(runningBalance), txDate);
      return toCustomerDto(updated);
    });
  }

  async getLedger(
    code: string,
    division: 'store' | 'aarat' | 'all' = 'all',
  ): Promise<CustomerLedgerEntryDto[]> {
    const customer = await this.repo.findByCodeOrName(code);
    if (!customer) {
      throw new NotFoundError('Customer not found.');
    }
    return this.repo.listLedgerEntries(customer.id, customer.code, division);
  }

  async getLedgerPaginated(
    code: string,
    options: {
      division: 'store' | 'aarat' | 'all';
      from?: string | undefined;
      to?: string | undefined;
      type?: string | undefined;
      search?: string | undefined;
      page: number;
      limit: PageSizeLimit;
    },
  ): Promise<PaginatedResult<CustomerLedgerEntryDto, CustomerLedgerSummary>> {
    const customer = await this.repo.findByCodeOrName(code);
    if (!customer) {
      throw new NotFoundError('Customer not found.');
    }
    const allEntries = await this.repo.listLedgerEntries(customer.id, customer.code, options.division);
    const q = (options.search ?? '').trim().toLowerCase();
    const ty = options.type ?? 'all';
    const f = options.from?.trim() ?? '';
    const t = options.to?.trim() ?? '';

    const filtered = allEntries.filter((e) => {
      const okFrom = !f || !e.isoDate || e.isoDate >= f;
      const okTo = !t || !e.isoDate || e.isoDate <= t;
      const okType =
        ty === 'all' ||
        (ty === 'Opening' && e.reference.startsWith('OPEN')) ||
        (ty === 'Sale' && e.reference.startsWith('INV') && e.type !== 'Cash Given') ||
        (ty === 'Cash Given' && e.type === 'Cash Given') ||
        (ty === 'Aarat Sale' && e.reference.startsWith('AAR')) ||
        (ty === 'Payment' && e.credit > 0);
      const okQ =
        !q || e.reference.toLowerCase().includes(q) || e.description.toLowerCase().includes(q);
      return okFrom && okTo && okType && okQ;
    });

    const totalBalance = toMoneyNumber(customer.storeBalance) + toMoneyNumber(customer.aaratBalance);
    const summary: CustomerLedgerSummary = {
      sumDebit: filtered.reduce((s, e) => s + e.debit, 0),
      sumCredit: filtered.reduce((s, e) => s + e.credit, 0),
      totalDebits: allEntries.reduce((s, e) => s + e.debit, 0),
      totalCredits: allEntries.reduce((s, e) => s + e.credit, 0),
      closingBalance:
        filtered.length > 0 ? filtered[filtered.length - 1]!.runningBalance : totalBalance,
    };

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async deleteCustomer(code: string): Promise<{ deletedCode: string }> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) throw new NotFoundError('Customer not found.');

      const hasRefs = await txRepo.hasTransactionReferences(existing.id);
      if (hasRefs) {
        throw new ConflictError(
          `Cannot delete customer ${existing.code} because sales or payments exist. Delete those entries first or set status to Inactive.`,
        );
      }

      await txRepo.deleteCustomerAndOpeningEntries(existing.id);
      return { deletedCode: existing.code };
    });
  }

  async updatePayment(
    code: string,
    paymentNo: string,
    input: UpdateCustomerPaymentInput,
  ): Promise<CustomerDto> {
    const nextAmountStr = toDbMoney(input.amount, 'amount');
    return this.repo.withTransaction(async (txRepo) => {
      const customer = await txRepo.findByCodeForUpdate(code);
      if (!customer) throw new NotFoundError('Customer not found.');

      const found = await txRepo.findPaymentByNoForUpdate(customer.id, paymentNo);
      if (!found) throw new NotFoundError('Customer payment not found.');

      const delta = subMoney(nextAmountStr, found.row.amount);
      const db = txRepo.getDbExecutor();
      const txDate = new Date(`${input.date}T12:00:00Z`);

      if (found.division === 'Agriculture Store') {
        if (found.row.saleId) {
          const salesRepo = new DrizzleSalesRepository(db);
          const sale = await salesRepo.findByIdOrNoForUpdate(found.row.saleId);
          if (!sale) throw new NotFoundError('Linked Store sale not found.');
          const nextRec = addMoney(sale.receivedAmount, delta);
          if (nextRec.lt(0) || nextRec.gt(parseDecimal(sale.totalAmount))) {
            throw new ConflictError(
              `Updated payment exceeds Store sale total (PKR ${sale.totalAmount}).`,
            );
          }
          await salesRepo.updateReceivedAmount(sale.id, toDbMoney(nextRec));
        }

        const nextStoreBal = subMoney(customer.storeBalance, delta);

        await txRepo.updatePaymentRecord(customer.id, found, {
          amount: nextAmountStr,
          date: input.date,
          method: input.method,
          reference: input.reference || found.row.paymentNo,
          notes: input.notes ?? null,
        });
        const updated = await txRepo.updateStoreBalance(customer.id, toDbMoney(nextStoreBal), txDate);
        return toCustomerDto(updated);
      }

      if (found.row.saleId) {
        const salesRepo = new DrizzleSalesRepository(db);
        const sale = await salesRepo.findByIdOrNoForUpdate(found.row.saleId);
        if (!sale) throw new NotFoundError('Linked Aarat sale not found.');
        const nextRec = addMoney(sale.receivedAmount, delta);
        if (nextRec.lt(0) || nextRec.gt(parseDecimal(sale.totalAmount))) {
          throw new ConflictError(
            `Updated payment exceeds Aarat sale total (PKR ${sale.totalAmount}).`,
          );
        }
        await salesRepo.updateReceivedAmount(sale.id, toDbMoney(nextRec));
      }

      const nextAaratBal = subMoney(customer.aaratBalance, delta);

      await txRepo.updatePaymentRecord(customer.id, found, {
        amount: nextAmountStr,
        date: input.date,
        method: input.method,
        reference: input.reference || found.row.paymentNo,
        notes: input.notes ?? null,
      });
      const updated = await txRepo.updateAaratBalance(customer.id, toDbMoney(nextAaratBal), txDate);
      return toCustomerDto(updated);
    });
  }

  async deletePayment(code: string, paymentNo: string): Promise<CustomerDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const customer = await txRepo.findByCodeForUpdate(code);
      if (!customer) throw new NotFoundError('Customer not found.');

      const found = await txRepo.findPaymentByNoForUpdate(customer.id, paymentNo);
      if (!found) throw new NotFoundError('Customer payment not found.');

      const db = txRepo.getDbExecutor();
      if (found.division === 'Agriculture Store') {
        if (found.row.saleId) {
          const salesRepo = new DrizzleSalesRepository(db);
          const sale = await salesRepo.findByIdOrNoForUpdate(found.row.saleId);
          if (sale) {
            const nextRec = subMoney(sale.receivedAmount, found.row.amount);
            await salesRepo.updateReceivedAmount(sale.id, toDbMoney(nextRec.lt(0) ? 0 : nextRec));
          }
        }
        const nextStoreBal = addMoney(customer.storeBalance, found.row.amount);
        await txRepo.deletePaymentRecord(customer.id, found);
        const updated = await txRepo.updateStoreBalance(
          customer.id,
          toDbMoney(nextStoreBal),
          new Date(),
        );
        return toCustomerDto(updated);
      }

      if (found.row.saleId) {
        const salesRepo = new DrizzleSalesRepository(db);
        const sale = await salesRepo.findByIdOrNoForUpdate(found.row.saleId);
        if (sale) {
          const nextRec = subMoney(sale.receivedAmount, found.row.amount);
          await salesRepo.updateReceivedAmount(sale.id, toDbMoney(nextRec.lt(0) ? 0 : nextRec));
        }
      }
      const nextAaratBal = addMoney(customer.aaratBalance, found.row.amount);
      await txRepo.deletePaymentRecord(customer.id, found);
      const updated = await txRepo.updateAaratBalance(
        customer.id,
        toDbMoney(nextAaratBal),
        new Date(),
      );
      return toCustomerDto(updated);
    });
  }
}

export const defaultCustomersService = new CustomersService();
