import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../common/utils/api-response.js';
import { ipoService } from './ipo.service.js';
import type { IpoFilterOptions } from './ipo.types.js';

export class IpoController {
  async getIpos(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const filters: IpoFilterOptions = {
        status: req.query.status as string | undefined,
        ipoType: req.query.ipoType as string | undefined,
        search: req.query.search as string | undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      };

      const result = await ipoService.getIpos(filters);
      sendSuccess(res, result, 'IPOs retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getIpoById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Number(req.params.id);
      const ipo = await ipoService.getIpoById(id);
      sendSuccess(res, ipo, 'IPO details retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getIpoCurrentPrice(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Number(req.params.id);
      const result = await ipoService.getIpoCurrentPrice(id);
      sendSuccess(res, result, 'IPO current market price retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getBatchIpoCurrentPrices(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ipoIds = Array.isArray(req.body?.ipoIds) ? req.body.ipoIds.map(Number) : [];
      const result = await ipoService.getBatchIpoCurrentPrices(ipoIds);
      sendSuccess(res, result, 'Batch IPO current market prices retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async createIpo(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ipo = await ipoService.createIpo(req.body);
      sendSuccess(res, ipo, 'IPO created successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  async updateIpo(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Number(req.params.id);
      const ipo = await ipoService.updateIpo(id, req.body);
      sendSuccess(res, ipo, 'IPO updated successfully');
    } catch (error) {
      next(error);
    }
  }

  async deleteIpo(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Number(req.params.id);
      await ipoService.deleteIpo(id);
      sendSuccess(res, null, 'IPO deleted successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const ipoController = new IpoController();
