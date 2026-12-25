import { config } from '@app/common/config';
import { createApp } from '@app/common/service';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { HttpException, HttpStatus, StandardSchemaValidationPipe } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ApiModule } from './api.module';

/** The only service that the internet can reach. It passes the requests on to the others. */
export async function createGateway() {
  const app = await createApp(
    'api',
    ApiModule,
    new FastifyAdapter({ trustProxy: config.TRUST_PROXY ?? false }),
  );
  app.enableCors({ origin: config.CORS_ORIGINS });
  await app.register(helmet, {
    // Safari would load the scripts of /docs from https://localhost, where nothing answers
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  });
  await app.register(rateLimit, {
    max: 100,
    timeWindow: 60_000,
    // NestJS would answer the error of the plugin with status 500
    errorResponseBuilder: (_request, { after }) =>
      new HttpException(`Please try again in ${after}`, HttpStatus.TOO_MANY_REQUESTS),
  });
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  app.useGlobalPipes(new StandardSchemaValidationPipe());

  const docs = new DocumentBuilder()
    .setTitle('nest-fastify')
    .setDescription('Sign up, copy the `accessToken`, and paste it into the Authorize window.')
    .addBearerAuth()
    .addSecurityRequirements('bearer')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, docs));
  return app;
}
