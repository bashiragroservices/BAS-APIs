import { createApp } from './app.js';
import { env } from './config/env.js';
import { flushSentry, initSentry } from './config/sentry.js';
import { closeDatabasePool } from './core/database/client.js';
import { logger } from './core/utils/logger.js';

initSentry(env);

const app = createApp();

const server = app.listen(env.port, env.host, () => {
  logger.info(
    {
      host: env.host,
      port: env.port,
      nodeEnv: env.nodeEnv,
      corsOrigins: env.corsOrigins,
    },
    'Bashir Agro backend server started',
  );
});

let shuttingDown = false;

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info({ signal }, 'Graceful shutdown initiated');

  const forceTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out; forcing process exit');
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
    await closeDatabasePool();
    await flushSentry();
    logger.info('Graceful shutdown completed');
    process.exit(exitCode);
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? err.message : 'Shutdown failure' },
      'Error during graceful shutdown',
    );
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT', 0);
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM', 0);
});

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection');
  void shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err: err.message, stack: err.stack }, 'Uncaught exception');
  void shutdown('uncaughtException', 1);
});
