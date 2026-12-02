import { calculateFinancials } from '../applications/application.service.js';
import { DashboardRepository } from './dashboard.repository.js';
import type {
  ApplicationStatusBlock,
  CapitalAllocationBlock,
  DematBreakdownItem,
  IpoBreakdownItem,
  NetRealizedProfitBlock,
  PortfolioSummary,
  RecentApplicationItem,
  ReturnWaterfallBlock,
  SparklinePoint,
} from './dashboard.types.js';

function formatShortDate(dateValue?: string | Date | null): string | null {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatMonthYear(dateValue?: string | Date | null): string | null {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}

export class DashboardService {
  private dashboardRepo: DashboardRepository;

  constructor(dashboardRepo = new DashboardRepository()) {
    this.dashboardRepo = dashboardRepo;
  }

  private classifyApplicationStatus(
    app: any,
  ): 'pending' | 'allotted' | 'partiallyAllotted' | 'notAllotted' {
    const statusCode = app.status?.code;
    const sharesApplied = Number(app.sharesApplied || 0);
    const sharesAllotted = Number(app.sharesAllotted || 0);
    const refundAmount = Number(app.refundAmount || 0);
    const checkStatus = app.allotmentCheck?.status;

    if (statusCode === 'PENDING') return 'pending';

    if (sharesAllotted > 0) {
      if (sharesApplied > 0 && sharesAllotted < sharesApplied) {
        return 'partiallyAllotted';
      }
      return 'allotted';
    }

    if (
      statusCode === 'NOT_ALLOTTED' ||
      statusCode === 'CLOSED' ||
      statusCode === 'SETTLED' ||
      checkStatus === 'NOT_ALLOTTED' ||
      refundAmount > 0
    ) {
      return 'notAllotted';
    }

    return 'pending';
  }

  async getNetRealizedProfit(userId: number): Promise<NetRealizedProfitBlock> {
    const apps = await this.dashboardRepo.findAllApplicationsForAnalytics(userId);

    let netRealizedProfit = 0;
    let realizedAllottedCapital = 0;
    let totalAllottedCapital = 0;

    const soldEntries: Array<{ date: Date; label: string; netProfit: number }> = [];

    for (const app of apps) {
      totalAllottedCapital += Number(app.allottedAmount || 0);
      const fin = calculateFinancials(app);
      if (fin.salePrice !== null && (app.sharesAllotted || 0) > 0) {
        netRealizedProfit += fin.netProfit;
        realizedAllottedCapital += Number(app.allottedAmount || 0);

        const rawDate = app.saleDate || app.closedAt || app.createdAt;
        const parsedDate = rawDate ? new Date(rawDate) : new Date();
        soldEntries.push({
          date: parsedDate,
          label: formatShortDate(parsedDate) || 'Realized',
          netProfit: fin.netProfit,
        });
      }
    }

    soldEntries.sort((a, b) => a.date.getTime() - b.date.getTime());

    let runningTotal = 0;
    const sparkline: SparklinePoint[] = soldEntries.map((entry) => {
      runningTotal = Number((runningTotal + entry.netProfit).toFixed(2));
      return {
        label: entry.label,
        profit: Number(entry.netProfit.toFixed(2)),
        cumulativeProfit: runningTotal,
      };
    });

    const roiDenominator =
      realizedAllottedCapital > 0 ? realizedAllottedCapital : totalAllottedCapital;
    const roiPercentage =
      roiDenominator > 0
        ? Number(((netRealizedProfit / roiDenominator) * 100).toFixed(2))
        : 0;

    return {
      netRealizedProfit: Number(netRealizedProfit.toFixed(2)),
      roiPercentage,
      realizedAllottedCapital: Number(realizedAllottedCapital.toFixed(2)),
      totalAllottedCapital: Number(totalAllottedCapital.toFixed(2)),
      realizedCount: soldEntries.length,
      startLabel: soldEntries.length > 0 ? formatMonthYear(soldEntries[0]!.date) : null,
      endLabel:
        soldEntries.length > 0
          ? formatMonthYear(soldEntries[soldEntries.length - 1]!.date)
          : null,
      sparkline,
    };
  }

  async getCapitalAllocation(userId: number): Promise<CapitalAllocationBlock> {
    const apps = await this.dashboardRepo.findAllApplicationsForAnalytics(userId);

    let appliedCapital = 0;
    let actualFunded = 0;
    let allottedCapital = 0;
    let totalRefunds = 0;
    let refundReceived = 0;
    let refundPending = 0;

    for (const app of apps) {
      const appliedAmt = Number(app.appliedAmount || 0);
      const allottedAmt = Number(app.allottedAmount || 0);
      const refundAmt = Number(app.refundAmount || 0);
      const statusCode = app.status?.code || 'PENDING';

      appliedCapital += appliedAmt;
      actualFunded += appliedAmt;
      allottedCapital += allottedAmt;
      totalRefunds += refundAmt;

      if (refundAmt > 0) {
        if (
          statusCode === 'CLOSED' ||
          statusCode === 'SETTLED' ||
          statusCode === 'LISTED'
        ) {
          refundReceived += refundAmt;
        } else {
          refundPending += refundAmt;
        }
      }
    }

    const fundedPercentage =
      appliedCapital > 0 ? Math.round((actualFunded / appliedCapital) * 100) : 0;

    return {
      totalApplications: apps.length,
      appliedCapital: Number(appliedCapital.toFixed(2)),
      actualFunded: Number(actualFunded.toFixed(2)),
      fundedPercentage,
      allottedCapital: Number(allottedCapital.toFixed(2)),
      totalRefunds: Number(totalRefunds.toFixed(2)),
      refundReceived: Number(refundReceived.toFixed(2)),
      refundPending: Number(refundPending.toFixed(2)),
    };
  }

  async getReturnWaterfall(userId: number): Promise<ReturnWaterfallBlock> {
    const apps = await this.dashboardRepo.findAllApplicationsForAnalytics(userId);

    let grossRevenue = 0;
    let grossProfit = 0;
    let commissions = 0;
    let netProfit = 0;
    let soldCount = 0;

    for (const app of apps) {
      const fin = calculateFinancials(app);
      if (fin.salePrice !== null && (app.sharesAllotted || 0) > 0) {
        soldCount++;
        grossRevenue += fin.grossRevenue;
        grossProfit += fin.grossProfit;
        commissions += fin.commissionAmount;
        netProfit += fin.netProfit;
      }
    }

    return {
      grossRevenue: Number(grossRevenue.toFixed(2)),
      grossProfit: Number(grossProfit.toFixed(2)),
      commissions: Number(commissions.toFixed(2)),
      netProfit: Number(netProfit.toFixed(2)),
      soldCount,
    };
  }

  async getApplicationStatusBreakdown(userId: number): Promise<ApplicationStatusBlock> {
    const apps = await this.dashboardRepo.findAllApplicationsForAnalytics(userId);

    let pending = 0;
    let allotted = 0;
    let partiallyAllotted = 0;
    let notAllotted = 0;

    for (const app of apps) {
      const bucket = this.classifyApplicationStatus(app);
      if (bucket === 'pending') pending++;
      else if (bucket === 'allotted') allotted++;
      else if (bucket === 'partiallyAllotted') partiallyAllotted++;
      else notAllotted++;
    }

    return {
      totalApplications: apps.length,
      pending,
      allotted,
      partiallyAllotted,
      notAllotted,
    };
  }

  async getRecentApplications(userId: number, limit = 5): Promise<RecentApplicationItem[]> {
    const apps = await this.dashboardRepo.findAllApplicationsForAnalytics(
      userId,
      Math.min(20, Math.max(1, limit)),
    );

    return apps.map((app) => {
      const statusCode = app.status?.code || 'PENDING';
      const statusDisplayName = app.status?.displayName || 'Pending';
      const sharesApplied = Number(app.sharesApplied || 0);
      const sharesAllotted = Number(app.sharesAllotted || 0);
      const refundAmount = Number(app.refundAmount || 0);
      const ipoStatusCode = app.ipo?.status?.code || 'OPEN';
      const allotmentCheckStatus = (app as any).allotmentCheck?.status || null;
      const listingDateLabel = app.ipo?.listingDate
        ? new Date(app.ipo.listingDate).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
          })
        : null;

      let displayStatus: RecentApplicationItem['displayStatus'] = 'Pending';
      if (statusCode === 'SETTLED') displayStatus = 'Settled';
      else if (statusCode === 'CLOSED') displayStatus = 'Closed';
      else if (sharesAllotted > 0 && sharesApplied > 0 && sharesAllotted < sharesApplied) {
        displayStatus = 'Partially allotted';
      } else if (sharesAllotted > 0) {
        displayStatus = 'Allotted';
      } else if (
        statusCode === 'NOT_ALLOTTED' ||
        allotmentCheckStatus === 'NOT_ALLOTTED' ||
        refundAmount > 0
      ) {
        displayStatus = 'Not allotted';
      }

      let nextStep = 'Await allotment';
      let nextStepAction: RecentApplicationItem['nextStepAction'] = 'NONE';

      if (statusCode === 'CLOSED') {
        nextStep = 'Closed';
      } else if (statusCode === 'SETTLED') {
        nextStep =
          app.settlementStatus?.code === 'PENDING' ? 'Settle commission' : 'Settled';
        nextStepAction = app.settlementStatus?.code === 'PENDING' ? 'SETTLE' : 'NONE';
      } else if (
        (statusCode === 'ALLOTMENT' || statusCode === 'LISTED') &&
        !allotmentCheckStatus
      ) {
        nextStep = 'Check allotment';
        nextStepAction = 'CHECK_ALLOTMENT';
      } else if (sharesAllotted > 0 && app.salePrice === null) {
        if (ipoStatusCode === 'LISTED') {
          nextStep = 'Record sale';
          nextStepAction = 'RECORD_SALE';
        } else {
          nextStep = listingDateLabel ? `Listing ${listingDateLabel}` : 'Await listing';
          nextStepAction = 'VIEW_IPO';
        }
      } else if (displayStatus === 'Not allotted') {
        nextStep = 'Close application';
        nextStepAction = 'VIEW_IPO';
      } else if (ipoStatusCode === 'ALLOTTED' || ipoStatusCode === 'LISTED') {
        nextStep = 'Check allotment';
        nextStepAction = 'CHECK_ALLOTMENT';
      }

      return {
        id: Number(app.id),
        referenceNumber: `APP-${String(app.id).padStart(4, '0')}`,
        ipoId: Number(app.ipoId),
        ipoName: app.ipo?.companyName || `IPO #${app.ipoId}`,
        holderName: app.dematAccount?.holderName || 'Holder',
        appliedAmount: Number(app.appliedAmount || 0),
        sharesApplied,
        sharesAllotted,
        refundAmount,
        statusCode,
        statusDisplayName,
        displayStatus,
        nextStep,
        nextStepAction,
      };
    });
  }

  async getPortfolioSummary(userId: number): Promise<PortfolioSummary> {
    const apps = await this.dashboardRepo.findAllApplicationsForAnalytics(userId);

    let totalAppliedAmount = 0;
    let totalActualFundedAmount = 0;
    let totalAllottedAmount = 0;
    let totalRefundAmount = 0;
    let totalRefundReceived = 0;
    let totalRefundPending = 0;
    let totalGrossRevenue = 0;
    let totalGrossProfit = 0;
    let totalCommissionEarned = 0;
    let totalNetProfit = 0;

    const statusCounts = {
      pending: 0,
      allotted: 0,
      partiallyAllotted: 0,
      notAllotted: 0,
    };

    for (const app of apps) {
      const bucket = this.classifyApplicationStatus(app);
      statusCounts[bucket]++;

      const appliedAmt = Number(app.appliedAmount || 0);
      const allottedAmt = Number(app.allottedAmount || 0);
      const refundAmt = Number(app.refundAmount || 0);
      const statusCode = app.status?.code || 'PENDING';

      totalAppliedAmount += appliedAmt;
      totalActualFundedAmount += appliedAmt;
      totalAllottedAmount += allottedAmt;
      totalRefundAmount += refundAmt;

      if (refundAmt > 0) {
        if (
          statusCode === 'CLOSED' ||
          statusCode === 'SETTLED' ||
          statusCode === 'LISTED'
        ) {
          totalRefundReceived += refundAmt;
        } else {
          totalRefundPending += refundAmt;
        }
      }

      const fin = calculateFinancials(app);
      totalGrossRevenue += fin.grossRevenue;
      totalGrossProfit += fin.grossProfit;
      totalCommissionEarned += fin.commissionAmount;
      totalNetProfit += fin.netProfit;
    }

    const overallRoiPercentage =
      totalAllottedAmount > 0
        ? Number(((totalNetProfit / totalAllottedAmount) * 100).toFixed(2))
        : 0;

    return {
      totalApplications: apps.length,
      statusCounts,
      totalAppliedAmount: Number(totalAppliedAmount.toFixed(2)),
      totalActualFundedAmount: Number(totalActualFundedAmount.toFixed(2)),
      totalAllottedAmount: Number(totalAllottedAmount.toFixed(2)),
      totalRefundAmount: Number(totalRefundAmount.toFixed(2)),
      totalRefundReceived: Number(totalRefundReceived.toFixed(2)),
      totalRefundPending: Number(totalRefundPending.toFixed(2)),
      totalGrossRevenue: Number(totalGrossRevenue.toFixed(2)),
      totalGrossProfit: Number(totalGrossProfit.toFixed(2)),
      totalCommissionEarned: Number(totalCommissionEarned.toFixed(2)),
      totalNetProfit: Number(totalNetProfit.toFixed(2)),
      overallRoiPercentage,
    };
  }

  async getBreakdownByIpo(userId: number): Promise<IpoBreakdownItem[]> {
    const apps = await this.dashboardRepo.findAllApplicationsForAnalytics(userId);
    const ipoMap = new Map<number, IpoBreakdownItem>();

    for (const app of apps) {
      const ipoId = app.ipoId;
      const fin = calculateFinancials(app);

      let item = ipoMap.get(ipoId);
      if (!item) {
        item = {
          ipoId,
          companyName: app.ipo?.companyName || 'Unknown IPO',
          symbol: app.ipo?.symbol || null,
          minPrice: Number(app.ipo?.minPrice || 0),
          maxPrice: Number(app.ipo?.maxPrice || 0),
          totalApplications: 0,
          sharesApplied: 0,
          appliedAmount: 0,
          sharesAllotted: 0,
          allottedAmount: 0,
          refundAmount: 0,
          grossRevenue: 0,
          grossProfit: 0,
          commissionEarned: 0,
          netProfit: 0,
          roiPercentage: 0,
        };
        ipoMap.set(ipoId, item);
      }

      item.totalApplications++;
      item.sharesApplied += app.sharesApplied;
      item.appliedAmount += Number(app.appliedAmount || 0);
      item.sharesAllotted += app.sharesAllotted || 0;
      item.allottedAmount += Number(app.allottedAmount || 0);
      item.refundAmount += Number(app.refundAmount || 0);
      item.grossRevenue += fin.grossRevenue;
      item.grossProfit += fin.grossProfit;
      item.commissionEarned += fin.commissionAmount;
      item.netProfit += fin.netProfit;
    }

    const result = Array.from(ipoMap.values()).map((item) => {
      const roiPercentage =
        item.allottedAmount > 0
          ? Number(((item.netProfit / item.allottedAmount) * 100).toFixed(2))
          : 0;

      return {
        ...item,
        appliedAmount: Number(item.appliedAmount.toFixed(2)),
        allottedAmount: Number(item.allottedAmount.toFixed(2)),
        refundAmount: Number(item.refundAmount.toFixed(2)),
        grossRevenue: Number(item.grossRevenue.toFixed(2)),
        grossProfit: Number(item.grossProfit.toFixed(2)),
        commissionEarned: Number(item.commissionEarned.toFixed(2)),
        netProfit: Number(item.netProfit.toFixed(2)),
        roiPercentage,
      };
    });

    return result.sort((a, b) => {
      if (b.netProfit !== a.netProfit) return b.netProfit - a.netProfit;
      if (b.allottedAmount !== a.allottedAmount) return b.allottedAmount - a.allottedAmount;
      return b.appliedAmount - a.appliedAmount;
    });
  }

  async getBreakdownByDemat(userId: number): Promise<DematBreakdownItem[]> {
    const apps = await this.dashboardRepo.findAllApplicationsForAnalytics(userId);
    const dematMap = new Map<number, DematBreakdownItem>();

    for (const app of apps) {
      const dematId = app.dematAccountId;
      const fin = calculateFinancials(app);

      let item = dematMap.get(dematId);
      if (!item) {
        item = {
          dematAccountId: dematId,
          holderName: app.dematAccount?.holderName || 'Unknown Holder',
          holderType: app.dematAccount?.holderType?.displayName || 'Unknown',
          panNumber: app.dematAccount?.panNumber || null,
          totalApplications: 0,
          sharesApplied: 0,
          appliedAmount: 0,
          sharesAllotted: 0,
          allottedAmount: 0,
          refundAmount: 0,
          grossRevenue: 0,
          grossProfit: 0,
          commissionEarned: 0,
          netProfit: 0,
          roiPercentage: 0,
        };
        dematMap.set(dematId, item);
      }

      item.totalApplications++;
      item.sharesApplied += app.sharesApplied;
      item.appliedAmount += Number(app.appliedAmount || 0);
      item.sharesAllotted += app.sharesAllotted || 0;
      item.allottedAmount += Number(app.allottedAmount || 0);
      item.refundAmount += Number(app.refundAmount || 0);
      item.grossRevenue += fin.grossRevenue;
      item.grossProfit += fin.grossProfit;
      item.commissionEarned += fin.commissionAmount;
      item.netProfit += fin.netProfit;
    }

    const result = Array.from(dematMap.values()).map((item) => {
      const roiPercentage =
        item.allottedAmount > 0
          ? Number(((item.netProfit / item.allottedAmount) * 100).toFixed(2))
          : 0;

      return {
        ...item,
        appliedAmount: Number(item.appliedAmount.toFixed(2)),
        allottedAmount: Number(item.allottedAmount.toFixed(2)),
        refundAmount: Number(item.refundAmount.toFixed(2)),
        grossRevenue: Number(item.grossRevenue.toFixed(2)),
        grossProfit: Number(item.grossProfit.toFixed(2)),
        commissionEarned: Number(item.commissionEarned.toFixed(2)),
        netProfit: Number(item.netProfit.toFixed(2)),
        roiPercentage,
      };
    });

    return result.sort((a, b) => {
      if (b.netProfit !== a.netProfit) return b.netProfit - a.netProfit;
      if (b.allottedAmount !== a.allottedAmount) return b.allottedAmount - a.allottedAmount;
      return a.holderName.localeCompare(b.holderName);
    });
  }
}

export const dashboardService = new DashboardService();
