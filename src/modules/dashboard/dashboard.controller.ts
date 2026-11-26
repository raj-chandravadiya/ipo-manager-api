import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { dashboardService } from './dashboard.service.js';

export class DashboardController {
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
