import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { HttpError } from './auth.js';
import attendees from './routes/attendees.js';
import importRoutes from './routes/import.js';
import checkin from './routes/checkin.js';
import admin from './routes/admin.js';
import countries from './routes/countries.js';
import reports from './routes/reports.js';
import tables from './routes/tables.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        frameSrc: ["'self'", 'blob:', 'data:'],
        mediaSrc: ["'self'", 'blob:'],
        workerSrc: ["'self'", 'blob:'], // the browser QR scanner runs in a web worker
      },
    },
  }));
  // The mobile app is not a browser, so CORS only matters for web origins listed in CORS_ORIGINS.
  app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : false }));
  app.use(express.json({ limit: '25mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 1200, standardHeaders: true, legacyHeaders: false }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api', admin);
  app.use('/api/attendees', attendees);
  app.use('/api/import', importRoutes);
  app.use('/api/checkin', checkin);
  app.use('/api/countries', countries);
  app.use('/api/reports', reports);
  app.use('/api/tables', tables);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

  // Serve the built admin dashboard (single-page app).
  const webDist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile('index.html', { root: webDist }));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Upload is too large' });
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File is too large (max 15 MB)' });
    if (err.code === '22P02') return res.status(400).json({ error: 'Invalid identifier' });
    if (err.code === '23505') return res.status(409).json({ error: 'This record already exists (duplicate value)' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Unexpected server error' : err.message, details: err.details });
  });
  return app;
}
