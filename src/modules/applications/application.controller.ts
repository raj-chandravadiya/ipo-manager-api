import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { applicationService } from './application.service.js';

export class ApplicationController {
  async getFormInitData(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const result = await applicationService.getFormInitData(req.user.id);
      sendSuccess(res, result, 'Form initialization data retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getApplications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const options = {
        ipoId: req.query.ipoId ? Number(req.query.ipoId) : undefined,
        dematAccountId: req.query.dematAccountId ? Number(req.query.dematAccountId) : undefined,
        fundingSourceId: req.query.fundingSourceId ? Number(req.query.fundingSourceId) : undefined,
        status: req.query.status as string | undefined,
        applicationType: req.query.applicationType as string | undefined,
        category: req.query.category as string | undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      };
      const result = await applicationService.getApplications(req.user.id, options);
      sendSuccess(res, result, 'IPO applications retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getApplicationById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const app = await applicationService.getApplicationById(id, req.user.id);
      sendSuccess(res, app, 'IPO application details retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async createApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const app = await applicationService.createApplication(req.user.id, req.body);
      sendSuccess(res, app, 'IPO application submitted successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  async bulkCreateApplications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const result = await applicationService.bulkCreateApplications(req.user.id, req.body);
      sendSuccess(
        res,
        result,
        `Successfully submitted ${result.totalCreated} IPO applications in batch`,
        201,
      );
    } catch (error) {
      next(error);
    }
  }

  async updateApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const app = await applicationService.updateApplication(id, req.user.id, req.body);
      sendSuccess(res, app, 'IPO application updated successfully');
    } catch (error) {
      next(error);
    }
  }

  async deleteApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      await applicationService.deleteApplication(id, req.user.id);
      sendSuccess(res, null, 'IPO application cancelled/deleted successfully');
    } catch (error) {
      next(error);
    }
  }

  async recordAllotment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const app = await applicationService.recordAllotment(id, req.user.id, req.body);
      sendSuccess(res, app, 'Allotment status recorded successfully');
    } catch (error) {
      next(error);
    }
  }

  async batchRecordAllotment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const result = await applicationService.batchRecordAllotment(req.user.id, req.body);
      sendSuccess(
        res,
        result,
        `Successfully recorded allotment for ${result.totalUpdated} applications`,
      );
    } catch (error) {
      next(error);
    }
  }

  async recordRefund(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const app = await applicationService.recordRefund(id, req.user.id, req.body);
      sendSuccess(res, app, 'Refund marked as received successfully');
    } catch (error) {
      next(error);
    }
  }

  async recordSale(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const result = await applicationService.recordSale(id, req.user.id, req.body);
      sendSuccess(res, result, 'Share sale and realized profit/loss recorded successfully');
    } catch (error) {
      next(error);
    }
  }

  async updateSettlement(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const app = await applicationService.updateSettlement(id, req.user.id, req.body);
      sendSuccess(res, app, 'Settlement status updated successfully');
    } catch (error) {
      next(error);
    }
  }

  async closeApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const app = await applicationService.closeApplication(id, req.user.id);
      sendSuccess(res, app, 'Application closed successfully');
    } catch (error) {
      next(error);
    }
  }

  async getFinancials(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const financials = await applicationService.getApplicationFinancialsById(id, req.user.id);
      sendSuccess(res, financials, 'Application financial breakdown retrieved successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const applicationController = new ApplicationController();
