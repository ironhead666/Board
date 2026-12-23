import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { attachAdminChatWebSocket, registerAdminChatRoutes } from './server/adminChat.ts';
import { registerAuthRoutes } from './server/auth.ts';
import { closeDatabase, initDatabase } from './server/db.ts';
import { registerAppRoutes } from './server/routes.ts';

async function startServer() {
  initDatabase();

  const app = express();
  const server = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Safe baseline HTTP headers (avoid X-Frame-Options so iframe embeds continue working)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // API routes
  registerAuthRoutes(app);
  registerAppRoutes(app);
  registerAdminChatRoutes(app);

  // Return JSON 404 for unknown API paths instead of falling through to index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Real-time WebSocket endpoint for Admin Support Chat
  attachAdminChatWebSocket(server);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexPath)) {
      throw new Error(`Production build not found at ${indexPath}. Run "npm run build" first.`);
    }
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(indexPath);
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `TSPM-2 server listening on http://localhost:${PORT} (mode: ${isProduction ? 'production' : 'development'})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down TSPM-2 server...`);
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
    setTimeout(() => {
      closeDatabase();
      process.exit(1);
    }, 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  closeDatabase();
  process.exit(1);
});
