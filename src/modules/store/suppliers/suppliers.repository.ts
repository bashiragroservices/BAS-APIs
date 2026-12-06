import { desc, eq, ilike, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  storeSupplierKhataEntries,
  storeSupplierPayments,
  storeSuppliers,
} from '../../../core/database/schema/index.js';
import { formatDisplayDate, toIsoDate } from '../../../shared/types/common.js';
import { toMoneyNumber } from '../../../shared/money/money.js';
import type {
  CreateSupplierKhataEntryInput,
  CreateSupplierPaymentInput,
  CreateSupplierRecordInput,
  KhataLedgerEntryDto,
  StoredSupplier,
  UpdateSupplierRecordInput,
} from './suppliers.types.js';
import { storePurchases } from '../../../core/database/schema/index.js';
import { and } from 'drizzle-orm';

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
        row.entryType === 'Reversal'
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
}

export const defaultSuppliersRepository = new DrizzleSuppliersRepository();
