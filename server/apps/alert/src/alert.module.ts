import { grpcClients } from '@app/common/grpc';
import { Module } from '@nestjs/common';
import { AlertController } from './alert.controller';
import { AlertEvents } from './alert.events';

@Module({
  imports: [grpcClients('auth')],
  controllers: [AlertController, AlertEvents],
})
export class AlertModule {}
