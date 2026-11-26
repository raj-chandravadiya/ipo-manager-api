import { Router } from 'express';
import { authenticateJwt } from '../../common/middlewares/auth.middleware.js';
import { applicationController } from './application.controller.js';
import {
  applicationIdParamValidator,
  batchAllotmentValidator,
  bulkCreateApplicationValidator,
  createApplicationValidator,
  listApplicationQueryValidator,
  recordAllotmentValidator,
  recordRefundValidator,
  recordSaleValidator,
  updateApplicationValidator,
  updateSettlementValidator,
} from './application.validator.js';

const router = Router();

router.use(authenticateJwt);

// Collection routes
router.get('/form-init', (req, res, next) => {
  applicationController.getFormInitData(req, res, next);
});

router.get('/', listApplicationQueryValidator, (req, res, next) => {
  applicationController.getApplications(req, res, next);
});

router.post('/', createApplicationValidator, (req, res, next) => {
  applicationController.createApplication(req, res, next);
});

router.post('/bulk', bulkCreateApplicationValidator, (req, res, next) => {
  applicationController.bulkCreateApplications(req, res, next);
});

router.post('/batch-allotment', batchAllotmentValidator, (req, res, next) => {
  applicationController.batchRecordAllotment(req, res, next);
});

// Individual resource routes
router.get('/:id', applicationIdParamValidator, (req, res, next) => {
  applicationController.getApplicationById(req, res, next);
});

router.patch('/:id', updateApplicationValidator, (req, res, next) => {
  applicationController.updateApplication(req, res, next);
});

router.delete('/:id', applicationIdParamValidator, (req, res, next) => {
  applicationController.deleteApplication(req, res, next);
});

// Post-bidding lifecycle routes
router.post('/:id/allotment', recordAllotmentValidator, (req, res, next) => {
  applicationController.recordAllotment(req, res, next);
});

router.post('/:id/refund', recordRefundValidator, (req, res, next) => {
  applicationController.recordRefund(req, res, next);
});

router.post('/:id/sale', recordSaleValidator, (req, res, next) => {
  applicationController.recordSale(req, res, next);
});

router.post('/:id/settle', recordSaleValidator, (req, res, next) => {
  applicationController.recordSale(req, res, next);
});

router.post('/:id/close', applicationIdParamValidator, (req, res, next) => {
  applicationController.closeApplication(req, res, next);
});

router.patch('/:id/settlement', updateSettlementValidator, (req, res, next) => {
  applicationController.updateSettlement(req, res, next);
});

router.get('/:id/financials', applicationIdParamValidator, (req, res, next) => {
  applicationController.getFinancials(req, res, next);
});

router.post('/:id/check-allotment', applicationIdParamValidator, async (req, res, next) => {
  const { allotmentController } = await import('../allotment/allotment.controller.js');
  allotmentController.checkApplicationAllotment(req, res).catch(next);
});

export const applicationRoutes = router;
