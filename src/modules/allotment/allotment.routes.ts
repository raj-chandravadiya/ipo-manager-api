import { Router } from 'express';
import { authenticateJwt, requireRole } from '../../common/middlewares/auth.middleware.js';
import { allotmentController } from './allotment.controller.js';
import {
  checkApplicationAllotmentValidator,
  checkByApplicationNumberValidator,
  checkIpoDeclarationValidator,
  checkPanAllotmentValidator,
} from './allotment.validator.js';

export const allotmentRoutes = Router();

/**
 * @route   POST /api/v1/allotment/check
 * @desc    Checks allotment status for any PAN and IPO (DB cache first, then registrar)
 * @access  Authenticated (User or Admin)
 */
allotmentRoutes.post('/check', authenticateJwt, checkPanAllotmentValidator, (req, res, next) => {
  allotmentController.checkPanAllotment(req, res).catch(next);
});

/**
 * @route   POST /api/v1/allotment/check-application
 * @desc    Checks allotment status by application number/ID (DB first, then linked registrar URL)
 * @access  Authenticated (Application owner or Admin)
 */
allotmentRoutes.post(
  '/check-application',
  authenticateJwt,
  checkByApplicationNumberValidator,
  (req, res, next) => {
    allotmentController.checkByApplicationNumber(req, res).catch(next);
  },
);

/**
 * @route   POST /api/v1/allotment/ipos/:id/check-declared
 * @desc    Admin on-demand trigger to verify whether allotment has been announced for an IPO
 * @access  Admin only
 */
allotmentRoutes.post(
  '/ipos/:id/check-declared',
  authenticateJwt,
  requireRole('ADMIN'),
  checkIpoDeclarationValidator,
  (req, res, next) => {
    allotmentController.checkIpoDeclaration(req, res).catch(next);
  },
);

/**
 * @route   POST /api/v1/allotment/applications/:id/check
 * @desc    Checks allotment for a specific user application by ID or application number (e.g. APP-0014)
 * @access  Authenticated (Application owner or Admin)
 */
allotmentRoutes.post(
  '/applications/:id/check',
  authenticateJwt,
  checkApplicationAllotmentValidator,
  (req, res, next) => {
    allotmentController.checkApplicationAllotment(req, res).catch(next);
  },
);
