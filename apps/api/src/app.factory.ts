import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import { AppModule } from './app.module';
import { config, sleepyHost } from './config';
import { logger } from './logger';
import { AllExceptionsFilter } from './common/exception.filter';
import { keepAwake } from './common/keep-awake';
import { requestContextMiddleware } from './common/request-context.middleware';

export function configureApp(app: NestExpressApplication) {
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(requestContextMiddleware);
  if (sleepyHost) app.use(keepAwake(app));
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors({ origin: config.webOrigins, allowedHeaders: ['authorization', 'content-type', 'x-business-id', 'x-request-id', 'x-visitor-token', 'x-admin-session'], exposedHeaders: ['content-disposition'] });
  // Dex's laptop sends pictures of the screen.
  app.use('/dex/app/jobs', json({ limit: '6mb' }));
  // Keep the raw bytes too: Meta signs webhook bodies (X-Hub-Signature-256).
  app.useBodyParser('json', { limit: '256kb', verify: (req: any, _res: unknown, buf: Buffer) => { req.rawBody = buf; } });
  return app;
}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger, bodyParser: false });
  return configureApp(app);
}
