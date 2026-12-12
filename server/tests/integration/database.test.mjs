import mongoose from 'mongoose';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { fixedClock } from '../fixtures/clock.mjs';
import { clearTestDatabase, useTestDatabase } from '../setup/database.mjs';

const database = useTestDatabase((connection) => ({
  Probe: connection.model(
    'Probe',
    new mongoose.Schema({ key: { type: String, unique: true }, savedAt: Date }),
  ),
}));

it('rolls back an aborted write and exposes a committed write through Supertest', async () => {
  const {
    connection,
    models: { Probe },
  } = database;
  const app = createApp();
  const now = fixedClock('2030-01-01T00:00:00.000Z');
  app.get('/probe', async (_req, res) => {
    const records = await Probe.find().select('key savedAt -_id').lean();
    res.json(records);
  });

  await expect(
    connection.transaction(async (session) => {
      await Probe.create([{ key: 'aborted', savedAt: now() }], { session });
      throw new Error('abort probe');
    }),
  ).rejects.toThrow('abort probe');
  await request(app).get('/probe').expect(200, []);

  await connection.transaction(async (session) => {
    await Probe.create([{ key: 'committed', savedAt: now() }], { session });
  });
  await request(app)
    .get('/probe')
    .expect(200, [{ key: 'committed', savedAt: now().toISOString() }]);
});

it('clears fixture data while preserving unique indexes', async () => {
  const {
    connection,
    models: { Probe },
  } = database;
  await Probe.create({ key: 'example' });
  await clearTestDatabase(connection, connection.name);
  expect(await Probe.countDocuments()).toBe(0);

  await Probe.create({ key: 'example' });
  await expect(Probe.create({ key: 'example' })).rejects.toMatchObject({
    code: 11000,
  });
});
