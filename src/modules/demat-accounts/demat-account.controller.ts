import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { dematAccountService } from './demat-account.service.js';

export class DematAccountController {
  async getDematAccounts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const options = {
        holderType: req.query.holderType as string | undefined,
      };
      const accounts = await dematAccountService.getDematAccounts(req.user.id, options);
      sendSuccess(res, accounts, 'Demat accounts retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getDematAccountById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const account = await dematAccountService.getDematAccountById(id, req.user.id);
      sendSuccess(res, account, 'Demat account details retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async createDematAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const account = await dematAccountService.createDematAccount(req.user.id, req.body);
      sendSuccess(res, account, 'Demat account created successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  async updateDematAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const account = await dematAccountService.updateDematAccount(id, req.user.id, req.body);
      sendSuccess(res, account, 'Demat account updated successfully');
    } catch (error) {
      next(error);
    }
  }

  async deleteDematAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) throw AppError.unauthorized();
      const id = Number(req.params.id);
      const rawForce = String(req.query.force ?? '').toLowerCase();
      const force = rawForce === 'true' || rawForce === '1';
      await dematAccountService.deleteDematAccount(id, req.user.id, force);
      sendSuccess(res, null, 'Demat account deleted successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const dematAccountController = new DematAccountController();
