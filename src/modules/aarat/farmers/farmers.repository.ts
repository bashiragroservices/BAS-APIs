import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  aaratFarmerKhataEntries,
  aaratFarmerPayments,
  aaratFarmers,
  aaratPurchases,
} from '../../../core/database/schema/index.js';
import { toMoneyNumber } from '../../../shared/money/money.js';
import { formatDisplayDate, toIsoDate } from '../../../shared/types/common.js';
import type { KhataLedgerEntryDto } from '../../store/suppliers/suppliers.types.js';
import type {
  CreateFarmerKhataRecord,
  CreateFarmerPaymentRecord,
  CreateFarmerRecordInput,
  StoredFarmer,
  UpdateFarmerRecordInput,
} from './farmers.types.js';

function toStoredFarmer(row: typeof aaratFarmers.$inferSelect): StoredFarmer {
  return {
    id: row.id,
    code: row.code,
    initials: row.initials,
    name: row.name,
    fatherName: row.fatherName,
    cnic: row.cnic,
    phone: row.phone,
    village: row.village,
    tehsil: row.tehsil,
    openingBalance: row.openingBalance,
    currentPayable: row.currentPayable,
    lastPurchaseDate: row.lastPurchaseDate,
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleFarmersRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(
    fn: (tx: DbExecutor, repo: DrizzleFarmersRepository) => Promise<T>,
  ): Promise<T> {
    if (this.executor !== null) {
      return fn(this.executor, this);
    }
    return withTransaction(async (tx) => fn(tx, new DrizzleFarmersRepository(tx)));
  }

  async list(options?: { search?: string | undefined; limit?: number; offset?: number }): Promise<StoredFarmer[]> {
    const limit = Math.min(options?.limit ?? 200, 200);
    const offset = options?.offset ?? 0;
    const search = options?.search?.trim();

    const base = this.db.select().from(aaratFarmers);
    const filtered = search
      ? base.where(
          or(
            ilike(aaratFarmers.code, `%${search}%`),
            ilike(aaratFarmers.name, `%${search}%`),
            ilike(aaratFarmers.village, `%${search}%`),
            ilike(aaratFarmers.phone, `%${search}%`),
          ),
        )
      : base;

    const rows = await filtered
      .orderBy(desc(aaratFarmers.createdAt))
      .limit(limit)
      .offset(offset);
    return rows.map(toStoredFarmer);
  }

  async findByCodeOrName(codeOrName: string): Promise<StoredFarmer | null> {
    const normalized = codeOrName.trim().toLowerCase();
    const rows = await this.db
      .select()
      .from(aaratFarmers)
      .where(
        or(
          sql`lower(${aaratFarmers.code}) = ${normalized}`,
          sql`lower(${aaratFarmers.name}) = ${normalized}`,
        ),
      )
      .limit(1);
    return rows[0] ? toStoredFarmer(rows[0]) : null;
  }

  async findByCodeForUpdate(code: string): Promise<StoredFarmer | null> {
    const normalized = code.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(aaratFarmers)
      .where(sql`upper(${aaratFarmers.code}) = ${normalized}`)
      .for('update')
      .limit(1);
    return rows[0] ? toStoredFarmer(rows[0]) : null;
  }

  async findByIdForUpdate(id: string): Promise<StoredFarmer | null> {
    const rows = await this.db
      .select()
      .from(aaratFarmers)
      .where(eq(aaratFarmers.id, id))
      .for('update')
      .limit(1);
    return rows[0] ? toStoredFarmer(rows[0]) : null;
  }

  async create(input: CreateFarmerRecordInput): Promise<StoredFarmer> {
    const rows = await this.db
      .insert(aaratFarmers)
      .values(input)
      .returning();
    const created = rows[0];
    if (!created) {
      throw new Error('Failed to create farmer.');
    }
    return toStoredFarmer(created);
  }

  async updateMetadata(id: string, input: UpdateFarmerRecordInput): Promise<StoredFarmer> {
    const rows = await this.db
      .update(aaratFarmers)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(aaratFarmers.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update farmer.');
    }
    return toStoredFarmer(updated);
  }

  async sumPostedUnpaidPurchases(farmerId: string): Promise<string> {
    const rows = await this.db
      .select({
        unpaid: sql<string>`COALESCE(SUM(${aaratPurchases.netPayable} - ${aaratPurchases.paidAmount}), '0.00')`,
      })
      .from(aaratPurchases)
      .where(and(eq(aaratPurchases.farmerId, farmerId), eq(aaratPurchases.status, 'Posted')));
    return rows[0]?.unpaid ?? '0.00';
  }

  async updatePayableAndLastPurchase(
    id: string,
    currentPayable: string,
    lastPurchaseDate: Date,
  ): Promise<StoredFarmer> {
    const rows = await this.db
      .update(aaratFarmers)
      .set({ currentPayable, lastPurchaseDate, updatedAt: new Date() })
      .where(eq(aaratFarmers.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update farmer payable balance.');
    }
    return toStoredFarmer(updated);
  }

  async createPayment(input: CreateFarmerPaymentRecord): Promise<void> {
    await this.db.insert(aaratFarmerPayments).values(input);
  }

  async createKhataEntry(input: CreateFarmerKhataRecord): Promise<void> {
    await this.db.insert(aaratFarmerKhataEntries).values(input);
  }

  async listLedgerEntries(farmerId: string, farmerCode: string): Promise<KhataLedgerEntryDto[]> {
    const rows = await this.db
      .select()
      .from(aaratFarmerKhataEntries)
      .where(eq(aaratFarmerKhataEntries.farmerId, farmerId))
      .orderBy(aaratFarmerKhataEntries.createdAt)
      .limit(500);

    return rows.map((row) => ({
      id: row.id,
      partyCode: farmerCode,
      partyType: 'farmer',
      division: 'Aarat Trading',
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
      deductions: toMoneyNumber(row.deductions),
      debit: toMoneyNumber(row.debit),
      credit: toMoneyNumber(row.credit),
      runningBalance: toMoneyNumber(row.runningBalance),
      ...(row.method ? { method: row.method } : {}),
      recordedBy: row.recordedByName,
    }));
  }
}

export const defaultFarmersRepository = new DrizzleFarmersRepository();
