import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

function loadDotEnvIfPresent(): void {
  const nodeEnv = process.env['NODE_ENV'];
  if (nodeEnv === 'test') {
    const testEnvPath = path.resolve(process.cwd(), '.env.test');
    if (fs.existsSync(testEnvPath)) {
      process.loadEnvFile(testEnvPath);
    }
    return;
  }
  const envPath = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadDotEnvIfPresent();

const booleanStringSchema = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    CORS_ORIGIN: z.string().trim().default('http://localhost:5173'),

    DATABASE_URL: z.string().trim().optional(),
    DATABASE_DIRECT_URL: z.string().trim().optional(),
    TEST_DATABASE_URL: z.string().trim().optional(),
    DATABASE_SSL: booleanStringSchema.optional(),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

    JWT_ACCESS_SECRET: z.string().optional(),
    JWT_ACCESS_TTL: z.string().trim().min(2).default('15m'),
    JWT_REFRESH_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
    SESSION_INACTIVITY_MINUTES: z.coerce.number().int().min(5).max(43200).default(480),
    SESSION_MAX_LIFETIME_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    COOKIE_SECURE: booleanStringSchema.optional(),
    COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).optional(),

    R2_ACCOUNT_ID: z.string().trim().optional(),
    R2_ACCESS_KEY_ID: z.string().trim().optional(),
    R2_SECRET_ACCESS_KEY: z.string().trim().optional(),
    R2_BUCKET_NAME: z.string().trim().optional(),
    R2_ENDPOINT: z.string().trim().optional(),

    SENTRY_DSN: z.string().trim().optional(),
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),

    SEED_OWNER_NAME: z.string().trim().optional(),
    SEED_OWNER_IDENTITY: z.string().trim().optional(),
    SEED_OWNER_PASSWORD: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const origins = data.CORS_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (data.NODE_ENV === 'production') {
      if (origins.length === 0 || origins.includes('*')) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: 'Production CORS_ORIGIN must specify an explicit non-wildcard origin allowlist.',
        });
      }
      if (!data.DATABASE_URL) {
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in production.',
        });
      }
      if (!data.JWT_ACCESS_SECRET || data.JWT_ACCESS_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET must be at least 32 characters in production.',
        });
      }
    }
  });

export interface AppEnv {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  corsOrigins: string[];
  databaseUrl: string | undefined;
  databaseDirectUrl: string | undefined;
  testDatabaseUrl: string | undefined;
  databaseSsl: boolean;
  databasePoolMax: number;
  jwtAccessSecret: string | undefined;
  jwtAccessTtl: string;
  jwtRefreshTtlHours: number;
  sessionInactivityMinutes: number;
  sessionMaxLifetimeDays: number;
  cookieSecure: boolean;
  cookieSameSite: 'strict' | 'lax' | 'none';
  r2AccountId: string | undefined;
  r2AccessKeyId: string | undefined;
  r2SecretAccessKey: string | undefined;
  r2BucketName: string | undefined;
  r2Endpoint: string | undefined;
  sentryDsn: string | undefined;
  sentryTracesSampleRate: number;
  seedOwnerName: string | undefined;
  seedOwnerIdentity: string | undefined;
  seedOwnerPassword: string | undefined;
}

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const parsed = envSchema.parse(raw);
  const corsOrigins = parsed.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    logLevel: parsed.NODE_ENV === 'test' && !raw['LOG_LEVEL'] ? 'silent' : parsed.LOG_LEVEL,
    corsOrigins,
    databaseUrl: parsed.DATABASE_URL || undefined,
    databaseDirectUrl: parsed.DATABASE_DIRECT_URL || undefined,
    testDatabaseUrl: parsed.TEST_DATABASE_URL || undefined,
    databaseSsl: parsed.DATABASE_SSL ?? parsed.NODE_ENV === 'production',
    databasePoolMax: parsed.DATABASE_POOL_MAX,
    jwtAccessSecret: parsed.JWT_ACCESS_SECRET || undefined,
    jwtAccessTtl: parsed.JWT_ACCESS_TTL,
    jwtRefreshTtlHours: parsed.JWT_REFRESH_TTL_HOURS,
    sessionInactivityMinutes: parsed.SESSION_INACTIVITY_MINUTES,
    sessionMaxLifetimeDays: parsed.SESSION_MAX_LIFETIME_DAYS,
    cookieSecure: parsed.COOKIE_SECURE ?? parsed.NODE_ENV === 'production',
    cookieSameSite:
      parsed.COOKIE_SAMESITE ?? (parsed.NODE_ENV === 'production' ? 'strict' : 'lax'),
    r2AccountId: parsed.R2_ACCOUNT_ID || undefined,
    r2AccessKeyId: parsed.R2_ACCESS_KEY_ID || undefined,
    r2SecretAccessKey: parsed.R2_SECRET_ACCESS_KEY || undefined,
    r2BucketName: parsed.R2_BUCKET_NAME || undefined,
    r2Endpoint: parsed.R2_ENDPOINT || undefined,
    sentryDsn: parsed.SENTRY_DSN || undefined,
    sentryTracesSampleRate: parsed.SENTRY_TRACES_SAMPLE_RATE,
    seedOwnerName: parsed.SEED_OWNER_NAME || undefined,
    seedOwnerIdentity: parsed.SEED_OWNER_IDENTITY || undefined,
    seedOwnerPassword: parsed.SEED_OWNER_PASSWORD || undefined,
  };
}

export const env: AppEnv = parseEnv(process.env);
