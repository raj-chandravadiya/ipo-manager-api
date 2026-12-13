import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { UserRepository } from '../users/user.repository.js';
import { authService } from './auth.service.js';

export class AuthController {
  private userRepo: UserRepository;

  constructor(userRepo = new UserRepository()) {
    this.userRepo = userRepo;
  }

  async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await authService.register(req.body);
      sendSuccess(
        res,
        data,
        'Account created. Please enter the 6-digit verification code sent to your email.',
        201,
      );
    } catch (error) {
      next(error);
    }
  }

  async verifyEmailOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await authService.verifyEmailOtp(req.body);
      sendSuccess(res, data, 'Email verified and account activated successfully');
    } catch (error) {
      next(error);
    }
  }

  async resendEmailOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await authService.resendEmailOtp(req.body);
      sendSuccess(res, data, 'A new verification code has been sent to your email');
    } catch (error) {
      next(error);
    }
  }

  async forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await authService.forgotPassword(req.body);
      sendSuccess(res, data, 'A 6-digit password reset code has been sent to your email');
    } catch (error) {
      next(error);
    }
  }

  async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await authService.resetPassword(req.body);
      sendSuccess(res, data, 'Password reset successfully. Please sign in with your new password.');
    } catch (error) {
      next(error);
    }
  }

  async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await authService.login(req.body);
      sendSuccess(res, data, 'Login successful');
    } catch (error) {
      next(error);
    }
  }

  async getMe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw AppError.unauthorized();
      }

      const user = await this.userRepo.findById(req.user.id);
      if (!user) {
        throw AppError.notFound('User not found');
      }

      const roleCode = user.role ? user.role.code : req.user.role;
      const sanitized = authService.sanitizeUser(user, roleCode);

      sendSuccess(res, sanitized, 'Authenticated user profile retrieved');
    } catch (error) {
      next(error);
    }
  }

  async updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw AppError.unauthorized();
      }

      const sanitized = await authService.updateProfile(req.user.id, req.body);
      sendSuccess(res, sanitized, 'Profile updated successfully');
    } catch (error) {
      next(error);
    }
  }

  async changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        throw AppError.unauthorized();
      }

      await authService.changePassword(req.user.id, req.body);
      sendSuccess(res, null, 'Password changed successfully');
    } catch (error) {
      next(error);
    }
  }
}

export const authController = new AuthController();
