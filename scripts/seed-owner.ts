import { sql } from 'drizzle-orm';
import { env } from '../src/config/env.js';
import { hashPassword } from '../src/core/auth/password.js';
import { closeDatabasePool } from '../src/core/database/client.js';
import { getDb } from '../src/core/database/db.js';
import { users } from '../src/core/database/schema/index.js';
import { logger } from '../src/core/utils/logger.js';

async function main(): Promise<void> {
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL must be configured before seeding the owner user.');
  }

  const name = env.seedOwnerName?.trim();
  const identity = env.seedOwnerIdentity?.trim().toLowerCase();
  const password = env.seedOwnerPassword;

  if (!name || !identity || !password) {
    throw new Error(
      'SEED_OWNER_NAME, SEED_OWNER_IDENTITY, and SEED_OWNER_PASSWORD must be configured.',
    );
  }

  if (password.length < 12) {
    throw new Error('SEED_OWNER_PASSWORD must be at least 12 characters long.');
  }

  const db = getDb();
  const existing = await db
    .select({ id: users.id, identity: users.identity })
    .from(users)
    .where(sql`lower(${users.identity}) = ${identity}`)
    .limit(1);

  if (existing[0]) {
    logger.info({ identity: existing[0].identity }, 'Owner user already exists; skipping seed.');
    return;
  }

  const passwordHash = await hashPassword(password);
  const inserted = await db
    .insert(users)
    .values({
      name,
      identity,
      role: 'Owner',
      passwordHash,
      branchName: 'Main Mandi Branch — Okara',
      isActive: true,
    })
    .returning({ id: users.id, identity: users.identity });

  logger.info({ user: inserted[0] }, 'Seeded Owner account successfully.');
}

main()
  .catch((error: unknown) => {
    logger.error({ err: error }, 'Owner seed failed.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabasePool();
  });
