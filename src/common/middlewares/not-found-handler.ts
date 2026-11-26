import type { Request, Response } from 'express';
import type { ApiErrorPayload } from '../utils/api-response.js';

export function notFoundHandler(req: Request, res: Response): Response {
  const payload: ApiErrorPayload = {
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Cannot ${req.method} ${req.originalUrl}`,
      details: [],
    },
  };
  return res.status(404).json(payload);
}
