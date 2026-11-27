import 'dotenv/config';
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorFilter } from './common/http-error';
import { loadConfig } from './config';
import { CoreModule } from './core/core.module';
import { GatewayController } from './gateway/gateway.controller';

@Module({ imports: [CoreModule], controllers: [GatewayController] })
class GatewayModule {}

async function bootstrap() {
  loadConfig(); // fail fast on bad config
  const app = await NestFactory.create<NestFastifyApplication>(
    GatewayModule,
    // Small request bodies only: canonical inputs are a few identifiers.
    new FastifyAdapter({ logger: false, bodyLimit: 16 * 1024 }),
  );
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
  const port = Number(process.env.GATEWAY_PORT ?? 3001);
  await app.listen(port, '0.0.0.0');
  console.log(`ark3 gateway listening on http://localhost:${port}`);
}
void bootstrap();
