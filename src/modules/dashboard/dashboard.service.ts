import { calculateFinancials } from '../applications/application.service.js';
import { DashboardRepository } from './dashboard.repository.js';
import type { DematBreakdownItem, IpoBreakdownItem, PortfolioSummary } from './dashboard.types.js';

export class DashboardService {
  private dashboardRepo: DashboardRepository;

  constructor(dashboardRepo = new DashboardRepository()) {
    this.dashboardRepo = dashboardRepo;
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
      const statusCode = app.status?.code;
      if (statusCode === 'PENDING') {
        statusCounts.pending++;
      } else if (statusCode === 'ALLOTMENT') {
        if ((app.sharesAllotted || 0) > 0) {
          statusCounts.allotted++;
        } else {
          statusCounts.notAllotted++;
        }
      } else if (statusCode === 'ALLOTTED') {
        statusCounts.allotted++;
      } else if (statusCode === 'PARTIALLY_ALLOTTED') {
        statusCounts.partiallyAllotted++;
      } else if (statusCode === 'NOT_ALLOTTED') {
        statusCounts.notAllotted++;
      } else {
        statusCounts.allotted++;
      }

      const appliedAmt = Number(app.appliedAmount || 0);
      const fundedAmt = appliedAmt;
      const allottedAmt = Number(app.allottedAmount || 0);
      const refundAmt = Number(app.refundAmount || 0);

      totalAppliedAmount += appliedAmt;
      totalActualFundedAmount += fundedAmt;
      totalAllottedAmount += allottedAmt;
      totalRefundAmount += refundAmt;

      const refundStatusCode = (app as any).refundStatus?.code;
      if (refundStatusCode === 'RECEIVED' || (!refundStatusCode && refundAmt > 0)) {
        totalRefundReceived += refundAmt;
      } else if (refundStatusCode === 'PENDING') {
        totalRefundPending += refundAmt;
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

    return result.sort((a, b) => b.appliedAmount - a.appliedAmount);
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

    return result.sort((a, b) => a.holderName.localeCompare(b.holderName));
  }
}

export const dashboardService = new DashboardService();
