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

module.exports = async function handler(req, res) {
  if (req.url && !req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
  }
  const server = await getServer();
  return server(req, res);
};
