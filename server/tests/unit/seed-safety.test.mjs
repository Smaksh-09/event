import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

it('refuses production seeding before trying to connect', () => {
  const result = spawnSync(process.execPath, ['scripts/seed.js'], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    encoding: 'utf8',
    timeout: 10_000,
    env: { ...process.env, NODE_ENV: 'production' },
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Seeding is allowed only in development.');
}, 15_000);
