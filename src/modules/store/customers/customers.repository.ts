import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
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
import { toMoneyNumber } from '../../../shared/money/money.js';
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
      row.entryType === 'Reversal'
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
}

export const defaultCustomersRepository = new DrizzleCustomersRepository();
