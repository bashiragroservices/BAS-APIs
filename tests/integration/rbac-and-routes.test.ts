import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

describe('Protected routes & API security boundary', () => {
  const app = createApp();

  const protectedEndpoints: { method: 'get' | 'post' | 'put' | 'patch'; path: string }[] = [
    { method: 'get', path: '/api/v1/auth/me' },
    { method: 'get', path: '/api/v1/dashboard' },
    { method: 'get', path: '/api/v1/notifications' },
    { method: 'get', path: '/api/v1/stock/products' },
    { method: 'get', path: '/api/v1/purchases' },
    { method: 'post', path: '/api/v1/purchases' },
    { method: 'get', path: '/api/v1/sales' },
    { method: 'get', path: '/api/v1/khata/customers' },
    { method: 'get', path: '/api/v1/khata/suppliers' },
    { method: 'get', path: '/api/v1/aarat/farmers' },
    { method: 'get', path: '/api/v1/aarat/farmers/advances' },
    { method: 'get', path: '/api/v1/aarat/commodities' },
    { method: 'get', path: '/api/v1/aarat/purchases' },
    { method: 'get', path: '/api/v1/aarat/sales' },
    { method: 'get', path: '/api/v1/payroll/employees' },
    { method: 'get', path: '/api/v1/branches' },
    { method: 'get', path: '/api/v1/branches/stock-availability' },
    { method: 'post', path: '/api/v1/attachments/upload-url' },
  ];

  it.each(protectedEndpoints)(
    'blocks unauthenticated $method $path with 401 UNAUTHORIZED',
    async ({ method, path }) => {
      const res = await request(app)[method](path);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    },
  );

  it('returns 404 JSON envelope without stack trace on unknown routes', async () => {
    const res = await request(app).get('/api/v1/nonexistent-endpoint');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.stack).toBeUndefined();
  });
});
