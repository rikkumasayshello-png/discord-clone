import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import multer from 'multer';
import { env } from './env';
import { prisma } from './db';
import { initRedis } from './redis';
import { initRealtime } from './realtime';
import authRouter from './routes/auth';
import usersRouter from './routes/users';
import guildsRouter from './routes/guilds';
import invitesRouter from './routes/invites';
import channelsRouter, { guildChannelCreateRouter } from './routes/channels';
import voiceRouter from './routes/voice';
import messagesRouter, { searchRouter, uploadRouter } from './routes/messages';
import ownerRouter from './routes/owner';

const here = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(cors({ origin: true, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Uploaded files (local storage fallback)
app.use(
  '/uploads',
  express.static(env.UPLOAD_DIR, {
    maxAge: '7d',
    fallthrough: true,
    setHeaders(res) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }),
);

app.get('/api/health', async (_req, res) => {
  let db = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = true;
  } catch {
    db = false;
  }
  res.json({ ok: db, db, time: new Date().toISOString(), version: '1.0.0' });
});

// Routes
app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/guilds', guildChannelCreateRouter);
app.use('/api/guilds', guildsRouter);
app.use('/api/invites', invitesRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/search', searchRouter);
app.use('/api/channels', messagesRouter);
app.use('/api/channels', channelsRouter);
app.use('/api/voice', voiceRouter);
app.use('/api/owner', ownerRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ message: '404: Not Found', code: 0 });
});

// Serve the built web client when present (production single-origin mode)
const webDistCandidates = [
  path.resolve(here, '../../web/dist'),
  path.resolve(process.cwd(), '../web/dist'),
  path.resolve(process.cwd(), 'apps/web/dist'),
];
const webDist = webDistCandidates.find((p) => fs.existsSync(path.join(p, 'index.html')));
if (webDist) {
  app.use(express.static(webDist, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(webDist, 'index.html'));
  });
}

// Error handler
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : `Upload error: ${err.message}`;
    return res.status(400).json({ message, code: 40005 });
  }
  if (err?.name === 'ZodError') {
    return res.status(400).json({ message: 'Invalid Form Body', code: 50035, errors: err.issues });
  }
  if (err?.code === 'P2025') return res.status(404).json({ message: 'Unknown Record', code: 10000 });
  if (err?.code === 'P2002') return res.status(400).json({ message: 'Unique constraint failed', code: 50035 });
  if (err?.code === 'P2003') return res.status(400).json({ message: 'Foreign key constraint failed', code: 50035 });
  if (err?.type === 'entity.too.large') return res.status(413).json({ message: 'Payload too large', code: 40005 });
  const status = Number(err?.status || err?.statusCode || 500);
  if (status >= 500) console.error('[api] unhandled error:', err);
  res.status(status).json({ message: err?.message || 'Internal Server Error', code: 0 });
});

const server = http.createServer(app);

async function main() {
  await initRedis();
  await initRealtime(server);
  try {
    await prisma.$connect();
    console.log('[api] database connected');
  } catch (err) {
    console.error('[api] database connection failed:', (err as Error).message);
  }
  server.listen(env.PORT, '0.0.0.0', () => {
    console.log(`[api] listening on http://localhost:${env.PORT} (env: ${env.NODE_ENV})`);
  });
}

main().catch((err) => {
  console.error('[api] fatal startup error', err);
  process.exit(1);
});

process.on('SIGTERM', async () => {
  server.close();
  await prisma.$disconnect().catch(() => null);
  process.exit(0);
});

export { app, server };
