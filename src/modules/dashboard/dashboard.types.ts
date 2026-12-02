export interface PortfolioStatusCounts {
  pending: number;
  allotted: number;
  partiallyAllotted: number;
  notAllotted: number;
}

export interface PortfolioSummary {
  totalApplications: number;
  statusCounts: PortfolioStatusCounts;
  totalAppliedAmount: number;
  totalActualFundedAmount: number;
  totalAllottedAmount: number;
  totalRefundAmount: number;
  totalRefundReceived: number;
  totalRefundPending: number;
  totalGrossRevenue: number;
  totalGrossProfit: number;
  totalCommissionEarned: number;
  totalNetProfit: number;
  overallRoiPercentage: number;
}

export interface SparklinePoint {
  label: string;
  profit: number;
  cumulativeProfit: number;
}

export interface NetRealizedProfitBlock {
  netRealizedProfit: number;
  roiPercentage: number;
  realizedAllottedCapital: number;
  totalAllottedCapital: number;
  realizedCount: number;
  startLabel: string | null;
  endLabel: string | null;
  sparkline: SparklinePoint[];
}

export interface CapitalAllocationBlock {
  totalApplications: number;
  appliedCapital: number;
  actualFunded: number;
  fundedPercentage: number;
  allottedCapital: number;
  totalRefunds: number;
  refundReceived: number;
  refundPending: number;
}

export interface ReturnWaterfallBlock {
  grossRevenue: number;
  grossProfit: number;
  commissions: number;
  netProfit: number;
  soldCount: number;
}

export interface ApplicationStatusBlock {
  totalApplications: number;
  pending: number;
  allotted: number;
  partiallyAllotted: number;
  notAllotted: number;
}

export interface RecentApplicationItem {
  id: number;
  referenceNumber: string;
  ipoId: number;
  ipoName: string;
  holderName: string;
  appliedAmount: number;
  sharesApplied: number;
  sharesAllotted: number;
  refundAmount: number;
  statusCode: string;
  statusDisplayName: string;
  displayStatus: 'Allotted' | 'Partially allotted' | 'Not allotted' | 'Pending' | 'Settled' | 'Closed';
  nextStep: string;
  nextStepAction: 'VIEW_IPO' | 'CHECK_ALLOTMENT' | 'RECORD_SALE' | 'SETTLE' | 'NONE';
}

export interface IpoBreakdownItem {
  ipoId: number;
  companyName: string;
  symbol: string | null;
  minPrice: number;
  maxPrice: number;
  totalApplications: number;
  sharesApplied: number;
  appliedAmount: number;
  sharesAllotted: number;
  allottedAmount: number;
  refundAmount: number;
  grossRevenue: number;
  grossProfit: number;
  commissionEarned: number;
  netProfit: number;
  roiPercentage: number;
}

export interface DematBreakdownItem {
  dematAccountId: number;
  holderName: string;
  holderType: string;
  panNumber: string | null;
  totalApplications: number;
  sharesApplied: number;
  appliedAmount: number;
  sharesAllotted: number;
  allottedAmount: number;
  refundAmount: number;
  grossRevenue: number;
  grossProfit: number;
  commissionEarned: number;
  netProfit: number;
  roiPercentage: number;
}
