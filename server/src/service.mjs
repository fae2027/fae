// @ts-check
import { type } from 'arktype';
import node from '@prisma/composer/node';
import { compute, rawPostgres } from '@prisma/composer-prisma-cloud';
import { secretString } from '@prisma/composer/arktype';

// The service declaration for the Express server. The runtime imports it to
// read the database binding and the declared inputs, so it lives beside the
// code that loads it and ships inside the build output (server/dist).
export default compute({
  name: 'server',
  deps: { db: rawPostgres() },
  input: type({
    jwtSecret: secretString(),
    qrSecret: secretString(),
  }),
  build: node({
    module: import.meta.url,
    dir: '../dist',
    entry: 'server/src/index.js',
    dependencies: 'external',
  }),
});
