import { Request, Response, NextFunction } from 'express';
import { geminiService, ChatHistoryTurn } from '../services/geminiService.ts';
import { ValidationError } from '../middleware/errorHandler.ts';

export async function askAssistant(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { question, history, system, userLat, userLon } = req.body ?? {};

    if (typeof question !== 'string' || !question.trim()) {
      throw new ValidationError('A non-empty "question" field is required in the request body.');
    }

    if (question.length > 1000) {
      throw new ValidationError('Question exceeds maximum length of 1000 characters.');
    }

    const sanitizedHistory: ChatHistoryTurn[] = Array.isArray(history)
      ? history
          .filter(
            (h): h is ChatHistoryTurn =>
              Boolean(h) &&
              (h.role === 'user' || h.role === 'assistant') &&
              typeof h.content === 'string'
          )
          .slice(-8)
      : [];

    const result = await geminiService.answerTransitQuestion({
      question: question.trim(),
      history: sanitizedHistory,
      system: typeof system === 'string' ? system : 'mtc',
      userLat: typeof userLat === 'number' && Number.isFinite(userLat) ? userLat : undefined,
      userLon: typeof userLon === 'number' && Number.isFinite(userLon) ? userLon : undefined,
    });

    res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Assistant error';
    if (message.includes('GEMINI_API_KEY')) {
      res.status(503).json({
        success: false,
        error: message,
        code: 'MISSING_GEMINI_API_KEY',
      });
      return;
    }
    next(err);
  }
}
