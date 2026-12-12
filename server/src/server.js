const { once } = require('node:events');
const { loadEnv } = require('./config/env');
const { connectDatabase, disconnectDatabase } = require('./config/database');

async function startServer(app) {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);

  const server = app.listen(env.PORT);
  try {
    await once(server, 'listening');
  } catch {
    await disconnectDatabase();
    throw new Error(`Could not listen on port ${env.PORT}.`);
  }
  console.log(`Eventra API listening on port ${env.PORT}`);
}

module.exports = { startServer };
