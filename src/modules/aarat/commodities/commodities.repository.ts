import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  aaratCommodities,
  aaratCommodityMovements,
  aaratPurchases,
  aaratSales,
  storeSaleItems,
} from '../../../core/database/schema/index.js';
import { parseDecimal, toDbMann, toMannNumber } from '../../../shared/money/money.js';
import { formatDisplayDate } from '../../../shared/types/common.js';
import type {
  CommodityCategory,
  CommodityMovementDto,
  CommodityMovementType,
  CreateCommodityMovementInput,
  CreateCommodityRecordInput,
  StoredCommodity,
  UpdateCommodityMetadataInput,
} from './commodities.types.js';

const VALID_CATEGORIES = new Set<CommodityCategory>([
  'Rice / Paddy',
  'Grains',
  'Fiber',
  'Oilseeds',
  'Pulses / Beans',
]);

function normalizeCategory(raw: string): CommodityCategory {
  return VALID_CATEGORIES.has(raw as CommodityCategory) ? (raw as CommodityCategory) : 'Grains';
}

function normalizeMovementType(raw: string): CommodityMovementType {
  if (
    raw === 'Aarat Purchase' ||
    raw === 'Aarat Sale' ||
    raw === 'Adjustment' ||
    raw === 'Reversal' ||
    raw === 'Opening' ||
    raw === 'Payroll'
  ) {
    return raw;
  }
  return 'Adjustment';
}

function toStoredCommodity(row: typeof aaratCommodities.$inferSelect): StoredCommodity {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    variety: row.variety,
    category: normalizeCategory(row.category),
    kgPerMann: row.kgPerMann,
    availMann: row.availMann,
    minAlertMann: row.minAlertMann,
    avgRatePerMann: row.avgRatePerMann,
    refSaleRatePerMann: row.refSaleRatePerMann,
    description: row.description,
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleCommoditiesRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(
    fn: (tx: DbExecutor, repo: DrizzleCommoditiesRepository) => Promise<T>,
  ): Promise<T> {
    if (this.executor !== null) {
      return fn(this.executor, this);
    }
    return withTransaction(async (tx) => fn(tx, new DrizzleCommoditiesRepository(tx)));
  }

  async list(options?: { search?: string | undefined; limit?: number | undefined; offset?: number | undefined }): Promise<StoredCommodity[]> {
    const search = options?.search?.trim();

    const base = this.db.select().from(aaratCommodities);
    const filtered = search
      ? base.where(
          or(
            ilike(aaratCommodities.code, `%${search}%`),
            ilike(aaratCommodities.name, `%${search}%`),
            ilike(aaratCommodities.variety, `%${search}%`),
          ),
        )
      : base;

    const ordered = filtered.orderBy(desc(aaratCommodities.createdAt));
    const rows =
      options?.limit !== undefined
        ? await ordered.limit(options.limit).offset(options.offset ?? 0)
        : await ordered;
    return rows.map(toStoredCommodity);
  }

  async findByCode(code: string): Promise<StoredCommodity | null> {
    const normalized = code.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(aaratCommodities)
      .where(sql`upper(${aaratCommodities.code}) = ${normalized}`)
      .limit(1);
    return rows[0] ? toStoredCommodity(rows[0]) : null;
  }

  async findByCodeForUpdate(code: string): Promise<StoredCommodity | null> {
    const normalized = code.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(aaratCommodities)
      .where(sql`upper(${aaratCommodities.code}) = ${normalized}`)
      .for('update')
      .limit(1);
    return rows[0] ? toStoredCommodity(rows[0]) : null;
  }

  async findByIdForUpdate(id: string): Promise<StoredCommodity | null> {
    const rows = await this.db
      .select()
      .from(aaratCommodities)
      .where(eq(aaratCommodities.id, id))
      .for('update')
      .limit(1);
    return rows[0] ? toStoredCommodity(rows[0]) : null;
  }

  async create(input: CreateCommodityRecordInput): Promise<StoredCommodity> {
    const rows = await this.db.insert(aaratCommodities).values(input).returning();
    const created = rows[0];
    if (!created) {
      throw new Error('Failed to create commodity.');
    }
    return toStoredCommodity(created);
  }

  async updateMetadata(id: string, input: UpdateCommodityMetadataInput): Promise<StoredCommodity> {
    const rows = await this.db
      .update(aaratCommodities)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(aaratCommodities.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update commodity.');
    }
    return toStoredCommodity(updated);
  }

  async updateStockAndAvgRate(
    id: string,
    availMann: string,
    avgRatePerMann: string,
  ): Promise<StoredCommodity> {
    const rows = await this.db
      .update(aaratCommodities)
      .set({ availMann, avgRatePerMann, updatedAt: new Date() })
      .where(eq(aaratCommodities.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update commodity stock.');
    }
    return toStoredCommodity(updated);
  }

  async listMovements(options?: {
    commodityCode?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<CommodityMovementDto[]> {
    const code = options?.commodityCode?.trim().toUpperCase();

    const base = this.db.select().from(aaratCommodityMovements);
    const filtered = code
      ? base.where(sql`upper(${aaratCommodityMovements.commodityCode}) = ${code}`)
      : base;

    const ordered = filtered.orderBy(desc(aaratCommodityMovements.createdAt));
    const rows =
      options?.limit !== undefined
        ? await ordered.limit(options.limit).offset(options.offset ?? 0)
        : await ordered;

    return rows.map((row) => ({
      id: row.movementNo,
      commodityCode: row.commodityCode,
      date: formatDisplayDate(row.movementDate),
      reference: row.referenceNo,
      type: normalizeMovementType(row.type),
      partyOrDescription: row.partyOrDescription,
      qtyChangeMann: toMannNumber(row.qtyChangeMann),
      balanceAfterMann: toMannNumber(row.balanceAfterMann),
    }));
  }

  async createMovement(input: CreateCommodityMovementInput): Promise<void> {
    await this.db.insert(aaratCommodityMovements).values(input);
  }

  async tryDeleteMovementsByReference(commodityIds: string[], referenceNo: string): Promise<boolean> {
    const uniqueIds = [...new Set(commodityIds)];
    for (const commodityId of uniqueIds) {
      const rows = await this.db
        .select()
        .from(aaratCommodityMovements)
        .where(eq(aaratCommodityMovements.commodityId, commodityId))
        .orderBy(asc(aaratCommodityMovements.createdAt), asc(aaratCommodityMovements.id));

      const remaining = rows.filter((r) => r.referenceNo !== referenceNo);
      let running = parseDecimal(0);
      for (const r of remaining) {
        running = running.plus(parseDecimal(r.qtyChangeMann));
        if (running.lt(0)) {
          return false;
        }
      }
    }

    for (const commodityId of uniqueIds) {
      await this.db
        .delete(aaratCommodityMovements)
        .where(
          sql`${aaratCommodityMovements.commodityId} = ${commodityId} AND ${aaratCommodityMovements.referenceNo} = ${referenceNo}`,
        );
      await this.resequenceMovements(commodityId);
    }
    return true;
  }

  async resequenceMovements(commodityId: string): Promise<void> {
    const rows = await this.db
      .select()
      .from(aaratCommodityMovements)
      .where(eq(aaratCommodityMovements.commodityId, commodityId))
      .orderBy(asc(aaratCommodityMovements.createdAt), asc(aaratCommodityMovements.id));

    let running = parseDecimal(0);
    for (const row of rows) {
      running = running.plus(parseDecimal(row.qtyChangeMann));
      const nextBalStr = toDbMann(running);
      if (row.balanceAfterMann !== nextBalStr) {
        await this.db
          .update(aaratCommodityMovements)
          .set({ balanceAfterMann: nextBalStr })
          .where(eq(aaratCommodityMovements.id, row.id));
      }
    }
  }

  async hasTransactionReferences(commodityId: string): Promise<boolean> {
    const [purRows, saleRows, unifiedSaleRows, nonOpeningMovs] = await Promise.all([
      this.db
        .select({ id: aaratPurchases.id })
        .from(aaratPurchases)
        .where(eq(aaratPurchases.commodityId, commodityId))
        .limit(1),
      this.db
        .select({ id: aaratSales.id })
        .from(aaratSales)
        .where(eq(aaratSales.commodityId, commodityId))
        .limit(1),
      this.db
        .select({ id: storeSaleItems.id })
        .from(storeSaleItems)
        .where(eq(storeSaleItems.commodityId, commodityId))
        .limit(1),
      this.db
        .select({ id: aaratCommodityMovements.id })
        .from(aaratCommodityMovements)
        .where(
          and(
            eq(aaratCommodityMovements.commodityId, commodityId),
            sql`${aaratCommodityMovements.type} <> 'Opening'`,
          ),
        )
        .limit(1),
    ]);
    return (
      purRows.length > 0 ||
      saleRows.length > 0 ||
      unifiedSaleRows.length > 0 ||
      nonOpeningMovs.length > 0
    );
  }

  async deleteCommodityAndOpeningMovements(commodityId: string): Promise<void> {
    await this.db
      .delete(aaratCommodityMovements)
      .where(eq(aaratCommodityMovements.commodityId, commodityId));
    await this.db.delete(aaratCommodities).where(eq(aaratCommodities.id, commodityId));
  }

  async findMovementByNoForCommodity(
    commodityId: string,
    movementNo: string,
  ): Promise<typeof aaratCommodityMovements.$inferSelect | null> {
    const normalized = movementNo.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(aaratCommodityMovements)
      .where(
        and(
          eq(aaratCommodityMovements.commodityId, commodityId),
          sql`upper(${aaratCommodityMovements.movementNo}) = ${normalized}`,
        ),
      )
      .for('update')
      .limit(1);
    return rows[0] ?? null;
  }

  async updateAdjustmentMovement(
    movementId: string,
    commodityId: string,
    qtyChangeMann: string,
    partyOrDescription: string,
  ): Promise<void> {
    await this.db
      .update(aaratCommodityMovements)
      .set({ qtyChangeMann, partyOrDescription })
      .where(eq(aaratCommodityMovements.id, movementId));
    await this.resequenceMovements(commodityId);
  }

  async findOpeningMovementsByCommodity(
    commodityId: string,
  ): Promise<Array<typeof aaratCommodityMovements.$inferSelect>> {
    return this.db
      .select()
      .from(aaratCommodityMovements)
      .where(
        and(
          eq(aaratCommodityMovements.commodityId, commodityId),
          eq(aaratCommodityMovements.type, 'Opening'),
        ),
      )
      .orderBy(asc(aaratCommodityMovements.createdAt), asc(aaratCommodityMovements.id))
      .for('update');
  }

  async getOpeningSummaryByCommodityIds(
    commodityIds: readonly string[],
  ): Promise<Map<string, { openingMann: number; openingDate?: string }>> {
    const map = new Map<string, { openingMann: number; openingDate?: string }>();
    if (commodityIds.length === 0) return map;
    const rows = await this.db
      .select({
        commodityId: aaratCommodityMovements.commodityId,
        qtyChangeMann: aaratCommodityMovements.qtyChangeMann,
        movementDate: aaratCommodityMovements.movementDate,
      })
      .from(aaratCommodityMovements)
      .where(
        and(
          inArray(aaratCommodityMovements.commodityId, [...commodityIds]),
          eq(aaratCommodityMovements.type, 'Opening'),
        ),
      )
      .orderBy(asc(aaratCommodityMovements.createdAt), asc(aaratCommodityMovements.id));

    for (const r of rows) {
      const prev = map.get(r.commodityId);
      const val = toMannNumber(r.qtyChangeMann);
      if (prev) {
        prev.openingMann = Number((prev.openingMann + val).toFixed(4));
      } else {
        map.set(r.commodityId, {
          openingMann: Number(val.toFixed(4)),
          openingDate: r.movementDate,
        });
      }
    }
    return map;
  }

  async updateMovementById(
    movementId: string,
    commodityId: string,
    fields: { qtyChangeMann?: string; movementDate?: string; partyOrDescription?: string },
  ): Promise<void> {
    await this.db
      .update(aaratCommodityMovements)
      .set(fields)
      .where(eq(aaratCommodityMovements.id, movementId));
    await this.resequenceMovements(commodityId);
  }

  async deleteOpeningMovementsByCommodity(commodityId: string): Promise<void> {
    await this.db
      .delete(aaratCommodityMovements)
      .where(
        and(
          eq(aaratCommodityMovements.commodityId, commodityId),
          eq(aaratCommodityMovements.type, 'Opening'),
        ),
      );
    await this.resequenceMovements(commodityId);
  }

  async deleteAdjustmentMovement(movementId: string, commodityId: string): Promise<void> {
    await this.db
      .delete(aaratCommodityMovements)
      .where(eq(aaratCommodityMovements.id, movementId));
    await this.resequenceMovements(commodityId);
  }
}

export const defaultCommoditiesRepository = new DrizzleCommoditiesRepository();
