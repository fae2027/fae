import bcrypt from 'bcryptjs';
import { createApp } from './app.js';
import { config } from './config.js';
import { migrate } from './migrate.js';
import { pool } from './db.js';

await migrate();

// First start on a new host: create the first admin from ADMIN_EMAIL / ADMIN_PASSWORD
// so no command line is needed. Ignored once any user exists.
const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = process.env;
if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM users');
  if (rows[0].n === 0) {
    if (ADMIN_PASSWORD.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters');
    await pool.query('INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4)',
      [ADMIN_EMAIL.trim().toLowerCase(), ADMIN_NAME || 'Administrator', await bcrypt.hash(ADMIN_PASSWORD, 12), 'admin']);
    console.log(`Created first admin ${ADMIN_EMAIL}`);
  }
}

createApp().listen(config.port, () => {
  console.log(`AEU conference server listening on port ${config.port}`);
});
