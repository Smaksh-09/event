const schemas = {
  User: require('../modules/auth/model'),
  Event: require('../modules/events/model'),
  Booking: require('../modules/bookings/model'),
};
const initialized = new WeakMap();

function initializeModels(connection) {
  if (!initialized.has(connection)) {
    const models = Object.fromEntries(
      Object.entries(schemas).map(([name, schema]) => [
        name,
        connection.models[name] ?? connection.model(name, schema),
      ]),
    );
    const pending = Promise.all(
      Object.values(models).map((model) => model.init()),
    )
      .then(() => models)
      .catch((error) => {
        initialized.delete(connection);
        throw error;
      });
    initialized.set(connection, pending);
  }
  return initialized.get(connection);
}

module.exports = { initializeModels };
