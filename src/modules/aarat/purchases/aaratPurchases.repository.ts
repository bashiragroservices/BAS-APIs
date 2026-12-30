import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  aaratFarmerPayments,
  aaratPurchaseDeductions,
  aaratPurchases,
} from '../../../core/database/schema/index.js';
import type { PaymentMethod } from '../../../shared/types/common.js';
import type { DocumentLifecycleStatus } from '../../store/purchases/purchases.types.js';
import type {
  StoredAaratDeduction,
  StoredAaratFarmerPayment,
  StoredAaratPurchaseHeader,
} from './aaratPurchases.types.js';

export interface SaveAaratPurchaseHeaderData {
  purchaseNo: string;
  purchaseDate: string;
  farmerId: string;
  farmerCode: string;
  farmerName: string;
  village: string;
  phone: string;
  commodityId: string;
  commodityCode: string;
  commodityName: string;
  grossWeightKg: string;
  bardanaKg: string;
  netWeightKg: string;
  kgPerMann: string;
  ratePer40Kg: string;
  grossAmount: string;
  totalDeductions: string;
  netPayable: string;
  advanceAdjusted: string;
  paidAmount: string;
  status: DocumentLifecycleStatus;
  vehicleRef: string | null;
  lotRef: string | null;
  notes: string | null;
  postedAt: Date | null;
  createdByUserId: string;
}

export interface SaveAaratDeductionData {
  type: string;
  description: string;
  amount: string;
}

function normalizeStatus(raw: string): DocumentLifecycleStatus {
  if (raw === 'Draft' || raw === 'Reversed' || raw === 'Posted') {
    return raw;
  }
  return 'Draft';
}

function toHeader(row: typeof aaratPurchases.$inferSelect): StoredAaratPurchaseHeader {
  return {
    id: row.id,
    purchaseNo: row.purchaseNo,
    purchaseDate: row.purchaseDate,
    farmerId: row.farmerId,
    farmerCode: row.farmerCode,
    farmerName: row.farmerName,
    village: row.village,
    phone: row.phone,
    commodityId: row.commodityId,
    commodityCode: row.commodityCode,
    commodityName: row.commodityName,
    grossWeightKg: row.grossWeightKg,
    bardanaKg: row.bardanaKg,
    netWeightKg: row.netWeightKg,
    kgPerMann: row.kgPerMann,
    ratePer40Kg: row.ratePer40Kg,
    grossAmount: row.grossAmount,
    totalDeductions: row.totalDeductions,
    netPayable: row.netPayable,
    advanceAdjusted: row.advanceAdjusted,
    paidAmount: row.paidAmount,
    status: normalizeStatus(row.status),
    vehicleRef: row.vehicleRef,
    lotRef: row.lotRef,
    notes: row.notes,
    postedAt: row.postedAt,
    reversedAt: row.reversedAt,
    reversalReason: row.reversalReason,
    createdByUserId: row.createdByUserId,
  };
}

function toDeduction(row: typeof aaratPurchaseDeductions.$inferSelect): StoredAaratDeduction {
  return {
    id: row.id,
    purchaseId: row.purchaseId,
    type: row.type,
    description: row.description,
    amount: row.amount,
  };
}

function toPayment(row: typeof aaratFarmerPayments.$inferSelect): StoredAaratFarmerPayment {
  return {
    id: row.id,
    paymentNo: row.paymentNo,
    purchaseId: row.purchaseId,
    paymentDate: row.paymentDate,
    amount: row.amount,
    method: row.method as PaymentMethod,
    reference: row.reference,
    notes: row.notes,
    recordedByName: row.recordedByName,
  };
}

export class DrizzleAaratPurchasesRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(
    fn: (tx: DbExecutor, repo: DrizzleAaratPurchasesRepository) => Promise<T>,
  ): Promise<T> {
    if (this.executor !== null) {
      return fn(this.executor, this);
    }
    return withTransaction(async (tx) => fn(tx, new DrizzleAaratPurchasesRepository(tx)));
  }

  async list(options?: { limit?: number | undefined; offset?: number | undefined }): Promise<{
    headers: StoredAaratPurchaseHeader[];
    deductionsByPurchaseId: Map<string, StoredAaratDeduction[]>;
    paymentsByPurchaseId: Map<string, StoredAaratFarmerPayment[]>;
  }> {
    const baseQuery = this.db
      .select()
      .from(aaratPurchases)
      .orderBy(desc(aaratPurchases.purchaseDate), desc(aaratPurchases.createdAt));

    const headerRows =
      options?.limit !== undefined
        ? await baseQuery.limit(options.limit).offset(options.offset ?? 0)
        : await baseQuery;

    const headers = headerRows.map(toHeader);
    const ids = headers.map((h) => h.id);
    const deductionsByPurchaseId = new Map<string, StoredAaratDeduction[]>();
    const paymentsByPurchaseId = new Map<string, StoredAaratFarmerPayment[]>();

    if (ids.length === 0) {
      return { headers, deductionsByPurchaseId, paymentsByPurchaseId };
    }

    const [dedRows, payRows] = await Promise.all([
      this.db
        .select()
        .from(aaratPurchaseDeductions)
        .where(inArray(aaratPurchaseDeductions.purchaseId, ids)),
      this.db
        .select()
        .from(aaratFarmerPayments)
        .where(inArray(aaratFarmerPayments.purchaseId, ids))
        .orderBy(desc(aaratFarmerPayments.createdAt)),
    ]);

    for (const row of dedRows) {
      const list = deductionsByPurchaseId.get(row.purchaseId) ?? [];
      list.push(toDeduction(row));
      deductionsByPurchaseId.set(row.purchaseId, list);
    }

    for (const row of payRows) {
      if (!row.purchaseId) continue;
      const list = paymentsByPurchaseId.get(row.purchaseId) ?? [];
      list.push(toPayment(row));
      paymentsByPurchaseId.set(row.purchaseId, list);
    }

    return { headers, deductionsByPurchaseId, paymentsByPurchaseId };
  }

  async findByIdOrNo(idOrNo: string): Promise<{
    header: StoredAaratPurchaseHeader;
    deductions: StoredAaratDeduction[];
    payments: StoredAaratFarmerPayment[];
  } | null> {
    const trimmed = idOrNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    );

    const rows = await this.db
      .select()
      .from(aaratPurchases)
      .where(
        isUuid
          ? or(eq(aaratPurchases.id, trimmed), sql`upper(${aaratPurchases.purchaseNo}) = ${trimmed.toUpperCase()}`)
          : sql`upper(${aaratPurchases.purchaseNo}) = ${trimmed.toUpperCase()}`,
      )
      .limit(1);

    const headerRow = rows[0];
    if (!headerRow) {
      return null;
    }

    const [dedRows, payRows] = await Promise.all([
      this.db
        .select()
        .from(aaratPurchaseDeductions)
        .where(eq(aaratPurchaseDeductions.purchaseId, headerRow.id)),
      this.db
        .select()
        .from(aaratFarmerPayments)
        .where(eq(aaratFarmerPayments.purchaseId, headerRow.id))
        .orderBy(desc(aaratFarmerPayments.createdAt)),
    ]);

    return {
      header: toHeader(headerRow),
      deductions: dedRows.map(toDeduction),
      payments: payRows.map(toPayment),
    };
  }

  async findByIdOrNoForUpdate(idOrNo: string): Promise<StoredAaratPurchaseHeader | null> {
    const trimmed = idOrNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    );

    const rows = await this.db
      .select()
      .from(aaratPurchases)
      .where(
        isUuid
          ? or(eq(aaratPurchases.id, trimmed), sql`upper(${aaratPurchases.purchaseNo}) = ${trimmed.toUpperCase()}`)
          : sql`upper(${aaratPurchases.purchaseNo}) = ${trimmed.toUpperCase()}`,
      )
      .for('update')
      .limit(1);

    return rows[0] ? toHeader(rows[0]) : null;
  }

  async listDeductionsByPurchaseId(purchaseId: string): Promise<StoredAaratDeduction[]> {
    const rows = await this.db
      .select()
      .from(aaratPurchaseDeductions)
      .where(eq(aaratPurchaseDeductions.purchaseId, purchaseId));
    return rows.map(toDeduction);
  }

  async listPaymentsByPurchaseId(purchaseId: string): Promise<StoredAaratFarmerPayment[]> {
    const rows = await this.db
      .select()
      .from(aaratFarmerPayments)
      .where(eq(aaratFarmerPayments.purchaseId, purchaseId))
      .orderBy(desc(aaratFarmerPayments.createdAt));
    return rows.map(toPayment);
  }

  async createHeaderAndDeductions(
    header: SaveAaratPurchaseHeaderData,
    deductions: SaveAaratDeductionData[],
  ): Promise<{ header: StoredAaratPurchaseHeader; deductions: StoredAaratDeduction[] }> {
    const insertedHeaders = await this.db.insert(aaratPurchases).values(header).returning();
    const createdHeader = insertedHeaders[0];
    if (!createdHeader) {
      throw new Error('Failed to create Aarat purchase.');
    }

    const insertedDeductions =
      deductions.length > 0
        ? await this.db
            .insert(aaratPurchaseDeductions)
            .values(deductions.map((d) => ({ ...d, purchaseId: createdHeader.id })))
            .returning()
        : [];

    return {
      header: toHeader(createdHeader),
      deductions: insertedDeductions.map(toDeduction),
    };
  }

  async replaceDraftHeaderAndDeductions(
    purchaseId: string,
    headerUpdate: Omit<SaveAaratPurchaseHeaderData, 'purchaseNo' | 'createdByUserId'>,
    deductions: SaveAaratDeductionData[],
  ): Promise<{ header: StoredAaratPurchaseHeader; deductions: StoredAaratDeduction[] }> {
    const updatedHeaders = await this.db
      .update(aaratPurchases)
      .set({ ...headerUpdate, updatedAt: new Date() })
      .where(eq(aaratPurchases.id, purchaseId))
      .returning();

    const updatedHeader = updatedHeaders[0];
    if (!updatedHeader) {
      throw new Error('Failed to update Aarat purchase draft.');
    }

    await this.db
      .delete(aaratPurchaseDeductions)
      .where(eq(aaratPurchaseDeductions.purchaseId, purchaseId));

    const insertedDeductions =
      deductions.length > 0
        ? await this.db
            .insert(aaratPurchaseDeductions)
            .values(deductions.map((d) => ({ ...d, purchaseId: updatedHeader.id })))
            .returning()
        : [];

    return {
      header: toHeader(updatedHeader),
      deductions: insertedDeductions.map(toDeduction),
    };
  }

  async updatePaidAmount(purchaseId: string, paidAmount: string): Promise<StoredAaratPurchaseHeader> {
    const rows = await this.db
      .update(aaratPurchases)
      .set({ paidAmount, updatedAt: new Date() })
      .where(eq(aaratPurchases.id, purchaseId))
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error('Failed to update Aarat purchase paidAmount.');
    }
    return toHeader(row);
  }

  async markReversed(
    purchaseId: string,
    reason: string,
    at: Date,
  ): Promise<StoredAaratPurchaseHeader> {
    const rows = await this.db
      .update(aaratPurchases)
      .set({
        status: 'Reversed',
        reversedAt: at,
        reversalReason: reason,
        updatedAt: at,
      })
      .where(eq(aaratPurchases.id, purchaseId))
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error('Failed to reverse Aarat purchase.');
    }
    return toHeader(row);
  }

  async deleteById(purchaseId: string): Promise<void> {
    await this.db.delete(aaratPurchases).where(eq(aaratPurchases.id, purchaseId));
  }
}

export const defaultAaratPurchasesRepository = new DrizzleAaratPurchasesRepository();
