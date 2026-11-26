import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { configurationService } from './configuration.service.js';

export class ConfigurationController {
  async getAll(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const configs = await configurationService.getAll();
      sendSuccess(res, configs, 'Configurations retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getRegistrarPortals(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const registrars = await configurationService.getRegistrarPortals();
      sendSuccess(res, registrars, 'Registrar portals retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  async getByReferenceCode(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const referenceCode = String(req.params.referenceCode || '');
      const config = await configurationService.getByReferenceCode(referenceCode);
      if (!config) {
        throw AppError.notFound(`Configuration with reference code '${referenceCode}' not found`);
      }
      sendSuccess(res, config, 'Configuration retrieved successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const configurationController = new ConfigurationController();

