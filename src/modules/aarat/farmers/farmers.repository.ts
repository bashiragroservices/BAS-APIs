import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  aaratFarmerKhataEntries,
  aaratFarmerPayments,
  aaratFarmers,
  aaratPurchases,
} from '../../../core/database/schema/index.js';
import { compareDecimal, parseDecimal, toDbMoney, toMoneyNumber } from '../../../shared/money/money.js';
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
        row.entryType === 'Reversal' ||
        row.entryType === 'Adjustment'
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

  async deletePaymentsByPurchaseId(
    purchaseId: string,
  ): Promise<Array<{ paymentNo: string; reference: string }>> {
    return this.db
      .delete(aaratFarmerPayments)
      .where(eq(aaratFarmerPayments.purchaseId, purchaseId))
      .returning({
        paymentNo: aaratFarmerPayments.paymentNo,
        reference: aaratFarmerPayments.reference,
      });
  }

  async deleteKhataEntriesForDocument(
    farmerId: string,
    documentNo: string,
    linkedPaymentRefs: Array<{ paymentNo: string; reference: string }>,
  ): Promise<void> {
    const entries = await this.db
      .select()
      .from(aaratFarmerKhataEntries)
      .where(eq(aaratFarmerKhataEntries.farmerId, farmerId));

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
          .delete(aaratFarmerKhataEntries)
          .where(eq(aaratFarmerKhataEntries.id, entry.id));
      }
    }

    await this.resequenceKhataBalances(farmerId);
  }

  async resequenceKhataBalances(farmerId: string): Promise<void> {
    const entries = await this.db
      .select()
      .from(aaratFarmerKhataEntries)
      .where(eq(aaratFarmerKhataEntries.farmerId, farmerId))
      .orderBy(asc(aaratFarmerKhataEntries.createdAt), asc(aaratFarmerKhataEntries.id));

    let running = parseDecimal(0);
    for (const row of entries) {
      running = running.plus(parseDecimal(row.credit)).minus(parseDecimal(row.debit));
      const nextBalStr = toDbMoney(running);
      if (row.runningBalance !== nextBalStr) {
        await this.db
          .update(aaratFarmerKhataEntries)
          .set({ runningBalance: nextBalStr })
          .where(eq(aaratFarmerKhataEntries.id, row.id));
      }
    }
  }

  async updateOpeningBalance(
    farmerId: string,
    openingBalance: string,
    currentPayable: string,
    actorName: string,
  ): Promise<StoredFarmer> {
    const rows = await this.db
      .update(aaratFarmers)
      .set({ openingBalance, currentPayable, updatedAt: new Date() })
      .where(eq(aaratFarmers.id, farmerId))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update farmer opening balance.');

    const existingOpening = await this.db
      .select()
      .from(aaratFarmerKhataEntries)
      .where(
        and(
          eq(aaratFarmerKhataEntries.farmerId, farmerId),
          eq(aaratFarmerKhataEntries.entryType, 'Opening'),
        ),
      )
      .limit(1);

    if (existingOpening[0]) {
      if (compareDecimal(openingBalance, 0) === 0) {
        await this.db
          .delete(aaratFarmerKhataEntries)
          .where(eq(aaratFarmerKhataEntries.id, existingOpening[0].id));
      } else {
        await this.db
          .update(aaratFarmerKhataEntries)
          .set({ credit: openingBalance, debit: '0.00' })
          .where(eq(aaratFarmerKhataEntries.id, existingOpening[0].id));
      }
    } else if (compareDecimal(openingBalance, 0) > 0) {
      await this.db.insert(aaratFarmerKhataEntries).values({
        farmerId,
        entryDate: toIsoDate(updated.createdAt),
        referenceNo: updated.code,
        entryType: 'Opening',
        description: 'Opening brought forward farmer payable',
        deductions: '0.00',
        debit: '0.00',
        credit: openingBalance,
        runningBalance: openingBalance,
        method: null,
        recordedByName: actorName,
      });
    }

    await this.resequenceKhataBalances(farmerId);
    return toStoredFarmer(updated);
  }

  async hasTransactionReferences(farmerId: string): Promise<boolean> {
    const [purRows, payRows] = await Promise.all([
      this.db
        .select({ id: aaratPurchases.id })
        .from(aaratPurchases)
        .where(eq(aaratPurchases.farmerId, farmerId))
        .limit(1),
      this.db
        .select({ id: aaratFarmerPayments.id })
        .from(aaratFarmerPayments)
        .where(eq(aaratFarmerPayments.farmerId, farmerId))
        .limit(1),
    ]);
    return purRows.length > 0 || payRows.length > 0;
  }

  async deleteFarmerAndOpeningEntries(farmerId: string): Promise<void> {
    await this.db
      .delete(aaratFarmerKhataEntries)
      .where(eq(aaratFarmerKhataEntries.farmerId, farmerId));
    await this.db.delete(aaratFarmers).where(eq(aaratFarmers.id, farmerId));
  }

  async findPaymentByNoForUpdate(
    farmerId: string,
    paymentNo: string,
  ): Promise<typeof aaratFarmerPayments.$inferSelect | null> {
    const normalized = paymentNo.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(aaratFarmerPayments)
      .where(
        and(
          eq(aaratFarmerPayments.farmerId, farmerId),
          sql`(upper(${aaratFarmerPayments.paymentNo}) = ${normalized} OR upper(${aaratFarmerPayments.reference}) = ${normalized})`,
        ),
      )
      .for('update')
      .limit(1);
    return rows[0] ?? null;
  }

  private async findPaymentKhataEntry(
    farmerId: string,
    payment: typeof aaratFarmerPayments.$inferSelect,
  ) {
    const entries = await this.db
      .select()
      .from(aaratFarmerKhataEntries)
      .where(
        and(
          eq(aaratFarmerKhataEntries.farmerId, farmerId),
          eq(aaratFarmerKhataEntries.entryType, 'Payment'),
        ),
      )
      .orderBy(desc(aaratFarmerKhataEntries.createdAt));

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
    farmerId: string,
    oldPayment: typeof aaratFarmerPayments.$inferSelect,
    next: { amount: string; date: string; method: string; reference: string; notes: string | null },
  ): Promise<void> {
    const nextRef = next.reference || oldPayment.paymentNo;
    await this.db
      .update(aaratFarmerPayments)
      .set({
        amount: next.amount,
        paymentDate: next.date,
        method: next.method,
        reference: nextRef,
        notes: next.notes,
      })
      .where(eq(aaratFarmerPayments.id, paymentId));

    const khataEntry = await this.findPaymentKhataEntry(farmerId, oldPayment);
    if (khataEntry) {
      await this.db
        .update(aaratFarmerKhataEntries)
        .set({
          entryDate: next.date,
          referenceNo: nextRef,
          debit: next.amount,
          method: next.method,
        })
        .where(eq(aaratFarmerKhataEntries.id, khataEntry.id));
    }
    await this.resequenceKhataBalances(farmerId);
  }

  async deletePaymentRecord(
    farmerId: string,
    payment: typeof aaratFarmerPayments.$inferSelect,
  ): Promise<void> {
    const khataEntry = await this.findPaymentKhataEntry(farmerId, payment);
    await this.db.delete(aaratFarmerPayments).where(eq(aaratFarmerPayments.id, payment.id));
    if (khataEntry) {
      await this.db
        .delete(aaratFarmerKhataEntries)
        .where(eq(aaratFarmerKhataEntries.id, khataEntry.id));
    }
    await this.resequenceKhataBalances(farmerId);
  }
}

export const defaultFarmersRepository = new DrizzleFarmersRepository();
