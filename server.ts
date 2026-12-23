import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { attachAdminChatWebSocket, registerAdminChatRoutes } from './server/adminChat.ts';
import { registerAuthRoutes } from './server/auth.ts';
import { initDatabase } from './server/db.ts';
import { registerAppRoutes } from './server/routes.ts';

async function startServer() {
  initDatabase();

  const app = express();
  const server = http.createServer(app);
  const PORT = 3000;

  app.use(express.json({ limit: '5mb' }));

  // API routes
  registerAuthRoutes(app);
  registerAppRoutes(app);
  registerAdminChatRoutes(app);

  // Real-time WebSocket endpoint for Admin Support Chat
  attachAdminChatWebSocket(server);

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  if (process.env.NODE_ENV !== 'production') {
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
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TSPM-2 server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
