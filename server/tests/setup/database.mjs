import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { afterAll, beforeAll, beforeEach } from 'vitest';

const downloadDir = fileURLToPath(
  new URL('../../../node_modules/.cache/mongodb-binaries/', import.meta.url),
);

export async function clearTestDatabase(connection, expectedName) {
  const { db } = connection;
  if (
    !/^eventra_test_[a-z0-9]+$/.test(expectedName) ||
    db?.databaseName !== expectedName
  ) {
    throw new Error('Refusing to clear a database outside this test suite.');
  }

  // Delete documents while keeping collection indexes for subsequent tests.
  const collections = await db
    .listCollections({ type: 'collection' })
    .toArray();
  for (const { name } of collections) {
    await db.collection(name).deleteMany({});
  }
}

export function useTestDatabase(registerModels) {
  const name = `eventra_test_${randomUUID().replaceAll('-', '')}`;
  const database = {};
  let replicaSet;

  beforeAll(async () => {
    replicaSet = await MongoMemoryReplSet.create({
      binary: { downloadDir },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    database.uri = replicaSet.getUri(name);
    database.connection = mongoose.createConnection(database.uri);
    await database.connection.asPromise();
    database.models = registerModels(database.connection);
    await Promise.all(
      Object.values(database.models).map((model) => model.init()),
    );
  }, 240_000);

  beforeEach(async () => {
    await clearTestDatabase(database.connection, name);
  });

  afterAll(async () => {
    try {
      await database.connection?.close();
    } finally {
      await replicaSet?.stop();
    }
  }, 30_000);

  return database;
}
