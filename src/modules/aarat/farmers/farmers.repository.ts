import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  aaratFarmerAdvanceItems,
  aaratFarmerAdvances,
  aaratFarmerKhataEntries,
  aaratFarmerPayments,
  aaratFarmers,
  aaratPurchases,
  storeSales,
} from '../../../core/database/schema/index.js';
import { compareDecimal, parseDecimal, toDbMoney, toMoneyNumber } from '../../../shared/money/money.js';
import { formatDisplayDate, toIsoDate } from '../../../shared/types/common.js';
import type { KhataLedgerEntryDto } from '../../store/suppliers/suppliers.types.js';
import type {
  CreateFarmerKhataRecord,
  CreateFarmerPaymentRecord,
  CreateFarmerRecordInput,
  FarmerAdvanceType,
  StoredFarmer,
  StoredFarmerAdvance,
  StoredFarmerAdvanceItem,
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

  async list(options?: { search?: string | undefined; limit?: number | undefined; offset?: number | undefined }): Promise<StoredFarmer[]> {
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

    const ordered = filtered.orderBy(desc(aaratFarmers.createdAt));
    const rows =
      options?.limit !== undefined
        ? await ordered.limit(options.limit).offset(options.offset ?? 0)
        : await ordered;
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
        unpaid: sql<string>`COALESCE(SUM(GREATEST(${aaratPurchases.netPayable} - ${aaratPurchases.advanceAdjusted} - ${aaratPurchases.paidAmount}, 0)), '0.00')`,
      })
      .from(aaratPurchases)
      .where(and(eq(aaratPurchases.farmerId, farmerId), eq(aaratPurchases.status, 'Posted')));
    return rows[0]?.unpaid ?? '0.00';
  }

  async getFarmerSummaries(farmerIds: readonly string[]): Promise<{
    advanceTotals: Map<string, { cashTotal: number; itemsTotal: number }>;
    openingTypes: Map<string, 'payable' | 'advance'>;
  }> {
    const advanceTotals = new Map<string, { cashTotal: number; itemsTotal: number }>();
    const openingTypes = new Map<string, 'payable' | 'advance'>();
    if (farmerIds.length === 0) {
      return { advanceTotals, openingTypes };
    }

    const [advRows, saleRows, openRows] = await Promise.all([
      this.db
        .select({
          farmerId: aaratFarmerAdvances.farmerId,
          cashTotal: sql<string>`COALESCE(SUM(CASE WHEN ${aaratFarmerAdvances.advanceType} <> 'Cash Recovery' THEN ${aaratFarmerAdvances.cashAmount} ELSE 0 END), '0.00')`,
          itemsTotal: sql<string>`COALESCE(SUM(CASE WHEN ${aaratFarmerAdvances.advanceType} <> 'Cash Recovery' THEN ${aaratFarmerAdvances.itemsAmount} ELSE 0 END), '0.00')`,
        })
        .from(aaratFarmerAdvances)
        .where(inArray(aaratFarmerAdvances.farmerId, [...farmerIds]))
        .groupBy(aaratFarmerAdvances.farmerId),
      this.db
        .select({
          farmerId: storeSales.farmerId,
          saleGoodsTotal: sql<string>`COALESCE(SUM(${storeSales.totalAmount} - ${storeSales.cashGiven}), '0.00')`,
          saleCashTotal: sql<string>`COALESCE(SUM(${storeSales.cashGiven}), '0.00')`,
        })
        .from(storeSales)
        .where(
          and(
            inArray(storeSales.farmerId, [...farmerIds]),
            eq(storeSales.buyerType, 'farmer'),
            eq(storeSales.status, 'Posted'),
          ),
        )
        .groupBy(storeSales.farmerId),
      this.db
        .select({
          farmerId: aaratFarmerKhataEntries.farmerId,
          debit: aaratFarmerKhataEntries.debit,
        })
        .from(aaratFarmerKhataEntries)
        .where(
          and(
            inArray(aaratFarmerKhataEntries.farmerId, [...farmerIds]),
            eq(aaratFarmerKhataEntries.entryType, 'Opening'),
          ),
        ),
    ]);

    for (const r of advRows) {
      advanceTotals.set(r.farmerId, {
        cashTotal: toMoneyNumber(r.cashTotal),
        itemsTotal: toMoneyNumber(r.itemsTotal),
      });
    }
    for (const s of saleRows) {
      if (!s.farmerId) continue;
      const cur = advanceTotals.get(s.farmerId) ?? { cashTotal: 0, itemsTotal: 0 };
      cur.cashTotal = Number((cur.cashTotal + toMoneyNumber(s.saleCashTotal)).toFixed(2));
      cur.itemsTotal = Number((cur.itemsTotal + toMoneyNumber(s.saleGoodsTotal)).toFixed(2));
      advanceTotals.set(s.farmerId, cur);
    }
    for (const r of openRows) {
      openingTypes.set(r.farmerId, Number(r.debit) > 0 ? 'advance' : 'payable');
    }
    return { advanceTotals, openingTypes };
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
      .orderBy(
        asc(aaratFarmerKhataEntries.entryDate),
        asc(aaratFarmerKhataEntries.createdAt),
        asc(aaratFarmerKhataEntries.id),
      )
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
        row.entryType === 'Adjustment' ||
        row.entryType === 'Cash Advance' ||
        row.entryType === 'Items Advance' ||
        row.entryType === 'Cash Recovery'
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

  async resequenceKhataBalances(farmerId: string): Promise<string> {
    const entries = await this.db
      .select()
      .from(aaratFarmerKhataEntries)
      .where(eq(aaratFarmerKhataEntries.farmerId, farmerId))
      .orderBy(
        asc(aaratFarmerKhataEntries.entryDate),
        asc(aaratFarmerKhataEntries.createdAt),
        asc(aaratFarmerKhataEntries.id),
      );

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
    return toDbMoney(running);
  }

  async deleteKhataEntriesByReference(farmerId: string, referenceNo: string): Promise<void> {
    await this.db
      .delete(aaratFarmerKhataEntries)
      .where(
        and(
          eq(aaratFarmerKhataEntries.farmerId, farmerId),
          eq(aaratFarmerKhataEntries.referenceNo, referenceNo),
        ),
      );
  }

  async updateOpeningBalance(
    farmerId: string,
    openingBalance: string,
    openingBalanceType: 'payable' | 'advance',
    actorName: string,
  ): Promise<StoredFarmer> {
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

    const farmerRows = await this.db
      .select()
      .from(aaratFarmers)
      .where(eq(aaratFarmers.id, farmerId))
      .limit(1);
    const existingFarmer = farmerRows[0];
    if (!existingFarmer) throw new Error('Farmer not found.');

    const debitVal = openingBalanceType === 'advance' ? openingBalance : '0.00';
    const creditVal = openingBalanceType === 'payable' ? openingBalance : '0.00';
    const descText =
      openingBalanceType === 'advance'
        ? 'Opening farmer advance receivable (prior cash/items)'
        : 'Opening brought forward farmer payable';

    if (existingOpening[0]) {
      if (compareDecimal(openingBalance, 0) === 0) {
        await this.db
          .delete(aaratFarmerKhataEntries)
          .where(eq(aaratFarmerKhataEntries.id, existingOpening[0].id));
      } else {
        await this.db
          .update(aaratFarmerKhataEntries)
          .set({ debit: debitVal, credit: creditVal, description: descText })
          .where(eq(aaratFarmerKhataEntries.id, existingOpening[0].id));
      }
    } else if (compareDecimal(openingBalance, 0) > 0) {
      await this.db.insert(aaratFarmerKhataEntries).values({
        farmerId,
        entryDate: toIsoDate(existingFarmer.createdAt),
        referenceNo: existingFarmer.code,
        entryType: 'Opening',
        description: descText,
        deductions: '0.00',
        debit: debitVal,
        credit: creditVal,
        runningBalance: openingBalanceType === 'advance' ? toDbMoney(parseDecimal(openingBalance).neg()) : openingBalance,
        method: null,
        recordedByName: actorName,
      });
    }

    const finalBal = await this.resequenceKhataBalances(farmerId);
    const rows = await this.db
      .update(aaratFarmers)
      .set({ openingBalance, currentPayable: finalBal, updatedAt: new Date() })
      .where(eq(aaratFarmers.id, farmerId))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update farmer opening balance.');
    return toStoredFarmer(updated);
  }

  async hasTransactionReferences(farmerId: string): Promise<boolean> {
    const [purRows, payRows, advRows, saleRows] = await Promise.all([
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
      this.db
        .select({ id: aaratFarmerAdvances.id })
        .from(aaratFarmerAdvances)
        .where(eq(aaratFarmerAdvances.farmerId, farmerId))
        .limit(1),
      this.db
        .select({ id: storeSales.id })
        .from(storeSales)
        .where(eq(storeSales.farmerId, farmerId))
        .limit(1),
    ]);
    return purRows.length > 0 || payRows.length > 0 || advRows.length > 0 || saleRows.length > 0;
  }

  async listAdvances(farmerId?: string): Promise<{
    advances: StoredFarmerAdvance[];
    itemsByAdvanceId: Map<string, StoredFarmerAdvanceItem[]>;
    farmersById: Map<string, { code: string; name: string }>;
  }> {
    const baseQuery = this.db.select().from(aaratFarmerAdvances);
    const advRows = await (farmerId
      ? baseQuery.where(eq(aaratFarmerAdvances.farmerId, farmerId))
      : baseQuery
    )
      .orderBy(desc(aaratFarmerAdvances.advanceDate), desc(aaratFarmerAdvances.createdAt))
      .limit(300);

    const advances: StoredFarmerAdvance[] = advRows.map((r) => ({
      ...r,
      advanceType: r.advanceType as FarmerAdvanceType,
    }));

    const itemsByAdvanceId = new Map<string, StoredFarmerAdvanceItem[]>();
    const farmersById = new Map<string, { code: string; name: string }>();
    if (advances.length === 0) {
      return { advances, itemsByAdvanceId, farmersById };
    }

    const advIds = advances.map((a) => a.id);
    const frmIds = [...new Set(advances.map((a) => a.farmerId))];

    const [itemRows, farmerRows] = await Promise.all([
      this.db
        .select()
        .from(aaratFarmerAdvanceItems)
        .where(inArray(aaratFarmerAdvanceItems.advanceId, advIds)),
      this.db
        .select({ id: aaratFarmers.id, code: aaratFarmers.code, name: aaratFarmers.name })
        .from(aaratFarmers)
        .where(inArray(aaratFarmers.id, frmIds)),
    ]);

    for (const item of itemRows) {
      const list = itemsByAdvanceId.get(item.advanceId) ?? [];
      list.push({
        ...item,
        source: item.source === 'manual' ? 'manual' : 'store',
      });
      itemsByAdvanceId.set(item.advanceId, list);
    }
    for (const f of farmerRows) {
      farmersById.set(f.id, { code: f.code, name: f.name });
    }
    return { advances, itemsByAdvanceId, farmersById };
  }

  async findAdvanceByNoForUpdate(advanceNo: string): Promise<{
    advance: StoredFarmerAdvance;
    items: StoredFarmerAdvanceItem[];
  } | null> {
    const normalized = advanceNo.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(aaratFarmerAdvances)
      .where(sql`upper(${aaratFarmerAdvances.advanceNo}) = ${normalized}`)
      .for('update')
      .limit(1);
    const row = rows[0];
    if (!row) return null;

    const itemRows = await this.db
      .select()
      .from(aaratFarmerAdvanceItems)
      .where(eq(aaratFarmerAdvanceItems.advanceId, row.id));

    return {
      advance: { ...row, advanceType: row.advanceType as FarmerAdvanceType },
      items: itemRows.map((i) => ({ ...i, source: i.source === 'manual' ? 'manual' : 'store' })),
    };
  }

  async createAdvanceRecord(
    header: {
      advanceNo: string;
      farmerId: string;
      advanceDate: string;
      advanceType: FarmerAdvanceType;
      seasonLabel: string;
      cashAmount: string;
      itemsAmount: string;
      totalAmount: string;
      paymentMethod: string | null;
      reference: string;
      notes: string | null;
      recordedByUserId: string;
      recordedByName: string;
    },
    items: Array<{
      source: 'store' | 'manual';
      productId: string | null;
      productCode: string;
      itemName: string;
      category: string;
      packing: string;
      unit: string;
      qty: string;
      unitRate: string;
      lineTotal: string;
    }>,
  ): Promise<{ advance: StoredFarmerAdvance; items: StoredFarmerAdvanceItem[] }> {
    const [inserted] = await this.db.insert(aaratFarmerAdvances).values(header).returning();
    if (!inserted) throw new Error('Failed to insert farmer advance.');

    const insertedItems =
      items.length > 0
        ? await this.db
            .insert(aaratFarmerAdvanceItems)
            .values(items.map((item) => ({ ...item, advanceId: inserted.id })))
            .returning()
        : [];

    return {
      advance: { ...inserted, advanceType: inserted.advanceType as FarmerAdvanceType },
      items: insertedItems.map((i) => ({
        ...i,
        source: i.source === 'manual' ? 'manual' : 'store',
      })),
    };
  }

  async replaceAdvanceRecord(
    advanceId: string,
    header: {
      advanceDate: string;
      advanceType: FarmerAdvanceType;
      seasonLabel: string;
      cashAmount: string;
      itemsAmount: string;
      totalAmount: string;
      paymentMethod: string | null;
      reference: string;
      notes: string | null;
    },
    items: Array<{
      source: 'store' | 'manual';
      productId: string | null;
      productCode: string;
      itemName: string;
      category: string;
      packing: string;
      unit: string;
      qty: string;
      unitRate: string;
      lineTotal: string;
    }>,
  ): Promise<{ advance: StoredFarmerAdvance; items: StoredFarmerAdvanceItem[] }> {
    const [updated] = await this.db
      .update(aaratFarmerAdvances)
      .set({ ...header, updatedAt: new Date() })
      .where(eq(aaratFarmerAdvances.id, advanceId))
      .returning();
    if (!updated) throw new Error('Failed to update farmer advance.');

    await this.db
      .delete(aaratFarmerAdvanceItems)
      .where(eq(aaratFarmerAdvanceItems.advanceId, advanceId));

    const insertedItems =
      items.length > 0
        ? await this.db
            .insert(aaratFarmerAdvanceItems)
            .values(items.map((item) => ({ ...item, advanceId })))
            .returning()
        : [];

    return {
      advance: { ...updated, advanceType: updated.advanceType as FarmerAdvanceType },
      items: insertedItems.map((i) => ({
        ...i,
        source: i.source === 'manual' ? 'manual' : 'store',
      })),
    };
  }

  async deleteAdvanceRecord(advanceId: string): Promise<void> {
    await this.db.delete(aaratFarmerAdvances).where(eq(aaratFarmerAdvances.id, advanceId));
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
