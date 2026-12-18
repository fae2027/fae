import 'dotenv/config';
import service from './service.mjs';

function required(name, fallback) {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing required environment variable ${name}`);
  return v;
}

const isProd = process.env.NODE_ENV === 'production';

// On Prisma Compute and under `prisma dev` the Composer runtime provides the
// port, the database and the declared inputs through the service declaration.
// Everywhere else (local dev, tests) the app reads them from the environment
// as before.
let composer = null;
try {
  const loaded = service.load();
  const input = service.input();
  const port = Number(service.port());
  if (loaded?.db?.url && port) composer = { dbUrl: loaded.db.url, input, port };
} catch {
  composer = null;
}

export const config = {
  isProd,
  port: composer ? composer.port : Number(process.env.PORT || 8080),
  databaseUrl: composer ? composer.dbUrl : required('DATABASE_URL', isProd ? undefined : 'postgres://aeu:aeu@localhost:5432/aeu'),
  databaseSsl: process.env.DATABASE_SSL === 'true',
  jwtSecret: composer ? composer.input.jwtSecret.expose() : required('JWT_SECRET', isProd ? undefined : 'dev-jwt-secret-change-me'),
  qrSecret: composer ? composer.input.qrSecret.expose() : required('QR_SECRET', isProd ? undefined : 'dev-qr-secret-change-me'),
  publicUrl: process.env.PUBLIC_URL || 'http://localhost:8080',
  // The dashboard on GitHub Pages calls the API from this origin.
  corsOrigins: (process.env.CORS_ORIGINS || 'https://fae2027.github.io,https://noha2026.github.io').split(',').map((s) => s.trim()).filter(Boolean),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'Arab Engineers Union <no-reply@example.org>',
  },
  mailRatePerMinute: Number(process.env.MAIL_RATE_PER_MINUTE || 60),
};

if (isProd && (config.jwtSecret.length < 32 || config.qrSecret.length < 32)) {
  throw new Error('JWT_SECRET and QR_SECRET must be at least 32 characters in production');
}
