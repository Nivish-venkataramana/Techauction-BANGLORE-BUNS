require('reflect-metadata');
const { NestFactory } = require('@nestjs/core');
const { ExpressAdapter } = require('@nestjs/platform-express');
const { AppModule } = require('../apps/api/dist/app.module');

let serverPromise;

async function getServer() {
  if (!serverPromise) {
    serverPromise = (async () => {
      const adapter = new ExpressAdapter();
      const app = await NestFactory.create(AppModule, adapter, {
        logger: ['error', 'warn']
      });
      app.setGlobalPrefix('api');
      app.enableCors({ origin: true, credentials: false });
      const instance = app.getHttpAdapter().getInstance();
      instance.set('trust proxy', 1);
      await app.init();
      return instance;
    })().catch((error) => {
      serverPromise = undefined;
      throw error;
    });
  }
  return serverPromise;
}

function normalizeApiUrl(req) {
  const parsed = new URL(req.url || '/', 'http://localhost');
  const captured = parsed.searchParams.get('__path');
  if (captured !== null) {
    parsed.searchParams.delete('__path');
    const qs = parsed.searchParams.toString();
    const cleaned = captured.replace(/^\/+/, '');
    req.url = `/api${cleaned ? `/${cleaned}` : ''}${qs ? `?${qs}` : ''}`;
    return;
  }
  if (!parsed.pathname.startsWith('/api')) {
    const qs = parsed.searchParams.toString();
    req.url = `/api${parsed.pathname.startsWith('/') ? '' : '/'}${parsed.pathname}${qs ? `?${qs}` : ''}`;
  }
}

module.exports = async function handler(req, res) {
  normalizeApiUrl(req);
  const server = await getServer();
  return server(req, res);
};
