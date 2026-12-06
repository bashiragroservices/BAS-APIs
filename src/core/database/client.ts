import { Pool } from 'pg';
import { env } from '../../config/env.js';
import { ServiceUnavailableError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

let pool: Pool | null = null;

function resolveConnectionUrl(): string | undefined {
  if (env.nodeEnv === 'test' && env.testDatabaseUrl) {
    return env.testDatabaseUrl;
  }
  return env.databaseUrl;
}

export function getPool(): Pool {
  if (pool) return pool;

  const connectionString = resolveConnectionUrl();
  if (!connectionString) {
    throw new ServiceUnavailableError(
      'Database connection URL is not configured (DATABASE_URL / TEST_DATABASE_URL).',
    );
  }

  pool = new Pool({
    connectionString,
    max: env.databasePoolMax,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: env.databaseSsl ? { rejectUnauthorized: false } : false,
  });

  pool.on('error', (err) => {
    logger.error({ err: err.message }, 'Unexpected PostgreSQL pool error');
  });

  return pool;
}

export async function checkDatabaseHealth(): Promise<{
  up: boolean;
  configured: boolean;
  latencyMs?: number;
}> {
  const connectionString = resolveConnectionUrl();
  if (!connectionString) {
    return { up: false, configured: false };
  }

  const startedAt = performance.now();
  try {
    const activePool = getPool();
    await activePool.query('SELECT 1');
    return {
      up: true,
      configured: true,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : 'Unknown DB health error' },
      'Database readiness check failed',
    );
    return {
      up: false,
      configured: true,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  }
}

export async function closeDatabasePool(): Promise<void> {
  if (!pool) return;
  const current = pool;
  pool = null;
  await current.end();
}
