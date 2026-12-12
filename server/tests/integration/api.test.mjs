import request from 'supertest';
import jwt from 'jsonwebtoken';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { useTestDatabase } from '../setup/database.mjs';

const origin = 'http://localhost:5173';
const config = {
  CLIENT_ORIGIN: origin,
  JWT_SECRET: 'isolated-api-test-secret-at-least-32-bytes',
  NODE_ENV: 'test',
};
const database = useTestDatabase(() => ({}));
const now = new Date('2030-01-01T00:00:00Z');
const app = createApp({
  getConfig: () => config,
  getDatabase: async () => database.connection,
  clock: () => new Date(now),
  logging: false,
});
const api = request(app);
const credentials = { email: 'guest@example.test', password: 'long-password' };
const details = {
  eventCode: 'jazz-1',
  name: 'Jazz [Live]',
  venue: 'Town Hall',
  category: 'concert',
  startsAt: '2030-02-01T00:00:00Z',
  totalSeats: 10,
  ticketPriceMinor: 2500,
};
const send = (method, path, cookie) => {
  const req = api[method](`/api${path}`).set('Origin', origin);
  return cookie ? req.set('Cookie', cookie) : req;
};

it('clears the HttpOnly session cookie on sign out', async () => {
  const user = await register();
  const response = await send('post', '/auth/logout', user.cookie).expect(200);
  expect(response.headers['set-cookie'][0]).toMatch(
    /eventra_token=; Path=\/api; Expires=.*HttpOnly; SameSite=Lax/i,
  );
  expect(response.body.data).toEqual({ signedOut: true });
});

it('keeps authentication rate limits separate for Vercel client IPs', async () => {
  vi.stubEnv('VERCEL', '1');
  try {
    const proxyApi = request(
      createApp({ getConfig: () => config, logging: false }),
    );
    const login = (ip) =>
      proxyApi
        .post('/api/auth/login')
        .set('Origin', origin)
        .set('X-Forwarded-For', ip)
        .send({});
    for (let index = 0; index < 30; index++)
      await login('192.0.2.1').expect(400);
    await login('192.0.2.1').expect(429);
    await login('192.0.2.2').expect(400);
  } finally {
    vi.unstubAllEnvs();
  }
});

async function register(data = credentials) {
  const response = await send('post', '/auth/register')
    .send({ name: 'Guest', ...data })
    .expect(201);
  return {
    ...response.body.data,
    cookie: response.headers['set-cookie'][0].split(';')[0],
    header: response.headers['set-cookie'][0],
  };
}

async function admin() {
  const user = await register({ ...credentials, email: 'admin@example.test' });
  await database.connection.models.User.updateOne(
    { _id: user.id },
    { role: 'ADMIN' },
  );
  return user;
}

async function createEvent(user, overrides = {}) {
  return (
    await send('post', '/events', user.cookie)
      .send({ ...details, ...overrides })
      .expect(201)
  ).body.data;
}

it('returns safe JSON errors for missing routes and malformed bodies', async () => {
  const missing = await send('get', '/missing').expect(404);
  expect(missing.body).toEqual({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Route not found' },
    requestId: missing.headers['x-request-id'],
  });
  const malformed = await send('post', '/auth/register')
    .type('json')
    .send('{"password":"secret",')
    .expect(400);
  expect(malformed.body.error.code).toBe('INVALID_JSON');
  expect(malformed.text).not.toContain('secret');
});

it('registers and signs in, sets the session cookie, validates origin and prevents escalation', async () => {
  await send('post', '/auth/register')
    .send({ ...credentials, name: 'Guest', role: 'ADMIN' })
    .expect(400);
  await api
    .post('/api/auth/register')
    .set('Origin', 'https://untrusted.example')
    .send({ ...credentials, name: 'Guest' })
    .expect(403);
  const user = await register({ ...credentials, email: 'GUEST@EXAMPLE.TEST' });
  expect(user).toMatchObject({ email: credentials.email, role: 'USER' });
  expect(user.header).toMatch(/HttpOnly/i);
  expect(user.header).toMatch(/SameSite=Lax/i);
  expect(user.header).toMatch(/Path=\/api/i);
  const stored = await database.connection.models.User.findById(user.id).select(
    '+passwordHash',
  );
  expect(stored.passwordHash).not.toBe(credentials.password);
  await send('post', '/auth/register')
    .send({ ...credentials, name: 'Duplicate' })
    .expect(409);
  await send('post', '/auth/login')
    .send({ ...credentials, password: 'wrong-password' })
    .expect(401);
  const login = await send('post', '/auth/login')
    .send(credentials)
    .expect('Access-Control-Allow-Origin', origin)
    .expect(200);
  expect(login.body.data).toEqual({
    id: user.id,
    name: 'Guest',
    email: credentials.email,
    role: 'USER',
  });
  await send('get', '/auth/me').expect(401);
  await send('get', '/auth/me', 'eventra_token=garbage').expect(401);
  await send('get', '/auth/me', user.cookie).expect(200);
  await send('post', '/events', user.cookie).send(details).expect(403);
});

it('creates and searches events with bounds, strict inputs, and admin policies', async () => {
  const staff = await admin();
  const event = await createEvent(staff);
  expect(event).toMatchObject({ eventCode: 'JAZZ-1', availableSeats: 10 });
  const other = await createEvent(staff, {
    eventCode: 'OTHER',
    name: 'Sport',
    category: 'sports',
  });
  await send('post', '/events', staff.cookie)
    .send({ ...details, eventCode: 'JAZZ-1' })
    .expect(409);
  await send('put', `/events/${other.id}`, staff.cookie)
    .send({ eventCode: 'jazz-1' })
    .expect(409);
  await send('put', `/events/${event.id}`, staff.cookie)
    .send({ availableSeats: 5 })
    .expect(400);
  await send('get', '/events/bad', staff.cookie).expect(400);
  await send('get', '/events?limit=51', staff.cookie).expect(400);
  const result = await send(
    'get',
    '/events/search?name=%5B&category=concert&minPriceMinor=2000',
    staff.cookie,
  ).expect(200);
  expect(result.body.data.map((item) => item.id)).toEqual([event.id]);
  expect(result.body.meta).toEqual({
    page: 1,
    limit: 20,
    total: 1,
    totalPages: 1,
  });
  await send('post', `/events/${event.id}/add-seats`, staff.cookie)
    .send({ seats: 0 })
    .expect(400);
  await send('post', `/events/${event.id}/add-seats`, staff.cookie)
    .send({ seats: 2 })
    .expect(200);
  await send('get', '/admin/events', staff.cookie).expect(200);
  await send('delete', `/events/${other.id}`, staff.cookie).expect(200);
  await send('get', `/events/${other.id}`, staff.cookie).expect(404);
});

it('books exactly ten of twenty concurrent requests and restores seats only once', async () => {
  const staff = await admin();
  const member = await register();
  const event = await createEvent(staff);
  const eventPath = `/events/${event.id}`;
  const responses = await Promise.all(
    Array.from({ length: 20 }, () =>
      send('post', `${eventPath}/book`, member.cookie).send({ tickets: 1 }),
    ),
  );
  expect(responses.map((response) => response.status).sort()).toEqual([
    ...Array(10).fill(201),
    ...Array(10).fill(409),
  ]);
  const booking = responses.find((response) => response.status === 201).body
    .data;
  expect(booking).toMatchObject({
    totalPriceMinor: 2500,
    status: 'CONFIRMED',
    currency: 'INR',
  });
  expect(
    (await send('get', eventPath, member.cookie)).body.data.availableSeats,
  ).toBe(0);
  await send('put', eventPath, staff.cookie)
    .send({ venue: 'New venue' })
    .expect(409);
  await send('delete', eventPath, staff.cookie).expect(409);
  await send('put', eventPath, staff.cookie)
    .send({ ticketPriceMinor: 4000 })
    .expect(200);
  const path = `/bookings/${booking.id}/cancel`;
  await send('post', path, staff.cookie).expect(403);
  const cancelled = await Promise.all([
    send('post', path, member.cookie),
    send('post', path, member.cookie),
  ]);
  expect(cancelled.map((response) => response.status).sort()).toEqual([
    200, 409,
  ]);
  const history = await send('get', '/bookings/me', member.cookie).expect(200);
  expect(history.body.data).toHaveLength(10);
  expect(
    history.body.data.find((item) => item.id === booking.id),
  ).toMatchObject({
    status: 'CANCELLED',
    totalPriceMinor: 2500,
  });
  expect(
    (await send('get', eventPath, member.cookie)).body.data.availableSeats,
  ).toBe(1);
});

it('rejects expired or mis-signed sessions and cross-origin mutations', async () => {
  const member = await register();
  for (const [secret, expiresIn] of [
    [config.JWT_SECRET, -1],
    ['wrong-signing-key', 3600],
  ]) {
    const token = jwt.sign({ purpose: 'eventra-access' }, secret, {
      subject: member.id,
      expiresIn,
    });
    await send('get', '/auth/me', `eventra_token=${token}`).expect(401);
  }
  await api
    .options('/api/auth/login')
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'POST')
    .expect('Access-Control-Allow-Credentials', 'true')
    .expect(204);
  const denied = await api
    .post('/api/events')
    .set('Cookie', member.cookie)
    .set('Origin', 'https://untrusted.example')
    .send(details)
    .expect(403);
  expect(denied.headers['access-control-allow-origin']).toBeUndefined();
});

it('rolls back inventory changes when either booking or cancellation cannot finish', async () => {
  const staff = await admin();
  const member = await register();
  const event = await createEvent(staff);
  const path = `/events/${event.id}`;
  const { Booking, Event } = database.connection.models;
  const failedInsert = vi
    .spyOn(Booking, 'create')
    .mockRejectedValueOnce(new Error('private write failure'));
  try {
    const failure = await send('post', `${path}/book`, member.cookie)
      .send({ tickets: 2 })
      .expect(500);
    expect(failure.body.error.code).toBe('INTERNAL_ERROR');
    expect(failure.text).not.toContain('private write failure');
  } finally {
    failedInsert.mockRestore();
  }
  expect((await Event.findById(event.id)).availableSeats).toBe(10);
  expect(await Booking.countDocuments()).toBe(0);

  const booked = await send('post', `${path}/book`, member.cookie)
    .send({ tickets: 2 })
    .expect(201);
  const bookingId = booked.body.data.id;
  const failedRestore = vi
    .spyOn(Event, 'updateOne')
    .mockResolvedValueOnce({ modifiedCount: 0 });
  try {
    await send('post', `/bookings/${bookingId}/cancel`, member.cookie).expect(
      409,
    );
  } finally {
    failedRestore.mockRestore();
  }
  expect((await Booking.findById(bookingId)).status).toBe('CONFIRMED');
  expect((await Event.findById(event.id)).availableSeats).toBe(8);
});

it('keeps inventory consistent during admin and booking races', async () => {
  const staff = await admin();
  const member = await register();
  const event = await createEvent(staff);
  const path = `/events/${event.id}`;
  const [booked, added] = await Promise.all([
    send('post', `${path}/book`, member.cookie).send({ tickets: 2 }),
    send('post', `${path}/add-seats`, staff.cookie).send({ seats: 3 }),
  ]);
  expect([booked.status, added.status]).toEqual([201, 200]);
  const detail = await send('get', path, member.cookie).expect(200);
  expect(detail.body.data).toMatchObject({
    totalSeats: 13,
    availableSeats: 11,
  });
  await send('post', `${path}/add-seats`, staff.cookie)
    .send({ seats: 1_000_000 })
    .expect(409);

  const other = await createEvent(staff, { eventCode: 'RACE-DELETE' });
  const [bookedOther, deleted] = await Promise.all([
    send('post', `/events/${other.id}/book`, member.cookie).send({
      tickets: 1,
    }),
    send('delete', `/events/${other.id}`, staff.cookie),
  ]);
  expect([
    [201, 409],
    [404, 200],
  ]).toContainEqual([bookedOther.status, deleted.status]);
  const stored = await database.connection.models.Event.findById(other.id);
  const count = await database.connection.models.Booking.countDocuments({
    eventId: other.id,
    status: 'CONFIRMED',
  });
  expect(count).toBe(stored.deletedAt ? 0 : 1);
});

it('enforces start-time boundaries, ticket validation, and history ownership', async () => {
  const staff = await admin();
  const member = await register();
  const event = await createEvent(staff);
  const book = `/events/${event.id}/book`;
  for (const input of [
    {},
    { tickets: '1' },
    { tickets: 0 },
    { tickets: -1 },
    { tickets: 1.5 },
  ]) {
    await send('post', book, member.cookie).send(input).expect(400);
  }
  await send('post', book, member.cookie).send({ tickets: 11 }).expect(409);
  const booked = await send('post', book, member.cookie)
    .send({ tickets: 10 })
    .expect(201);
  const empty = await send('get', '/bookings/me', staff.cookie).expect(200);
  expect(empty.body.data).toEqual([]);
  const soldOut = await send('get', '/events', member.cookie).expect(200);
  expect(soldOut.body.data[0].availableSeats).toBe(0);

  await database.connection.models.Event.updateOne(
    { _id: event.id },
    { startsAt: now },
  );
  await send('post', book, member.cookie).send({ tickets: 1 }).expect(409);
  await send(
    'post',
    `/bookings/${booked.body.data.id}/cancel`,
    member.cookie,
  ).expect(409);
  expect((await send('get', '/events', member.cookie)).body.data).toEqual([]);
  expect(
    (await send('get', '/admin/events', staff.cookie)).body.data,
  ).toHaveLength(1);
});
