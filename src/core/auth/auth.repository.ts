import { and, eq, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../database/db.js';
import { users, userSessions } from '../database/schema/index.js';
import type { StoredSession, StoredUser } from './auth.types.js';

export interface CreateSessionRecord {
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  lastActivityAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface AuthRepository {
  withTransaction<T>(fn: (txRepo: AuthRepository) => Promise<T>): Promise<T>;
  findUserByIdentity(identity: string): Promise<StoredUser | null>;
  findUserById(userId: string): Promise<StoredUser | null>;
  updateLastLogin(userId: string, at: Date): Promise<void>;
  createSession(input: CreateSessionRecord): Promise<StoredSession>;
  findSessionById(sessionId: string): Promise<StoredSession | null>;
  findSessionByTokenHashForUpdate(tokenHash: string): Promise<StoredSession | null>;
  markSessionRotated(sessionId: string, replacedBySessionId: string, at: Date): Promise<void>;
  touchSessionActivity(sessionId: string, at: Date): Promise<void>;
  revokeSessionById(sessionId: string, reason: string, at: Date): Promise<void>;
  revokeSessionFamily(familyId: string, reason: string, at: Date): Promise<void>;
  revokeAllUserSessions(userId: string, reason: string, at: Date): Promise<void>;
}

function toStoredUser(row: typeof users.$inferSelect): StoredUser {
  return {
    id: row.id,
    name: row.name,
    identity: row.identity,
    role: 'Owner',
    passwordHash: row.passwordHash,
    avatarUrl: row.avatarUrl,
    branchName: row.branchName,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt,
  };
}

function toStoredSession(row: typeof userSessions.$inferSelect): StoredSession {
  return {
    id: row.id,
    userId: row.userId,
    tokenHash: row.tokenHash,
    familyId: row.familyId,
    replacedBySessionId: row.replacedBySessionId,
    isRevoked: row.isRevoked,
    revokedReason: row.revokedReason,
    revokedAt: row.revokedAt,
    lastActivityAt: row.lastActivityAt,
    expiresAt: row.expiresAt,
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    createdAt: row.createdAt,
  };
}

export class DrizzleAuthRepository implements AuthRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  private get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(fn: (txRepo: AuthRepository) => Promise<T>): Promise<T> {
    if (this.executor !== null) {
      return fn(this);
    }
    return withTransaction(async (tx) => fn(new DrizzleAuthRepository(tx)));
  }

  async findUserByIdentity(identity: string): Promise<StoredUser | null> {
    const normalized = identity.trim().toLowerCase();
    const rows = await this.db
      .select()
      .from(users)
      .where(sql`lower(${users.identity}) = ${normalized}`)
      .limit(1);
    const row = rows[0];
    return row ? toStoredUser(row) : null;
  }

  async findUserById(userId: string): Promise<StoredUser | null> {
    const rows = await this.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const row = rows[0];
    return row ? toStoredUser(row) : null;
  }

  async updateLastLogin(userId: string, at: Date): Promise<void> {
    await this.db
      .update(users)
      .set({ lastLoginAt: at, updatedAt: at })
      .where(eq(users.id, userId));
  }

  async createSession(input: CreateSessionRecord): Promise<StoredSession> {
    const rows = await this.db
      .insert(userSessions)
      .values({
        userId: input.userId,
        tokenHash: input.tokenHash,
        familyId: input.familyId,
        expiresAt: input.expiresAt,
        lastActivityAt: input.lastActivityAt,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      })
      .returning();

    const created = rows[0];
    if (!created) {
      throw new Error('Failed to insert session record.');
    }
    return toStoredSession(created);
  }

  async findSessionById(sessionId: string): Promise<StoredSession | null> {
    const rows = await this.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.id, sessionId))
      .limit(1);
    const row = rows[0];
    return row ? toStoredSession(row) : null;
  }

  async findSessionByTokenHashForUpdate(tokenHash: string): Promise<StoredSession | null> {
    const rows = await this.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.tokenHash, tokenHash))
      .for('update')
      .limit(1);
    const row = rows[0];
    return row ? toStoredSession(row) : null;
  }

  async markSessionRotated(
    sessionId: string,
    replacedBySessionId: string,
    at: Date,
  ): Promise<void> {
    await this.db
      .update(userSessions)
      .set({
        isRevoked: true,
        revokedReason: 'rotated',
        revokedAt: at,
        replacedBySessionId,
      })
      .where(eq(userSessions.id, sessionId));
  }

  async touchSessionActivity(sessionId: string, at: Date): Promise<void> {
    await this.db
      .update(userSessions)
      .set({ lastActivityAt: at })
      .where(and(eq(userSessions.id, sessionId), eq(userSessions.isRevoked, false)));
  }

  async revokeSessionById(sessionId: string, reason: string, at: Date): Promise<void> {
    await this.db
      .update(userSessions)
      .set({
        isRevoked: true,
        revokedReason: reason,
        revokedAt: at,
      })
      .where(and(eq(userSessions.id, sessionId), eq(userSessions.isRevoked, false)));
  }

  async revokeSessionFamily(familyId: string, reason: string, at: Date): Promise<void> {
    await this.db
      .update(userSessions)
      .set({
        isRevoked: true,
        revokedReason: reason,
        revokedAt: at,
      })
      .where(and(eq(userSessions.familyId, familyId), eq(userSessions.isRevoked, false)));
  }

  async revokeAllUserSessions(userId: string, reason: string, at: Date): Promise<void> {
    await this.db
      .update(userSessions)
      .set({
        isRevoked: true,
        revokedReason: reason,
        revokedAt: at,
      })
      .where(and(eq(userSessions.userId, userId), eq(userSessions.isRevoked, false)));
  }
}

export const defaultAuthRepository = new DrizzleAuthRepository();
