import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../../core/database/db.js';
import { aaratCustomerPayments, aaratSales } from '../../../core/database/schema/index.js';
import type { PaymentMethod } from '../../../shared/types/common.js';
import type { DocumentLifecycleStatus } from '../../store/purchases/purchases.types.js';
import type {
  AaratSaleUnit,
  StoredAaratCustomerPayment,
  StoredAaratSaleHeader,
} from './aaratSales.types.js';

export interface SaveAaratSaleHeaderData {
  saleNo: string;
  saleDate: string;
  isWalkIn: boolean;
  customerId: string | null;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  commodityId: string;
  commodityCode: string;
  commodityName: string;
  qty: string;
  unit: AaratSaleUnit;
  qtyInMann: string;
  ratePerUnit: string;
  discount: string;
  shippingFee: string;
  totalAmount: string;
  advanceApplied: string;
  receivedAmount: string;
  status: DocumentLifecycleStatus;
  dispatchRef: string | null;
  notes: string | null;
  postedAt: Date | null;
  createdByUserId: string;
}

function normalizeStatus(raw: string): DocumentLifecycleStatus {
  if (raw === 'Draft' || raw === 'Reversed' || raw === 'Posted') {
    return raw;
  }
  return 'Draft';
}

function toHeader(row: typeof aaratSales.$inferSelect): StoredAaratSaleHeader {
  return {
    id: row.id,
    saleNo: row.saleNo,
    saleDate: row.saleDate,
    isWalkIn: row.isWalkIn,
    customerId: row.customerId,
    customerCode: row.customerCode,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    commodityId: row.commodityId,
    commodityCode: row.commodityCode,
    commodityName: row.commodityName,
    qty: row.qty,
    unit: row.unit === 'kg' ? 'kg' : 'Mann',
    qtyInMann: row.qtyInMann,
    ratePerUnit: row.ratePerUnit,
    discount: row.discount,
    shippingFee: row.shippingFee,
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

function toPayment(row: typeof aaratCustomerPayments.$inferSelect): StoredAaratCustomerPayment {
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

export class DrizzleAaratSalesRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(
    fn: (tx: DbExecutor, repo: DrizzleAaratSalesRepository) => Promise<T>,
  ): Promise<T> {
    if (this.executor !== null) {
      return fn(this.executor, this);
    }
    return withTransaction(async (tx) => fn(tx, new DrizzleAaratSalesRepository(tx)));
  }

  async list(options?: { limit?: number | undefined; offset?: number | undefined }): Promise<{
    headers: StoredAaratSaleHeader[];
    paymentsBySaleId: Map<string, StoredAaratCustomerPayment[]>;
  }> {
    const baseQuery = this.db
      .select()
      .from(aaratSales)
      .orderBy(desc(aaratSales.saleDate), desc(aaratSales.createdAt));

    const headerRows =
      options?.limit !== undefined
        ? await baseQuery.limit(options.limit).offset(options.offset ?? 0)
        : await baseQuery;

    const headers = headerRows.map(toHeader);
    const ids = headers.map((h) => h.id);
    const paymentsBySaleId = new Map<string, StoredAaratCustomerPayment[]>();

    if (ids.length === 0) {
      return { headers, paymentsBySaleId };
    }

    const payRows = await this.db
      .select()
      .from(aaratCustomerPayments)
      .where(inArray(aaratCustomerPayments.saleId, ids))
      .orderBy(desc(aaratCustomerPayments.createdAt));

    for (const row of payRows) {
      if (!row.saleId) continue;
      const list = paymentsBySaleId.get(row.saleId) ?? [];
      list.push(toPayment(row));
      paymentsBySaleId.set(row.saleId, list);
    }

    return { headers, paymentsBySaleId };
  }

  async findByIdOrNo(idOrNo: string): Promise<{
    header: StoredAaratSaleHeader;
    payments: StoredAaratCustomerPayment[];
  } | null> {
    const trimmed = idOrNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    );

    const rows = await this.db
      .select()
      .from(aaratSales)
      .where(
        isUuid
          ? or(eq(aaratSales.id, trimmed), sql`upper(${aaratSales.saleNo}) = ${trimmed.toUpperCase()}`)
          : sql`upper(${aaratSales.saleNo}) = ${trimmed.toUpperCase()}`,
      )
      .limit(1);

    const headerRow = rows[0];
    if (!headerRow) {
      return null;
    }

    const payRows = await this.db
      .select()
      .from(aaratCustomerPayments)
      .where(eq(aaratCustomerPayments.saleId, headerRow.id))
      .orderBy(desc(aaratCustomerPayments.createdAt));

    return {
      header: toHeader(headerRow),
      payments: payRows.map(toPayment),
    };
  }

  async findByIdOrNoForUpdate(idOrNo: string): Promise<StoredAaratSaleHeader | null> {
    const trimmed = idOrNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    );

    const rows = await this.db
      .select()
      .from(aaratSales)
      .where(
        isUuid
          ? or(eq(aaratSales.id, trimmed), sql`upper(${aaratSales.saleNo}) = ${trimmed.toUpperCase()}`)
          : sql`upper(${aaratSales.saleNo}) = ${trimmed.toUpperCase()}`,
      )
      .for('update')
      .limit(1);

    return rows[0] ? toHeader(rows[0]) : null;
  }

  async listPaymentsBySaleId(saleId: string): Promise<StoredAaratCustomerPayment[]> {
    const rows = await this.db
      .select()
      .from(aaratCustomerPayments)
      .where(eq(aaratCustomerPayments.saleId, saleId))
      .orderBy(desc(aaratCustomerPayments.createdAt));
    return rows.map(toPayment);
  }

  async create(header: SaveAaratSaleHeaderData): Promise<StoredAaratSaleHeader> {
    const rows = await this.db.insert(aaratSales).values(header).returning();
    const created = rows[0];
    if (!created) {
      throw new Error('Failed to create Aarat sale.');
    }
    return toHeader(created);
  }

  async updateDraft(
    saleId: string,
    headerUpdate: Omit<SaveAaratSaleHeaderData, 'saleNo' | 'createdByUserId'>,
  ): Promise<StoredAaratSaleHeader> {
    const rows = await this.db
      .update(aaratSales)
      .set({ ...headerUpdate, updatedAt: new Date() })
      .where(eq(aaratSales.id, saleId))
      .returning();
    const updated = rows[0];
    if (!updated) {
      throw new Error('Failed to update Aarat sale draft.');
    }
    return toHeader(updated);
  }

  async updateReceivedAmount(saleId: string, receivedAmount: string): Promise<StoredAaratSaleHeader> {
    const rows = await this.db
      .update(aaratSales)
      .set({ receivedAmount, updatedAt: new Date() })
      .where(eq(aaratSales.id, saleId))
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error('Failed to update Aarat sale receivedAmount.');
    }
    return toHeader(row);
  }

  async markReversed(saleId: string, reason: string, at: Date): Promise<StoredAaratSaleHeader> {
    const rows = await this.db
      .update(aaratSales)
      .set({
        status: 'Reversed',
        reversedAt: at,
        reversalReason: reason,
        updatedAt: at,
      })
      .where(eq(aaratSales.id, saleId))
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error('Failed to reverse Aarat sale.');
    }
    return toHeader(row);
  }

  async deleteById(saleId: string): Promise<void> {
    await this.db.delete(aaratSales).where(eq(aaratSales.id, saleId));
  }
}

export const defaultAaratSalesRepository = new DrizzleAaratSalesRepository();
