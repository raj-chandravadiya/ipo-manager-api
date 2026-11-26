import { Router } from 'express';
import { authenticateJwt } from '../../common/middlewares/auth.middleware.js';
import { authController } from './auth.controller.js';
import {
  changePasswordValidator,
  loginValidator,
  registerValidator,
  updateProfileValidator,
} from './auth.validator.js';

const router = Router();

router.post('/register', registerValidator, (req, res, next) => {
  authController.register(req, res, next);
});

router.post('/login', loginValidator, (req, res, next) => {
  authController.login(req, res, next);
});

router.get('/me', authenticateJwt, (req, res, next) => {
  authController.getMe(req, res, next);
});

router.put('/profile', authenticateJwt, updateProfileValidator, (req, res, next) => {
  authController.updateProfile(req, res, next);
});

router.put('/change-password', authenticateJwt, changePasswordValidator, (req, res, next) => {
  authController.changePassword(req, res, next);
});

export const authRoutes = router;
