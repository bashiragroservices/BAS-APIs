import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  storePurchaseItems,
  storePurchases,
  storeSupplierPayments,
} from '../../../core/database/schema/index.js';
import type { PaymentMethod } from '../../../shared/types/common.js';
import type {
  DocumentLifecycleStatus,
  StoredPurchaseHeader,
  StoredPurchaseItem,
  StoredPurchasePayment,
} from './purchases.types.js';

export interface SavePurchaseHeaderData {
  purchaseNo: string;
  purchaseDate: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierPhone: string;
  itemsCount: number;
  subtotal: string;
  otherCharges: string;
  totalAmount: string;
  paidAmount: string;
  status: DocumentLifecycleStatus;
  notes: string | null;
  postedAt: Date | null;
  createdByUserId: string;
}

export interface SavePurchaseItemData {
  productId: string;
  productCode: string;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  qty: string;
  rate: string;
  lineTotal: string;
}

function normalizeStatus(raw: string): DocumentLifecycleStatus {
  if (raw === 'Draft' || raw === 'Reversed' || raw === 'Posted') {
    return raw;
  }
  return 'Draft';
}

function toHeader(row: typeof storePurchases.$inferSelect): StoredPurchaseHeader {
  return {
    id: row.id,
    purchaseNo: row.purchaseNo,
    purchaseDate: row.purchaseDate,
    supplierId: row.supplierId,
    supplierCode: row.supplierCode,
    supplierName: row.supplierName,
    supplierPhone: row.supplierPhone,
    itemsCount: row.itemsCount,
    subtotal: row.subtotal,
    otherCharges: row.otherCharges,
    totalAmount: row.totalAmount,
    paidAmount: row.paidAmount,
    status: normalizeStatus(row.status),
    notes: row.notes,
    postedAt: row.postedAt,
    reversedAt: row.reversedAt,
    reversalReason: row.reversalReason,
    createdByUserId: row.createdByUserId,
  };
}

function toItem(row: typeof storePurchaseItems.$inferSelect): StoredPurchaseItem {
  return {
    id: row.id,
    purchaseId: row.purchaseId,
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

function toPayment(row: typeof storeSupplierPayments.$inferSelect): StoredPurchasePayment {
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

export class DrizzlePurchasesRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(fn: (tx: DbExecutor, repo: DrizzlePurchasesRepository) => Promise<T>): Promise<T> {
    if (this.executor !== null) {
      return fn(this.executor, this);
    }
    return withTransaction(async (tx) => fn(tx, new DrizzlePurchasesRepository(tx)));
  }

  async list(options?: { limit?: number | undefined; offset?: number | undefined }): Promise<{
    headers: StoredPurchaseHeader[];
    itemsByPurchaseId: Map<string, StoredPurchaseItem[]>;
    paymentsByPurchaseId: Map<string, StoredPurchasePayment[]>;
  }> {
    const baseQuery = this.db
      .select()
      .from(storePurchases)
      .orderBy(desc(storePurchases.purchaseDate), desc(storePurchases.createdAt));

    const headerRows =
      options?.limit !== undefined
        ? await baseQuery.limit(options.limit).offset(options.offset ?? 0)
        : await baseQuery;

    const headers = headerRows.map(toHeader);
    const purchaseIds = headers.map((h) => h.id);

    const itemsByPurchaseId = new Map<string, StoredPurchaseItem[]>();
    const paymentsByPurchaseId = new Map<string, StoredPurchasePayment[]>();

    if (purchaseIds.length === 0) {
      return { headers, itemsByPurchaseId, paymentsByPurchaseId };
    }

    const [itemRows, paymentRows] = await Promise.all([
      this.db
        .select()
        .from(storePurchaseItems)
        .where(inArray(storePurchaseItems.purchaseId, purchaseIds)),
      this.db
        .select()
        .from(storeSupplierPayments)
        .where(inArray(storeSupplierPayments.purchaseId, purchaseIds))
        .orderBy(desc(storeSupplierPayments.createdAt)),
    ]);

    for (const row of itemRows) {
      const list = itemsByPurchaseId.get(row.purchaseId) ?? [];
      list.push(toItem(row));
      itemsByPurchaseId.set(row.purchaseId, list);
    }

    for (const row of paymentRows) {
      if (!row.purchaseId) continue;
      const list = paymentsByPurchaseId.get(row.purchaseId) ?? [];
      list.push(toPayment(row));
      paymentsByPurchaseId.set(row.purchaseId, list);
    }

    return { headers, itemsByPurchaseId, paymentsByPurchaseId };
  }

  async findByIdOrNo(idOrNo: string): Promise<{
    header: StoredPurchaseHeader;
    items: StoredPurchaseItem[];
    payments: StoredPurchasePayment[];
  } | null> {
    const trimmed = idOrNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    );

    const rows = await this.db
      .select()
      .from(storePurchases)
      .where(
        isUuid
          ? or(eq(storePurchases.id, trimmed), sql`upper(${storePurchases.purchaseNo}) = ${trimmed.toUpperCase()}`)
          : sql`upper(${storePurchases.purchaseNo}) = ${trimmed.toUpperCase()}`,
      )
      .limit(1);

    const headerRow = rows[0];
    if (!headerRow) {
      return null;
    }

    const [itemRows, paymentRows] = await Promise.all([
      this.db
        .select()
        .from(storePurchaseItems)
        .where(eq(storePurchaseItems.purchaseId, headerRow.id)),
      this.db
        .select()
        .from(storeSupplierPayments)
        .where(eq(storeSupplierPayments.purchaseId, headerRow.id))
        .orderBy(desc(storeSupplierPayments.createdAt)),
    ]);

    return {
      header: toHeader(headerRow),
      items: itemRows.map(toItem),
      payments: paymentRows.map(toPayment),
    };
  }

  async findByIdOrNoForUpdate(idOrNo: string): Promise<StoredPurchaseHeader | null> {
    const trimmed = idOrNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    );

    const rows = await this.db
      .select()
      .from(storePurchases)
      .where(
        isUuid
          ? or(eq(storePurchases.id, trimmed), sql`upper(${storePurchases.purchaseNo}) = ${trimmed.toUpperCase()}`)
          : sql`upper(${storePurchases.purchaseNo}) = ${trimmed.toUpperCase()}`,
      )
      .for('update')
      .limit(1);

    return rows[0] ? toHeader(rows[0]) : null;
  }

  async listItemsByPurchaseId(purchaseId: string): Promise<StoredPurchaseItem[]> {
    const rows = await this.db
      .select()
      .from(storePurchaseItems)
      .where(eq(storePurchaseItems.purchaseId, purchaseId));
    return rows.map(toItem);
  }

  async listPaymentsByPurchaseId(purchaseId: string): Promise<StoredPurchasePayment[]> {
    const rows = await this.db
      .select()
      .from(storeSupplierPayments)
      .where(eq(storeSupplierPayments.purchaseId, purchaseId))
      .orderBy(desc(storeSupplierPayments.createdAt));
    return rows.map(toPayment);
  }

  async createHeaderAndItems(
    header: SavePurchaseHeaderData,
    items: SavePurchaseItemData[],
  ): Promise<{ header: StoredPurchaseHeader; items: StoredPurchaseItem[] }> {
    const insertedHeaders = await this.db
      .insert(storePurchases)
      .values(header)
      .returning();
    const createdHeader = insertedHeaders[0];
    if (!createdHeader) {
      throw new Error('Failed to create purchase header.');
    }

    const insertedItems = await this.db
      .insert(storePurchaseItems)
      .values(items.map((item) => ({ ...item, purchaseId: createdHeader.id })))
      .returning();

    return {
      header: toHeader(createdHeader),
      items: insertedItems.map(toItem),
    };
  }

  async replaceDraftHeaderAndItems(
    purchaseId: string,
    headerUpdate: Omit<SavePurchaseHeaderData, 'purchaseNo' | 'createdByUserId'>,
    items: SavePurchaseItemData[],
  ): Promise<{ header: StoredPurchaseHeader; items: StoredPurchaseItem[] }> {
    const updatedHeaders = await this.db
      .update(storePurchases)
      .set({
        ...headerUpdate,
        updatedAt: new Date(),
      })
      .where(eq(storePurchases.id, purchaseId))
      .returning();

    const updatedHeader = updatedHeaders[0];
    if (!updatedHeader) {
      throw new Error('Failed to update purchase header.');
    }

    await this.db.delete(storePurchaseItems).where(eq(storePurchaseItems.purchaseId, purchaseId));

    const insertedItems = await this.db
      .insert(storePurchaseItems)
      .values(items.map((item) => ({ ...item, purchaseId: updatedHeader.id })))
      .returning();

    return {
      header: toHeader(updatedHeader),
      items: insertedItems.map(toItem),
    };
  }

  async updatePaidAmount(purchaseId: string, paidAmount: string): Promise<StoredPurchaseHeader> {
    const rows = await this.db
      .update(storePurchases)
      .set({
        paidAmount,
        updatedAt: new Date(),
      })
      .where(eq(storePurchases.id, purchaseId))
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error('Failed to update purchase paidAmount.');
    }
    return toHeader(row);
  }

  async markReversed(purchaseId: string, reason: string, at: Date): Promise<StoredPurchaseHeader> {
    const rows = await this.db
      .update(storePurchases)
      .set({
        status: 'Reversed',
        reversedAt: at,
        reversalReason: reason,
        updatedAt: at,
      })
      .where(eq(storePurchases.id, purchaseId))
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error('Failed to reverse purchase.');
    }
    return toHeader(row);
  }

  async deleteById(purchaseId: string): Promise<void> {
    await this.db.delete(storePurchases).where(eq(storePurchases.id, purchaseId));
  }
}

export const defaultPurchasesRepository = new DrizzlePurchasesRepository();
