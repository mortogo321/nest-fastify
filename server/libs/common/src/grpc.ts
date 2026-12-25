import { ALERT_SERVICE_NAME } from '@app/proto/alert';
import { AUTH_SERVICE_NAME } from '@app/proto/auth';
import { PAYMENT_SERVICE_NAME } from '@app/proto/payment';
import { WORKER_SERVICE_NAME } from '@app/proto/worker';
import type { DynamicModule } from '@nestjs/common';
import {
  type ClientGrpc,
  ClientsModule,
  type GrpcOptions,
  type GrpcStatus,
  RpcException,
  Transport,
} from '@nestjs/microservices';
import { config } from './config';

const SERVICES = {
  auth: { grpcName: AUTH_SERVICE_NAME, url: config.AUTH_URL },
  alert: { grpcName: ALERT_SERVICE_NAME, url: config.ALERT_URL },
  payment: { grpcName: PAYMENT_SERVICE_NAME, url: config.PAYMENT_URL },
  worker: { grpcName: WORKER_SERVICE_NAME, url: config.WORKER_URL },
};

export type ServiceName = keyof typeof SERVICES;

const protoOptions = (name: ServiceName) => ({
  package: name,
  protoPath: `proto/${name}.proto`,
  // Without them, a zero, an empty text and an empty list would be missing in the answer
  loader: { defaults: true, arrays: true },
});

export function grpcServer(name: ServiceName): GrpcOptions {
  const port = SERVICES[name].url.split(':').at(-1);
  return {
    transport: Transport.GRPC,
    options: { ...protoOptions(name), url: `${config.HOST}:${port}`, gracefulShutdown: true },
  };
}

/**
 * Provides clients for these services. To get one, inject its name:
 * `@Inject(AUTH_SERVICE_NAME) private readonly auth: AuthServiceClient`
 */
export function grpcClients(...names: ServiceName[]): DynamicModule {
  const channelOptions = {
    'grpc.service_config': JSON.stringify({ methodConfig: [{ name: [{}], timeout: '5s' }] }),
    // The default is up to 2 minutes, so a service that is back would still seem to be down
    'grpc.max_reconnect_backoff_ms': 2_000,
    // The default is 4 MB, which is a report with about 30,000 payments
    'grpc.max_receive_message_length': 64 * 1024 * 1024,
  };
  return {
    module: class GrpcClientsModule {},
    imports: [
      // With register(), the tests could not start a service again: it creates the clients only once
      ClientsModule.registerAsync(
        names.map((name) => ({
          name,
          useFactory: (): GrpcOptions => ({
            transport: Transport.GRPC,
            options: { ...protoOptions(name), url: SERVICES[name].url, channelOptions },
          }),
        })),
      ),
    ],
    providers: names.map((name) => ({
      provide: SERVICES[name].grpcName,
      inject: [name],
      useFactory: (client: ClientGrpc) => client.getService(SERVICES[name].grpcName),
    })),
    exports: names.map((name) => SERVICES[name].grpcName),
  };
}

/** An error for the caller. The gateway shows the message to the user. */
export function grpcError(code: GrpcStatus, message: string) {
  return new RpcException({ code, message });
}
