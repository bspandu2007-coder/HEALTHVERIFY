import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { analyzeRouter } from './server/routes/analyze.ts';
import { feedbackRouter } from './server/routes/feedback.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.json({ limit: '6mb' }));
  app.use(express.urlencoded({ extended: true, limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.status(200).json({
      service: 'HealthVerity AI Backend',
      status: 'ok',
      geminiConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/docs', (_req, res) => {
    res.status(200).json({
      service: 'HealthVerity — Health Claim Contradiction Checker API',
      endpoints: [
        {
          method: 'POST',
          path: '/api/analyze',
          description:
            'Compare 2–6 documents (PDF, TXT, raw text, or public article URLs) for health-claim contradictions with context filtering and verbatim evidence verification.',
          contentTypes: ['multipart/form-data', 'application/json'],
          limits: { minDocuments: 2, maxDocuments: 6, maxFileSizeBytes: 10 * 1024 * 1024 },
        },
        {
          method: 'POST',
          path: '/api/feedback',
          description: 'Submit user review feedback on a specific finding from an analysis run.',
          contentTypes: ['application/json'],
        },
        {
          method: 'GET',
          path: '/api/feedback',
          description: 'Retrieve recorded user feedback (optional ?analysisId=ANL-...).',
        },
        {
          method: 'GET',
          path: '/api/health',
          description: 'Verify server readiness and server-side Gemini API key availability.',
        },
      ],
    });
  });

  app.use('/api/analyze', analyzeRouter);
  app.use('/api/feedback', feedbackRouter);

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HealthVerity server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HealthVerity server:', err);
  process.exit(1);
});
