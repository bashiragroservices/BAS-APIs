
import { and, eq, sql } from 'drizzle-orm';
import { env } from '../src/config/env.js';
import { hashPassword } from '../src/core/auth/password.js';
import { closeDatabasePool } from '../src/core/database/client.js';
import { getDb } from '../src/core/database/db.js';
import { users, userSessions } from '../src/core/database/schema/index.js';

async function main(): Promise<void> {
  const identity = process.env.RESET_OWNER_IDENTITY?.trim().toLowerCase();
  const password = process.env.RESET_OWNER_PASSWORD;

  if (!env.databaseUrl || !identity || !password) {
    throw new Error('Missing database URL, owner identity, or new password.');
  }

  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }

  const db = getDb();
  const passwordHash = await hashPassword(password);
  const now = new Date();

  await db.transaction(async (tx) => {
    const matches = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.identity}) = ${identity}`)
      .limit(2);

    if (matches.length !== 1 || !matches[0]) {
      throw new Error('Expected exactly one matching owner account.');
    }

    const userId = matches[0].id;

    await tx
      .update(users)
      .set({ passwordHash, updatedAt: now })
      .where(eq(users.id, userId));

    await tx
      .update(userSessions)
      .set({
        isRevoked: true,
        revokedReason: 'password_changed',
        revokedAt: now,
      })
      .where(
        and(
          eq(userSessions.userId, userId),
          eq(userSessions.isRevoked, false),
        ),
      );
  });

  console.log('Owner password updated. All existing sessions revoked.');
}

main()
  .catch((error) => {
    console.error('Password reset failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabasePool();
  });
