import { Router } from 'express';
import { authenticateJwt, requireRole } from '../../common/middlewares/auth.middleware.js';
import { ipoController } from './ipo.controller.js';
import {
  batchCurrentPricesValidator,
  createIpoValidator,
  ipoIdParamValidator,
  listIposQueryValidator,
  updateIpoValidator,
} from './ipo.validator.js';

// 1. Public / User IPO Routes
const publicRouter = Router();

publicRouter.get('/', listIposQueryValidator, (req, res, next) => {
  ipoController.getIpos(req, res, next);
});

publicRouter.post('/current-prices', batchCurrentPricesValidator, (req, res, next) => {
  ipoController.getBatchIpoCurrentPrices(req, res, next);
});

publicRouter.get('/:id', ipoIdParamValidator, (req, res, next) => {
  ipoController.getIpoById(req, res, next);
});

publicRouter.get('/:id/current-price', ipoIdParamValidator, (req, res, next) => {
  ipoController.getIpoCurrentPrice(req, res, next);
});

export const ipoRoutes = publicRouter;

// 2. Admin IPO Management Routes
const adminRouter = Router();

adminRouter.use(authenticateJwt, requireRole('ADMIN'));

adminRouter.post('/', createIpoValidator, (req, res, next) => {
  ipoController.createIpo(req, res, next);
});

adminRouter.patch('/:id', updateIpoValidator, (req, res, next) => {
  ipoController.updateIpo(req, res, next);
});

adminRouter.delete('/:id', ipoIdParamValidator, (req, res, next) => {
  ipoController.deleteIpo(req, res, next);
});

adminRouter.post('/:id/check-allotment-declared', ipoIdParamValidator, async (req, res, next) => {
  const { allotmentController } = await import('../allotment/allotment.controller.js');
  allotmentController.checkIpoDeclaration(req, res).catch(next);
});

export const adminIpoRoutes = adminRouter;
