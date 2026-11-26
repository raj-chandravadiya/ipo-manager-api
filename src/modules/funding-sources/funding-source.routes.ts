import { Router } from 'express';
import { authenticateJwt } from '../../common/middlewares/auth.middleware.js';
import { fundingSourceController } from './funding-source.controller.js';
import {
  createFundingSourceValidator,
  fundingSourceIdParamValidator,
  listFundingSourceQueryValidator,
  updateFundingSourceValidator,
} from './funding-source.validator.js';

const router = Router();

router.use(authenticateJwt);

router.get('/', listFundingSourceQueryValidator, (req, res, next) => {
  fundingSourceController.getFundingSources(req, res, next);
});

router.post('/', createFundingSourceValidator, (req, res, next) => {
  fundingSourceController.createFundingSource(req, res, next);
});

router.get('/:id', fundingSourceIdParamValidator, (req, res, next) => {
  fundingSourceController.getFundingSourceById(req, res, next);
});

router.patch('/:id', updateFundingSourceValidator, (req, res, next) => {
  fundingSourceController.updateFundingSource(req, res, next);
});

router.delete('/:id', fundingSourceIdParamValidator, (req, res, next) => {
  fundingSourceController.deleteFundingSource(req, res, next);
});

export const fundingSourceRoutes = router;
