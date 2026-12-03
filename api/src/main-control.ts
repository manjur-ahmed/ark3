import 'dotenv/config';
import 'reflect-metadata';
import cookie from '@fastify/cookie';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorFilter } from './common/http-error';
import { loadConfig } from './config';
import { AuthController } from './control/auth.controller';
import { ConnectionsController } from './control/connections.controller';
import { FunctionsController } from './control/functions.controller';
import { GroupsController } from './control/groups.controller';
import { KeysController } from './control/keys.controller';
import { ObservabilityController } from './control/observability.controller';
import { OnboardingController } from './control/onboarding.controller';
import { QuickstartController } from './control/quickstart.controller';
import { SessionGuard } from './control/session';
import { CoreModule } from './core/core.module';
import { Sampler } from './core/sampler';

@Module({
  imports: [CoreModule],
  controllers: [
    AuthController,
    KeysController,
    ConnectionsController,
    GroupsController,
    FunctionsController,
    ObservabilityController,
    OnboardingController,
    QuickstartController,
  ],
  // GroupsController is also a provider so FunctionsController can reuse its ownership checks.
  // The sampler runs here (not in the gateway): it's background work for groups that switch sampling on.
  providers: [SessionGuard, GroupsController, FunctionsController, Sampler],
})
class ControlModule {}

async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create<NestFastifyApplication>(
    ControlModule,
    new FastifyAdapter({ logger: false, bodyLimit: 256 * 1024, trustProxy: true }),
  );
  await app.register(cookie as any);
  app.useGlobalFilters(new ErrorFilter());
  app.enableCors({ origin: config.frontendUrl, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'] });
  app.enableShutdownHooks();
  const port = Number(process.env.CONTROL_PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`ark3 control API listening on http://localhost:${port}`);
}
void bootstrap();
