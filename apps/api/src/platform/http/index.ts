import type { FastifyPluginCallback } from 'fastify';

export const API_PREFIX = '/api/v1';

export const healthRoutes: FastifyPluginCallback = (app, _options, done) => {
  app.get(
    '/health',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            properties: { status: { type: 'string', const: 'ok' } },
            required: ['status'],
            additionalProperties: false,
          },
        },
      },
    },
    () => ({ status: 'ok' as const }),
  );
  done();
};
