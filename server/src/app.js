const { randomUUID } = require('node:crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');
const { rateLimit } = require('express-rate-limit');
const { connectDatabase, pingDatabase } = require('./config/database');
const { ConfigurationError, loadEnv } = require('./config/env');
const { initializeModels } = require('./config/models');
const { ApiError, ok } = require('./lib/http');
const { authRoutes, authenticate } = require('./modules/auth/routes');
const { eventRoutes } = require('./modules/events/routes');
const { bookingRoutes } = require('./modules/bookings/routes');

function databaseUnavailable() {
  return new ApiError(503, 'DATABASE_UNAVAILABLE', 'MongoDB is unavailable');
}

function errorResponse(error) {
  if (error instanceof ApiError) return error;
  if (error instanceof ConfigurationError) {
    return new ApiError(
      503,
      'CONFIGURATION_INVALID',
      'API configuration is invalid',
    );
  }
  if (error.type === 'entity.parse.failed')
    return new ApiError(400, 'INVALID_JSON', 'Malformed JSON');
  if (error.type === 'entity.too.large')
    return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  if (error.status === 415)
    return new ApiError(
      415,
      'UNSUPPORTED_CONTENT',
      'Unsupported content encoding',
    );
  if (error instanceof URIError || error.status === 400)
    return new ApiError(400, 'INVALID_INPUT', 'Malformed request');
  if (
    /^(Mongo(Network|ServerSelection|OperationTimeout|NotConnected|TopologyClosed)|MongooseServerSelection)/.test(
      error.name,
    )
  ) {
    return databaseUnavailable();
  }
  return new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
}

function configureApp(
  app,
  {
    checkDatabase = pingDatabase,
    getConfig = loadEnv,
    getDatabase = connectDatabase,
    clock = () => new Date(),
    logging = process.env.NODE_ENV !== 'test',
  } = {},
) {
  app.disable('x-powered-by');
  // Vercel supplies the client address through its edge proxy.
  if (process.env.VERCEL === '1') app.set('trust proxy', 1);
  app.use((req, res, next) => {
    req.id = randomUUID();
    res.set('X-Request-Id', req.id);
    next();
  });
  if (logging) {
    app.use(
      pinoHttp({
        wrapSerializers: false,
        serializers: {
          req: ({ method, id }) => ({ method, id }),
          res: ({ statusCode }) => ({ statusCode }),
          err: () => ({}),
        },
      }),
    );
  }
  app.use(helmet());
  const router = express.Router();
  app.use('/api', router);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/health', async (_req, res) => {
    try {
      await checkDatabase();
    } catch (error) {
      if (error instanceof ConfigurationError) throw error;
      throw databaseUnavailable();
    }
    return ok(res, { status: 'ok', mongodb: 'up' });
  });

  router.use((req, _res, next) => {
    req.config = getConfig();
    next();
  });
  router.use(
    cors((req, done) =>
      done(null, {
        origin:
          req.get('Origin') === req.config.CLIENT_ORIGIN &&
          req.config.CLIENT_ORIGIN,
        credentials: true,
        methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type'],
        exposedHeaders: ['X-Request-Id'],
      }),
    ),
  );
  router.use((req, _res, next) => {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.get('Origin') !== req.config.CLIENT_ORIGIN
    ) {
      throw new ApiError(
        403,
        'ORIGIN_FORBIDDEN',
        'Request origin is not allowed',
      );
    }
    next();
  });
  router.use(express.json({ limit: '16kb' }), cookieParser());

  const loadModels = async (req, _res, next) => {
    let connection;
    try {
      connection = await getDatabase(req.config.MONGODB_URI);
    } catch {
      throw databaseUnavailable();
    }
    req.models = await initializeModels(connection);
    next();
  };
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => {
      throw new ApiError(
        429,
        'RATE_LIMITED',
        'Too many authentication requests',
      );
    },
  });
  authRoutes(router, loadModels, limiter);
  const auth = authenticate(loadModels);
  eventRoutes(router, auth, clock);
  bookingRoutes(router, auth, clock);
  router.use(() => {
    throw new ApiError(404, 'NOT_FOUND', 'Route not found');
  });
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const { status, code, message } = errorResponse(error);
    if (status >= 500) req.log?.warn({ code }, 'API request failed');
    return res
      .status(status)
      .json({ success: false, error: { code, message }, requestId: req.id });
  });
  return app;
}

function createApp(options) {
  return configureApp(express(), options);
}

module.exports = { configureApp, createApp };
