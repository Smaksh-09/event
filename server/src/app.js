const { randomUUID } = require('node:crypto');
const express = require('express');
const { pingDatabase } = require('./config/database');
const { ConfigurationError } = require('./config/env');

function configureApp(app, { checkDatabase = pingDatabase } = {}) {
  app.get('/api/health', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await checkDatabase();
    } catch (error) {
      const invalidConfig = error instanceof ConfigurationError;
      return res.status(503).json({
        success: false,
        error: invalidConfig
          ? {
              code: 'CONFIGURATION_INVALID',
              message: 'API configuration is invalid',
            }
          : { code: 'DATABASE_UNAVAILABLE', message: 'MongoDB is unavailable' },
        requestId: randomUUID(),
      });
    }
    return res.json({
      success: true,
      data: { status: 'ok', mongodb: 'up' },
      meta: {},
    });
  });
  return app;
}

function createApp(options) {
  return configureApp(express(), options);
}

module.exports = { configureApp, createApp };
