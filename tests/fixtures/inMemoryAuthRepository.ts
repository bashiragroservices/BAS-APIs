import crypto from 'node:crypto';
import type {
  AuthRepository,
  CreateSessionRecord,
} from '../../src/core/auth/auth.repository.js';
import type { StoredSession, StoredUser } from '../../src/core/auth/auth.types.js';

export class InMemoryAuthRepository implements AuthRepository {
  public readonly users = new Map<string, StoredUser>();
  public readonly sessions = new Map<string, StoredSession>();

  async withTransaction<T>(fn: (txRepo: AuthRepository) => Promise<T>): Promise<T> {
    return fn(this);
  }

  async findUserByIdentity(identity: string): Promise<StoredUser | null> {
    const normalized = identity.trim().toLowerCase();
    for (const user of this.users.values()) {
      if (user.identity.toLowerCase() === normalized) {
        return { ...user };
      }
    }
    return null;
  }

  async findUserById(userId: string): Promise<StoredUser | null> {
    const user = this.users.get(userId);
    return user ? { ...user } : null;
  }

  async updateLastLogin(userId: string, at: Date): Promise<void> {
    const user = this.users.get(userId);
    if (user) {
      user.lastLoginAt = at;
    }
  }

  async createSession(input: CreateSessionRecord): Promise<StoredSession> {
    const session: StoredSession = {
      id: crypto.randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      familyId: input.familyId,
      replacedBySessionId: null,
      isRevoked: false,
      revokedReason: null,
      revokedAt: null,
      lastActivityAt: input.lastActivityAt,
      expiresAt: input.expiresAt,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      createdAt: new Date(),
    };
    this.sessions.set(session.id, session);
    return { ...session };
  }

  async findSessionById(sessionId: string): Promise<StoredSession | null> {
    const session = this.sessions.get(sessionId);
    return session ? { ...session } : null;
  }

  async findSessionByTokenHashForUpdate(tokenHash: string): Promise<StoredSession | null> {
    for (const session of this.sessions.values()) {
      if (session.tokenHash === tokenHash) {
        return { ...session };
      }
    }
    return null;
  }

  async markSessionRotated(
    sessionId: string,
    replacedBySessionId: string,
    at: Date,
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.isRevoked = true;
      session.revokedReason = 'rotated';
      session.revokedAt = at;
      session.replacedBySessionId = replacedBySessionId;
    }
  }

  async touchSessionActivity(sessionId: string, at: Date): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session && !session.isRevoked) {
      session.lastActivityAt = at;
    }
  }

  async revokeSessionById(sessionId: string, reason: string, at: Date): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session && !session.isRevoked) {
      session.isRevoked = true;
      session.revokedReason = reason;
      session.revokedAt = at;
    }
  }

  async revokeSessionFamily(familyId: string, reason: string, at: Date): Promise<void> {
    for (const session of this.sessions.values()) {
      if (session.familyId === familyId && !session.isRevoked) {
        session.isRevoked = true;
        session.revokedReason = reason;
        session.revokedAt = at;
      }
    }
  }

  async revokeAllUserSessions(userId: string, reason: string, at: Date): Promise<void> {
    for (const session of this.sessions.values()) {
      if (session.userId === userId && !session.isRevoked) {
        session.isRevoked = true;
        session.revokedReason = reason;
        session.revokedAt = at;
      }
    }
  }
}
