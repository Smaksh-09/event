import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('rejects invalid environment before starting the server', () => {
  const result = spawnSync(process.execPath, ['start.js'], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    encoding: 'utf8',
    timeout: 10_000,
    env: { ...process.env, MONGODB_URI: '', JWT_SECRET: '', PORT: 'invalid' },
  });

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(
    /Invalid environment.*MONGODB_URI.*JWT_SECRET.*PORT/s,
  );
}, 15_000);
