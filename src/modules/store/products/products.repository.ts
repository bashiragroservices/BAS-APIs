import { desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import { storeProducts, storeStockMovements } from '../../../core/database/schema/index.js';
import { toQtyNumber } from '../../../shared/money/money.js';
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
  listProducts(options?: { search?: string | undefined; limit?: number; offset?: number }): Promise<StoredProduct[]>;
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
  listMovements(options?: { productCode?: string | undefined; limit?: number; offset?: number }): Promise<StockMovementDto[]>;
  createMovement(input: CreateStockMovementInput): Promise<void>;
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
    raw === 'Opening'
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

  async listProducts(options?: { search?: string | undefined; limit?: number; offset?: number }): Promise<StoredProduct[]> {
    const limit = Math.min(options?.limit ?? 200, 200);
    const offset = options?.offset ?? 0;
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

    const rows = await filtered
      .orderBy(desc(storeProducts.createdAt))
      .limit(limit)
      .offset(offset);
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
    limit?: number;
    offset?: number;
  }): Promise<StockMovementDto[]> {
    const limit = Math.min(options?.limit ?? 200, 500);
    const offset = options?.offset ?? 0;
    const code = options?.productCode?.trim().toUpperCase();

    const base = this.db.select().from(storeStockMovements);
    const filtered = code
      ? base.where(sql`upper(${storeStockMovements.productCode}) = ${code}`)
      : base;

    const rows = await filtered
      .orderBy(desc(storeStockMovements.createdAt))
      .limit(limit)
      .offset(offset);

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
}

export const defaultProductsRepository = new DrizzleProductsRepository();
