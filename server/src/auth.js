import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { query } from './db.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: user.role === 'scanner' ? '4d' : '12h' });
}

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Requires a valid token; optionally restricts to roles. Loads the user so deactivated accounts lose access immediately. */
export function requireAuth(...roles) {
  return async (req, _res, next) => {
    try {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : null;
      if (!token) throw new HttpError(401, 'Not signed in');
      let payload;
      try {
        payload = jwt.verify(token, config.jwtSecret);
      } catch {
        throw new HttpError(401, 'Session expired. Please sign in again.');
      }
      const { rows } = await query('SELECT id, email, name, role, active FROM users WHERE id = $1', [payload.sub]);
      const user = rows[0];
      if (!user || !user.active) throw new HttpError(401, 'Account disabled');
      if (roles.length && !roles.includes(user.role)) throw new HttpError(403, 'You do not have permission for this action');
      req.user = user;
      next();
    } catch (e) {
      next(e);
    }
  };
}
