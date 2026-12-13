import type { NextFunction, Request, Response } from 'express';
import { authService } from '../../modules/auth/auth.service.js';
import { User } from '../../modules/users/user.model.js';
import { AppError } from '../errors/app-error.js';

export async function authenticateJwt(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw AppError.unauthorized('Authentication token is required', 'TOKEN_MISSING');
    }

    const token = authHeader.substring(7).trim();
    if (!token) {
      throw AppError.unauthorized('Authentication token is required', 'TOKEN_MISSING');
    }

    const payload = authService.verifyToken(token);

    // Strictly ensure inactive or unverified users cannot call any protected API
    const user = await User.findByPk(payload.id, {
      attributes: ['id', 'isActive'],
    });

    if (!user) {
      throw AppError.unauthorized('Account not found', 'INVALID_TOKEN');
    }

    if (!user.isActive) {
      throw AppError.unauthorized(
        'Your account is inactive or email is not verified. Please verify your email to continue.',
        'ACCOUNT_INACTIVE',
      );
    }

    req.user = payload;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(allowedRoles: string | string[]) {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(AppError.unauthorized('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    if (!roles.includes(req.user.role)) {
      next(
        AppError.forbidden(
          `Access forbidden: required role [${roles.join(', ')}]`,
          'FORBIDDEN_ROLE',
        ),
      );
      return;
    }

    next();
  };
}
