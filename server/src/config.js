import 'dotenv/config';

function required(name, fallback) {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing required environment variable ${name}`);
  return v;
}

const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: Number(process.env.PORT || 8080),
  databaseUrl: required('DATABASE_URL', isProd ? undefined : 'postgres://aeu:aeu@localhost:5432/aeu'),
  databaseSsl: process.env.DATABASE_SSL === 'true',
  jwtSecret: required('JWT_SECRET', isProd ? undefined : 'dev-jwt-secret-change-me'),
  qrSecret: required('QR_SECRET', isProd ? undefined : 'dev-qr-secret-change-me'),
  publicUrl: process.env.PUBLIC_URL || 'http://localhost:8080',
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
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
