import { Router } from 'express';
import { authenticateJwt } from '../../common/middlewares/auth.middleware.js';
import { authController } from './auth.controller.js';
import {
  changePasswordValidator,
  forgotPasswordValidator,
  loginValidator,
  registerValidator,
  resendEmailOtpValidator,
  resetPasswordValidator,
  updateProfileValidator,
  verifyEmailOtpValidator,
} from './auth.validator.js';

const router = Router();

router.post('/register', registerValidator, (req, res, next) => {
  authController.register(req, res, next);
});

router.post('/verify-email-otp', verifyEmailOtpValidator, (req, res, next) => {
  authController.verifyEmailOtp(req, res, next);
});

router.post('/resend-email-otp', resendEmailOtpValidator, (req, res, next) => {
  authController.resendEmailOtp(req, res, next);
});

router.post('/forgot-password', forgotPasswordValidator, (req, res, next) => {
  authController.forgotPassword(req, res, next);
});

router.post('/reset-password', resetPasswordValidator, (req, res, next) => {
  authController.resetPassword(req, res, next);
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
