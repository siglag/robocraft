import 'reflect-metadata';
import type { Server } from 'node:http';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { AccessGuard } from './auth/access.js';
import { loadConfig } from './platform/config.js';
import { LiveHub } from './platform/live.js';

const config = loadConfig();
const app = await NestFactory.create(AppModule.create(config), {
  logger: ['log', 'warn', 'error'],
});
// The tablet app is native, so browsers only matter for previews; any origin may read with a key.
app.enableCors({ origin: true });
app.enableShutdownHooks();
const guard = app.get(AccessGuard);
app
  .get(LiveHub)
  .attach(app.getHttpServer() as Server, async (token) => (await guard.resolve(token)) !== null);
await app.listen(config.PORT);
new Logger('Cashier').log(`Listening on :${config.PORT} (${config.PUBLIC_URL})`);
