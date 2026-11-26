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
