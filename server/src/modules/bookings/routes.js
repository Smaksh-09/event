const { z } = require('zod');
const { ok, validate, idParams, pagination } = require('../../lib/http');
const service = require('./service');

const quantity = z
  .object({ tickets: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) })
  .strict();

function bookingRoutes(router, auth, clock) {
  const id = validate('params', idParams);
  router.post(
    '/events/:id/book',
    auth,
    id,
    validate('body', quantity),
    async (req, res) =>
      ok(
        res,
        await service.book(
          req.models,
          req.input.params.id,
          req.userId,
          req.input.body.tickets,
          clock,
        ),
        201,
      ),
  );
  router.get(
    '/bookings/me',
    auth,
    validate('query', pagination.strict()),
    async (req, res) => {
      const result = await service.history(
        req.models.Booking,
        req.userId,
        req.input.query,
      );
      return ok(res, result.data, 200, result.meta);
    },
  );
  router.post('/bookings/:id/cancel', auth, id, async (req, res) =>
    ok(
      res,
      await service.cancel(req.models, req.input.params.id, req.userId, clock),
    ),
  );
}

module.exports = { bookingRoutes };
