import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors/AppError.js';
import {
  addMoney,
  compareDecimal,
  parseDecimal,
  subMoney,
  toDbMoney,
  toMoneyNumber,
} from '../../../shared/money/money.js';
import { DrizzlePurchasesRepository } from '../purchases/purchases.repository.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
import {
  deriveInitials,
  formatDisplayDate,
  toIsoDate,
} from '../../../shared/types/common.js';
import {
  defaultSuppliersRepository,
  type SuppliersRepository,
} from './suppliers.repository.js';
import {
  buildPaginatedResult,
  paginateArray,
  type PageSizeLimit,
  type PaginatedResult,
} from '../../../shared/pagination/pagination.js';
import type {
  CreateSupplierInput,
  MakeSupplierPaymentInput,
  UpdateSupplierInput,
} from './suppliers.schema.js';
import type {
  KhataLedgerEntryDto,
  StoredSupplier,
  SupplierDto,
  SupplierLedgerSummary,
  SupplierListSummary,
} from './suppliers.types.js';

export function toSupplierDto(row: StoredSupplier): SupplierDto {
  const effectiveDate = row.lastTxDate ?? row.createdAt;
  const isoDate = toIsoDate(effectiveDate);
  return {
    code: row.code,
    initials: row.initials,
    name: row.name,
    contactPerson: row.contactPerson,
    phone: row.phone,
    address: row.address,
    openingBalance: toMoneyNumber(row.openingBalance),
    currentBalance: toMoneyNumber(row.currentBalance),
    lastTx: formatDisplayDate(isoDate),
    isoDate,
    status: row.status,
    notes: row.notes,
  };
}

export class SuppliersService {
  private readonly repo: SuppliersRepository;

  constructor(repo: SuppliersRepository = defaultSuppliersRepository) {
    this.repo = repo;
  }

  async list(options?: {
    search?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<SupplierDto[]> {
    const rows = await this.repo.list(options);
    return rows.map(toSupplierDto);
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    offset: number;
    search?: string | undefined;
    balance?: 'all' | 'outstanding' | 'advance' | 'zero' | undefined;
    status?: 'all' | 'Active' | 'Inactive' | undefined;
    date?: string | undefined;
  }): Promise<PaginatedResult<SupplierDto, SupplierListSummary>> {
    const { rows, total, summary } = await this.repo.listPaginated({
      search: options.search,
      balance: options.balance,
      status: options.status,
      date: options.date,
      limit: options.limit === 'all' ? undefined : options.limit,
      offset: options.limit === 'all' ? 0 : options.offset,
    });
    return buildPaginatedResult(
      rows.map(toSupplierDto),
      total,
      options.page,
      options.limit,
      summary,
    );
  }

  async getByCodeOrName(codeOrName: string): Promise<SupplierDto> {
    const found = await this.repo.findByCodeOrName(codeOrName);
    if (!found) {
      throw new NotFoundError('Supplier not found.');
    }
    return toSupplierDto(found);
  }

  async create(
    input: CreateSupplierInput,
    actorOrName: string | { userId: string; userName: string },
  ): Promise<SupplierDto> {
    const recordedByName = typeof actorOrName === 'string' ? actorOrName : actorOrName.userName;
    const recordedByUserId = typeof actorOrName === 'string' ? null : actorOrName.userId;

    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      const code = await nextDocumentSequence(db, 'SUP', { padLength: 3 });
      const openingStr = toDbMoney(input.openingBalance, 'openingBalance');
      const now = new Date();
      const hasAmount = compareDecimal(openingStr, 0) > 0;
      const isAdvance = input.openingBalanceType === 'advance';
      const openingDate = input.openingDate ?? toIsoDate(now);
      const openingTs = new Date(`${openingDate}T12:00:00Z`);
      const initialBalance = isAdvance
        ? hasAmount
          ? toDbMoney(subMoney('0.00', openingStr))
          : '0.00'
        : openingStr;

      const created = await txRepo.create({
        code,
        initials: deriveInitials(input.name),
        name: input.name,
        contactPerson: input.contactPerson || null,
        phone: input.phone,
        address: input.address,
        openingBalance: isAdvance ? '0.00' : openingStr,
        currentBalance: initialBalance,
        lastTxDate: hasAmount ? openingTs : null,
        status: input.status,
        notes: input.notes ?? null,
      });

      if (hasAmount) {
        if (isAdvance) {
          if (!recordedByUserId) {
            throw new ValidationError('Authenticated user is required to record advance payments.');
          }
          const paymentNo = await nextDocumentSequence(db, 'PAY', { padLength: 4 });
          await txRepo.createPayment({
            paymentNo,
            supplierId: created.id,
            purchaseId: null,
            paymentDate: openingDate,
            amount: openingStr,
            method: input.advancePaymentMethod,
            reference: paymentNo,
            notes: 'Initial supplier advance payment',
            recordedByUserId,
            recordedByName,
          });
          await txRepo.createKhataEntry({
            supplierId: created.id,
            entryDate: openingDate,
            referenceNo: paymentNo,
            entryType: 'Payment',
            description: `Initial supplier advance payment via ${input.advancePaymentMethod}`,
            debit: openingStr,
            credit: '0.00',
            runningBalance: initialBalance,
            method: input.advancePaymentMethod,
            recordedByName,
          });
        } else {
          await txRepo.createKhataEntry({
            supplierId: created.id,
            entryDate: openingDate,
            referenceNo: code,
            entryType: 'Opening',
            description: 'Opening payable balance',
            debit: '0.00',
            credit: openingStr,
            runningBalance: openingStr,
            method: null,
            recordedByName,
          });
        }
      }

      return toSupplierDto(created);
    });
  }

  async update(codeOrName: string, input: UpdateSupplierInput, actorName = 'Owner'): Promise<SupplierDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeOrName(codeOrName);
      if (!existing) {
        throw new NotFoundError('Supplier not found.');
      }
      const locked = await txRepo.findByCodeForUpdate(existing.code);
      if (!locked) {
        throw new NotFoundError('Supplier not found.');
      }

      let updated = await txRepo.updateMetadata(locked.id, {
        initials: deriveInitials(input.name),
        name: input.name,
        contactPerson: input.contactPerson ?? null,
        phone: input.phone,
        address: input.address,
        status: input.status,
        notes: input.notes ?? null,
      });

      if (input.openingBalance !== undefined) {
        const nextOpenStr = toDbMoney(input.openingBalance, 'openingBalance');
        const deltaOpen = subMoney(nextOpenStr, locked.openingBalance);
        if (!deltaOpen.isZero()) {
          const nextCurBal = addMoney(locked.currentBalance, deltaOpen);
          updated = await txRepo.updateOpeningBalance(
            locked.id,
            nextOpenStr,
            toDbMoney(nextCurBal),
            actorName,
          );
        }
      }

      return toSupplierDto(updated);
    });
  }

  async toggleStatus(codeOrName: string): Promise<SupplierDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeOrName(codeOrName);
      if (!existing) {
        throw new NotFoundError('Supplier not found.');
      }
      const locked = await txRepo.findByCodeForUpdate(existing.code);
      if (!locked) {
        throw new NotFoundError('Supplier not found.');
      }

      const nextStatus = locked.status === 'Active' ? 'Inactive' : 'Active';
      const updated = await txRepo.updateMetadata(locked.id, {
        initials: locked.initials,
        name: locked.name,
        contactPerson: locked.contactPerson,
        phone: locked.phone,
        address: locked.address,
        status: nextStatus,
        notes: locked.notes,
      });

      return toSupplierDto(updated);
    });
  }

  async makePayment(
    code: string,
    input: MakeSupplierPaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<SupplierDto> {
    const paymentAmountStr = toDbMoney(input.amount, 'amount');

    return this.repo.withTransaction(async (txRepo) => {
      const supplier = await txRepo.findByCodeForUpdate(code);
      if (!supplier) {
        throw new NotFoundError('Supplier not found.');
      }

      if (compareDecimal(paymentAmountStr, supplier.currentBalance) > 0) {
        throw new ConflictError(
          `Payment of PKR ${paymentAmountStr} exceeds current supplier payable balance of PKR ${supplier.currentBalance}.`,
        );
      }

      const unpaidPurchaseBills = await txRepo.sumPostedUnpaidBills(supplier.id);
      const unbilledOpening = subMoney(supplier.currentBalance, unpaidPurchaseBills);
      if (unbilledOpening.lte(0)) {
        throw new ConflictError(
          'Supplier payments against purchases must be recorded in the Store Purchases module so purchase bills update automatically.',
        );
      }
      if (compareDecimal(paymentAmountStr, unbilledOpening) > 0) {
        throw new ConflictError(
          `Only PKR ${toDbMoney(unbilledOpening)} of brought-forward opening balance can be settled directly. Settle the remaining PKR ${unpaidPurchaseBills} in the Store Purchases module.`,
        );
      }

      const newBalance = toDbMoney(subMoney(supplier.currentBalance, paymentAmountStr));
      const paymentNo = await nextDocumentSequence(txRepo.getDbExecutor(), 'PAY', {
        padLength: 4,
      });

      await txRepo.createPayment({
        paymentNo,
        supplierId: supplier.id,
        purchaseId: null,
        paymentDate: input.date,
        amount: paymentAmountStr,
        method: input.method,
        reference: input.reference || paymentNo,
        notes: input.notes ?? null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      await txRepo.createKhataEntry({
        supplierId: supplier.id,
        entryDate: input.date,
        referenceNo: input.reference || paymentNo,
        entryType: 'Payment',
        description: `Opening balance settlement via ${input.method}`,
        debit: paymentAmountStr,
        credit: '0.00',
        runningBalance: newBalance,
        method: input.method,
        recordedByName: actor.userName,
      });

      const updated = await txRepo.updateBalanceAndLastTx(
        supplier.id,
        newBalance,
        new Date(`${input.date}T12:00:00Z`),
      );
      return toSupplierDto(updated);
    });
  }

  async getLedger(codeOrName: string): Promise<KhataLedgerEntryDto[]> {
    const supplier = await this.repo.findByCodeOrName(codeOrName);
    if (!supplier) {
      throw new NotFoundError('Supplier not found.');
    }
    return this.repo.listLedgerEntries(supplier.id, supplier.code);
  }

  async getLedgerPaginated(
    codeOrName: string,
    options: {
      from?: string | undefined;
      to?: string | undefined;
      type?: string | undefined;
      search?: string | undefined;
      page: number;
      limit: PageSizeLimit;
    },
  ): Promise<PaginatedResult<KhataLedgerEntryDto, SupplierLedgerSummary>> {
    const supplier = await this.repo.findByCodeOrName(codeOrName);
    if (!supplier) {
      throw new NotFoundError('Supplier not found.');
    }
    const allEntries = await this.repo.listLedgerEntries(supplier.id, supplier.code);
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
        (ty === 'Purchase' && e.reference.startsWith('PUR')) ||
        (ty === 'Payment' && e.debit > 0);
      const okQ =
        !q || e.reference.toLowerCase().includes(q) || e.description.toLowerCase().includes(q);
      return okFrom && okTo && okType && okQ;
    });

    const summary: SupplierLedgerSummary = {
      totalPurchases: allEntries
        .filter((e) => e.reference.startsWith('PUR'))
        .reduce((s, e) => s + e.credit, 0),
      totalPayments: allEntries.reduce((s, e) => s + e.debit, 0),
      sumDebit: filtered.reduce((s, e) => s + e.debit, 0),
      sumCredit: filtered.reduce((s, e) => s + e.credit, 0),
      closingBalance:
        filtered.length > 0
          ? filtered[filtered.length - 1]!.runningBalance
          : toMoneyNumber(supplier.currentBalance),
    };

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async deleteSupplier(codeOrName: string): Promise<{ deletedCode: string }> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeOrName(codeOrName);
      if (!existing) {
        throw new NotFoundError('Supplier not found.');
      }
      const locked = await txRepo.findByCodeForUpdate(existing.code);
      if (!locked) {
        throw new NotFoundError('Supplier not found.');
      }
      const hasRefs = await txRepo.hasTransactionReferences(locked.id);
      if (hasRefs) {
        throw new ConflictError(
          `Cannot delete supplier ${locked.code} because purchases or payments exist. Delete those entries first or set status to Inactive.`,
        );
      }
      await txRepo.deleteSupplierAndOpeningEntries(locked.id);
      return { deletedCode: locked.code };
    });
  }

  async updatePayment(
    code: string,
    paymentNo: string,
    input: MakeSupplierPaymentInput,
  ): Promise<SupplierDto> {
    const nextAmountStr = toDbMoney(input.amount, 'amount');
    return this.repo.withTransaction(async (txRepo) => {
      const supplier = await txRepo.findByCodeForUpdate(code);
      if (!supplier) throw new NotFoundError('Supplier not found.');

      const payment = await txRepo.findPaymentByNoForUpdate(supplier.id, paymentNo);
      if (!payment) throw new NotFoundError('Supplier payment not found.');

      const delta = subMoney(nextAmountStr, payment.amount);
      if (payment.purchaseId) {
        const purchasesRepo = new DrizzlePurchasesRepository(txRepo.getDbExecutor());
        const purchase = await purchasesRepo.findByIdOrNoForUpdate(payment.purchaseId);
        if (!purchase) throw new NotFoundError('Linked purchase not found.');
        const nextPaid = addMoney(purchase.paidAmount, delta);
        if (nextPaid.lt(0) || nextPaid.gt(parseDecimal(purchase.totalAmount))) {
          throw new ConflictError(
            `Updated payment amount exceeds purchase total (PKR ${purchase.totalAmount}).`,
          );
        }
        await purchasesRepo.updatePaidAmount(purchase.id, toDbMoney(nextPaid));
      }

      const nextSupplierBal = subMoney(supplier.currentBalance, delta);

      await txRepo.updatePaymentRecord(payment.id, supplier.id, payment, {
        amount: nextAmountStr,
        date: input.date,
        method: input.method,
        reference: input.reference || payment.paymentNo,
        notes: input.notes ?? null,
      });

      const updated = await txRepo.updateBalanceAndLastTx(
        supplier.id,
        toDbMoney(nextSupplierBal),
        new Date(`${input.date}T12:00:00Z`),
      );
      return toSupplierDto(updated);
    });
  }

  async deletePayment(code: string, paymentNo: string): Promise<SupplierDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const supplier = await txRepo.findByCodeForUpdate(code);
      if (!supplier) throw new NotFoundError('Supplier not found.');

      const payment = await txRepo.findPaymentByNoForUpdate(supplier.id, paymentNo);
      if (!payment) throw new NotFoundError('Supplier payment not found.');

      if (payment.purchaseId) {
        const purchasesRepo = new DrizzlePurchasesRepository(txRepo.getDbExecutor());
        const purchase = await purchasesRepo.findByIdOrNoForUpdate(payment.purchaseId);
        if (purchase) {
          const nextPaid = subMoney(purchase.paidAmount, payment.amount);
          await purchasesRepo.updatePaidAmount(
            purchase.id,
            toDbMoney(nextPaid.lt(0) ? 0 : nextPaid),
          );
        }
      }

      const nextSupplierBal = addMoney(supplier.currentBalance, payment.amount);
      await txRepo.deletePaymentRecord(supplier.id, payment);
      const updated = await txRepo.updateBalanceAndLastTx(
        supplier.id,
        toDbMoney(nextSupplierBal),
        new Date(),
      );
      return toSupplierDto(updated);
    });
  }
}

export const defaultSuppliersService = new SuppliersService();
