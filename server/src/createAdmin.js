// Usage: npm run create-admin -- admin@example.org "Full Name" "StrongPassword" [admin|staff|scanner]
import bcrypt from 'bcryptjs';
import { pool } from './db.js';
import { migrate } from './migrate.js';

const [email, name, password, role = 'admin'] = process.argv.slice(2);
if (!email || !name || !password) {
  console.error('Usage: npm run create-admin -- <email> "<name>" "<password>" [admin|staff|scanner]');
  process.exit(1);
}
if (password.length < 10) {
  console.error('Password must be at least 10 characters');
  process.exit(1);
}
await migrate();
const hash = await bcrypt.hash(password, 12);
await pool.query(
  `INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4)
   ON CONFLICT (lower(email)) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, active = true`,
  [email.trim().toLowerCase(), name, hash, role],
);
console.log(`User ${email} (${role}) is ready.`);
await pool.end();
