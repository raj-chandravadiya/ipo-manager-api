import type { Request, Response } from 'express';
import { sendSuccess } from '../../common/utils/api-response.js';
import { allotmentService } from './allotment.service.js';

export class AllotmentController {
  /**
   * Admin on-demand trigger to verify whether allotment has been announced for an IPO.
   */
  async checkIpoDeclaration(req: Request, res: Response): Promise<void> {
    const ipoId = Number(req.params.id);
    const result = await allotmentService.checkIpoAllotmentDeclaration(ipoId);
    sendSuccess(res, result, result.message);
  }

  /**
   * Checks allotment status for a given PAN and IPO.
   * Checks the database first; fetches from registrar if not resolved yet.
   */
  async checkPanAllotment(req: Request, res: Response): Promise<void> {
    const { ipoId, pan, force } = req.body as { ipoId: number; pan: string; force?: boolean };
    const result = await allotmentService.checkPanAllotment(Number(ipoId), pan, { force });
    sendSuccess(res, result, result.message || 'Allotment status retrieved successfully');
  }

  /**
   * Checks allotment for an authenticated user's specific application by ID or reference number.
   */
  async checkApplicationAllotment(req: Request, res: Response): Promise<void> {
    const applicationNumber = String(req.params.id);
    const force =
      req.body?.force === true || req.query?.force === 'true' || req.query?.force === '1';
    const userId = req.user?.role === 'ADMIN' ? undefined : req.user?.id;
    const result = await allotmentService.checkAllotmentByApplicationNumber(
      applicationNumber,
      userId,
      { force },
    );
    sendSuccess(
      res,
      result,
      result.message || 'Application allotment status retrieved successfully',
    );
  }

  /**
   * Checks allotment status by application number passed in request body.
   */
  async checkByApplicationNumber(req: Request, res: Response): Promise<void> {
    const { applicationNumber, force } = req.body as {
      applicationNumber: string | number;
      force?: boolean;
    };
    const userId = req.user?.role === 'ADMIN' ? undefined : req.user?.id;
    const result = await allotmentService.checkAllotmentByApplicationNumber(
      applicationNumber,
      userId,
      { force },
    );
    sendSuccess(
      res,
      result,
      result.message || 'Application allotment status retrieved successfully',
    );
  }
}

export const allotmentController = new AllotmentController();
