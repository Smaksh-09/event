const { ok, validate, idParams } = require('../../lib/http');
const { requireAdmin } = require('../auth/routes');
const schema = require('./schema');
const service = require('./service');

function eventRoutes(router, auth, clock) {
  const id = validate('params', idParams);
  const listing = (path, query, admin = false) => {
    router.get(
      path,
      auth,
      ...(admin ? [requireAdmin] : []),
      validate('query', query),
      async (req, res) => {
        const result = await service.listEvents(
          req.models.Event,
          req.input.query,
          clock(),
          admin,
        );
        return ok(res, result.data, 200, result.meta);
      },
    );
  };
  listing('/events', schema.sorting);
  listing('/events/search', schema.search);
  listing('/admin/events', schema.sorting, true);
  router.get('/events/:id', auth, id, async (req, res) =>
    ok(res, await service.getEvent(req.models.Event, req.input.params.id)),
  );
  router.post(
    '/events',
    auth,
    requireAdmin,
    validate('body', schema.create),
    async (req, res) =>
      ok(
        res,
        await service.createEvent(
          req.models.Event,
          req.input.body,
          req.userId,
          clock(),
        ),
        201,
      ),
  );
  router.put(
    '/events/:id',
    auth,
    requireAdmin,
    id,
    validate('body', schema.edit),
    async (req, res) =>
      ok(
        res,
        await service.updateEvent(
          req.models.Event,
          req.input.params.id,
          req.input.body,
          clock(),
        ),
      ),
  );
  router.delete('/events/:id', auth, requireAdmin, id, async (req, res) =>
    ok(
      res,
      await service.deleteEvent(req.models.Event, req.input.params.id, clock()),
    ),
  );
  router.post(
    '/events/:id/add-seats',
    auth,
    requireAdmin,
    id,
    validate('body', schema.addSeats),
    async (req, res) =>
      ok(
        res,
        await service.addSeats(
          req.models.Event,
          req.input.params.id,
          req.input.body.seats,
          clock(),
        ),
      ),
  );
}

module.exports = { eventRoutes };
