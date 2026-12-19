import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  storePurchases,
  storeSupplierKhataEntries,
  storeSupplierPayments,
  storeSuppliers,
} from '../../../core/database/schema/index.js';
import { formatDisplayDate, toIsoDate } from '../../../shared/types/common.js';
import { compareDecimal, parseDecimal, toDbMoney, toMoneyNumber } from '../../../shared/money/money.js';
import type {
  CreateSupplierKhataEntryInput,
  CreateSupplierPaymentInput,
  CreateSupplierRecordInput,
  KhataLedgerEntryDto,
  StoredSupplier,
  UpdateSupplierRecordInput,
} from './suppliers.types.js';

export interface SuppliersRepository {
  withTransaction<T>(fn: (txRepo: SuppliersRepository) => Promise<T>): Promise<T>;
  getDbExecutor(): DbExecutor;
  list(options?: { search?: string | undefined; limit?: number; offset?: number }): Promise<StoredSupplier[]>;
  findByCodeOrName(codeOrName: string): Promise<StoredSupplier | null>;
  findByCodeForUpdate(code: string): Promise<StoredSupplier | null>;
  findByIdForUpdate(id: string): Promise<StoredSupplier | null>;
  create(input: CreateSupplierRecordInput): Promise<StoredSupplier>;
  updateMetadata(id: string, input: UpdateSupplierRecordInput): Promise<StoredSupplier>;
  sumPostedUnpaidBills(supplierId: string): Promise<string>;
  updateBalanceAndLastTx(id: string, currentBalance: string, lastTxDate: Date): Promise<StoredSupplier>;
  createPayment(input: CreateSupplierPaymentInput): Promise<void>;
  createKhataEntry(input: CreateSupplierKhataEntryInput): Promise<void>;
  listLedgerEntries(supplierId: string, supplierCode: string): Promise<KhataLedgerEntryDto[]>;
  updateOpeningBalance(
    supplierId: string,
    openingBalance: string,
    currentBalance: string,
    actorName: string,
  ): Promise<StoredSupplier>;
  hasTransactionReferences(supplierId: string): Promise<boolean>;
  deleteSupplierAndOpeningEntries(supplierId: string): Promise<void>;
  findPaymentByNoForUpdate(
    supplierId: string,
    paymentNo: string,
  ): Promise<typeof storeSupplierPayments.$inferSelect | null>;
  updatePaymentRecord(
    paymentId: string,
    supplierId: string,
    oldPayment: typeof storeSupplierPayments.$inferSelect,
    next: { amount: string; date: string; method: string; reference: string; notes: string | null },
  ): Promise<void>;
  deletePaymentRecord(
    supplierId: string,
    payment: typeof storeSupplierPayments.$inferSelect,
  ): Promise<void>;
}

function toStoredSupplier(row: typeof storeSuppliers.$inferSelect): StoredSupplier {
  return {
    id: row.id,
    code: row.code,
    initials: row.initials,
    name: row.name,
    contactPerson: row.contactPerson,
    phone: row.phone,
    address: row.address,
    openingBalance: row.openingBalance,
    currentBalance: row.currentBalance,
    lastTxDate: row.lastTxDate,
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleSuppliersRepository implements SuppliersRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  private get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  getDbExecutor(): DbExecutor {
    return this.db;
  }

  async withTransaction<T>(fn: (txRepo: SuppliersRepository) => Promise<T>): Promise<T> {
    if (this.executor !== null) {
      return fn(this);
    }
    return withTransaction(async (tx) => fn(new DrizzleSuppliersRepository(tx)));
  }

  async list(options?: { search?: string | undefined; limit?: number; offset?: number }): Promise<StoredSupplier[]> {
    const limit = Math.min(options?.limit ?? 200, 200);
    const offset = options?.offset ?? 0;
    const search = options?.search?.trim();

    const baseQuery = this.db.select().from(storeSuppliers);
    const filtered = search
      ? baseQuery.where(
          or(
            ilike(storeSuppliers.code, `%${search}%`),
            ilike(storeSuppliers.name, `%${search}%`),
            ilike(storeSuppliers.phone, `%${search}%`),
          ),
        )
      : baseQuery;

    const rows = await filtered
      .orderBy(desc(storeSuppliers.createdAt))
      .limit(limit)
      .offset(offset);

    return rows.map(toStoredSupplier);
  }

  async findByCodeOrName(codeOrName: string): Promise<StoredSupplier | null> {
    const normalized = codeOrName.trim();
    const rows = await this.db
      .select()
      .from(storeSuppliers)
      .where(
        or(
          sql`lower(${storeSuppliers.code}) = ${normalized.toLowerCase()}`,
          sql`lower(${storeSuppliers.name}) = ${normalized.toLowerCase()}`,
        ),
      )
      .limit(1);
    return rows[0] ? toStoredSupplier(rows[0]) : null;
  }

  async findByCodeForUpdate(code: string): Promise<StoredSupplier | null> {
    const normalized = code.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(storeSuppliers)
      .where(sql`upper(${storeSuppliers.code}) = ${normalized}`)
      .for('update')
      .limit(1);
    return rows[0] ? toStoredSupplier(rows[0]) : null;
  }

  async findByIdForUpdate(id: string): Promise<StoredSupplier | null> {
    const rows = await this.db
      .select()
      .from(storeSuppliers)
      .where(eq(storeSuppliers.id, id))
      .for('update')
      .limit(1);
    return rows[0] ? toStoredSupplier(rows[0]) : null;
  }

  async create(input: CreateSupplierRecordInput): Promise<StoredSupplier> {
    const rows = await this.db
      .insert(storeSuppliers)
      .values({
        code: input.code,
        initials: input.initials,
        name: input.name,
        contactPerson: input.contactPerson,
        phone: input.phone,
        address: input.address,
        openingBalance: input.openingBalance,
        currentBalance: input.currentBalance,
        lastTxDate: input.lastTxDate,
        status: input.status,
        notes: input.notes,
      })
      .returning();

    const created = rows[0];
    if (!created) {
      throw new Error('Failed to create supplier record.');
    }
    return toStoredSupplier(created);
  }

  async updateMetadata(id: string, input: UpdateSupplierRecordInput): Promise<StoredSupplier> {
    const rows = await this.db
      .update(storeSuppliers)
      .set({
        initials: input.initials,
        name: input.name,
        contactPerson: input.contactPerson,
        phone: input.phone,
        address: input.address,
        status: input.status,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(eq(storeSuppliers.id, id))
      .returning();

    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update supplier metadata.');
    }
    return toStoredSupplier(updated);
  }

  async sumPostedUnpaidBills(supplierId: string): Promise<string> {
    const rows = await this.db
      .select({
        unpaid: sql<string>`COALESCE(SUM(${storePurchases.totalAmount} - ${storePurchases.paidAmount}), '0.00')`,
      })
      .from(storePurchases)
      .where(and(eq(storePurchases.supplierId, supplierId), eq(storePurchases.status, 'Posted')));
    return rows[0]?.unpaid ?? '0.00';
  }

  async updateBalanceAndLastTx(
    id: string,
    currentBalance: string,
    lastTxDate: Date,
  ): Promise<StoredSupplier> {
    const rows = await this.db
      .update(storeSuppliers)
      .set({
        currentBalance,
        lastTxDate,
        updatedAt: new Date(),
      })
      .where(eq(storeSuppliers.id, id))
      .returning();

    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update supplier balance.');
    }
    return toStoredSupplier(updated);
  }

  async createPayment(input: CreateSupplierPaymentInput): Promise<void> {
    await this.db.insert(storeSupplierPayments).values({
      paymentNo: input.paymentNo,
      supplierId: input.supplierId,
      purchaseId: input.purchaseId,
      paymentDate: input.paymentDate,
      amount: input.amount,
      method: input.method,
      reference: input.reference,
      notes: input.notes,
      recordedByUserId: input.recordedByUserId,
      recordedByName: input.recordedByName,
    });
  }

  async createKhataEntry(input: CreateSupplierKhataEntryInput): Promise<void> {
    await this.db.insert(storeSupplierKhataEntries).values({
      supplierId: input.supplierId,
      entryDate: input.entryDate,
      referenceNo: input.referenceNo,
      entryType: input.entryType,
      description: input.description,
      debit: input.debit,
      credit: input.credit,
      runningBalance: input.runningBalance,
      method: input.method,
      recordedByName: input.recordedByName,
    });
  }

  async listLedgerEntries(supplierId: string, supplierCode: string): Promise<KhataLedgerEntryDto[]> {
    const rows = await this.db
      .select()
      .from(storeSupplierKhataEntries)
      .where(eq(storeSupplierKhataEntries.supplierId, supplierId))
      .orderBy(storeSupplierKhataEntries.createdAt)
      .limit(500);

    return rows.map((row) => ({
      id: row.id,
      partyCode: supplierCode,
      partyType: 'supplier',
      division: 'Agriculture Store',
      date: formatDisplayDate(row.entryDate),
      isoDate: toIsoDate(new Date(`${row.entryDate}T00:00:00Z`)),
      reference: row.referenceNo,
      type:
        row.entryType === 'Opening' ||
        row.entryType === 'Purchase' ||
        row.entryType === 'Payment' ||
        row.entryType === 'Reversal' ||
        row.entryType === 'Adjustment'
          ? row.entryType
          : 'Purchase',
      description: row.description,
      debit: toMoneyNumber(row.debit),
      credit: toMoneyNumber(row.credit),
      runningBalance: toMoneyNumber(row.runningBalance),
      ...(row.method ? { method: row.method } : {}),
      recordedBy: row.recordedByName,
    }));
  }

  async deletePaymentsByPurchaseId(
    purchaseId: string,
  ): Promise<Array<{ paymentNo: string; reference: string }>> {
    const rows = await this.db
      .delete(storeSupplierPayments)
      .where(eq(storeSupplierPayments.purchaseId, purchaseId))
      .returning({
        paymentNo: storeSupplierPayments.paymentNo,
        reference: storeSupplierPayments.reference,
      });
    return rows;
  }

  async deleteKhataEntriesForDocument(
    supplierId: string,
    documentNo: string,
    linkedPaymentRefs: Array<{ paymentNo: string; reference: string }>,
  ): Promise<void> {
    const entries = await this.db
      .select()
      .from(storeSupplierKhataEntries)
      .where(eq(storeSupplierKhataEntries.supplierId, supplierId));

    const refSet = new Set<string>();
    for (const p of linkedPaymentRefs) {
      if (p.paymentNo) refSet.add(p.paymentNo);
      if (p.reference) refSet.add(p.reference);
    }

    for (const entry of entries) {
      const matchesDoc = entry.referenceNo === documentNo;
      const matchesPay =
        entry.entryType === 'Payment' &&
        refSet.has(entry.referenceNo) &&
        (entry.description.includes(documentNo) ||
          linkedPaymentRefs.some((p) => p.paymentNo === entry.referenceNo));
      if (matchesDoc || matchesPay) {
        await this.db
          .delete(storeSupplierKhataEntries)
          .where(eq(storeSupplierKhataEntries.id, entry.id));
      }
    }

    await this.resequenceKhataBalances(supplierId);
  }

  async resequenceKhataBalances(supplierId: string): Promise<void> {
    const entries = await this.db
      .select()
      .from(storeSupplierKhataEntries)
      .where(eq(storeSupplierKhataEntries.supplierId, supplierId))
      .orderBy(asc(storeSupplierKhataEntries.createdAt), asc(storeSupplierKhataEntries.id));

    let running = parseDecimal(0);
    for (const row of entries) {
      running = running.plus(parseDecimal(row.credit)).minus(parseDecimal(row.debit));
      const nextBalStr = toDbMoney(running);
      if (row.runningBalance !== nextBalStr) {
        await this.db
          .update(storeSupplierKhataEntries)
          .set({ runningBalance: nextBalStr })
          .where(eq(storeSupplierKhataEntries.id, row.id));
      }
    }
  }

  async updateOpeningBalance(
    supplierId: string,
    openingBalance: string,
    currentBalance: string,
    actorName: string,
  ): Promise<StoredSupplier> {
    const rows = await this.db
      .update(storeSuppliers)
      .set({ openingBalance, currentBalance, updatedAt: new Date() })
      .where(eq(storeSuppliers.id, supplierId))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update supplier opening balance.');

    const existingOpening = await this.db
      .select()
      .from(storeSupplierKhataEntries)
      .where(
        and(
          eq(storeSupplierKhataEntries.supplierId, supplierId),
          eq(storeSupplierKhataEntries.entryType, 'Opening'),
        ),
      )
      .limit(1);

    if (existingOpening[0]) {
      if (compareDecimal(openingBalance, 0) === 0) {
        await this.db
          .delete(storeSupplierKhataEntries)
          .where(eq(storeSupplierKhataEntries.id, existingOpening[0].id));
      } else {
        await this.db
          .update(storeSupplierKhataEntries)
          .set({ credit: openingBalance, debit: '0.00' })
          .where(eq(storeSupplierKhataEntries.id, existingOpening[0].id));
      }
    } else if (compareDecimal(openingBalance, 0) > 0) {
      await this.db.insert(storeSupplierKhataEntries).values({
        supplierId,
        entryDate: toIsoDate(updated.createdAt),
        referenceNo: updated.code,
        entryType: 'Opening',
        description: 'Opening brought forward payable balance',
        debit: '0.00',
        credit: openingBalance,
        runningBalance: openingBalance,
        method: null,
        recordedByName: actorName,
      });
    }

    await this.resequenceKhataBalances(supplierId);
    return toStoredSupplier(updated);
  }

  async hasTransactionReferences(supplierId: string): Promise<boolean> {
    const [purRows, payRows] = await Promise.all([
      this.db
        .select({ id: storePurchases.id })
        .from(storePurchases)
        .where(eq(storePurchases.supplierId, supplierId))
        .limit(1),
      this.db
        .select({ id: storeSupplierPayments.id })
        .from(storeSupplierPayments)
        .where(eq(storeSupplierPayments.supplierId, supplierId))
        .limit(1),
    ]);
    return purRows.length > 0 || payRows.length > 0;
  }

  async deleteSupplierAndOpeningEntries(supplierId: string): Promise<void> {
    await this.db
      .delete(storeSupplierKhataEntries)
      .where(eq(storeSupplierKhataEntries.supplierId, supplierId));
    await this.db.delete(storeSuppliers).where(eq(storeSuppliers.id, supplierId));
  }

  async findPaymentByNoForUpdate(
    supplierId: string,
    paymentNo: string,
  ): Promise<typeof storeSupplierPayments.$inferSelect | null> {
    const normalized = paymentNo.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(storeSupplierPayments)
      .where(
        and(
          eq(storeSupplierPayments.supplierId, supplierId),
          sql`(upper(${storeSupplierPayments.paymentNo}) = ${normalized} OR upper(${storeSupplierPayments.reference}) = ${normalized})`,
        ),
      )
      .for('update')
      .limit(1);
    return rows[0] ?? null;
  }

  private async findPaymentKhataEntry(
    supplierId: string,
    payment: typeof storeSupplierPayments.$inferSelect,
  ) {
    const entries = await this.db
      .select()
      .from(storeSupplierKhataEntries)
      .where(
        and(
          eq(storeSupplierKhataEntries.supplierId, supplierId),
          eq(storeSupplierKhataEntries.entryType, 'Payment'),
        ),
      )
      .orderBy(desc(storeSupplierKhataEntries.createdAt));

    return (
      entries.find(
        (e) =>
          (e.referenceNo === payment.reference || e.referenceNo === payment.paymentNo) &&
          e.debit === payment.amount,
      ) ??
      entries.find((e) => e.referenceNo === payment.reference || e.referenceNo === payment.paymentNo) ??
      null
    );
  }

  async updatePaymentRecord(
    paymentId: string,
    supplierId: string,
    oldPayment: typeof storeSupplierPayments.$inferSelect,
    next: { amount: string; date: string; method: string; reference: string; notes: string | null },
  ): Promise<void> {
    const nextRef = next.reference || oldPayment.paymentNo;
    await this.db
      .update(storeSupplierPayments)
      .set({
        amount: next.amount,
        paymentDate: next.date,
        method: next.method,
        reference: nextRef,
        notes: next.notes,
      })
      .where(eq(storeSupplierPayments.id, paymentId));

    const khataEntry = await this.findPaymentKhataEntry(supplierId, oldPayment);
    if (khataEntry) {
      await this.db
        .update(storeSupplierKhataEntries)
        .set({
          entryDate: next.date,
          referenceNo: nextRef,
          debit: next.amount,
          method: next.method,
        })
        .where(eq(storeSupplierKhataEntries.id, khataEntry.id));
    }
    await this.resequenceKhataBalances(supplierId);
  }

  async deletePaymentRecord(
    supplierId: string,
    payment: typeof storeSupplierPayments.$inferSelect,
  ): Promise<void> {
    const khataEntry = await this.findPaymentKhataEntry(supplierId, payment);
    await this.db.delete(storeSupplierPayments).where(eq(storeSupplierPayments.id, payment.id));
    if (khataEntry) {
      await this.db
        .delete(storeSupplierKhataEntries)
        .where(eq(storeSupplierKhataEntries.id, khataEntry.id));
    }
    await this.resequenceKhataBalances(supplierId);
  }
}

export const defaultSuppliersRepository = new DrizzleSuppliersRepository();
