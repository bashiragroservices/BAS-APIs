import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

describe('Environment validation (parseEnv)', () => {
  it('parses valid development defaults cleanly', () => {
    const parsed = parseEnv({
      NODE_ENV: 'development',
      PORT: '4000',
      CORS_ORIGIN: 'http://localhost:5173, https://bashiragro.pk',
    });

    expect(parsed.nodeEnv).toBe('development');
    expect(parsed.port).toBe(4000);
    expect(parsed.corsOrigins).toEqual(['http://localhost:5173', 'https://bashiragro.pk']);
    expect(parsed.cookieSecure).toBe(false);
    expect(parsed.cookieSameSite).toBe('lax');
  });

  it('rejects wildcard CORS_ORIGIN and short JWT secret in production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: '*',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        JWT_ACCESS_SECRET: 'short',
      }),
    ).toThrow();
  });

  it('requires DATABASE_URL in production and defaults secure cookies to true', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://erp.bashiragro.pk',
        JWT_ACCESS_SECRET: 'a'.repeat(64),
      }),
    ).toThrow();

    const prod = parseEnv({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://erp.bashiragro.pk',
      DATABASE_URL: 'postgresql://user:pass@db.supabase.co:5432/postgres',
      JWT_ACCESS_SECRET: 'b'.repeat(64),
    });

    expect(prod.cookieSecure).toBe(true);
    expect(prod.cookieSameSite).toBe('strict');
    expect(prod.databaseSsl).toBe(true);
  });
});
