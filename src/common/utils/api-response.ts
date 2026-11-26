import type { Response } from 'express';

export interface ApiResponsePayload<T> {
  success: true;
  data: T;
  message: string;
}

export interface ApiErrorPayload {
  success: false;
  error: {
    code: string;
    message: string;
    details: unknown[];
  };
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  message = 'Operation successful',
  statusCode = 200,
): Response {
  const payload: ApiResponsePayload<T> = {
    success: true,
    data,
    message,
  };
  return res.status(statusCode).json(payload);
}
