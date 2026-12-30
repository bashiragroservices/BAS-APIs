import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../core/database/db.js';
import {
  branches,
  branchKhataEntries,
  branchPayments,
  branchStockBalances,
  branchStockTransferItems,
  branchStockTransfers,
  payrollEmployees,
  payrollEntries,
} from '../../core/database/schema/index.js';
import { parseDecimal, toDbMoney } from '../../shared/money/money.js';
import type { EntityStatus, PaymentMethod } from '../../shared/types/common.js';
import type {
  BranchKhataEntryType,
  BranchTransferDirection,
  BranchTransferStatus,
  StoredBranch,
  StoredBranchStockBalance,
  StoredBranchTransfer,
  StoredBranchTransferItem,
} from './branches.types.js';

function toStoredBranch(row: typeof branches.$inferSelect): StoredBranch {
  return {
    id: row.id,
    code: row.code,
    initials: row.initials,
    name: row.name,
    managerName: row.managerName,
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

function toStoredStockBalance(
  row: typeof branchStockBalances.$inferSelect,
): StoredBranchStockBalance {
  return {
    id: row.id,
    branchId: row.branchId,
    productId: row.productId,
    productCode: row.productCode,
    productName: row.productName,
    category: row.category,
    packing: row.packing,
    unit: row.unit,
    availableQty: row.availableQty,
    avgUnitRate: row.avgUnitRate,
    lastTransferDate: row.lastTransferDate,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function normalizeDirection(raw: string): BranchTransferDirection {
  return raw === 'request' ? 'request' : 'dispatch';
}

function normalizeStatus(raw: string): BranchTransferStatus {
  if (raw === 'Pending' || raw === 'Cancelled' || raw === 'Fulfilled') return raw;
  return 'Fulfilled';
}

function toStoredTransfer(row: typeof branchStockTransfers.$inferSelect): StoredBranchTransfer {
  return {
    id: row.id,
    transferNo: row.transferNo,
    branchId: row.branchId,
    branchCode: row.branchCode,
    branchName: row.branchName,
    direction: normalizeDirection(row.direction),
    transferDate: row.transferDate,
    status: normalizeStatus(row.status),
    itemsCount: row.itemsCount,
    totalAmount: row.totalAmount,
    reason: row.reason,
    notes: row.notes,
    fulfilledAt: row.fulfilledAt,
    cancelledAt: row.cancelledAt,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toStoredTransferItem(
  row: typeof branchStockTransferItems.$inferSelect,
): StoredBranchTransferItem {
  return {
    id: row.id,
    transferId: row.transferId,
    productId: row.productId,
    productCode: row.productCode,
    productName: row.productName,
    category: row.category,
    packing: row.packing,
    unit: row.unit,
    qty: row.qty,
    rate: row.rate,
    lineTotal: row.lineTotal,
  };
}

export interface BranchAggregateRow {
  stockItemsCount: number;
  stockTotalQty: string;
  stockTotalValue: string;
  pendingRequestsCount: number;
  staffCount: number;
  monthlyPayrollTotal: string;
}

export class DrizzleBranchesRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  getDbExecutor(): DbExecutor {
    return this.executor ?? getDb();
  }

  private get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(fn: (txRepo: DrizzleBranchesRepository) => Promise<T>): Promise<T> {
    if (this.executor !== null) {
      return fn(this);
    }
    return withTransaction(async (tx) => fn(new DrizzleBranchesRepository(tx)));
  }

  async list(search?: string): Promise<StoredBranch[]> {
    const q = search?.trim();
    const base = this.db.select().from(branches);
    const filtered = q
      ? base.where(
          or(
            ilike(branches.code, `%${q}%`),
            ilike(branches.name, `%${q}%`),
            ilike(branches.managerName, `%${q}%`),
            ilike(branches.phone, `%${q}%`),
            ilike(branches.address, `%${q}%`),
          ),
        )
      : base;
    const rows = await filtered.orderBy(desc(branches.createdAt));
    return rows.map(toStoredBranch);
  }

  async findByCodeOrName(codeOrName: string): Promise<StoredBranch | null> {
    const norm = codeOrName.trim().toLowerCase();
    const rows = await this.db
      .select()
      .from(branches)
      .where(
        or(sql`lower(${branches.code}) = ${norm}`, sql`lower(${branches.name}) = ${norm}`),
      )
      .limit(1);
    return rows[0] ? toStoredBranch(rows[0]) : null;
  }

  async findById(id: string): Promise<StoredBranch | null> {
    const rows = await this.db.select().from(branches).where(eq(branches.id, id)).limit(1);
    return rows[0] ? toStoredBranch(rows[0]) : null;
  }

  async findByIdForUpdate(id: string): Promise<StoredBranch | null> {
    const rows = await this.db
      .select()
      .from(branches)
      .where(eq(branches.id, id))
      .for('update')
      .limit(1);
    return rows[0] ? toStoredBranch(rows[0]) : null;
  }

  async getBranchAggregates(
    branchIds: readonly string[],
    currentMonth: string,
  ): Promise<Map<string, BranchAggregateRow>> {
    const map = new Map<string, BranchAggregateRow>();
    if (branchIds.length === 0) return map;

    const idArr = [...branchIds];
    const [stockRows, pendingRows, empRows, payrollRows] = await Promise.all([
      this.db
        .select({
          branchId: branchStockBalances.branchId,
          itemsCount: sql<number>`(COUNT(*) FILTER (WHERE ${branchStockBalances.availableQty} > 0))::int`,
          totalQty: sql<string>`COALESCE(SUM(${branchStockBalances.availableQty}), '0.000')`,
          totalValue: sql<string>`COALESCE(SUM(${branchStockBalances.availableQty} * ${branchStockBalances.avgUnitRate}), '0.00')`,
        })
        .from(branchStockBalances)
        .where(inArray(branchStockBalances.branchId, idArr))
        .groupBy(branchStockBalances.branchId),
      this.db
        .select({
          branchId: branchStockTransfers.branchId,
          pendingCount: sql<number>`COUNT(*)::int`,
        })
        .from(branchStockTransfers)
        .where(
          and(
            inArray(branchStockTransfers.branchId, idArr),
            eq(branchStockTransfers.direction, 'request'),
            eq(branchStockTransfers.status, 'Pending'),
          ),
        )
        .groupBy(branchStockTransfers.branchId),
      this.db
        .select({
          branchId: payrollEmployees.branchId,
          staffCount: sql<number>`COUNT(*)::int`,
        })
        .from(payrollEmployees)
        .where(inArray(payrollEmployees.branchId, idArr))
        .groupBy(payrollEmployees.branchId),
      this.db
        .select({
          branchId: payrollEmployees.branchId,
          monthPaid: sql<string>`COALESCE(SUM(CASE WHEN ${payrollEntries.entryType} IN ('Cash Payout', 'In-Kind Goods') THEN ${payrollEntries.debit} ELSE 0 END), '0.00')`,
        })
        .from(payrollEntries)
        .innerJoin(payrollEmployees, eq(payrollEntries.employeeId, payrollEmployees.id))
        .where(
          and(
            inArray(payrollEmployees.branchId, idArr),
            eq(payrollEntries.salaryMonth, currentMonth),
          ),
        )
        .groupBy(payrollEmployees.branchId),
    ]);

    for (const id of idArr) {
      map.set(id, {
        stockItemsCount: 0,
        stockTotalQty: '0.000',
        stockTotalValue: '0.00',
        pendingRequestsCount: 0,
        staffCount: 0,
        monthlyPayrollTotal: '0.00',
      });
    }

    for (const s of stockRows) {
      const cur = map.get(s.branchId);
      if (cur) {
        cur.stockItemsCount = s.itemsCount;
        cur.stockTotalQty = s.totalQty;
        cur.stockTotalValue = s.totalValue;
      }
    }
    for (const p of pendingRows) {
      const cur = map.get(p.branchId);
      if (cur) cur.pendingRequestsCount = p.pendingCount;
    }
    for (const e of empRows) {
      if (!e.branchId) continue;
      const cur = map.get(e.branchId);
      if (cur) cur.staffCount = e.staffCount;
    }
    for (const pr of payrollRows) {
      if (!pr.branchId) continue;
      const cur = map.get(pr.branchId);
      if (cur) cur.monthlyPayrollTotal = pr.monthPaid;
    }

    return map;
  }

  async createBranch(input: {
    code: string;
    initials: string;
    name: string;
    managerName: string;
    phone: string;
    address: string;
    openingBalance: string;
    currentBalance: string;
    lastTxDate: Date | null;
    status: EntityStatus;
    notes: string | null;
  }): Promise<StoredBranch> {
    const rows = await this.db.insert(branches).values(input).returning();
    const created = rows[0];
    if (!created) throw new Error('Failed to create branch.');
    return toStoredBranch(created);
  }

  async updateMetadata(
    id: string,
    input: {
      initials: string;
      name: string;
      managerName: string;
      phone: string;
      address: string;
      status: EntityStatus;
      notes: string | null;
    },
  ): Promise<StoredBranch> {
    const rows = await this.db
      .update(branches)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(branches.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update branch.');
    return toStoredBranch(updated);
  }

  async updateOpeningBalanceValue(id: string, openingBalance: string): Promise<StoredBranch> {
    const rows = await this.db
      .update(branches)
      .set({ openingBalance, updatedAt: new Date() })
      .where(eq(branches.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update branch opening balance.');
    return toStoredBranch(updated);
  }

  async updateBalanceAndLastTx(
    id: string,
    currentBalance: string,
    lastTxDate: Date | null,
  ): Promise<StoredBranch> {
    const rows = await this.db
      .update(branches)
      .set({ currentBalance, lastTxDate, updatedAt: new Date() })
      .where(eq(branches.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update branch balance.');
    return toStoredBranch(updated);
  }

  async toggleStatus(id: string, nextStatus: EntityStatus): Promise<StoredBranch> {
    const rows = await this.db
      .update(branches)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(branches.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to toggle branch status.');
    return toStoredBranch(updated);
  }

  async hasTransactionReferences(branchId: string): Promise<boolean> {
    const [tr, pay, kh] = await Promise.all([
      this.db
        .select({ id: branchStockTransfers.id })
        .from(branchStockTransfers)
        .where(eq(branchStockTransfers.branchId, branchId))
        .limit(1),
      this.db
        .select({ id: branchPayments.id })
        .from(branchPayments)
        .where(eq(branchPayments.branchId, branchId))
        .limit(1),
      this.db
        .select({ id: branchKhataEntries.id })
        .from(branchKhataEntries)
        .where(
          and(
            eq(branchKhataEntries.branchId, branchId),
            sql`${branchKhataEntries.entryType} <> 'Opening'`,
          ),
        )
        .limit(1),
    ]);
    return tr.length > 0 || pay.length > 0 || kh.length > 0;
  }

  async deleteBranchAndOpening(branchId: string): Promise<void> {
    await this.db.delete(branchStockBalances).where(eq(branchStockBalances.branchId, branchId));
    await this.db.delete(branchKhataEntries).where(eq(branchKhataEntries.branchId, branchId));
    await this.db.delete(branches).where(eq(branches.id, branchId));
  }

  // ---- Branch Stock Balances ----

  async listStockByBranch(branchId: string): Promise<StoredBranchStockBalance[]> {
    const rows = await this.db
      .select()
      .from(branchStockBalances)
      .where(eq(branchStockBalances.branchId, branchId))
      .orderBy(desc(branchStockBalances.availableQty), asc(branchStockBalances.productName));
    return rows.map(toStoredStockBalance);
  }

  async listAvailableStockAcrossBranches(productCode?: string): Promise<
    Array<{
      balance: StoredBranchStockBalance;
      branch: StoredBranch;
    }>
  > {
    const cleanCode = productCode?.trim().toUpperCase();
    const conditions = [sql`${branchStockBalances.availableQty} > 0`];
    if (cleanCode) {
      conditions.push(sql`upper(${branchStockBalances.productCode}) = ${cleanCode}`);
    }

    const rows = await this.db
      .select({
        balance: branchStockBalances,
        branch: branches,
      })
      .from(branchStockBalances)
      .innerJoin(branches, eq(branchStockBalances.branchId, branches.id))
      .where(and(...conditions))
      .orderBy(desc(branchStockBalances.availableQty), asc(branches.name));

    return rows.map((r) => ({
      balance: toStoredStockBalance(r.balance),
      branch: toStoredBranch(r.branch),
    }));
  }

  async findStockBalanceForUpdate(
    branchId: string,
    productId: string,
  ): Promise<StoredBranchStockBalance | null> {
    const rows = await this.db
      .select()
      .from(branchStockBalances)
      .where(
        and(
          eq(branchStockBalances.branchId, branchId),
          eq(branchStockBalances.productId, productId),
        ),
      )
      .for('update')
      .limit(1);
    return rows[0] ? toStoredStockBalance(rows[0]) : null;
  }

  async upsertStockBalance(input: {
    branchId: string;
    productId: string;
    productCode: string;
    productName: string;
    category: string;
    packing: string;
    unit: string;
    availableQty: string;
    avgUnitRate: string;
    lastTransferDate: string;
  }): Promise<StoredBranchStockBalance> {
    const existing = await this.findStockBalanceForUpdate(input.branchId, input.productId);
    if (existing) {
      const rows = await this.db
        .update(branchStockBalances)
        .set({
          productName: input.productName,
          category: input.category,
          packing: input.packing,
          unit: input.unit,
          availableQty: input.availableQty,
          avgUnitRate: input.avgUnitRate,
          lastTransferDate: input.lastTransferDate,
          updatedAt: new Date(),
        })
        .where(eq(branchStockBalances.id, existing.id))
        .returning();
      const updated = rows[0];
      if (!updated) throw new Error('Failed to update branch stock balance.');
      return toStoredStockBalance(updated);
    }

    const rows = await this.db.insert(branchStockBalances).values(input).returning();
    const created = rows[0];
    if (!created) throw new Error('Failed to create branch stock balance.');
    return toStoredStockBalance(created);
  }

  // ---- Branch Transfers (Dispatches & Requests) ----

  async listTransfers(filters?: {
    branchId?: string;
    direction?: 'all' | 'dispatch' | 'request';
    status?: 'all' | 'Pending' | 'Fulfilled' | 'Cancelled';
  }): Promise<{
    transfers: StoredBranchTransfer[];
    itemsByTransferId: Map<string, StoredBranchTransferItem[]>;
  }> {
    const conditions = [];
    if (filters?.branchId) {
      conditions.push(eq(branchStockTransfers.branchId, filters.branchId));
    }
    if (filters?.direction && filters.direction !== 'all') {
      conditions.push(eq(branchStockTransfers.direction, filters.direction));
    }
    if (filters?.status && filters.status !== 'all') {
      conditions.push(eq(branchStockTransfers.status, filters.status));
    }

    const headerRows = await this.db
      .select()
      .from(branchStockTransfers)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(branchStockTransfers.transferDate), desc(branchStockTransfers.createdAt))
      .limit(200);

    const transfers = headerRows.map(toStoredTransfer);
    const itemsByTransferId = new Map<string, StoredBranchTransferItem[]>();
    if (transfers.length === 0) return { transfers, itemsByTransferId };

    const itemRows = await this.db
      .select()
      .from(branchStockTransferItems)
      .where(
        inArray(
          branchStockTransferItems.transferId,
          transfers.map((t) => t.id),
        ),
      );
    for (const row of itemRows) {
      const list = itemsByTransferId.get(row.transferId) ?? [];
      list.push(toStoredTransferItem(row));
      itemsByTransferId.set(row.transferId, list);
    }

    return { transfers, itemsByTransferId };
  }

  async findTransferByNoForUpdate(transferNo: string): Promise<StoredBranchTransfer | null> {
    const norm = transferNo.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(branchStockTransfers)
      .where(sql`upper(${branchStockTransfers.transferNo}) = ${norm}`)
      .for('update')
      .limit(1);
    return rows[0] ? toStoredTransfer(rows[0]) : null;
  }

  async listTransferItems(transferId: string): Promise<StoredBranchTransferItem[]> {
    const rows = await this.db
      .select()
      .from(branchStockTransferItems)
      .where(eq(branchStockTransferItems.transferId, transferId));
    return rows.map(toStoredTransferItem);
  }

  async createTransferWithItems(
    header: {
      transferNo: string;
      branchId: string;
      branchCode: string;
      branchName: string;
      direction: BranchTransferDirection;
      transferDate: string;
      status: BranchTransferStatus;
      itemsCount: number;
      totalAmount: string;
      reason: string | null;
      notes: string | null;
      fulfilledAt: Date | null;
      cancelledAt: Date | null;
      createdByUserId: string;
    },
    items: Array<{
      productId: string;
      productCode: string;
      productName: string;
      category: string;
      packing: string;
      unit: string;
      qty: string;
      rate: string;
      lineTotal: string;
    }>,
  ): Promise<{ header: StoredBranchTransfer; items: StoredBranchTransferItem[] }> {
    const insertedHeaders = await this.db
      .insert(branchStockTransfers)
      .values(header)
      .returning();
    const createdHeader = insertedHeaders[0];
    if (!createdHeader) throw new Error('Failed to create branch stock transfer.');

    const insertedItems = await this.db
      .insert(branchStockTransferItems)
      .values(items.map((item) => ({ ...item, transferId: createdHeader.id })))
      .returning();

    return {
      header: toStoredTransfer(createdHeader),
      items: insertedItems.map(toStoredTransferItem),
    };
  }

  async updateTransferStatus(
    transferId: string,
    status: BranchTransferStatus,
    timestamps: { fulfilledAt?: Date | null; cancelledAt?: Date | null },
  ): Promise<StoredBranchTransfer> {
    const rows = await this.db
      .update(branchStockTransfers)
      .set({
        status,
        ...(timestamps.fulfilledAt !== undefined ? { fulfilledAt: timestamps.fulfilledAt } : {}),
        ...(timestamps.cancelledAt !== undefined ? { cancelledAt: timestamps.cancelledAt } : {}),
        updatedAt: new Date(),
      })
      .where(eq(branchStockTransfers.id, transferId))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update transfer status.');
    return toStoredTransfer(updated);
  }

  async deleteTransferById(transferId: string): Promise<void> {
    await this.db.delete(branchStockTransfers).where(eq(branchStockTransfers.id, transferId));
  }

  // ---- Branch Payments & Khata ----

  async listPaymentsByBranch(branchId: string): Promise<Array<typeof branchPayments.$inferSelect>> {
    return this.db
      .select()
      .from(branchPayments)
      .where(eq(branchPayments.branchId, branchId))
      .orderBy(desc(branchPayments.paymentDate), desc(branchPayments.createdAt));
  }

  async findPaymentByNoForUpdate(
    branchId: string,
    paymentNo: string,
  ): Promise<typeof branchPayments.$inferSelect | null> {
    const norm = paymentNo.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(branchPayments)
      .where(
        and(
          eq(branchPayments.branchId, branchId),
          sql`upper(${branchPayments.paymentNo}) = ${norm}`,
        ),
      )
      .for('update')
      .limit(1);
    return rows[0] ?? null;
  }

  async createPayment(input: {
    paymentNo: string;
    branchId: string;
    paymentDate: string;
    amount: string;
    method: PaymentMethod;
    reference: string;
    notes: string | null;
    recordedByUserId: string;
    recordedByName: string;
  }): Promise<typeof branchPayments.$inferSelect> {
    const rows = await this.db.insert(branchPayments).values(input).returning();
    const created = rows[0];
    if (!created) throw new Error('Failed to record branch payment.');
    return created;
  }

  async updatePayment(
    paymentId: string,
    input: {
      paymentDate: string;
      amount: string;
      method: PaymentMethod;
      reference: string;
      notes: string | null;
    },
  ): Promise<void> {
    await this.db.update(branchPayments).set(input).where(eq(branchPayments.id, paymentId));
  }

  async deletePayment(paymentId: string): Promise<void> {
    await this.db.delete(branchPayments).where(eq(branchPayments.id, paymentId));
  }

  async createKhataEntry(input: {
    branchId: string;
    entryDate: string;
    referenceNo: string;
    entryType: BranchKhataEntryType;
    description: string;
    debit: string;
    credit: string;
    runningBalance: string;
    method: string | null;
    recordedByName: string;
  }): Promise<void> {
    await this.db.insert(branchKhataEntries).values(input);
  }

  async listKhataEntries(branchId: string): Promise<Array<typeof branchKhataEntries.$inferSelect>> {
    return this.db
      .select()
      .from(branchKhataEntries)
      .where(eq(branchKhataEntries.branchId, branchId))
      .orderBy(
        asc(branchKhataEntries.entryDate),
        asc(branchKhataEntries.createdAt),
        asc(branchKhataEntries.id),
      );
  }

  async findOpeningKhataEntryForUpdate(
    branchId: string,
  ): Promise<typeof branchKhataEntries.$inferSelect | null> {
    const rows = await this.db
      .select()
      .from(branchKhataEntries)
      .where(
        and(
          eq(branchKhataEntries.branchId, branchId),
          eq(branchKhataEntries.entryType, 'Opening'),
        ),
      )
      .for('update')
      .limit(1);
    return rows[0] ?? null;
  }

  async updateKhataEntryById(
    id: string,
    patch: Partial<{
      entryDate: string;
      description: string;
      debit: string;
      credit: string;
      method: string | null;
      referenceNo: string;
    }>,
  ): Promise<void> {
    await this.db.update(branchKhataEntries).set(patch).where(eq(branchKhataEntries.id, id));
  }

  async deleteKhataEntryById(id: string): Promise<void> {
    await this.db.delete(branchKhataEntries).where(eq(branchKhataEntries.id, id));
  }

  async deleteKhataEntriesByReference(branchId: string, referenceNo: string): Promise<void> {
    await this.db
      .delete(branchKhataEntries)
      .where(
        and(
          eq(branchKhataEntries.branchId, branchId),
          eq(branchKhataEntries.referenceNo, referenceNo),
        ),
      );
  }

  async findPaymentKhataEntry(
    branchId: string,
    paymentNo: string,
    ref: string,
  ): Promise<typeof branchKhataEntries.$inferSelect | null> {
    const rows = await this.db
      .select()
      .from(branchKhataEntries)
      .where(
        and(
          eq(branchKhataEntries.branchId, branchId),
          eq(branchKhataEntries.entryType, 'Payment'),
          or(
            eq(branchKhataEntries.referenceNo, ref),
            eq(branchKhataEntries.referenceNo, paymentNo),
          ),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async resequenceKhataBalances(branchId: string): Promise<string> {
    const entries = await this.db
      .select()
      .from(branchKhataEntries)
      .where(eq(branchKhataEntries.branchId, branchId))
      .orderBy(
        asc(branchKhataEntries.entryDate),
        asc(branchKhataEntries.createdAt),
        asc(branchKhataEntries.id),
      );

    let running = parseDecimal(0);
    for (const row of entries) {
      running = running.plus(parseDecimal(row.debit)).minus(parseDecimal(row.credit));
      const nextBalStr = toDbMoney(running);
      if (row.runningBalance !== nextBalStr) {
        await this.db
          .update(branchKhataEntries)
          .set({ runningBalance: nextBalStr })
          .where(eq(branchKhataEntries.id, row.id));
      }
    }
    return toDbMoney(running);
  }
}

export const defaultBranchesRepository = new DrizzleBranchesRepository();
