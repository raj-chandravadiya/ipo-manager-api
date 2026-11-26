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
    const { ipoId, pan } = req.body as { ipoId: number; pan: string };
    const result = await allotmentService.checkPanAllotment(Number(ipoId), pan);
    sendSuccess(res, result, result.message || 'Allotment status retrieved successfully');
  }

  /**
   * Checks allotment for an authenticated user's specific application.
   */
  async checkApplicationAllotment(req: Request, res: Response): Promise<void> {
    const applicationId = Number(req.params.id);
    const userId = req.user?.role === 'ADMIN' ? undefined : req.user?.id;
    const result = await allotmentService.checkApplicationAllotment(applicationId, userId);
    sendSuccess(
      res,
      result,
      result.message || 'Application allotment status retrieved successfully',
    );
  }
}

export const allotmentController = new AllotmentController();
