import { Router } from 'express';
import { authenticateJwt } from '../../common/middlewares/auth.middleware.js';
import { dashboardController } from './dashboard.controller.js';

const router = Router();

router.use(authenticateJwt);

router.get('/net-profit', (req, res, next) => {
  dashboardController.getNetRealizedProfit(req, res, next);
});

router.get('/capital-allocation', (req, res, next) => {
  dashboardController.getCapitalAllocation(req, res, next);
});

router.get('/return-waterfall', (req, res, next) => {
  dashboardController.getReturnWaterfall(req, res, next);
});

router.get('/application-status', (req, res, next) => {
  dashboardController.getApplicationStatusBreakdown(req, res, next);
});

router.get('/recent-applications', (req, res, next) => {
  dashboardController.getRecentApplications(req, res, next);
});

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
