const { ConfigurationError, loadEnv } = require('../src/config/env');
const {
  connectDatabase,
  disconnectDatabase,
} = require('../src/config/database');
const { initializeModels } = require('../src/config/models');
const { credentials, hashPassword } = require('../src/modules/auth/service');

class SeedError extends Error {}

function seedCredentials(prefix) {
  const parsed = credentials.safeParse({
    email: process.env[`SEED_${prefix}_EMAIL`],
    password: process.env[`SEED_${prefix}_PASSWORD`],
  });
  if (!parsed.success)
    throw new SeedError(
      `Set valid SEED_${prefix}_EMAIL and SEED_${prefix}_PASSWORD values.`,
    );
  return parsed.data;
}

async function provisionUser(User, { email, password }, role, name) {
  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== role)
      throw new SeedError(
        'A seed account already exists with a different role.',
      );
    return existing;
  }
  const passwordHash = await hashPassword(password);
  return User.create({ email, name, role, passwordHash });
}

async function seedEvents(Event, admin) {
  const events = [
    {
      eventCode: 'DEMO-JAZZ',
      name: 'Evening Jazz at the Town Hall',
      venue: 'Town Hall',
      category: 'concert',
      days: 7,
      seats: 80,
      price: 60_000,
    },
    {
      eventCode: 'DEMO-TECH',
      name: 'Community Tech Conference',
      venue: 'Riverside Centre',
      category: 'conference',
      days: 14,
      seats: 150,
      price: 120_000,
    },
    {
      eventCode: 'DEMO-PLAY',
      name: 'One Night at the Theatre',
      venue: 'Studio Theatre',
      category: 'theatre',
      days: 21,
      seats: 45,
      price: 85_000,
    },
  ];
  const now = Date.now();
  for (const {
    eventCode,
    name,
    venue,
    category,
    days,
    seats,
    price,
  } of events) {
    await Event.updateOne(
      { eventCode },
      {
        $setOnInsert: {
          eventCode,
          name,
          venue,
          category,
          startsAt: new Date(now + days * 86_400_000),
          ticketPriceMinor: price,
          totalSeats: seats,
          availableSeats: seats,
          createdBy: admin._id,
          createdAt: new Date(now),
          updatedAt: new Date(now),
        },
      },
      { upsert: true, timestamps: false },
    );
  }
}

async function run() {
  if (process.env.NODE_ENV === 'production')
    throw new SeedError('Seeding is allowed only in development.');
  const config = loadEnv();
  if (config.NODE_ENV !== 'development')
    throw new SeedError('Seeding is allowed only in development.');
  const adminOnly = process.argv.includes('--admin-only');
  const adminCredentials = seedCredentials('ADMIN');
  const attendeeCredentials = adminOnly ? null : seedCredentials('USER');
  if (adminCredentials.email === attendeeCredentials?.email) {
    throw new SeedError(
      'Use different email addresses for seed admin and attendee accounts.',
    );
  }

  const connection = await connectDatabase(config.MONGODB_URI);
  try {
    if (!/^eventra_(dev|demo)(_[a-z0-9]+)?$/.test(connection.name)) {
      throw new SeedError(
        'Refusing to seed outside an eventra_dev or eventra_demo database.',
      );
    }
    const { User, Event } = await initializeModels(connection);
    const admin = await provisionUser(
      User,
      adminCredentials,
      'ADMIN',
      'Demo Admin',
    );
    if (!adminOnly) {
      await provisionUser(User, attendeeCredentials, 'USER', 'Demo Attendee');
      await seedEvents(Event, admin);
    }
    console.log(
      adminOnly
        ? 'Demo administrator provisioned.'
        : 'Demo accounts and events are ready.',
    );
  } finally {
    await disconnectDatabase();
  }
}

run().catch((error) => {
  console.error(
    error instanceof SeedError || error instanceof ConfigurationError
      ? error.message
      : 'Seeding failed. Check the development database configuration and permissions.',
  );
  process.exitCode = 1;
});
