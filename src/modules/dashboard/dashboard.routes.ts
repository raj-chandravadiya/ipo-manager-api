import { Router } from 'express';
import { authenticateJwt } from '../../common/middlewares/auth.middleware.js';
import { dashboardController } from './dashboard.controller.js';

const router = Router();

router.use(authenticateJwt);

router.get('/summary', (req, res, next) => {
  dashboardController.getPortfolioSummary(req, res, next);
});

router.get('/by-ipo', (req, res, next) => {
  dashboardController.getBreakdownByIpo(req, res, next);
});

router.get('/by-demat', (req, res, next) => {
  dashboardController.getBreakdownByDemat(req, res, next);
});

export const dashboardRoutes = router;
