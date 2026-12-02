import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { dashboardService } from './dashboard.service.js';

export class DashboardController {
  async getNetRealizedProfit(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const data = await dashboardService.getNetRealizedProfit(req.user.id);
      sendSuccess(res, data, 'Net realized profit retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getCapitalAllocation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const data = await dashboardService.getCapitalAllocation(req.user.id);
      sendSuccess(res, data, 'Capital allocation retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getReturnWaterfall(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const data = await dashboardService.getReturnWaterfall(req.user.id);
      sendSuccess(res, data, 'Return waterfall retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getApplicationStatusBreakdown(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const data = await dashboardService.getApplicationStatusBreakdown(req.user.id);
      sendSuccess(res, data, 'Application status breakdown retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getRecentApplications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const limitParam = req.query.limit ? Number(req.query.limit) : 5;
      const data = await dashboardService.getRecentApplications(
        req.user.id,
        Number.isFinite(limitParam) ? limitParam : 5,
      );
      sendSuccess(res, data, 'Recent applications retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getPortfolioSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const summary = await dashboardService.getPortfolioSummary(req.user.id);
      sendSuccess(res, summary, 'Portfolio summary analytics retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getBreakdownByIpo(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const breakdown = await dashboardService.getBreakdownByIpo(req.user.id);
      sendSuccess(res, breakdown, 'IPO portfolio breakdown retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getBreakdownByDemat(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const breakdown = await dashboardService.getBreakdownByDemat(req.user.id);
      sendSuccess(res, breakdown, 'Demat portfolio breakdown retrieved successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const dashboardController = new DashboardController();
