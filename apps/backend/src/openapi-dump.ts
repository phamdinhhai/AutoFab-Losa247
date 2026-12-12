// Writes the OpenAPI JSON to a dedicated pipe without an HTTP listener.
//
// Invoked by tools/codegen/generate-openapi.mjs, which serializes the result to
// openapi.yml. Constructing AppModule instantiates every provider, so this needs the
// same env a real boot needs (DATABASE_URL, REDIS_URL, JWT_SECRET) — which is why the
// CI drift gate lives in boot-guard.yml, the job that already provisions them.
//
// Must be first: installs the runtime resolver for bare `@postmill-ai/provider-*`
// imports before any transitive require of a provider package (mirrors main.ts).
import './register-provider-paths';

import { writeFileSync } from 'node:fs';

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { buildSwaggerDocument } from '@postmill-ai/helpers/swagger/load.swagger';

process.env.TZ = 'UTC';

async function dump() {
  const app = await NestFactory.create(AppModule, {
    logger: false,
    abortOnError: false,
  });

  // Routes are only registered once the app is initialized; createDocument reads
  // them off the container, so init before building or the document comes back empty.
  await app.init();

  const document = buildSwaggerDocument(app, {
    version: process.env.OPENAPI_VERSION,
  });

  await app.close();

  // AppModule and its dependencies may log during import or shutdown. The
  // generator gives the document its own pipe so diagnostics can use stdout.
  writeFileSync(3, JSON.stringify(document, null, 2));
}

dump().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  }
);
