import { Router } from 'express';
import { authenticateJwt } from '../../common/middlewares/auth.middleware.js';
import { dematAccountController } from './demat-account.controller.js';
import {
  createDematAccountValidator,
  deleteDematAccountValidator,
  dematIdParamValidator,
  listDematQueryValidator,
  updateDematAccountValidator,
} from './demat-account.validator.js';

const router = Router();

router.use(authenticateJwt);

router.get('/', listDematQueryValidator, (req, res, next) => {
  dematAccountController.getDematAccounts(req, res, next);
});

router.post('/', createDematAccountValidator, (req, res, next) => {
  dematAccountController.createDematAccount(req, res, next);
});

router.get('/:id', dematIdParamValidator, (req, res, next) => {
  dematAccountController.getDematAccountById(req, res, next);
});

router.patch('/:id', updateDematAccountValidator, (req, res, next) => {
  dematAccountController.updateDematAccount(req, res, next);
});

router.delete('/:id', deleteDematAccountValidator, (req, res, next) => {
  dematAccountController.deleteDematAccount(req, res, next);
});

export const dematAccountRoutes = router;
