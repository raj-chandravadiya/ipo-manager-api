import type { NextFunction, Request, Response } from 'express';
import { authService } from '../../modules/auth/auth.service.js';
import { AppError } from '../errors/app-error.js';

export function authenticateJwt(req: Request, _res: Response, next: NextFunction): void {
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
