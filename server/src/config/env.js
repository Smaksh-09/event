const { resolve } = require('node:path');
const dotenv = require('dotenv');
const { z } = require('zod');

class ConfigurationError extends Error {}

const schema = z.object({
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/\S+$/),
  JWT_SECRET: z
    .string()
    .refine((value) => Buffer.byteLength(value.trim()) >= 32),
  CLIENT_ORIGIN: z
    .string()
    .url()
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          ['http:', 'https:'].includes(url.protocol) && url.origin === value
        );
      } catch {
        return false;
      }
    }),
  PORT: z
    .string()
    .regex(/^\d+$/)
    .default('3000')
    .pipe(z.coerce.number().int().min(1).max(65535)),
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
});

function loadEnv() {
  const { error } = dotenv.config({
    path: resolve(__dirname, '../../.env'),
    quiet: true,
  });
  if (error && error.code !== 'ENOENT') {
    throw new ConfigurationError('Could not read server environment file.');
  }

  const result = schema.safeParse(process.env);
  if (!result.success) {
    const fields = result.error.issues
      .map(({ path }) => path.join('.'))
      .join(', ');
    throw new ConfigurationError(`Invalid environment. Check: ${fields}.`);
  }
  return result.data;
}

module.exports = { ConfigurationError, loadEnv };
