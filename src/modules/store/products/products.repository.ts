import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  aaratFarmerAdvanceItems,
  storeProducts,
  storePurchaseItems,
  storeSaleItems,
  storeStockMovements,
} from '../../../core/database/schema/index.js';
import { parseDecimal, toDbQty, toQtyNumber } from '../../../shared/money/money.js';
import { formatDisplayDate } from '../../../shared/types/common.js';
import type {
  CreateProductRecordInput,
  CreateStockMovementInput,
  ProductCategory,
  StockMovementDto,
  StockMovementType,
  StoredProduct,
  UpdateProductMetadataInput,
} from './products.types.js';

export interface ProductsRepository {
  withTransaction<T>(fn: (txRepo: ProductsRepository) => Promise<T>): Promise<T>;
  getDbExecutor(): DbExecutor;
  listProducts(options?: { search?: string | undefined; limit?: number | undefined; offset?: number | undefined }): Promise<StoredProduct[]>;
  findByCode(code: string): Promise<StoredProduct | null>;
  findByCodeForUpdate(code: string): Promise<StoredProduct | null>;
  findByCodesForUpdate(codes: readonly string[]): Promise<StoredProduct[]>;
  createProduct(input: CreateProductRecordInput): Promise<StoredProduct>;
  updateMetadata(id: string, input: UpdateProductMetadataInput): Promise<StoredProduct>;
  updateStockAndPurchasePrice(
    id: string,
    availableQty: string,
    purchasePrice: string,
  ): Promise<StoredProduct>;
  toggleStatus(id: string, nextStatus: 'Active' | 'Inactive'): Promise<StoredProduct>;
  listMovements(options?: { productCode?: string | undefined; limit?: number | undefined; offset?: number | undefined }): Promise<StockMovementDto[]>;
  createMovement(input: CreateStockMovementInput): Promise<void>;
  hasTransactionReferences(productId: string): Promise<boolean>;
  deleteProductAndOpeningMovements(productId: string): Promise<void>;
  findMovementByNoForProduct(
    productId: string,
    movementNo: string,
  ): Promise<typeof storeStockMovements.$inferSelect | null>;
  findOpeningMovementsByProduct(
    productId: string,
  ): Promise<Array<typeof storeStockMovements.$inferSelect>>;
  getOpeningSummaryByProductIds(
    productIds: readonly string[],
  ): Promise<Map<string, { openingQty: number; openingDate?: string }>>;
  updateMovementById(
    movementId: string,
    productId: string,
    fields: { qtyIn?: string; qtyOut?: string; movementDate?: string; partyOrDescription?: string },
  ): Promise<void>;
  deleteOpeningMovementsByProduct(productId: string): Promise<void>;
  resequenceMovements(productId: string): Promise<void>;
  updateAdjustmentMovement(
    movementId: string,
    productId: string,
    qtyOut: string,
    partyOrDescription: string,
  ): Promise<void>;
  deleteAdjustmentMovement(movementId: string, productId: string): Promise<void>;
}

const VALID_CATEGORIES = new Set<ProductCategory>([
  'Seeds',
  'Fertilizers',
  'Pesticides',
  'Micronutrients',
  'Equipment',
]);

function normalizeCategory(raw: string): ProductCategory {
  return VALID_CATEGORIES.has(raw as ProductCategory) ? (raw as ProductCategory) : 'Seeds';
}

function normalizeMovementType(raw: string): StockMovementType {
  if (
    raw === 'Purchase' ||
    raw === 'Sale' ||
    raw === 'Adjustment' ||
    raw === 'Reversal' ||
    raw === 'Opening' ||
    raw === 'Payroll' ||
    raw === 'Aarat Advance' ||
    raw === 'Branch Dispatch' ||
    raw === 'Branch Return'
  ) {
    return raw;
  }
  return 'Adjustment';
}

function toStoredProduct(row: typeof storeProducts.$inferSelect): StoredProduct {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: normalizeCategory(row.category),
    brand: row.brand,
    packing: row.packing,
    unit: row.unit,
    availableQty: row.availableQty,
    minStock: row.minStock,
    purchasePrice: row.purchasePrice,
    salePrice: row.salePrice,
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleProductsRepository implements ProductsRepository {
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

  async withTransaction<T>(fn: (txRepo: ProductsRepository) => Promise<T>): Promise<T> {
    if (this.executor !== null) {
      return fn(this);
    }
    return withTransaction(async (tx) => fn(new DrizzleProductsRepository(tx)));
  }

  async listProducts(options?: { search?: string | undefined; limit?: number | undefined; offset?: number | undefined }): Promise<StoredProduct[]> {
    const search = options?.search?.trim();

    const base = this.db.select().from(storeProducts);
    const filtered = search
      ? base.where(
          or(
            ilike(storeProducts.code, `%${search}%`),
            ilike(storeProducts.name, `%${search}%`),
            ilike(storeProducts.brand, `%${search}%`),
          ),
        )
      : base;

    const ordered = filtered.orderBy(desc(storeProducts.createdAt));
    const rows =
      options?.limit !== undefined
        ? await ordered.limit(options.limit).offset(options.offset ?? 0)
        : await ordered;
    return rows.map(toStoredProduct);
  }

  async findByCode(code: string): Promise<StoredProduct | null> {
    const normalized = code.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(storeProducts)
      .where(sql`upper(${storeProducts.code}) = ${normalized}`)
      .limit(1);
    return rows[0] ? toStoredProduct(rows[0]) : null;
  }

  async findByCodeForUpdate(code: string): Promise<StoredProduct | null> {
    const normalized = code.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(storeProducts)
      .where(sql`upper(${storeProducts.code}) = ${normalized}`)
      .for('update')
      .limit(1);
    return rows[0] ? toStoredProduct(rows[0]) : null;
  }

  async findByCodesForUpdate(codes: readonly string[]): Promise<StoredProduct[]> {
    const sorted = [...new Set(codes.map((c) => c.trim().toUpperCase()))].sort();
    if (sorted.length === 0) {
      return [];
    }
    const rows = await this.db
      .select()
      .from(storeProducts)
      .where(inArray(sql`upper(${storeProducts.code})`, sorted))
      .orderBy(storeProducts.id)
      .for('update');
    return rows.map(toStoredProduct);
  }

  async createProduct(input: CreateProductRecordInput): Promise<StoredProduct> {
    const rows = await this.db
      .insert(storeProducts)
      .values({
        code: input.code,
        name: input.name,
        category: input.category,
        brand: input.brand,
        packing: input.packing,
        unit: input.unit,
        availableQty: input.availableQty,
        minStock: input.minStock,
        purchasePrice: input.purchasePrice,
        salePrice: input.salePrice,
        status: input.status,
      })
      .returning();

    const created = rows[0];
    if (!created) {
      throw new Error('Failed to create product.');
    }
    return toStoredProduct(created);
  }

  async updateMetadata(id: string, input: UpdateProductMetadataInput): Promise<StoredProduct> {
    const rows = await this.db
      .update(storeProducts)
      .set({
        name: input.name,
        category: input.category,
        brand: input.brand,
        packing: input.packing,
        unit: input.unit,
        minStock: input.minStock,
        purchasePrice: input.purchasePrice,
        salePrice: input.salePrice,
        status: input.status,
        updatedAt: new Date(),
      })
      .where(eq(storeProducts.id, id))
      .returning();

    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update product metadata.');
    }
    return toStoredProduct(updated);
  }

  async updateStockAndPurchasePrice(
    id: string,
    availableQty: string,
    purchasePrice: string,
  ): Promise<StoredProduct> {
    const rows = await this.db
      .update(storeProducts)
      .set({
        availableQty,
        purchasePrice,
        updatedAt: new Date(),
      })
      .where(eq(storeProducts.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update product stock.');
    }
    return toStoredProduct(updated);
  }

  async toggleStatus(id: string, nextStatus: 'Active' | 'Inactive'): Promise<StoredProduct> {
    const rows = await this.db
      .update(storeProducts)
      .set({
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(storeProducts.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to toggle product status.');
    }
    return toStoredProduct(updated);
  }

  async listMovements(options?: {
    productCode?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<StockMovementDto[]> {
    const code = options?.productCode?.trim().toUpperCase();

    const base = this.db.select().from(storeStockMovements);
    const filtered = code
      ? base.where(sql`upper(${storeStockMovements.productCode}) = ${code}`)
      : base;

    const ordered = filtered.orderBy(desc(storeStockMovements.createdAt));
    const rows =
      options?.limit !== undefined
        ? await ordered.limit(options.limit).offset(options.offset ?? 0)
        : await ordered;

    return rows.map((row) => ({
      id: row.movementNo,
      productCode: row.productCode,
      date: formatDisplayDate(row.movementDate),
      reference: row.referenceNo,
      type: normalizeMovementType(row.type),
      partyOrDescription: row.partyOrDescription,
      qtyIn: toQtyNumber(row.qtyIn),
      qtyOut: toQtyNumber(row.qtyOut),
      balanceAfter: toQtyNumber(row.balanceAfter),
    }));
  }

  async createMovement(input: CreateStockMovementInput): Promise<void> {
    await this.db.insert(storeStockMovements).values({
      movementNo: input.movementNo,
      productId: input.productId,
      productCode: input.productCode,
      movementDate: input.movementDate,
      referenceNo: input.referenceNo,
      type: input.type,
      partyOrDescription: input.partyOrDescription,
      qtyIn: input.qtyIn,
      qtyOut: input.qtyOut,
      balanceAfter: input.balanceAfter,
      createdByUserId: input.createdByUserId,
    });
  }

  async tryDeleteMovementsByReference(productIds: string[], referenceNo: string): Promise<boolean> {
    if (productIds.length === 0) return true;
    for (const productId of productIds) {
      const rows = await this.db
        .select()
        .from(storeStockMovements)
        .where(eq(storeStockMovements.productId, productId))
        .orderBy(asc(storeStockMovements.createdAt), asc(storeStockMovements.id));

      const remaining = rows.filter((r) => r.referenceNo !== referenceNo);
      let running = parseDecimal(0);
      for (const r of remaining) {
        running = running.plus(parseDecimal(r.qtyIn)).minus(parseDecimal(r.qtyOut));
        if (running.lt(0)) {
          return false;
        }
      }
    }

    for (const productId of productIds) {
      await this.db
        .delete(storeStockMovements)
        .where(
          sql`${storeStockMovements.productId} = ${productId} AND ${storeStockMovements.referenceNo} = ${referenceNo}`,
        );
      await this.resequenceMovements(productId);
    }
    return true;
  }

  async resequenceMovements(productId: string): Promise<void> {
    const rows = await this.db
      .select()
      .from(storeStockMovements)
      .where(eq(storeStockMovements.productId, productId))
      .orderBy(asc(storeStockMovements.createdAt), asc(storeStockMovements.id));

    let running = parseDecimal(0);
    for (const row of rows) {
      running = running.plus(parseDecimal(row.qtyIn)).minus(parseDecimal(row.qtyOut));
      const nextBalStr = toDbQty(running);
      if (row.balanceAfter !== nextBalStr) {
        await this.db
          .update(storeStockMovements)
          .set({ balanceAfter: nextBalStr })
          .where(eq(storeStockMovements.id, row.id));
      }
    }
  }

  async hasTransactionReferences(productId: string): Promise<boolean> {
    const [purRows, saleRows, advRows, nonOpeningMovs] = await Promise.all([
      this.db
        .select({ id: storePurchaseItems.id })
        .from(storePurchaseItems)
        .where(eq(storePurchaseItems.productId, productId))
        .limit(1),
      this.db
        .select({ id: storeSaleItems.id })
        .from(storeSaleItems)
        .where(eq(storeSaleItems.productId, productId))
        .limit(1),
      this.db
        .select({ id: aaratFarmerAdvanceItems.id })
        .from(aaratFarmerAdvanceItems)
        .where(eq(aaratFarmerAdvanceItems.productId, productId))
        .limit(1),
      this.db
        .select({ id: storeStockMovements.id })
        .from(storeStockMovements)
        .where(
          and(
            eq(storeStockMovements.productId, productId),
            sql`${storeStockMovements.type} <> 'Opening'`,
          ),
        )
        .limit(1),
    ]);
    return (
      purRows.length > 0 || saleRows.length > 0 || advRows.length > 0 || nonOpeningMovs.length > 0
    );
  }

  async deleteProductAndOpeningMovements(productId: string): Promise<void> {
    await this.db.delete(storeStockMovements).where(eq(storeStockMovements.productId, productId));
    await this.db.delete(storeProducts).where(eq(storeProducts.id, productId));
  }

  async findMovementByNoForProduct(
    productId: string,
    movementNo: string,
  ): Promise<typeof storeStockMovements.$inferSelect | null> {
    const normalized = movementNo.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(storeStockMovements)
      .where(
        and(
          eq(storeStockMovements.productId, productId),
          sql`upper(${storeStockMovements.movementNo}) = ${normalized}`,
        ),
      )
      .for('update')
      .limit(1);
    return rows[0] ?? null;
  }

  async updateAdjustmentMovement(
    movementId: string,
    productId: string,
    qtyOut: string,
    partyOrDescription: string,
  ): Promise<void> {
    await this.db
      .update(storeStockMovements)
      .set({ qtyOut, partyOrDescription })
      .where(eq(storeStockMovements.id, movementId));
    await this.resequenceMovements(productId);
  }

  async findOpeningMovementsByProduct(
    productId: string,
  ): Promise<Array<typeof storeStockMovements.$inferSelect>> {
    return this.db
      .select()
      .from(storeStockMovements)
      .where(
        and(
          eq(storeStockMovements.productId, productId),
          eq(storeStockMovements.type, 'Opening'),
        ),
      )
      .orderBy(asc(storeStockMovements.createdAt), asc(storeStockMovements.id))
      .for('update');
  }

  async getOpeningSummaryByProductIds(
    productIds: readonly string[],
  ): Promise<Map<string, { openingQty: number; openingDate?: string }>> {
    const map = new Map<string, { openingQty: number; openingDate?: string }>();
    if (productIds.length === 0) return map;
    const rows = await this.db
      .select({
        productId: storeStockMovements.productId,
        qtyIn: storeStockMovements.qtyIn,
        qtyOut: storeStockMovements.qtyOut,
        movementDate: storeStockMovements.movementDate,
      })
      .from(storeStockMovements)
      .where(
        and(
          inArray(storeStockMovements.productId, [...productIds]),
          eq(storeStockMovements.type, 'Opening'),
        ),
      )
      .orderBy(asc(storeStockMovements.createdAt), asc(storeStockMovements.id));

    for (const r of rows) {
      const prev = map.get(r.productId);
      const net = toQtyNumber(r.qtyIn) - toQtyNumber(r.qtyOut);
      if (prev) {
        prev.openingQty = Number((prev.openingQty + net).toFixed(3));
      } else {
        map.set(r.productId, {
          openingQty: Number(net.toFixed(3)),
          openingDate: r.movementDate,
        });
      }
    }
    return map;
  }

  async updateMovementById(
    movementId: string,
    productId: string,
    fields: { qtyIn?: string; qtyOut?: string; movementDate?: string; partyOrDescription?: string },
  ): Promise<void> {
    await this.db
      .update(storeStockMovements)
      .set(fields)
      .where(eq(storeStockMovements.id, movementId));
    await this.resequenceMovements(productId);
  }

  async deleteOpeningMovementsByProduct(productId: string): Promise<void> {
    await this.db
      .delete(storeStockMovements)
      .where(
        and(
          eq(storeStockMovements.productId, productId),
          eq(storeStockMovements.type, 'Opening'),
        ),
      );
    await this.resequenceMovements(productId);
  }

  async deleteAdjustmentMovement(movementId: string, productId: string): Promise<void> {
    await this.db.delete(storeStockMovements).where(eq(storeStockMovements.id, movementId));
    await this.resequenceMovements(productId);
  }
}

export const defaultProductsRepository = new DrizzleProductsRepository();
