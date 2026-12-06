import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../../src/core/middleware/errorHandler.js';
import {
  createIdempotencyMiddleware,
  type IdempotencyStore,
  type StoredIdempotencyRecord,
} from '../../src/core/middleware/idempotency.js';

class InMemoryIdempotencyStore implements IdempotencyStore {
  public readonly map = new Map<string, StoredIdempotencyRecord>();

  async findValid(
    key: string,
    userId: string,
    now: Date,
  ): Promise<StoredIdempotencyRecord | null> {
    const rec = this.map.get(key);
    if (!rec || rec.userId !== userId || rec.expiresAt <= now) {
      return null;
    }
    return rec;
  }

  async save(record: StoredIdempotencyRecord): Promise<void> {
    this.map.set(record.key, record);
  }
}

describe('Idempotency middleware', () => {
  it('replays identical responses and rejects key reuse with altered payload', async () => {
    const store = new InMemoryIdempotencyStore();
    let executionCount = 0;

    const app = express();
    app.use(express.json());
    app.use((_req, res, next) => {
      (res.locals as Record<string, unknown>)['authContext'] = {
        userId: 'owner-1',
        sessionId: 'sess-1',
        role: 'Owner',
      };
      next();
    });

    app.post(
      '/api/v1/purchases',
      createIdempotencyMiddleware({ required: false, store }),
      (_req, res) => {
        executionCount += 1;
        res.status(201).json({ id: `PUR-${String(executionCount).padStart(4, '0')}` });
      },
    );
    app.use(errorHandler);

    const first = await request(app)
      .post('/api/v1/purchases')
      .set('Idempotency-Key', 'idem-key-0001')
      .send({ amount: 5000 });
    expect(first.status).toBe(201);
    expect(first.body.id).toBe('PUR-0001');

    const replay = await request(app)
      .post('/api/v1/purchases')
      .set('Idempotency-Key', 'idem-key-0001')
      .send({ amount: 5000 });
    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe('PUR-0001');
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(executionCount).toBe(1);

    const conflict = await request(app)
      .post('/api/v1/purchases')
      .set('Idempotency-Key', 'idem-key-0001')
      .send({ amount: 9999 });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('CONFLICT');
  });
});
