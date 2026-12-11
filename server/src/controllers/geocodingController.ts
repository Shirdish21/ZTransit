import { Request, Response, NextFunction } from 'express';
import { geocodingService } from '../services/geocodingService.ts';
import { ValidationError } from '../middleware/errorHandler.ts';

export async function geocodeLocation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const cityBias = typeof req.query.bias === 'string' ? req.query.bias : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 5;

    if (!q || q.length < 2) {
      throw new ValidationError('Query parameter "q" must be at least 2 characters long.');
    }

    const data = await geocodingService.searchLocation(q, { cityBias, limit });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}
