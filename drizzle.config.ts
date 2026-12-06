import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'drizzle-kit';

const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const directUrl = process.env['DATABASE_DIRECT_URL'] ?? process.env['DATABASE_URL'] ?? '';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/core/database/schema/*.schema.ts',
  out: './drizzle/migrations',
  strict: true,
  verbose: true,
  dbCredentials: {
    url: directUrl,
  },
});
