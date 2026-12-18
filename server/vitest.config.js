import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 30000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgres://aeu:aeu@localhost:5432/aeu_test',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '2526',
      SMTP_SECURE: 'false',
      MAIL_FROM: 'AEU <conference@example.org>',
      MAIL_RATE_PER_MINUTE: '6000',
    },
  },
});
