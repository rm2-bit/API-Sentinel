import { createApp } from './app.js';
import { config } from './config.js';
import { closeDb, runMigrations } from './db.js';
import { closeRedis, connectRedis } from './redis.js';
import { closeEventStream, initEventStream } from './services/streamService.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';
import { logger } from './logger.js';

let server;

async function bootstrap() {
  await runMigrations();
  await connectRedis();
  await initEventStream();

  const app = createApp();
  server = app.listen(config.port, '0.0.0.0', () => {
    logger.info(`API Sentinel server listening on http://localhost:${config.port}`);
  });

  if (!config.auth.password) {
    logger.warn('AUTH_PASSWORD is not set: anyone who can reach this server has full access');
  }

  startScheduler();
}

async function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  stopScheduler();
  closeEventStream();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await Promise.allSettled([closeRedis(), closeDb()]);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

bootstrap().catch((err) => {
  logger.error('Fatal startup error', { error: err.message });
  process.exit(1);
});
