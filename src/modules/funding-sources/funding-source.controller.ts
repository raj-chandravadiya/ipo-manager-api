import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { fundingSourceService } from './funding-source.service.js';

export class FundingSourceController {
  async getFundingSources(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const options = {
        sourceType: req.query.sourceType as string | undefined,
        bank: req.query.bank as string | undefined,
        fundingMethod: req.query.fundingMethod as string | undefined,
      };
      const sources = await fundingSourceService.getFundingSources(req.user.id, options);
      sendSuccess(res, sources, 'Funding sources retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getFundingSourceById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const source = await fundingSourceService.getFundingSourceById(id, req.user.id);
      sendSuccess(res, source, 'Funding source details retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async createFundingSource(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const source = await fundingSourceService.createFundingSource(req.user.id, req.body);
      sendSuccess(res, source, 'Funding source created successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  async updateFundingSource(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const source = await fundingSourceService.updateFundingSource(id, req.user.id, req.body);
      sendSuccess(res, source, 'Funding source updated successfully');
    } catch (error) {
      next(error);
    }
  }

  async deleteFundingSource(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      await fundingSourceService.deleteFundingSource(id, req.user.id);
      sendSuccess(res, null, 'Funding source deleted successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const fundingSourceController = new FundingSourceController();
