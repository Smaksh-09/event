const { ApiError, ok, validate } = require('../../lib/http');
const auth = require('./service');

function authRoutes(router, loadModels, limiter) {
  router.post(
    '/auth/register',
    limiter,
    validate('body', auth.registration),
    loadModels,
    async (req, res) => {
      const user = await auth.register(req.models.User, req.input.body);
      auth.setSession(res, user, req.config);
      return ok(res, auth.publicUser(user), 201);
    },
  );
  router.post(
    '/auth/login',
    limiter,
    validate('body', auth.credentials),
    loadModels,
    async (req, res) => {
      const user = await auth.login(req.models.User, req.input.body);
      auth.setSession(res, user, req.config);
      return ok(res, auth.publicUser(user));
    },
  );
  router.post('/auth/logout', (req, res) => {
    auth.clearSession(res, req.config);
    return ok(res, { signedOut: true });
  });
  router.get('/auth/me', authenticate(loadModels), (req, res) =>
    ok(res, auth.publicUser(req.user)),
  );
}

function authenticate(loadModels) {
  return [
    (req, _res, next) => {
      req.userId = auth.verifiedSubject(req);
      next();
    },
    loadModels,
    async (req, _res, next) => {
      req.user = await req.models.User.findById(req.userId).lean();
      if (!req.user)
        throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required');
      next();
    },
  ];
}

function requireAdmin(req, _res, next) {
  if (req.user.role !== 'ADMIN')
    throw new ApiError(403, 'FORBIDDEN', 'Administrator access required');
  next();
}

module.exports = { authRoutes, authenticate, requireAdmin };
