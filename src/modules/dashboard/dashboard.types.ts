export type DateRangePreset = 'today' | 'week' | 'month' | 'custom';
export type ChartPeriod = 'daily' | 'weekly' | 'monthly';

export interface ChartDataPoint {
  label: string;
  sales: number;
  purchases: number;
}

export interface DashboardTransactionRow {
  id: string;
  date: string;
  partyName: string;
  txType: string;
  division: 'store' | 'aarat';
  divisionLabel: 'Agriculture Store' | 'Aarat Trading';
  amount: number;
  paymentStatus: 'Paid' | 'Partial' | 'Unpaid';
  targetRoute: string;
}

export interface DashboardSnapshotDto {
  kpis: {
    todaySales: number;
    todayPurchases: number;
    cashInHand: number;
    customerReceivables: number;
    supplierPayables: number;
    estimatedNetProfit: number;
  };
  storeSummary: {
    todaySales: number;
    stockValue: number;
    lowStockCount: number;
    customerOutstanding: number;
  };
  aaratSummary: {
    todayAaratSales: number;
    todayFarmerPurchases: number;
    totalCommodityKg: number;
    farmerOutstanding: number;
    farmerAdvancesReceivable: number;
  };
  chartSeries: Record<ChartPeriod, ChartDataPoint[]>;
  recentTransactions: DashboardTransactionRow[];
}

export interface NotificationItemDto {
  id: string;
  title: string;
  description: string;
  timeAgo: string;
  tone: 'error' | 'secondary' | 'tertiary';
  icon: string;
  read: boolean;
  targetRoute?: string;
}
