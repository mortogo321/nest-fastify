import { ConsoleLogger, Global, Module, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { RmqOptions } from '@nestjs/microservices';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { config } from './config';
import { EventSender } from './events';
import { grpcServer, type ServiceName } from './grpc';
import { HealthController } from './health';
import { PrismaService } from './prisma';

@Global()
@Module({
  controllers: [HealthController],
  providers: [PrismaService, EventSender],
  exports: [PrismaService],
})
class CommonModule {}

/** A NestJS app with Fastify, for a service or for the gateway */
export async function createApp(name: string, module: Type, adapter = new FastifyAdapter()) {
  const logger = new ConsoleLogger({ prefix: name, logLevels: [config.LOG_LEVEL] });
  const app = await NestFactory.create<NestFastifyApplication>(module, adapter, { logger });
  return app.enableShutdownHooks();
}

/**
 * Starts a service behind the gateway: gRPC for the others, and /health on the HTTP port.
 * With a queue, it also handles events.
 */
export async function startService(
  name: ServiceName,
  module: Type,
  httpPort: number,
  queue?: RmqOptions,
) {
  @Module({ imports: [CommonModule, module] })
  class ServiceModule {}

  const app = await createApp(name, ServiceModule);
  app.connectMicroservice(grpcServer(name));
  if (queue) {
    app.connectMicroservice(queue);
  }
  await app.startAllMicroservices();
  await app.listen(httpPort, config.HOST);
  return app;
}
