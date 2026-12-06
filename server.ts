import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { getDb } from './src/server/db/database.ts';
import { createApiV1Router } from './src/server/routes/apiV1.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

export async function createTitanApp() {
  const db = getDb();
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Versioned REST API (shared by Web and Native Android clients)
  app.use('/api/v1', createApiV1Router(db));

  // Unhandled API 404 JSON guard
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'ENDPOINT_NOT_FOUND', message: 'Requested API route does not exist.' } });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Web bundle not built. Run npm run build.');
      }
    });
  }

  return app;
}

// Start server when executed directly
const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  createTitanApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(
          JSON.stringify({
            level: 'info',
            service: 'project-titan',
            event: 'SERVER_STARTED',
            url: `http://localhost:${PORT}`,
            apiHealth: `http://localhost:${PORT}/api/v1/health`,
            timestampUtc: new Date().toISOString(),
          })
        );
      });
    })
    .catch((err) => {
      console.error('Failed to start PROJECT TITAN server:', err);
      process.exit(1);
    });
}
