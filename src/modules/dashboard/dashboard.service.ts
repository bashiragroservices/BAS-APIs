import {
  addMoney,
  subMoney,
  toMoneyNumber,
  toQtyNumber,
} from '../../shared/money/money.js';
import { toIsoDate } from '../../shared/types/common.js';
import {
  defaultDashboardRepository,
  DrizzleDashboardRepository,
} from './dashboard.repository.js';
import type { DashboardQueryInput } from './dashboard.schema.js';
import type {
  ChartDataPoint,
  DashboardSnapshotDto,
  NotificationItemDto,
} from './dashboard.types.js';

function resolveRangeDates(query: DashboardQueryInput): { fromDate: string; toDate: string } {
  const now = new Date();
  const todayIso = toIsoDate(now);

  if (query.range === 'custom' && query.from && query.to) {
    return { fromDate: query.from, toDate: query.to };
  }
  if (query.range === 'week') {
    return {
      fromDate: toIsoDate(new Date(now.getTime() - 6 * 86_400_000)),
      toDate: todayIso,
    };
  }
  if (query.range === 'month') {
    return {
      fromDate: toIsoDate(new Date(now.getTime() - 29 * 86_400_000)),
      toDate: todayIso,
    };
  }
  return { fromDate: todayIso, toDate: todayIso };
}

function aggregateWeeklyFromDaily(daily: ChartDataPoint[]): ChartDataPoint[] {
  const totalSales = daily.reduce((sum, pt) => sum + pt.sales, 0);
  const totalPurchases = daily.reduce((sum, pt) => sum + pt.purchases, 0);
  return [
    {
      label: 'Current Wk',
      sales: toMoneyNumber(totalSales),
      purchases: toMoneyNumber(totalPurchases),
    },
  ];
}

export class DashboardService {
  private readonly repo: DrizzleDashboardRepository;

  constructor(repo: DrizzleDashboardRepository = defaultDashboardRepository) {
    this.repo = repo;
  }

  async getSnapshot(query: DashboardQueryInput): Promise<DashboardSnapshotDto> {
    const { fromDate, toDate } = resolveRangeDates(query);
    const [metrics, recentTransactions, dailySeries] = await Promise.all([
      this.repo.getMetricsInRange(fromDate, toDate),
      this.repo.getRecentTransactions(12),
      this.repo.getDailyChartSeries(7),
    ]);

    const totalSalesDec = addMoney(metrics.storeSalesTotal, metrics.aaratSalesTotal);
    const totalPurchasesDec = addMoney(metrics.storePurchasesTotal, metrics.aaratPurchasesTotal);
    const totalReceivablesDec = addMoney(metrics.storeReceivables, metrics.aaratReceivables);
    const totalPayablesDec = addMoney(metrics.supplierPayables, metrics.farmerPayables);
    const netProfitDec = subMoney(totalSalesDec, totalPurchasesDec);

    const weeklySeries = aggregateWeeklyFromDaily(dailySeries);
    const monthlySeries: ChartDataPoint[] = [
      {
        label: toIsoDate(new Date()).slice(0, 7),
        sales: toMoneyNumber(totalSalesDec),
        purchases: toMoneyNumber(totalPurchasesDec),
      },
    ];

    return {
      kpis: {
        todaySales: toMoneyNumber(totalSalesDec),
        todayPurchases: toMoneyNumber(totalPurchasesDec),
        cashInHand: toMoneyNumber(metrics.cashInTotal - metrics.cashOutTotal),
        customerReceivables: toMoneyNumber(totalReceivablesDec),
        supplierPayables: toMoneyNumber(totalPayablesDec),
        estimatedNetProfit: toMoneyNumber(netProfitDec),
      },
      storeSummary: {
        todaySales: toMoneyNumber(metrics.storeSalesTotal),
        stockValue: toMoneyNumber(metrics.stockValue),
        lowStockCount: metrics.lowStockCount,
        customerOutstanding: toMoneyNumber(metrics.storeReceivables),
      },
      aaratSummary: {
        todayAaratSales: toMoneyNumber(metrics.aaratSalesTotal),
        todayFarmerPurchases: toMoneyNumber(metrics.aaratPurchasesTotal),
        totalCommodityKg: toQtyNumber(metrics.totalCommodityKg),
        farmerOutstanding: toMoneyNumber(metrics.farmerPayables),
        farmerAdvancesReceivable: toMoneyNumber(metrics.farmerAdvancesReceivable),
      },
      chartSeries: {
        daily: dailySeries,
        weekly: weeklySeries,
        monthly: monthlySeries,
      },
      recentTransactions,
    };
  }

  async listNotifications(): Promise<NotificationItemDto[]> {
    return this.repo.listNotifications();
  }

  async markAllNotificationsRead(): Promise<void> {
    await this.repo.markAllNotificationsRead();
  }
}

export const defaultDashboardService = new DashboardService();
