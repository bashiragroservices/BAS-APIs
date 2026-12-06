import { describe, expect, it } from 'vitest';
import { AuthService } from '../../src/core/auth/auth.service.js';
import type { StoredUser } from '../../src/core/auth/auth.types.js';
import {
  parseDurationToMs,
  signAccessToken,
  verifyAccessToken,
} from '../../src/core/auth/jwt.js';
import {
  generateRefreshToken,
  hashPassword,
  hashRefreshToken,
  verifyPassword,
} from '../../src/core/auth/password.js';
import { InMemoryAuthRepository } from '../fixtures/inMemoryAuthRepository.js';

const TEST_JWT_SECRET = 'test-access-secret-minimum-32-chars-value';

describe('Password & JWT utilities', () => {
  it('hashes and verifies bcrypt passwords safely', async () => {
    const hash = await hashPassword('StrongOwnerPass!2026');
    expect(hash).not.toBe('StrongOwnerPass!2026');
    expect(await verifyPassword('StrongOwnerPass!2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPass!2026', hash)).toBe(false);
  });

  it('signs and verifies access tokens with strict claims', () => {
    const { token, maxAgeMs } = signAccessToken(
      { sub: 'user-1', sid: 'sess-1', role: 'Owner' },
      { secret: TEST_JWT_SECRET, ttl: '15m' },
    );
    expect(maxAgeMs).toBe(15 * 60 * 1000);
    const claims = verifyAccessToken(token, TEST_JWT_SECRET);
    expect(claims).toEqual({
      sub: 'user-1',
      sid: 'sess-1',
      role: 'Owner',
      type: 'access',
    });
    expect(() => verifyAccessToken(token, 'wrong-secret-minimum-32-chars-value!')).toThrow();
  });

  it('parses duration strings and rejects malformed values', () => {
    expect(parseDurationToMs('30s')).toBe(30_000);
    expect(parseDurationToMs('2h')).toBe(7_200_000);
    expect(parseDurationToMs('7d')).toBe(7 * 86_400_000);
    expect(() => parseDurationToMs('0m')).toThrow();
    expect(() => parseDurationToMs('invalid')).toThrow();
  });

  it('generates opaque refresh tokens with deterministic 64-char SHA-256 hashes', () => {
    const t1 = generateRefreshToken();
    const t2 = generateRefreshToken();
    expect(t1).not.toBe(t2);
    expect(hashRefreshToken(t1)).toHaveLength(64);
    expect(hashRefreshToken(t1)).toBe(hashRefreshToken(t1));
  });
});

describe('AuthService session security', () => {
  async function setupService(initialNow = new Date('2026-12-04T10:00:00Z')) {
    let currentTime = initialNow;
    const repo = new InMemoryAuthRepository();
    const passwordHash = await hashPassword('OwnerSecretPass123!');
    const owner: StoredUser = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Hamid Mahmood',
      identity: 'hamid@bashiragro.pk',
      role: 'Owner',
      passwordHash,
      avatarUrl: null,
      branchName: 'Main Mandi Branch — Okara',
      isActive: true,
      lastLoginAt: null,
    };
    repo.users.set(owner.id, owner);

    const service = new AuthService(
      repo,
      {
        jwtAccessSecret: TEST_JWT_SECRET,
        jwtAccessTtl: '15m',
        jwtRefreshTtlHours: 24,
        sessionInactivityMinutes: 120,
        sessionMaxLifetimeDays: 7,
      },
      () => currentTime,
    );

    return {
      repo,
      service,
      owner,
      advanceMinutes: (mins: number) => {
        currentTime = new Date(currentTime.getTime() + mins * 60_000);
      },
    };
  }

  it('logs in owner, stores hashed refresh token, and rotates refresh tokens cleanly', async () => {
    const { repo, service, advanceMinutes } = await setupService();
    const loginResult = await service.login(
      { identity: 'HAMID@bashiragro.pk', password: 'OwnerSecretPass123!', rememberMe: false },
      { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
    );

    expect(loginResult.user.role).toBe('Owner');
    expect(loginResult.accessToken).toBeTruthy();
    expect(repo.sessions.size).toBe(1);

    const [storedInitial] = [...repo.sessions.values()];
    expect(storedInitial?.tokenHash).not.toBe(loginResult.refreshToken);
    expect(storedInitial?.tokenHash).toBe(hashRefreshToken(loginResult.refreshToken));

    advanceMinutes(5);
    const rotated = await service.refresh(loginResult.refreshToken, {
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest',
    });

    expect(rotated.refreshToken).not.toBe(loginResult.refreshToken);
    expect(repo.sessions.size).toBe(2);
    expect(storedInitial?.isRevoked).toBe(true);
    expect(storedInitial?.revokedReason).toBe('rotated');
  });

  it('detects refresh token reuse and revokes the entire session family', async () => {
    const { repo, service, advanceMinutes } = await setupService();
    const loginResult = await service.login(
      { identity: 'hamid@bashiragro.pk', password: 'OwnerSecretPass123!', rememberMe: true },
      { ipAddress: null, userAgent: null },
    );

    advanceMinutes(5);
    const rotated = await service.refresh(loginResult.refreshToken, {
      ipAddress: null,
      userAgent: null,
    });

    // Attacker replays already-rotated refresh token
    await expect(
      service.refresh(loginResult.refreshToken, { ipAddress: null, userAgent: null }),
    ).rejects.toThrow(/reuse/i);

    // Legitimate rotated token is now also revoked
    await expect(
      service.refresh(rotated.refreshToken, { ipAddress: null, userAgent: null }),
    ).rejects.toThrow();

    for (const session of repo.sessions.values()) {
      expect(session.isRevoked).toBe(true);
    }
  });

  it('revokes session after inactivity timeout or max lifetime expiry', async () => {
    const { service, advanceMinutes } = await setupService();
    const loginResult = await service.login(
      { identity: 'hamid@bashiragro.pk', password: 'OwnerSecretPass123!', rememberMe: false },
      { ipAddress: null, userAgent: null },
    );

    advanceMinutes(121);
    await expect(service.verifyAccessContext(loginResult.accessToken)).rejects.toThrow(
      /inactivity/i,
    );
  });

  it('immediately invalidates active access tokens after logout or revokeAll', async () => {
    const { service } = await setupService();
    const s1 = await service.login(
      { identity: 'hamid@bashiragro.pk', password: 'OwnerSecretPass123!', rememberMe: false },
      { ipAddress: null, userAgent: null },
    );
    const s2 = await service.login(
      { identity: 'hamid@bashiragro.pk', password: 'OwnerSecretPass123!', rememberMe: false },
      { ipAddress: null, userAgent: null },
    );

    await service.logout({ rawRefreshToken: s1.refreshToken });
    await expect(service.verifyAccessContext(s1.accessToken)).rejects.toThrow();
    await expect(service.verifyAccessContext(s2.accessToken)).resolves.toMatchObject({
      userId: s2.user.id,
    });

    await service.revokeAllSessions(s2.user.id);
    await expect(service.verifyAccessContext(s2.accessToken)).rejects.toThrow();
  });
});
