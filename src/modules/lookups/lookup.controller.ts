import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../common/utils/api-response.js';
import { lookupService } from './lookup.service.js';

export class LookupController {
  async getAllLookups(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lookups = await lookupService.getAllLookups();
      sendSuccess(res, lookups, 'Lookup categories retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getLookupByCode(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { code } = req.params as { code: string };
      const lookup = await lookupService.getLookupByCode(code);
      sendSuccess(res, lookup, `Lookup '${code.toUpperCase()}' retrieved successfully`);
    } catch (error) {
      next(error);
    }
  }

  async getLookupDetailsByCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { code } = req.params as { code: string };
      const details = await lookupService.getLookupDetailsByCategory(code);
      sendSuccess(
        res,
        details,
        `Lookup details for '${code.toUpperCase()}' retrieved successfully`,
      );
    } catch (error) {
      next(error);
    }
  }
}

export const lookupController = new LookupController();
