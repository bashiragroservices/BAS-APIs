import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAuthRouter } from '../../src/core/auth/auth.routes.js';
import { AuthService } from '../../src/core/auth/auth.service.js';
import type { StoredUser } from '../../src/core/auth/auth.types.js';
import { hashPassword } from '../../src/core/auth/password.js';
import { errorHandler } from '../../src/core/middleware/errorHandler.js';
import { InMemoryAuthRepository } from '../fixtures/inMemoryAuthRepository.js';

describe('Auth HTTP endpoints integration', () => {
  let app: express.Express;

  beforeEach(async () => {
    const repo = new InMemoryAuthRepository();
    const passwordHash = await hashPassword('BashirOwner!2026');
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

    const authService = new AuthService(repo, {
      jwtAccessSecret: 'integration-test-secret-minimum-32-chars',
      jwtAccessTtl: '15m',
      jwtRefreshTtlHours: 24,
      sessionInactivityMinutes: 120,
      sessionMaxLifetimeDays: 7,
    });

    app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use('/api/v1/auth', createAuthRouter(authService));
    app.use(errorHandler);
  });

  it('rejects invalid credentials cleanly without leaking internal errors', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      identity: 'hamid@bashiragro.pk',
      password: 'WrongPassword123!',
      rememberMe: false,
    });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('supports login, HttpOnly cookies, /me lookup, refresh rotation, reuse detection, and logout', async () => {
    const agent = request.agent(app);

    const loginRes = await agent.post('/api/v1/auth/login').send({
      identity: 'hamid@bashiragro.pk',
      password: 'BashirOwner!2026',
      rememberMe: false,
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('Owner');
    expect(typeof loginRes.body.accessToken).toBe('string');

    const cookiesHeader = loginRes.headers['set-cookie'];
    expect(Array.isArray(cookiesHeader)).toBe(true);
    const cookieText = (cookiesHeader as string[]).join(';');
    expect(cookieText).toContain('ba_refresh_token=');
    expect(cookieText).toContain('HttpOnly');

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.identity).toBe('hamid@bashiragro.pk');

    const refreshRes = await agent.post('/api/v1/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).not.toBe(loginRes.body.accessToken);

    // Replaying the initial refresh cookie must fail due to reuse detection
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookiesHeader as string[]);
    expect(replayRes.status).toBe(401);

    const logoutRes = await agent.post('/api/v1/auth/logout');
    expect(logoutRes.status).toBe(204);

    const postLogoutMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshRes.body.accessToken}`);
    expect(postLogoutMe.status).toBe(401);
  });
});
