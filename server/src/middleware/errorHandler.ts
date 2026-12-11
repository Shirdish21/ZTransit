import { Request, Response, NextFunction } from 'express';
import { UpstreamApiError } from '../utils/httpClient.ts';

export class ValidationError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ValidationError) {
    res.status(400).json({
      success: false,
      error: err.message,
    });
    return;
  }

  if (err instanceof UpstreamApiError) {
    res.status(err.statusCode).json({
      success: false,
      error: err.message,
      provider: err.provider,
    });
    return;
  }

  console.error('[ZTransit Server Error]', err);
  res.status(500).json({
    success: false,
    error: err.message || 'Internal server error',
  });
}
