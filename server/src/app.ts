import express from 'express';
import transitRoutes from './routes/transitRoutes.ts';
import { errorHandler } from './middleware/errorHandler.ts';

export function createApiApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', transitRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      error: 'API endpoint not found',
    });
  });

  app.use(errorHandler);

  return app;
}
