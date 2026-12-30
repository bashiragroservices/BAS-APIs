import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import {
  storeCustomerPayments,
  storeSaleItems,
  storeSales,
} from '../../../core/database/schema/index.js';
import type { PaymentMethod } from '../../../shared/types/common.js';
import type { DocumentLifecycleStatus } from '../purchases/purchases.types.js';
import type {
  SaleBuyerType,
  SaleDivision,
  SaleItemSource,
  StoredSaleHeader,
  StoredSaleItem,
  StoredSalePayment,
} from './sales.types.js';

export interface SaveSaleHeaderData {
  saleNo: string;
  saleDate: string;
  buyerType: SaleBuyerType;
  isWalkIn: boolean;
  customerId: string | null;
  farmerId: string | null;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  saleDivision: SaleDivision;
  storePortion: string;
  aaratPortion: string;
  itemsCount: number;
  subtotal: string;
  discount: string;
  shippingFee: string;
  cashGiven: string;
  cashGivenNotes: string | null;
  totalAmount: string;
  advanceApplied: string;
  receivedAmount: string;
  status: DocumentLifecycleStatus;
  dispatchRef: string | null;
  notes: string | null;
  postedAt: Date | null;
  createdByUserId: string;
}

export interface SaveSaleItemData {
  itemSource: SaleItemSource;
  productId: string | null;
  productCode: string;
  commodityId: string | null;
  commodityCode: string | null;
  productName: string;
  category: string;
  packing: string;
  unit: string;
  qty: string;
  qtyInMann: string | null;
  rate: string;
  discount: string;
  lineTotal: string;
}

function normalizeStatus(raw: string): DocumentLifecycleStatus {
  if (raw === 'Draft' || raw === 'Reversed' || raw === 'Posted') {
    return raw;
  }
  return 'Draft';
}

function normalizeDivision(raw: string): SaleDivision {
  if (raw === 'aarat' || raw === 'mixed' || raw === 'store') {
    return raw;
  }
  return 'store';
}

function normalizeBuyerType(raw: string, isWalkIn: boolean): SaleBuyerType {
  if (raw === 'farmer') return 'farmer';
  if (raw === 'walkin' || raw === 'walk_in' || isWalkIn) return 'walkin';
  return 'customer';
}

function toHeader(row: typeof storeSales.$inferSelect): StoredSaleHeader {
  return {
    id: row.id,
    saleNo: row.saleNo,
    saleDate: row.saleDate,
    buyerType: normalizeBuyerType(row.buyerType, row.isWalkIn),
    isWalkIn: row.isWalkIn,
    customerId: row.customerId,
    farmerId: row.farmerId,
    customerCode: row.customerCode,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    saleDivision: normalizeDivision(row.saleDivision),
    storePortion: row.storePortion,
    aaratPortion: row.aaratPortion,
    itemsCount: row.itemsCount,
    subtotal: row.subtotal,
    discount: row.discount,
    shippingFee: row.shippingFee,
    cashGiven: row.cashGiven,
    cashGivenNotes: row.cashGivenNotes,
    totalAmount: row.totalAmount,
    advanceApplied: row.advanceApplied,
    receivedAmount: row.receivedAmount,
    status: normalizeStatus(row.status),
    dispatchRef: row.dispatchRef,
    notes: row.notes,
    postedAt: row.postedAt,
    reversedAt: row.reversedAt,
    reversalReason: row.reversalReason,
    createdByUserId: row.createdByUserId,
  };
}

function toItem(row: typeof storeSaleItems.$inferSelect): StoredSaleItem {
  return {
    id: row.id,
    saleId: row.saleId,
    itemSource: row.itemSource === 'aarat' ? 'aarat' : 'store',
    productId: row.productId,
    productCode: row.productCode,
    commodityId: row.commodityId,
    commodityCode: row.commodityCode,
    productName: row.productName,
    category: row.category,
    packing: row.packing,
    unit: row.unit,
    qty: row.qty,
    qtyInMann: row.qtyInMann,
    rate: row.rate,
    discount: row.discount,
    lineTotal: row.lineTotal,
  };
}

function toPayment(row: typeof storeCustomerPayments.$inferSelect): StoredSalePayment {
  return {
    id: row.id,
    paymentNo: row.paymentNo,
    saleId: row.saleId,
    paymentDate: row.paymentDate,
    amount: row.amount,
    method: row.method as PaymentMethod,
    reference: row.reference,
    notes: row.notes,
    recordedByName: row.recordedByName,
  };
}

export class DrizzleSalesRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(fn: (tx: DbExecutor, repo: DrizzleSalesRepository) => Promise<T>): Promise<T> {
    if (this.executor !== null) {
      return fn(this.executor, this);
    }
    return withTransaction(async (tx) => fn(tx, new DrizzleSalesRepository(tx)));
  }

  async list(options?: { limit?: number | undefined; offset?: number | undefined }): Promise<{
    headers: StoredSaleHeader[];
    itemsBySaleId: Map<string, StoredSaleItem[]>;
    paymentsBySaleId: Map<string, StoredSalePayment[]>;
  }> {
    const baseQuery = this.db
      .select()
      .from(storeSales)
      .orderBy(desc(storeSales.saleDate), desc(storeSales.createdAt));

    const headerRows =
      options?.limit !== undefined
        ? await baseQuery.limit(options.limit).offset(options.offset ?? 0)
        : await baseQuery;

    const headers = headerRows.map(toHeader);
    const saleIds = headers.map((h) => h.id);
    const itemsBySaleId = new Map<string, StoredSaleItem[]>();
    const paymentsBySaleId = new Map<string, StoredSalePayment[]>();

    if (saleIds.length === 0) {
      return { headers, itemsBySaleId, paymentsBySaleId };
    }

    const [itemRows, paymentRows] = await Promise.all([
      this.db.select().from(storeSaleItems).where(inArray(storeSaleItems.saleId, saleIds)),
      this.db
        .select()
        .from(storeCustomerPayments)
        .where(inArray(storeCustomerPayments.saleId, saleIds))
        .orderBy(desc(storeCustomerPayments.createdAt)),
    ]);

    for (const row of itemRows) {
      const list = itemsBySaleId.get(row.saleId) ?? [];
      list.push(toItem(row));
      itemsBySaleId.set(row.saleId, list);
    }

    for (const row of paymentRows) {
      if (!row.saleId) continue;
      const list = paymentsBySaleId.get(row.saleId) ?? [];
      list.push(toPayment(row));
      paymentsBySaleId.set(row.saleId, list);
    }

    return { headers, itemsBySaleId, paymentsBySaleId };
  }

  async findByIdOrNo(idOrNo: string): Promise<{
    header: StoredSaleHeader;
    items: StoredSaleItem[];
    payments: StoredSalePayment[];
  } | null> {
    const trimmed = idOrNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    );

    const rows = await this.db
      .select()
      .from(storeSales)
      .where(
        isUuid
          ? or(eq(storeSales.id, trimmed), sql`upper(${storeSales.saleNo}) = ${trimmed.toUpperCase()}`)
          : sql`upper(${storeSales.saleNo}) = ${trimmed.toUpperCase()}`,
      )
      .limit(1);

    const headerRow = rows[0];
    if (!headerRow) {
      return null;
    }

    const [itemRows, paymentRows] = await Promise.all([
      this.db.select().from(storeSaleItems).where(eq(storeSaleItems.saleId, headerRow.id)),
      this.db
        .select()
        .from(storeCustomerPayments)
        .where(eq(storeCustomerPayments.saleId, headerRow.id))
        .orderBy(desc(storeCustomerPayments.createdAt)),
    ]);

    return {
      header: toHeader(headerRow),
      items: itemRows.map(toItem),
      payments: paymentRows.map(toPayment),
    };
  }

  async findByIdOrNoForUpdate(idOrNo: string): Promise<StoredSaleHeader | null> {
    const trimmed = idOrNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    );

    const rows = await this.db
      .select()
      .from(storeSales)
      .where(
        isUuid
          ? or(eq(storeSales.id, trimmed), sql`upper(${storeSales.saleNo}) = ${trimmed.toUpperCase()}`)
          : sql`upper(${storeSales.saleNo}) = ${trimmed.toUpperCase()}`,
      )
      .for('update')
      .limit(1);

    return rows[0] ? toHeader(rows[0]) : null;
  }

  async listItemsBySaleId(saleId: string): Promise<StoredSaleItem[]> {
    const rows = await this.db
      .select()
      .from(storeSaleItems)
      .where(eq(storeSaleItems.saleId, saleId));
    return rows.map(toItem);
  }

  async listPaymentsBySaleId(saleId: string): Promise<StoredSalePayment[]> {
    const rows = await this.db
      .select()
      .from(storeCustomerPayments)
      .where(eq(storeCustomerPayments.saleId, saleId))
      .orderBy(desc(storeCustomerPayments.createdAt));
    return rows.map(toPayment);
  }

  async createHeaderAndItems(
    header: SaveSaleHeaderData,
    items: SaveSaleItemData[],
  ): Promise<{ header: StoredSaleHeader; items: StoredSaleItem[] }> {
    const insertedHeaders = await this.db.insert(storeSales).values(header).returning();
    const createdHeader = insertedHeaders[0];
    if (!createdHeader) {
      throw new Error('Failed to create sale header.');
    }

    const insertedItems =
      items.length > 0
        ? await this.db
            .insert(storeSaleItems)
            .values(items.map((item) => ({ ...item, saleId: createdHeader.id })))
            .returning()
        : [];

    return {
      header: toHeader(createdHeader),
      items: insertedItems.map(toItem),
    };
  }

  async replaceDraftHeaderAndItems(
    saleId: string,
    headerUpdate: Omit<SaveSaleHeaderData, 'saleNo' | 'createdByUserId'>,
    items: SaveSaleItemData[],
  ): Promise<{ header: StoredSaleHeader; items: StoredSaleItem[] }> {
    const updatedHeaders = await this.db
      .update(storeSales)
      .set({ ...headerUpdate, updatedAt: new Date() })
      .where(eq(storeSales.id, saleId))
      .returning();

    const updatedHeader = updatedHeaders[0];
    if (!updatedHeader) {
      throw new Error('Failed to update sale header.');
    }

    await this.db.delete(storeSaleItems).where(eq(storeSaleItems.saleId, saleId));

    const insertedItems =
      items.length > 0
        ? await this.db
            .insert(storeSaleItems)
            .values(items.map((item) => ({ ...item, saleId: updatedHeader.id })))
            .returning()
        : [];

    return {
      header: toHeader(updatedHeader),
      items: insertedItems.map(toItem),
    };
  }

  async updateReceivedAmount(saleId: string, receivedAmount: string): Promise<StoredSaleHeader> {
    const rows = await this.db
      .update(storeSales)
      .set({ receivedAmount, updatedAt: new Date() })
      .where(eq(storeSales.id, saleId))
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error('Failed to update sale receivedAmount.');
    }
    return toHeader(row);
  }

  async markReversed(saleId: string, reason: string, at: Date): Promise<StoredSaleHeader> {
    const rows = await this.db
      .update(storeSales)
      .set({
        status: 'Reversed',
        reversedAt: at,
        reversalReason: reason,
        updatedAt: at,
      })
      .where(eq(storeSales.id, saleId))
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error('Failed to reverse sale.');
    }
    return toHeader(row);
  }

  async deleteById(saleId: string): Promise<void> {
    await this.db.delete(storeSales).where(eq(storeSales.id, saleId));
  }
}

export const defaultSalesRepository = new DrizzleSalesRepository();
