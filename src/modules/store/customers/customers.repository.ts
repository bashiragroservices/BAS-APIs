import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  aaratCustomerKhataEntries,
  aaratCustomerPayments,
  aaratSales,
  customers,
  storeCustomerKhataEntries,
  storeCustomerPayments,
  storeSales,
} from '../../../core/database/schema/index.js';
import { compareDecimal, parseDecimal, toDbMoney, toMoneyNumber } from '../../../shared/money/money.js';
import { formatDisplayDate, toIsoDate } from '../../../shared/types/common.js';
import type { KhataLedgerEntryDto } from '../suppliers/suppliers.types.js';
import type {
  CreateCustomerKhataRecord,
  CreateCustomerPaymentRecord,
  CreateCustomerRecordInput,
  CustomerDivision,
  StoredCustomer,
  UpdateCustomerRecordInput,
} from './customers.types.js';

export interface CustomersRepository {
  withTransaction<T>(fn: (txRepo: CustomersRepository) => Promise<T>): Promise<T>;
  getDbExecutor(): DbExecutor;
  list(options?: { search?: string | undefined; limit?: number; offset?: number }): Promise<StoredCustomer[]>;
  findByCodeOrName(codeOrName: string): Promise<StoredCustomer | null>;
  findByCodeForUpdate(code: string): Promise<StoredCustomer | null>;
  findByIdForUpdate(id: string): Promise<StoredCustomer | null>;
  create(input: CreateCustomerRecordInput): Promise<StoredCustomer>;
  updateMetadata(id: string, input: UpdateCustomerRecordInput): Promise<StoredCustomer>;
  sumPostedUnpaidStoreSales(customerId: string): Promise<string>;
  sumPostedUnpaidAaratSales(customerId: string): Promise<string>;
  listOpenPostedStoreSalesForUpdate(
    customerId: string,
  ): Promise<Array<{ id: string; saleNo: string; totalAmount: string; receivedAmount: string }>>;
  listOpenPostedAaratSalesForUpdate(
    customerId: string,
  ): Promise<Array<{ id: string; saleNo: string; totalAmount: string; receivedAmount: string }>>;
  updateStoreBalance(id: string, storeBalance: string, lastTxDate: Date): Promise<StoredCustomer>;
  updateAaratBalance(id: string, aaratBalance: string, lastTxDate: Date): Promise<StoredCustomer>;
  createStorePayment(input: CreateCustomerPaymentRecord): Promise<void>;
  createAaratPayment(input: CreateCustomerPaymentRecord): Promise<void>;
  createStoreKhataEntry(input: CreateCustomerKhataRecord): Promise<void>;
  createAaratKhataEntry(input: CreateCustomerKhataRecord): Promise<void>;
  listLedgerEntries(
    customerId: string,
    customerCode: string,
    divisionFilter: 'store' | 'aarat' | 'all',
  ): Promise<KhataLedgerEntryDto[]>;
  updateOpeningBalances(
    customerId: string,
    updates: {
      openingStoreBalance?: string;
      storeBalance?: string;
      openingAaratBalance?: string;
      aaratBalance?: string;
    },
    actorName: string,
  ): Promise<StoredCustomer>;
  hasTransactionReferences(customerId: string): Promise<boolean>;
  deleteCustomerAndOpeningEntries(customerId: string): Promise<void>;
  findPaymentByNoForUpdate(
    customerId: string,
    paymentNo: string,
  ): Promise<
    | { division: 'Agriculture Store'; row: typeof storeCustomerPayments.$inferSelect }
    | { division: 'Aarat Trading'; row: typeof aaratCustomerPayments.$inferSelect }
    | null
  >;
  updatePaymentRecord(
    customerId: string,
    found:
      | { division: 'Agriculture Store'; row: typeof storeCustomerPayments.$inferSelect }
      | { division: 'Aarat Trading'; row: typeof aaratCustomerPayments.$inferSelect },
    next: { amount: string; date: string; method: string; reference: string; notes: string | null },
  ): Promise<void>;
  deletePaymentRecord(
    customerId: string,
    found:
      | { division: 'Agriculture Store'; row: typeof storeCustomerPayments.$inferSelect }
      | { division: 'Aarat Trading'; row: typeof aaratCustomerPayments.$inferSelect },
  ): Promise<void>;
}

function toStoredCustomer(row: typeof customers.$inferSelect): StoredCustomer {
  return {
    id: row.id,
    code: row.code,
    initials: row.initials,
    name: row.name,
    phone: row.phone,
    address: row.address,
    openingStoreBalance: row.openingStoreBalance,
    openingAaratBalance: row.openingAaratBalance,
    storeBalance: row.storeBalance,
    aaratBalance: row.aaratBalance,
    lastTxDate: row.lastTxDate,
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapLedgerRow(
  row: typeof storeCustomerKhataEntries.$inferSelect | typeof aaratCustomerKhataEntries.$inferSelect,
  customerCode: string,
  division: CustomerDivision,
): KhataLedgerEntryDto & { _createdAt: number } {
  return {
    id: row.id,
    partyCode: customerCode,
    partyType: 'customer',
    division,
    date: formatDisplayDate(row.entryDate),
    isoDate: toIsoDate(new Date(`${row.entryDate}T00:00:00Z`)),
    reference: row.referenceNo,
    type:
      row.entryType === 'Opening' ||
      row.entryType === 'Sale' ||
      row.entryType === 'Payment' ||
      row.entryType === 'Reversal' ||
      row.entryType === 'Adjustment'
        ? row.entryType
        : 'Sale',
    description: row.description,
    debit: toMoneyNumber(row.debit),
    credit: toMoneyNumber(row.credit),
    runningBalance: toMoneyNumber(row.runningBalance),
    ...(row.method ? { method: row.method } : {}),
    recordedBy: row.recordedByName,
    _createdAt: row.createdAt.getTime(),
  };
}

export class DrizzleCustomersRepository implements CustomersRepository {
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

  async withTransaction<T>(fn: (txRepo: CustomersRepository) => Promise<T>): Promise<T> {
    if (this.executor !== null) {
      return fn(this);
    }
    return withTransaction(async (tx) => fn(new DrizzleCustomersRepository(tx)));
  }

  async list(options?: { search?: string | undefined; limit?: number; offset?: number }): Promise<StoredCustomer[]> {
    const limit = Math.min(options?.limit ?? 200, 200);
    const offset = options?.offset ?? 0;
    const search = options?.search?.trim();

    const base = this.db.select().from(customers);
    const filtered = search
      ? base.where(
          or(
            ilike(customers.code, `%${search}%`),
            ilike(customers.name, `%${search}%`),
            ilike(customers.phone, `%${search}%`),
          ),
        )
      : base;

    const rows = await filtered
      .orderBy(desc(customers.createdAt))
      .limit(limit)
      .offset(offset);
    return rows.map(toStoredCustomer);
  }

  async findByCodeOrName(codeOrName: string): Promise<StoredCustomer | null> {
    const normalized = codeOrName.trim().toLowerCase();
    const rows = await this.db
      .select()
      .from(customers)
      .where(
        or(
          sql`lower(${customers.code}) = ${normalized}`,
          sql`lower(${customers.name}) = ${normalized}`,
        ),
      )
      .limit(1);
    return rows[0] ? toStoredCustomer(rows[0]) : null;
  }

  async findByCodeForUpdate(code: string): Promise<StoredCustomer | null> {
    const normalized = code.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(customers)
      .where(sql`upper(${customers.code}) = ${normalized}`)
      .for('update')
      .limit(1);
    return rows[0] ? toStoredCustomer(rows[0]) : null;
  }

  async findByIdForUpdate(id: string): Promise<StoredCustomer | null> {
    const rows = await this.db
      .select()
      .from(customers)
      .where(eq(customers.id, id))
      .for('update')
      .limit(1);
    return rows[0] ? toStoredCustomer(rows[0]) : null;
  }

  async create(input: CreateCustomerRecordInput): Promise<StoredCustomer> {
    const rows = await this.db
      .insert(customers)
      .values({
        code: input.code,
        initials: input.initials,
        name: input.name,
        phone: input.phone,
        address: input.address,
        openingStoreBalance: input.openingStoreBalance,
        openingAaratBalance: input.openingAaratBalance,
        storeBalance: input.storeBalance,
        aaratBalance: input.aaratBalance,
        lastTxDate: input.lastTxDate,
        status: input.status,
        notes: input.notes,
      })
      .returning();

    const created = rows[0];
    if (!created) {
      throw new Error('Failed to create customer record.');
    }
    return toStoredCustomer(created);
  }

  async updateMetadata(id: string, input: UpdateCustomerRecordInput): Promise<StoredCustomer> {
    const rows = await this.db
      .update(customers)
      .set({
        initials: input.initials,
        name: input.name,
        phone: input.phone,
        address: input.address,
        status: input.status,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id))
      .returning();

    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update customer metadata.');
    }
    return toStoredCustomer(updated);
  }

  async sumPostedUnpaidStoreSales(customerId: string): Promise<string> {
    const rows = await this.db
      .select({
        unpaid: sql<string>`COALESCE(SUM(${storeSales.totalAmount} - ${storeSales.receivedAmount}), '0.00')`,
      })
      .from(storeSales)
      .where(and(eq(storeSales.customerId, customerId), eq(storeSales.status, 'Posted')));
    return rows[0]?.unpaid ?? '0.00';
  }

  async sumPostedUnpaidAaratSales(customerId: string): Promise<string> {
    const rows = await this.db
      .select({
        unpaid: sql<string>`COALESCE(SUM(${aaratSales.totalAmount} - ${aaratSales.receivedAmount}), '0.00')`,
      })
      .from(aaratSales)
      .where(and(eq(aaratSales.customerId, customerId), eq(aaratSales.status, 'Posted')));
    return rows[0]?.unpaid ?? '0.00';
  }

  async listOpenPostedStoreSalesForUpdate(
    customerId: string,
  ): Promise<Array<{ id: string; saleNo: string; totalAmount: string; receivedAmount: string }>> {
    return this.db
      .select({
        id: storeSales.id,
        saleNo: storeSales.saleNo,
        totalAmount: storeSales.totalAmount,
        receivedAmount: storeSales.receivedAmount,
      })
      .from(storeSales)
      .where(
        and(
          eq(storeSales.customerId, customerId),
          eq(storeSales.status, 'Posted'),
          sql`${storeSales.receivedAmount} < ${storeSales.totalAmount}`,
        ),
      )
      .orderBy(asc(storeSales.saleDate), asc(storeSales.createdAt))
      .for('update');
  }

  async listOpenPostedAaratSalesForUpdate(
    customerId: string,
  ): Promise<Array<{ id: string; saleNo: string; totalAmount: string; receivedAmount: string }>> {
    return this.db
      .select({
        id: aaratSales.id,
        saleNo: aaratSales.saleNo,
        totalAmount: aaratSales.totalAmount,
        receivedAmount: aaratSales.receivedAmount,
      })
      .from(aaratSales)
      .where(
        and(
          eq(aaratSales.customerId, customerId),
          eq(aaratSales.status, 'Posted'),
          sql`${aaratSales.receivedAmount} < ${aaratSales.totalAmount}`,
        ),
      )
      .orderBy(asc(aaratSales.saleDate), asc(aaratSales.createdAt))
      .for('update');
  }

  async updateStoreBalance(
    id: string,
    storeBalance: string,
    lastTxDate: Date,
  ): Promise<StoredCustomer> {
    const rows = await this.db
      .update(customers)
      .set({ storeBalance, lastTxDate, updatedAt: new Date() })
      .where(eq(customers.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update customer store balance.');
    }
    return toStoredCustomer(updated);
  }

  async updateAaratBalance(
    id: string,
    aaratBalance: string,
    lastTxDate: Date,
  ): Promise<StoredCustomer> {
    const rows = await this.db
      .update(customers)
      .set({ aaratBalance, lastTxDate, updatedAt: new Date() })
      .where(eq(customers.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update customer aarat balance.');
    }
    return toStoredCustomer(updated);
  }

  async createStorePayment(input: CreateCustomerPaymentRecord): Promise<void> {
    await this.db.insert(storeCustomerPayments).values({
      paymentNo: input.paymentNo,
      customerId: input.customerId,
      saleId: input.saleId,
      paymentDate: input.paymentDate,
      amount: input.amount,
      method: input.method,
      reference: input.reference,
      notes: input.notes,
      recordedByUserId: input.recordedByUserId,
      recordedByName: input.recordedByName,
    });
  }

  async createAaratPayment(input: CreateCustomerPaymentRecord): Promise<void> {
    await this.db.insert(aaratCustomerPayments).values({
      paymentNo: input.paymentNo,
      customerId: input.customerId,
      saleId: input.saleId,
      paymentDate: input.paymentDate,
      amount: input.amount,
      method: input.method,
      reference: input.reference,
      notes: input.notes,
      recordedByUserId: input.recordedByUserId,
      recordedByName: input.recordedByName,
    });
  }

  async createStoreKhataEntry(input: CreateCustomerKhataRecord): Promise<void> {
    await this.db.insert(storeCustomerKhataEntries).values({
      customerId: input.customerId,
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

  async createAaratKhataEntry(input: CreateCustomerKhataRecord): Promise<void> {
    await this.db.insert(aaratCustomerKhataEntries).values({
      customerId: input.customerId,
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

  async listLedgerEntries(
    customerId: string,
    customerCode: string,
    divisionFilter: 'store' | 'aarat' | 'all',
  ): Promise<KhataLedgerEntryDto[]> {
    const collected: (KhataLedgerEntryDto & { _createdAt: number })[] = [];

    if (divisionFilter === 'store' || divisionFilter === 'all') {
      const storeRows = await this.db
        .select()
        .from(storeCustomerKhataEntries)
        .where(eq(storeCustomerKhataEntries.customerId, customerId))
        .orderBy(storeCustomerKhataEntries.createdAt)
        .limit(500);
      for (const row of storeRows) {
        collected.push(mapLedgerRow(row, customerCode, 'Agriculture Store'));
      }
    }

    if (divisionFilter === 'aarat' || divisionFilter === 'all') {
      const aaratRows = await this.db
        .select()
        .from(aaratCustomerKhataEntries)
        .where(eq(aaratCustomerKhataEntries.customerId, customerId))
        .orderBy(aaratCustomerKhataEntries.createdAt)
        .limit(500);
      for (const row of aaratRows) {
        collected.push(mapLedgerRow(row, customerCode, 'Aarat Trading'));
      }
    }

    collected.sort((a, b) => a._createdAt - b._createdAt);
    return collected.map(({ _createdAt: _discard, ...entry }) => entry);
  }

  async deleteStorePaymentsBySaleId(
    saleId: string,
  ): Promise<Array<{ paymentNo: string; reference: string }>> {
    return this.db
      .delete(storeCustomerPayments)
      .where(eq(storeCustomerPayments.saleId, saleId))
      .returning({
        paymentNo: storeCustomerPayments.paymentNo,
        reference: storeCustomerPayments.reference,
      });
  }

  async deleteAaratPaymentsBySaleId(
    saleId: string,
  ): Promise<Array<{ paymentNo: string; reference: string }>> {
    return this.db
      .delete(aaratCustomerPayments)
      .where(eq(aaratCustomerPayments.saleId, saleId))
      .returning({
        paymentNo: aaratCustomerPayments.paymentNo,
        reference: aaratCustomerPayments.reference,
      });
  }

  async deleteStoreKhataEntriesForDocument(
    customerId: string,
    documentNo: string,
    linkedPaymentRefs: Array<{ paymentNo: string; reference: string }>,
  ): Promise<void> {
    const entries = await this.db
      .select()
      .from(storeCustomerKhataEntries)
      .where(eq(storeCustomerKhataEntries.customerId, customerId));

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
          .delete(storeCustomerKhataEntries)
          .where(eq(storeCustomerKhataEntries.id, entry.id));
      }
    }

    await this.resequenceStoreKhataBalances(customerId);
  }

  async resequenceStoreKhataBalances(customerId: string): Promise<void> {
    const entries = await this.db
      .select()
      .from(storeCustomerKhataEntries)
      .where(eq(storeCustomerKhataEntries.customerId, customerId))
      .orderBy(asc(storeCustomerKhataEntries.createdAt), asc(storeCustomerKhataEntries.id));

    let running = parseDecimal(0);
    for (const row of entries) {
      running = running.plus(parseDecimal(row.debit)).minus(parseDecimal(row.credit));
      const nextBalStr = toDbMoney(running);
      if (row.runningBalance !== nextBalStr) {
        await this.db
          .update(storeCustomerKhataEntries)
          .set({ runningBalance: nextBalStr })
          .where(eq(storeCustomerKhataEntries.id, row.id));
      }
    }
  }

  async deleteAaratKhataEntriesForDocument(
    customerId: string,
    documentNo: string,
    linkedPaymentRefs: Array<{ paymentNo: string; reference: string }>,
  ): Promise<void> {
    const entries = await this.db
      .select()
      .from(aaratCustomerKhataEntries)
      .where(eq(aaratCustomerKhataEntries.customerId, customerId));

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
          .delete(aaratCustomerKhataEntries)
          .where(eq(aaratCustomerKhataEntries.id, entry.id));
      }
    }

    await this.resequenceAaratKhataBalances(customerId);
  }

  async resequenceAaratKhataBalances(customerId: string): Promise<void> {
    const entries = await this.db
      .select()
      .from(aaratCustomerKhataEntries)
      .where(eq(aaratCustomerKhataEntries.customerId, customerId))
      .orderBy(asc(aaratCustomerKhataEntries.createdAt), asc(aaratCustomerKhataEntries.id));

    let running = parseDecimal(0);
    for (const row of entries) {
      running = running.plus(parseDecimal(row.debit)).minus(parseDecimal(row.credit));
      const nextBalStr = toDbMoney(running);
      if (row.runningBalance !== nextBalStr) {
        await this.db
          .update(aaratCustomerKhataEntries)
          .set({ runningBalance: nextBalStr })
          .where(eq(aaratCustomerKhataEntries.id, row.id));
      }
    }
  }

  async updateOpeningBalances(
    customerId: string,
    updates: {
      openingStoreBalance?: string;
      storeBalance?: string;
      openingAaratBalance?: string;
      aaratBalance?: string;
    },
    actorName: string,
  ): Promise<StoredCustomer> {
    const rows = await this.db
      .update(customers)
      .set({
        ...(updates.openingStoreBalance !== undefined
          ? { openingStoreBalance: updates.openingStoreBalance }
          : {}),
        ...(updates.storeBalance !== undefined ? { storeBalance: updates.storeBalance } : {}),
        ...(updates.openingAaratBalance !== undefined
          ? { openingAaratBalance: updates.openingAaratBalance }
          : {}),
        ...(updates.aaratBalance !== undefined ? { aaratBalance: updates.aaratBalance } : {}),
        updatedAt: new Date(),
      })
      .where(eq(customers.id, customerId))
      .returning();

    const updated = rows[0];
    if (!updated) throw new Error('Failed to update customer opening balances.');

    if (updates.openingStoreBalance !== undefined) {
      const existingOpening = await this.db
        .select()
        .from(storeCustomerKhataEntries)
        .where(
          and(
            eq(storeCustomerKhataEntries.customerId, customerId),
            eq(storeCustomerKhataEntries.entryType, 'Opening'),
          ),
        )
        .limit(1);

      if (existingOpening[0]) {
        if (compareDecimal(updates.openingStoreBalance, 0) === 0) {
          await this.db
            .delete(storeCustomerKhataEntries)
            .where(eq(storeCustomerKhataEntries.id, existingOpening[0].id));
        } else {
          await this.db
            .update(storeCustomerKhataEntries)
            .set({ debit: updates.openingStoreBalance, credit: '0.00' })
            .where(eq(storeCustomerKhataEntries.id, existingOpening[0].id));
        }
      } else if (compareDecimal(updates.openingStoreBalance, 0) > 0) {
        await this.db.insert(storeCustomerKhataEntries).values({
          customerId,
          entryDate: toIsoDate(updated.createdAt),
          referenceNo: updated.code,
          entryType: 'Opening',
          description: 'Opening Store receivable balance',
          debit: updates.openingStoreBalance,
          credit: '0.00',
          runningBalance: updates.openingStoreBalance,
          method: null,
          recordedByName: actorName,
        });
      }
      await this.resequenceStoreKhataBalances(customerId);
    }

    if (updates.openingAaratBalance !== undefined) {
      const existingOpening = await this.db
        .select()
        .from(aaratCustomerKhataEntries)
        .where(
          and(
            eq(aaratCustomerKhataEntries.customerId, customerId),
            eq(aaratCustomerKhataEntries.entryType, 'Opening'),
          ),
        )
        .limit(1);

      if (existingOpening[0]) {
        if (compareDecimal(updates.openingAaratBalance, 0) === 0) {
          await this.db
            .delete(aaratCustomerKhataEntries)
            .where(eq(aaratCustomerKhataEntries.id, existingOpening[0].id));
        } else {
          await this.db
            .update(aaratCustomerKhataEntries)
            .set({ debit: updates.openingAaratBalance, credit: '0.00' })
            .where(eq(aaratCustomerKhataEntries.id, existingOpening[0].id));
        }
      } else if (compareDecimal(updates.openingAaratBalance, 0) > 0) {
        await this.db.insert(aaratCustomerKhataEntries).values({
          customerId,
          entryDate: toIsoDate(updated.createdAt),
          referenceNo: updated.code,
          entryType: 'Opening',
          description: 'Opening Aarat receivable balance',
          debit: updates.openingAaratBalance,
          credit: '0.00',
          runningBalance: updates.openingAaratBalance,
          method: null,
          recordedByName: actorName,
        });
      }
      await this.resequenceAaratKhataBalances(customerId);
    }

    return toStoredCustomer(updated);
  }

  async hasTransactionReferences(customerId: string): Promise<boolean> {
    const [storeSaleRows, aaratSaleRows, storePayRows, aaratPayRows] = await Promise.all([
      this.db
        .select({ id: storeSales.id })
        .from(storeSales)
        .where(eq(storeSales.customerId, customerId))
        .limit(1),
      this.db
        .select({ id: aaratSales.id })
        .from(aaratSales)
        .where(eq(aaratSales.customerId, customerId))
        .limit(1),
      this.db
        .select({ id: storeCustomerPayments.id })
        .from(storeCustomerPayments)
        .where(eq(storeCustomerPayments.customerId, customerId))
        .limit(1),
      this.db
        .select({ id: aaratCustomerPayments.id })
        .from(aaratCustomerPayments)
        .where(eq(aaratCustomerPayments.customerId, customerId))
        .limit(1),
    ]);
    return (
      storeSaleRows.length > 0 ||
      aaratSaleRows.length > 0 ||
      storePayRows.length > 0 ||
      aaratPayRows.length > 0
    );
  }

  async deleteCustomerAndOpeningEntries(customerId: string): Promise<void> {
    await this.db
      .delete(storeCustomerKhataEntries)
      .where(eq(storeCustomerKhataEntries.customerId, customerId));
    await this.db
      .delete(aaratCustomerKhataEntries)
      .where(eq(aaratCustomerKhataEntries.customerId, customerId));
    await this.db.delete(customers).where(eq(customers.id, customerId));
  }

  async findPaymentByNoForUpdate(
    customerId: string,
    paymentNo: string,
  ): Promise<
    | { division: 'Agriculture Store'; row: typeof storeCustomerPayments.$inferSelect }
    | { division: 'Aarat Trading'; row: typeof aaratCustomerPayments.$inferSelect }
    | null
  > {
    const normalized = paymentNo.trim().toUpperCase();
    const storeRows = await this.db
      .select()
      .from(storeCustomerPayments)
      .where(
        and(
          eq(storeCustomerPayments.customerId, customerId),
          sql`(upper(${storeCustomerPayments.paymentNo}) = ${normalized} OR upper(${storeCustomerPayments.reference}) = ${normalized})`,
        ),
      )
      .for('update')
      .limit(1);
    if (storeRows[0]) {
      return { division: 'Agriculture Store', row: storeRows[0] };
    }

    const aaratRows = await this.db
      .select()
      .from(aaratCustomerPayments)
      .where(
        and(
          eq(aaratCustomerPayments.customerId, customerId),
          sql`(upper(${aaratCustomerPayments.paymentNo}) = ${normalized} OR upper(${aaratCustomerPayments.reference}) = ${normalized})`,
        ),
      )
      .for('update')
      .limit(1);
    if (aaratRows[0]) {
      return { division: 'Aarat Trading', row: aaratRows[0] };
    }
    return null;
  }

  async updatePaymentRecord(
    customerId: string,
    found:
      | { division: 'Agriculture Store'; row: typeof storeCustomerPayments.$inferSelect }
      | { division: 'Aarat Trading'; row: typeof aaratCustomerPayments.$inferSelect },
    next: { amount: string; date: string; method: string; reference: string; notes: string | null },
  ): Promise<void> {
    const nextRef = next.reference || found.row.paymentNo;
    if (found.division === 'Agriculture Store') {
      await this.db
        .update(storeCustomerPayments)
        .set({
          amount: next.amount,
          paymentDate: next.date,
          method: next.method,
          reference: nextRef,
          notes: next.notes,
        })
        .where(eq(storeCustomerPayments.id, found.row.id));

      const entries = await this.db
        .select()
        .from(storeCustomerKhataEntries)
        .where(
          and(
            eq(storeCustomerKhataEntries.customerId, customerId),
            eq(storeCustomerKhataEntries.entryType, 'Payment'),
          ),
        )
        .orderBy(desc(storeCustomerKhataEntries.createdAt));

      const khataEntry =
        entries.find(
          (e) =>
            (e.referenceNo === found.row.reference || e.referenceNo === found.row.paymentNo) &&
            e.credit === found.row.amount,
        ) ??
        entries.find(
          (e) => e.referenceNo === found.row.reference || e.referenceNo === found.row.paymentNo,
        ) ??
        null;

      if (khataEntry) {
        await this.db
          .update(storeCustomerKhataEntries)
          .set({
            entryDate: next.date,
            referenceNo: nextRef,
            credit: next.amount,
            method: next.method,
          })
          .where(eq(storeCustomerKhataEntries.id, khataEntry.id));
      }
      await this.resequenceStoreKhataBalances(customerId);
    } else {
      await this.db
        .update(aaratCustomerPayments)
        .set({
          amount: next.amount,
          paymentDate: next.date,
          method: next.method,
          reference: nextRef,
          notes: next.notes,
        })
        .where(eq(aaratCustomerPayments.id, found.row.id));

      const entries = await this.db
        .select()
        .from(aaratCustomerKhataEntries)
        .where(
          and(
            eq(aaratCustomerKhataEntries.customerId, customerId),
            eq(aaratCustomerKhataEntries.entryType, 'Payment'),
          ),
        )
        .orderBy(desc(aaratCustomerKhataEntries.createdAt));

      const khataEntry =
        entries.find(
          (e) =>
            (e.referenceNo === found.row.reference || e.referenceNo === found.row.paymentNo) &&
            e.credit === found.row.amount,
        ) ??
        entries.find(
          (e) => e.referenceNo === found.row.reference || e.referenceNo === found.row.paymentNo,
        ) ??
        null;

      if (khataEntry) {
        await this.db
          .update(aaratCustomerKhataEntries)
          .set({
            entryDate: next.date,
            referenceNo: nextRef,
            credit: next.amount,
            method: next.method,
          })
          .where(eq(aaratCustomerKhataEntries.id, khataEntry.id));
      }
      await this.resequenceAaratKhataBalances(customerId);
    }
  }

  async deletePaymentRecord(
    customerId: string,
    found:
      | { division: 'Agriculture Store'; row: typeof storeCustomerPayments.$inferSelect }
      | { division: 'Aarat Trading'; row: typeof aaratCustomerPayments.$inferSelect },
  ): Promise<void> {
    if (found.division === 'Agriculture Store') {
      const entries = await this.db
        .select()
        .from(storeCustomerKhataEntries)
        .where(
          and(
            eq(storeCustomerKhataEntries.customerId, customerId),
            eq(storeCustomerKhataEntries.entryType, 'Payment'),
          ),
        )
        .orderBy(desc(storeCustomerKhataEntries.createdAt));
      const khataEntry =
        entries.find(
          (e) =>
            (e.referenceNo === found.row.reference || e.referenceNo === found.row.paymentNo) &&
            e.credit === found.row.amount,
        ) ?? null;

      await this.db
        .delete(storeCustomerPayments)
        .where(eq(storeCustomerPayments.id, found.row.id));
      if (khataEntry) {
        await this.db
          .delete(storeCustomerKhataEntries)
          .where(eq(storeCustomerKhataEntries.id, khataEntry.id));
      }
      await this.resequenceStoreKhataBalances(customerId);
    } else {
      const entries = await this.db
        .select()
        .from(aaratCustomerKhataEntries)
        .where(
          and(
            eq(aaratCustomerKhataEntries.customerId, customerId),
            eq(aaratCustomerKhataEntries.entryType, 'Payment'),
          ),
        )
        .orderBy(desc(aaratCustomerKhataEntries.createdAt));
      const khataEntry =
        entries.find(
          (e) =>
            (e.referenceNo === found.row.reference || e.referenceNo === found.row.paymentNo) &&
            e.credit === found.row.amount,
        ) ?? null;

      await this.db
        .delete(aaratCustomerPayments)
        .where(eq(aaratCustomerPayments.id, found.row.id));
      if (khataEntry) {
        await this.db
          .delete(aaratCustomerKhataEntries)
          .where(eq(aaratCustomerKhataEntries.id, khataEntry.id));
      }
      await this.resequenceAaratKhataBalances(customerId);
    }
  }
}

export const defaultCustomersRepository = new DrizzleCustomersRepository();
