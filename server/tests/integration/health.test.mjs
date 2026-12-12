import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';
import app from '../../index.js';
import { createApp } from '../../src/app.js';
import { disconnectDatabase } from '../../src/config/database.js';
import { useTestDatabase } from '../setup/database.mjs';

const database = useTestDatabase(() => ({}));

function configureEnvironment(uri) {
  vi.stubEnv('MONGODB_URI', uri);
  vi.stubEnv('JWT_SECRET', 'test-secret-only-for-the-health-suite');
  vi.stubEnv('CLIENT_ORIGIN', 'http://localhost:5173');
  vi.stubEnv('PORT', '3000');
}

afterEach(async () => {
  try {
    await disconnectDatabase();
  } finally {
    vi.unstubAllEnvs();
  }
});

it('reports readiness after the deployed app connects to and pings MongoDB', async () => {
  configureEnvironment(database.uri);

  await request(app)
    .get('/api/health')
    .expect('Cache-Control', 'no-store')
    .expect(200, {
      success: true,
      data: { status: 'ok', mongodb: 'up' },
      meta: {},
    });
});

it('reports invalid deployment configuration', async () => {
  configureEnvironment('');
  const response = await request(app).get('/api/health').expect(503);
  expect(response.body.error.code).toBe('CONFIGURATION_INVALID');
});

it('reports a failed MongoDB connection and can retry on the next request', async () => {
  configureEnvironment('mongodb://127.0.0.1:1/eventra_test_unavailable');
  const response = await request(app).get('/api/health').expect(503);
  expect(response.body.error.code).toBe('DATABASE_UNAVAILABLE');

  vi.stubEnv('MONGODB_URI', database.uri);
  await request(app).get('/api/health').expect(200);
}, 15_000);

it('reports 503 without exposing the database error', async () => {
  const app = createApp({
    checkDatabase: async () => {
      throw new Error('private connection details');
    },
  });

  const response = await request(app).get('/api/health').expect(503);
  expect(response.body).toEqual({
    success: false,
    error: { code: 'DATABASE_UNAVAILABLE', message: 'MongoDB is unavailable' },
    requestId: expect.any(String),
  });
});
