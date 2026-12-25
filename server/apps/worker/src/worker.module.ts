import { grpcClients } from '@app/common/grpc';
import { Module } from '@nestjs/common';
import { ReportEvents } from './report.events';
import { WorkerController } from './worker.controller';

@Module({
  imports: [grpcClients('payment')],
  controllers: [WorkerController, ReportEvents],
})
export class WorkerModule {}
