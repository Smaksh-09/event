import { expect, it, vi } from 'vitest';
import { clearTestDatabase } from '../setup/database.mjs';

it.each([
  ['eventra_production', 'eventra_test_123'],
  ['eventra_production', 'eventra_production'],
  ['eventra_test_other', 'eventra_test_123'],
])('refuses to clear %s using expected database %s', async (name, expected) => {
  const listCollections = vi.fn();
  const connection = { db: { databaseName: name, listCollections } };

  await expect(clearTestDatabase(connection, expected)).rejects.toThrow(
    /Refusing/,
  );
  expect(listCollections).not.toHaveBeenCalled();
});
