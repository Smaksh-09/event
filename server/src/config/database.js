const mongoose = require('mongoose');
const { loadEnv } = require('./env');

let connecting;

function connectDatabase(uri) {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(mongoose.connection);
  }
  if (!connecting) {
    connecting = mongoose
      .connect(uri, { serverSelectionTimeoutMS: 5000, maxPoolSize: 5 })
      .then(() => mongoose.connection)
      .catch(() => {
        throw new Error(
          'Could not connect to MongoDB. Check the server database configuration.',
        );
      })
      .finally(() => {
        connecting = undefined;
      });
  }
  return connecting;
}

async function pingDatabase() {
  const connection =
    mongoose.connection.readyState === 1
      ? mongoose.connection
      : await connectDatabase(loadEnv().MONGODB_URI);
  await connection.db.command({ ping: 1 }, { timeoutMS: 5000 });
}

async function disconnectDatabase() {
  await mongoose.connection.close();
}

module.exports = { connectDatabase, disconnectDatabase, pingDatabase };
