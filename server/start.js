const app = require('./index');
const { startServer } = require('./src/server');

startServer(app).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
