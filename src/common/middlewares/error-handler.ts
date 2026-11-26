import { isCelebrateError } from 'celebrate';
import type { NextFunction, Request, Response } from 'express';
import { ForeignKeyConstraintError, UniqueConstraintError, ValidationError } from 'sequelize';
import { AppError } from '../errors/app-error.js';
import type { ApiErrorPayload } from '../utils/api-response.js';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): Response {
  if (isCelebrateError(err)) {
    const errorDetails: Array<{ field: string; message: string }> = [];

    for (const [, joiError] of err.details.entries()) {
      for (const item of joiError.details) {
        errorDetails.push({
          field: item.path.join('.'),
          message: item.message.replace(/['"]/g, ''),
        });
      }
    }

    const payload: ApiErrorPayload = {
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data provided',
        details: errorDetails,
      },
    };
    return res.status(400).json(payload);
  }

  if (err instanceof AppError) {
    const payload: ApiErrorPayload = {
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    };
    return res.status(err.statusCode).json(payload);
  }

  if (err instanceof UniqueConstraintError) {
    const fields = Object.keys(err.fields || {});
    const payload: ApiErrorPayload = {
      success: false,
      error: {
        code: 'DUPLICATE_RESOURCE',
        message: `A record with this ${fields.join(', ') || 'identifier'} already exists`,
        details: err.errors.map((e) => ({ field: e.path, message: e.message })),
      },
    };
    return res.status(409).json(payload);
  }

  if (err instanceof ForeignKeyConstraintError) {
    const payload: ApiErrorPayload = {
      success: false,
      error: {
        code: 'FOREIGN_KEY_VIOLATION',
        message: 'Referenced foreign entity does not exist or cannot be modified',
        details: [{ table: err.table, field: err.fields }],
      },
    };
    return res.status(400).json(payload);
  }

  if (err instanceof ValidationError) {
    const payload: ApiErrorPayload = {
      success: false,
      error: {
        code: 'DATABASE_VALIDATION_ERROR',
        message: err.message,
        details: err.errors.map((e) => ({ field: e.path, message: e.message })),
      },
    };
    return res.status(400).json(payload);
  }

  console.error('Unhandled Server Error:', err);

  const payload: ApiErrorPayload = {
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal server error occurred',
      details: [],
    },
  };
  return res.status(500).json(payload);
}
