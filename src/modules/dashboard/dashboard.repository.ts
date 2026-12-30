import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { getDb } from '../../core/database/db.js';
import {
  aaratCommodities,
  aaratCustomerPayments,
  aaratFarmerAdvances,
  aaratFarmerPayments,
  aaratFarmers,
  aaratPurchases,
  branches,
  branchPayments,
  customers,
  notifications,
  payrollEmployees,
  payrollEntries,
  storeCustomerPayments,
  storeProducts,
  storePurchases,
  storeSales,
  storeSupplierPayments,
  storeSuppliers,
} from '../../core/database/schema/index.js';
import { toMoneyNumber, toQtyNumber } from '../../shared/money/money.js';
import { formatDisplayDate, toIsoDate } from '../../shared/types/common.js';
import type {
  ChartDataPoint,
  DashboardTransactionRow,
  NotificationItemDto,
} from './dashboard.types.js';

function resolvePaymentStatus(paidStr: string, totalStr: string): 'Paid' | 'Partial' | 'Unpaid' {
  const paid = Number(paidStr);
  const total = Number(totalStr);
  if (total <= 0 || paid >= total) return 'Paid';
  if (paid > 0) return 'Partial';
  return 'Unpaid';
}

function formatTimeAgo(date: Date): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${String(diffMin)}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${String(diffHr)}h ago`;
  return `${String(Math.floor(diffHr / 24))}d ago`;
}

export class DrizzleDashboardRepository {
  async getMetricsInRange(fromDate: string, toDate: string) {
    const db = getDb();

    const [
      storeSalesSum,
      storePurchasesSum,
      aaratSalesSum,
      aaratPurchasesSum,
      storeCustPaySum,
      aaratCustPaySum,
      farmerRecoverySum,
      branchPaySum,
      storeSupPaySum,
      aaratFrmPaySum,
      farmerCashAdvanceSum,
      saleCashOutSum,
      payrollCashOutSum,
      customerBalances,
      supplierBalances,
      farmerBalances,
      stockStats,
      commodityStats,
    ] = await Promise.all([
      db
        .select({ total: sql<string>`COALESCE(SUM(${storeSales.storePortion}), '0.00')` })
        .from(storeSales)
        .where(
          and(
            eq(storeSales.status, 'Posted'),
            gte(storeSales.saleDate, fromDate),
            lte(storeSales.saleDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${storePurchases.totalAmount}), '0.00')` })
        .from(storePurchases)
        .where(
          and(
            eq(storePurchases.status, 'Posted'),
            gte(storePurchases.purchaseDate, fromDate),
            lte(storePurchases.purchaseDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${storeSales.aaratPortion}), '0.00')` })
        .from(storeSales)
        .where(
          and(
            eq(storeSales.status, 'Posted'),
            gte(storeSales.saleDate, fromDate),
            lte(storeSales.saleDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${aaratPurchases.netPayable}), '0.00')` })
        .from(aaratPurchases)
        .where(
          and(
            eq(aaratPurchases.status, 'Posted'),
            gte(aaratPurchases.purchaseDate, fromDate),
            lte(aaratPurchases.purchaseDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${storeCustomerPayments.amount}), '0.00')` })
        .from(storeCustomerPayments)
        .where(
          and(
            gte(storeCustomerPayments.paymentDate, fromDate),
            lte(storeCustomerPayments.paymentDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${aaratCustomerPayments.amount}), '0.00')` })
        .from(aaratCustomerPayments)
        .where(
          and(
            sql`${aaratCustomerPayments.saleId} IS NULL`,
            gte(aaratCustomerPayments.paymentDate, fromDate),
            lte(aaratCustomerPayments.paymentDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${aaratFarmerAdvances.cashAmount}), '0.00')` })
        .from(aaratFarmerAdvances)
        .where(
          and(
            eq(aaratFarmerAdvances.advanceType, 'Cash Recovery'),
            gte(aaratFarmerAdvances.advanceDate, fromDate),
            lte(aaratFarmerAdvances.advanceDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${branchPayments.amount}), '0.00')` })
        .from(branchPayments)
        .where(
          and(
            gte(branchPayments.paymentDate, fromDate),
            lte(branchPayments.paymentDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${storeSupplierPayments.amount}), '0.00')` })
        .from(storeSupplierPayments)
        .where(
          and(
            gte(storeSupplierPayments.paymentDate, fromDate),
            lte(storeSupplierPayments.paymentDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${aaratFarmerPayments.amount}), '0.00')` })
        .from(aaratFarmerPayments)
        .where(
          and(
            gte(aaratFarmerPayments.paymentDate, fromDate),
            lte(aaratFarmerPayments.paymentDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${aaratFarmerAdvances.cashAmount}), '0.00')` })
        .from(aaratFarmerAdvances)
        .where(
          and(
            sql`${aaratFarmerAdvances.advanceType} IN ('Cash', 'Mixed')`,
            gte(aaratFarmerAdvances.advanceDate, fromDate),
            lte(aaratFarmerAdvances.advanceDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${storeSales.cashGiven}), '0.00')` })
        .from(storeSales)
        .where(
          and(
            eq(storeSales.status, 'Posted'),
            gte(storeSales.saleDate, fromDate),
            lte(storeSales.saleDate, toDate),
          ),
        ),
      db
        .select({ total: sql<string>`COALESCE(SUM(${payrollEntries.debit}), '0.00')` })
        .from(payrollEntries)
        .where(
          and(
            eq(payrollEntries.entryType, 'Cash Payout'),
            gte(payrollEntries.entryDate, fromDate),
            lte(payrollEntries.entryDate, toDate),
          ),
        ),
      db
        .select({
          storeBal: sql<string>`COALESCE(SUM(GREATEST(${customers.storeBalance}, 0)), '0.00')`,
          aaratBal: sql<string>`COALESCE(SUM(GREATEST(${customers.aaratBalance}, 0)), '0.00')`,
        })
        .from(customers),
      db
        .select({
          total: sql<string>`COALESCE(SUM(GREATEST(${storeSuppliers.currentBalance}, 0)), '0.00')`,
        })
        .from(storeSuppliers),
      db
        .select({
          payable: sql<string>`COALESCE(SUM(GREATEST(${aaratFarmers.currentPayable}, 0)), '0.00')`,
          advanceReceivable: sql<string>`COALESCE(SUM(GREATEST(-${aaratFarmers.currentPayable}, 0)), '0.00')`,
        })
        .from(aaratFarmers),
      db
        .select({
          stockValue: sql<string>`COALESCE(SUM(${storeProducts.availableQty} * ${storeProducts.purchasePrice}), '0.00')`,
          lowStockCount: sql<number>`(COUNT(*) FILTER (WHERE ${storeProducts.status} = 'Active' AND ${storeProducts.availableQty} <= ${storeProducts.minStock}))::int`,
        })
        .from(storeProducts),
      db
        .select({
          totalKg: sql<string>`COALESCE(SUM(${aaratCommodities.availMann} * ${aaratCommodities.kgPerMann}), '0.000')`,
        })
        .from(aaratCommodities)
        .where(eq(aaratCommodities.status, 'Active')),
    ]);

    return {
      storeSalesTotal: storeSalesSum[0]?.total ?? '0.00',
      storePurchasesTotal: storePurchasesSum[0]?.total ?? '0.00',
      aaratSalesTotal: aaratSalesSum[0]?.total ?? '0.00',
      aaratPurchasesTotal: aaratPurchasesSum[0]?.total ?? '0.00',
      cashInTotal:
        Number(storeCustPaySum[0]?.total ?? '0.00') +
        Number(aaratCustPaySum[0]?.total ?? '0.00') +
        Number(farmerRecoverySum[0]?.total ?? '0.00') +
        Number(branchPaySum[0]?.total ?? '0.00'),
      cashOutTotal:
        Number(storeSupPaySum[0]?.total ?? '0.00') +
        Number(aaratFrmPaySum[0]?.total ?? '0.00') +
        Number(farmerCashAdvanceSum[0]?.total ?? '0.00') +
        Number(saleCashOutSum[0]?.total ?? '0.00') +
        Number(payrollCashOutSum[0]?.total ?? '0.00'),
      storeReceivables: customerBalances[0]?.storeBal ?? '0.00',
      aaratReceivables: customerBalances[0]?.aaratBal ?? '0.00',
      supplierPayables: supplierBalances[0]?.total ?? '0.00',
      farmerPayables: farmerBalances[0]?.payable ?? '0.00',
      farmerAdvancesReceivable: farmerBalances[0]?.advanceReceivable ?? '0.00',
      stockValue: stockStats[0]?.stockValue ?? '0.00',
      lowStockCount: stockStats[0]?.lowStockCount ?? 0,
      totalCommodityKg: commodityStats[0]?.totalKg ?? '0.000',
    };
  }

  async getRecentTransactions(limit = 12): Promise<DashboardTransactionRow[]> {
    const db = getDb();

    const [sSales, sPurchases, aPurchases] = await Promise.all([
      db
        .select()
        .from(storeSales)
        .where(eq(storeSales.status, 'Posted'))
        .orderBy(desc(storeSales.createdAt))
        .limit(limit),
      db
        .select()
        .from(storePurchases)
        .where(eq(storePurchases.status, 'Posted'))
        .orderBy(desc(storePurchases.createdAt))
        .limit(limit),
      db
        .select()
        .from(aaratPurchases)
        .where(eq(aaratPurchases.status, 'Posted'))
        .orderBy(desc(aaratPurchases.createdAt))
        .limit(limit),
    ]);

    const combined: (DashboardTransactionRow & { _ts: number })[] = [];

    for (const s of sSales) {
      const isAarat = s.saleDivision === 'aarat';
      combined.push({
        id: s.saleNo,
        date: formatDisplayDate(s.saleDate),
        partyName: s.customerName,
        txType:
          s.saleDivision === 'mixed'
            ? 'Unified Sale'
            : isAarat
              ? 'Aarat Crop Sale'
              : 'Store Sale',
        division: isAarat ? 'aarat' : 'store',
        divisionLabel: isAarat ? 'Aarat Trading' : 'Agriculture Store',
        amount: toMoneyNumber(s.totalAmount),
        paymentStatus: resolvePaymentStatus(s.receivedAmount, s.totalAmount),
        targetRoute: `/sales/${s.saleNo}`,
        _ts: s.createdAt.getTime(),
      });
    }

    for (const p of sPurchases) {
      combined.push({
        id: p.purchaseNo,
        date: formatDisplayDate(p.purchaseDate),
        partyName: p.supplierName,
        txType: 'Store Purchase',
        division: 'store',
        divisionLabel: 'Agriculture Store',
        amount: toMoneyNumber(p.totalAmount),
        paymentStatus: resolvePaymentStatus(p.paidAmount, p.totalAmount),
        targetRoute: `/purchases/${p.purchaseNo}`,
        _ts: p.createdAt.getTime(),
      });
    }

    for (const ap of aPurchases) {
      combined.push({
        id: ap.purchaseNo,
        date: formatDisplayDate(ap.purchaseDate),
        partyName: ap.farmerName,
        txType: 'Crop Arrival',
        division: 'aarat',
        divisionLabel: 'Aarat Trading',
        amount: toMoneyNumber(ap.netPayable),
        paymentStatus: resolvePaymentStatus(
          String(Number(ap.paidAmount) + Number(ap.advanceAdjusted)),
          ap.netPayable,
        ),
        targetRoute: `/aarat/purchases/${ap.purchaseNo}`,
        _ts: ap.createdAt.getTime(),
      });
    }

    combined.sort((a, b) => b._ts - a._ts);
    return combined.slice(0, limit).map(({ _ts: _discard, ...row }) => row);
  }

  async getDailyChartSeries(days = 7): Promise<ChartDataPoint[]> {
    const end = new Date();
    const start = new Date(end.getTime() - (days - 1) * 86_400_000);
    const startIso = toIsoDate(start);
    const endIso = toIsoDate(end);

    const db = getDb();
    const [ss, sp, ap] = await Promise.all([
      db
        .select({
          date: storeSales.saleDate,
          total: sql<string>`SUM(${storeSales.storePortion} + ${storeSales.aaratPortion})`,
        })
        .from(storeSales)
        .where(and(eq(storeSales.status, 'Posted'), gte(storeSales.saleDate, startIso), lte(storeSales.saleDate, endIso)))
        .groupBy(storeSales.saleDate),
      db
        .select({ date: storePurchases.purchaseDate, total: sql<string>`SUM(${storePurchases.totalAmount})` })
        .from(storePurchases)
        .where(and(eq(storePurchases.status, 'Posted'), gte(storePurchases.purchaseDate, startIso), lte(storePurchases.purchaseDate, endIso)))
        .groupBy(storePurchases.purchaseDate),
      db
        .select({ date: aaratPurchases.purchaseDate, total: sql<string>`SUM(${aaratPurchases.netPayable})` })
        .from(aaratPurchases)
        .where(and(eq(aaratPurchases.status, 'Posted'), gte(aaratPurchases.purchaseDate, startIso), lte(aaratPurchases.purchaseDate, endIso)))
        .groupBy(aaratPurchases.purchaseDate),
    ]);

    const salesByDay = new Map<string, number>();
    const purByDay = new Map<string, number>();
    for (const r of ss) {
      salesByDay.set(r.date, (salesByDay.get(r.date) ?? 0) + Number(r.total));
    }
    for (const r of [...sp, ...ap]) {
      purByDay.set(r.date, (purByDay.get(r.date) ?? 0) + Number(r.total));
    }

    const result: ChartDataPoint[] = [];
    for (let i = 0; i < days; i += 1) {
      const iso = toIsoDate(new Date(start.getTime() + i * 86_400_000));
      result.push({
        label: formatDisplayDate(iso).slice(0, 6),
        sales: toMoneyNumber(salesByDay.get(iso) ?? 0),
        purchases: toMoneyNumber(purByDay.get(iso) ?? 0),
      });
    }
    return result;
  }

  async listNotifications(): Promise<NotificationItemDto[]> {
    const db = getDb();
    const [
      persisted,
      lowProducts,
      lowCommodities,
      dueCustomers,
      dueFarmers,
      dueSuppliers,
      dueEmployees,
      dueBranches,
    ] = await Promise.all([
      db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(25),
      db
        .select()
        .from(storeProducts)
        .where(
          and(
            eq(storeProducts.status, 'Active'),
            sql`${storeProducts.availableQty} <= ${storeProducts.minStock}`,
          ),
        )
        .limit(8),
      db
        .select()
        .from(aaratCommodities)
        .where(
          and(
            eq(aaratCommodities.status, 'Active'),
            sql`${aaratCommodities.availMann} <= ${aaratCommodities.minAlertMann}`,
          ),
        )
        .limit(8),
      db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.status, 'Active'),
            sql`(${customers.storeBalance} + ${customers.aaratBalance}) > 0`,
          ),
        )
        .orderBy(desc(sql`${customers.storeBalance} + ${customers.aaratBalance}`))
        .limit(6),
      db
        .select()
        .from(aaratFarmers)
        .where(and(eq(aaratFarmers.status, 'Active'), sql`${aaratFarmers.currentPayable} <> 0`))
        .orderBy(desc(sql`ABS(${aaratFarmers.currentPayable})`))
        .limit(6),
      db
        .select()
        .from(storeSuppliers)
        .where(
          and(eq(storeSuppliers.status, 'Active'), sql`${storeSuppliers.currentBalance} > 0`),
        )
        .orderBy(desc(storeSuppliers.currentBalance))
        .limit(6),
      db
        .select()
        .from(payrollEmployees)
        .where(
          and(
            eq(payrollEmployees.status, 'Active'),
            sql`${payrollEmployees.currentBalance} <> 0`,
          ),
        )
        .orderBy(desc(sql`ABS(${payrollEmployees.currentBalance})`))
        .limit(6),
      db
        .select()
        .from(branches)
        .where(and(eq(branches.status, 'Active'), sql`${branches.currentBalance} > 0`))
        .orderBy(desc(branches.currentBalance))
        .limit(6),
    ]);

    const items: NotificationItemDto[] = [];
    const fmtPkr = (val: string | number) =>
      `PKR ${Math.round(Math.abs(Number(val))).toLocaleString('en-US')}`;

    for (const c of dueCustomers) {
      const due = Number(c.storeBalance) + Number(c.aaratBalance);
      items.push({
        id: `due-cust-${c.code}`,
        title: `Customer Due: ${c.name}`,
        description: `Receivable ${fmtPkr(due)}${c.address ? ` · ${c.address}` : ''}`,
        timeAgo: 'Payment Due',
        tone: 'secondary',
        icon: 'south_west',
        read: false,
        targetRoute: `/customers-khata/${c.code}`,
      });
    }

    for (const f of dueFarmers) {
      const bal = Number(f.currentPayable);
      items.push({
        id: `due-frm-${f.code}`,
        title:
          bal > 0 ? `Farmer Payout Due: ${f.name}` : `Farmer Advance Due: ${f.name}`,
        description:
          bal > 0
            ? `Payable ${fmtPkr(bal)} for crop arrival${f.village ? ` · ${f.village}` : ''}`
            : `Recoverable advance ${fmtPkr(bal)}${f.village ? ` · ${f.village}` : ''}`,
        timeAgo: bal > 0 ? 'Payout Due' : 'Advance Due',
        tone: bal > 0 ? 'tertiary' : 'error',
        icon: 'agriculture',
        read: false,
        targetRoute: `/aarat/farmers/${f.code}`,
      });
    }

    for (const s of dueSuppliers) {
      items.push({
        id: `due-sup-${s.code}`,
        title: `Supplier Payment Due: ${s.name}`,
        description: `Payable ${fmtPkr(s.currentBalance)}${s.address ? ` · ${s.address}` : ''}`,
        timeAgo: 'Payment Due',
        tone: 'tertiary',
        icon: 'north_east',
        read: false,
        targetRoute: `/suppliers-khata/${s.code}`,
      });
    }

    for (const e of dueEmployees) {
      const bal = Number(e.currentBalance);
      items.push({
        id: `due-emp-${e.code}`,
        title:
          bal > 0 ? `Employee Salary Due: ${e.name}` : `Employee Overdrawn: ${e.name}`,
        description:
          bal > 0
            ? `Salary payable ${fmtPkr(bal)}${e.address ? ` · ${e.address}` : ''}`
            : `Excess advance ${fmtPkr(bal)}${e.address ? ` · ${e.address}` : ''}`,
        timeAgo: bal > 0 ? 'Salary Due' : 'Overdrawn',
        tone: bal > 0 ? 'secondary' : 'error',
        icon: 'badge',
        read: false,
        targetRoute: `/payroll/${e.code}`,
      });
    }

    for (const b of dueBranches) {
      items.push({
        id: `due-brn-${b.code}`,
        title: `Branch Payment Due: ${b.name}`,
        description: `Stock remittance due ${fmtPkr(b.currentBalance)}${b.address ? ` · ${b.address}` : ''}`,
        timeAgo: 'Payment Due',
        tone: 'error',
        icon: 'store',
        read: false,
        targetRoute: `/branches/${b.code}`,
      });
    }

    for (const p of lowProducts) {
      items.push({
        id: `low-prod-${p.code}`,
        title: `Low Store Stock: ${p.name}`,
        description: `${p.code} has ${String(toQtyNumber(p.availableQty))} ${p.unit} remaining (min ${String(toQtyNumber(p.minStock))}).`,
        timeAgo: 'Live',
        tone: Number(p.availableQty) <= 0 ? 'error' : 'secondary',
        icon: 'inventory_2',
        read: false,
        targetRoute: `/stock/${p.code}`,
      });
    }

    for (const c of lowCommodities) {
      items.push({
        id: `low-cmd-${c.code}`,
        title: `Low Commodity Stock: ${c.name}`,
        description: `${c.code} (${c.variety}) has ${c.availMann} Mann remaining.`,
        timeAgo: 'Live',
        tone: Number(c.availMann) <= 0 ? 'error' : 'tertiary',
        icon: 'warehouse',
        read: false,
        targetRoute: `/aarat/commodities/${c.code}`,
      });
    }

    for (const n of persisted) {
      items.push({
        id: n.id,
        title: n.title,
        description: n.description,
        timeAgo: formatTimeAgo(n.createdAt),
        tone: n.tone === 'error' || n.tone === 'tertiary' ? n.tone : 'secondary',
        icon: 'notifications',
        read: n.isRead,
      });
    }

    return items;
  }

  async markAllNotificationsRead(): Promise<void> {
    const db = getDb();
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.isRead, false));
  }
}

export const defaultDashboardRepository = new DrizzleDashboardRepository();
