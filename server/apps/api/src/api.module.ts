import { grpcClients } from '@app/common/grpc';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { GrpcErrorFilter } from './grpc-error.filter';
import { HealthController } from './health.controller';
import { NotificationsController } from './notifications.controller';
import { PaymentsController } from './payments.controller';
import { ReportsController } from './reports.controller';

@Module({
  imports: [grpcClients('auth', 'alert', 'payment', 'worker')],
  controllers: [
    AuthController,
    PaymentsController,
    ReportsController,
    NotificationsController,
    HealthController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: GrpcErrorFilter },
  ],
})
export class ApiModule {}
