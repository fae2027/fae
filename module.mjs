// @ts-check
import { appRoot } from '@prisma/composer';
import { rawPostgres, variable } from '@prisma/composer-prisma-cloud';
import serverService from './server/src/service.mjs';

export default appRoot('fae', ({ provision }) => {
  const db = provision(rawPostgres({ name: 'db' }));
  const jwtSecret = provision(variable.secret({ name: 'JWT_SECRET' })); // Signs admin, staff and scanner session tokens.
  const qrSecret = provision(variable.secret({ name: 'QR_SECRET' })); // Signs the check-in QR payload on attendee badges.
  provision(serverService, { deps: { db }, input: { jwtSecret, qrSecret } });
});
