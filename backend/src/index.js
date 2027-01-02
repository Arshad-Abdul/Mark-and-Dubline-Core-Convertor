import './loadEnv.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import convertRouter from './routes/convert.js';
import previewRouter from './routes/preview.js';
import batchRouter from './routes/batch.js';
import scopusRouter from './routes/scopus.js';
import wosRouter from './routes/wos.js';
import bookCatalogRouter from './routes/bookCatalog.js';
import marcToolsRouter from './routes/marcTools.js';
import delimitedToMarcRouter from './routes/delimitedToMarc.js';
import citationsRouter from './routes/citations.js';
import openApisRouter from './routes/openApis.js';
import { getServerLimits, MAX_BATCH_FILES, MAX_FILE_SIZE_MB, safeErrorMessage } from './lib/httpUtils.js';
import { clearAllSessions, deleteSessionBuffer, initUploadCache } from './lib/uploadCache.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4000;

if (process.env.TRUST_PROXY !== 'false') {
  app.set('trust proxy', 1);
}

const isProd = process.env.NODE_ENV === 'production';

app.use(
  helmet({
    contentSecurityPolicy: isProd
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
            imgSrc: [
              "'self'",
              'data:',
              'blob:',
              'https://covers.openlibrary.org',
              'https://archive.org',
              'https://*.archive.org',
              'https://books.google.com',
              'https://books.googleusercontent.com',
            ],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            frameAncestors: ["'none'"],
          },
        }
      : false,
    crossOriginResourcePolicy: false,
  }),
);

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
  : null;

app.use(
  cors({
    origin: allowedOrigins ? allowedOrigins : isProd ? false : true,
    exposedHeaders: [
      'Content-Disposition',
      'X-Record-Count',
      'X-Warnings-Count',
      'X-Warnings',
      'X-File-Count',
      'X-Merged-Breakdown',
      'X-Session-Id',
    ],
  }),
);

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Math.max(30, parseInt(process.env.RATE_LIMIT_PER_MIN || '180', 10) || 180),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
});

const outboundLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Math.max(20, parseInt(process.env.OUTBOUND_RATE_LIMIT_PER_MIN || '120', 10) || 120),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many outbound link/enrichment requests. Please wait a minute and try again.',
  },
});

app.use('/api', apiLimiter);
app.use('/api/marc/check-links', outboundLimiter);
app.use('/api/marc/enrich', outboundLimiter);
app.use('/api/open-apis/copy-catalog', outboundLimiter);
app.use('/api/open-apis/scholarly-import', outboundLimiter);
app.use('/api/open-apis/enrich-dc', outboundLimiter);
app.use('/api/open-apis/authority', outboundLimiter);
app.use('/api/open-apis/cover', outboundLimiter);
app.use('/api/open-apis/search-authors', outboundLimiter);
app.delete('/api/session/:id', async (req, res) => {
  await deleteSessionBuffer(req.params.id).catch(() => {});
  res.json({ ok: true });
});
app.use('/api/convert/batch', batchRouter);
app.use('/api/convert', convertRouter);
app.use('/api/preview', previewRouter);
app.use('/api/marc', marcToolsRouter);
app.use('/api/open-apis', openApisRouter);
app.use('/api/delimited-to-marc', delimitedToMarcRouter);
app.use('/api/citations', citationsRouter);
app.use('/api/scopus-to-dc', scopusRouter);
app.use('/api/wos-to-dc', wosRouter);
app.use('/api/book-catalog', bookCatalogRouter);
app.get('/api/health', (_req, res) =>
  res.json({ ok: true, maxFileSizeMb: MAX_FILE_SIZE_MB, limits: getServerLimits() }),
);

// Serve built frontend assets when deployed as a single server
const frontendDist = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(path.join(frontendDist, 'index.html'))) {
  app.use(express.static(frontendDist));
  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

// Global JSON error handler — catches multer and middleware errors cleanly
app.use((err, _req, res, _next) => {
  console.error('[error]', err);

  if (err && err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: `File exceeds the ${MAX_FILE_SIZE_MB} MB upload limit.`,
      });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({
        error: `Too many files uploaded in a single batch (max ${MAX_BATCH_FILES} files).`,
      });
    }
    return res.status(400).json({ error: err.message || 'Invalid file upload.' });
  }

  const status = err?.status || err?.statusCode || 500;
  res.status(status).json({
    error: safeErrorMessage(err, status >= 500 ? 'Internal server error.' : 'Request failed.'),
  });
});

if (process.env.NODE_ENV !== 'test') {
  initUploadCache().catch((err) => console.warn('[uploadCache] startup error:', err.message));

  const server = app.listen(PORT, () => {
    console.log(`Catalog Convertor backend listening on http://localhost:${PORT}`);
  });

  const gracefulShutdown = (signal) => {
    console.log(`[server] Received ${signal}, closing HTTP server gracefully...`);
    server.close(async () => {
      await clearAllSessions().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    console.error('[process] Unhandled promise rejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[process] Uncaught exception:', err);
    gracefulShutdown('uncaughtException');
  });
}

export default app;
