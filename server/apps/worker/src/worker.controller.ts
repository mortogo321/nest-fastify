import { saveEvent } from '@app/common/events';
import { grpcError } from '@app/common/grpc';
import { PrismaService } from '@app/common/prisma';
import type { Report as ReportRow } from '@app/prisma';
import {
  type CreateReportRequest,
  type ListReportsRequest,
  type Report,
  type ReportRequest,
  type WorkerServiceController,
  WorkerServiceControllerMethods,
} from '@app/proto/worker';
import { Controller } from '@nestjs/common';
import { GrpcStatus } from '@nestjs/microservices';

const toProto = ({ id, status, createdAt }: Omit<ReportRow, 'csv'>): Report => ({
  id,
  status,
  createdAt: createdAt.toISOString(),
});

function notFound(): never {
  throw grpcError(GrpcStatus.NOT_FOUND, 'There is no such report');
}

@Controller()
@WorkerServiceControllerMethods()
export class WorkerController implements WorkerServiceController {
  constructor(private readonly prisma: PrismaService) {}

  createReport({ userId }: CreateReportRequest) {
    return this.prisma.$transaction(async (tx) => {
      const report = await tx.report.create({ data: { userId } });
      await saveEvent(tx, 'report.requested', { reportId: report.id });
      return toProto(report);
    });
  }

  async getReport({ userId, id }: ReportRequest) {
    const report = await this.prisma.report.findUnique({
      where: { id, userId },
      omit: { csv: true },
    });
    return toProto(report ?? notFound());
  }

  async getReportFile({ userId, id }: ReportRequest) {
    const report = await this.prisma.report.findUnique({ where: { id, userId } });
    const { status, csv } = report ?? notFound();
    if (status !== 'ready') {
      throw grpcError(GrpcStatus.FAILED_PRECONDITION, 'The report is not ready yet');
    }
    return { csv };
  }

  async listReports({ userId, limit, before }: ListReportsRequest) {
    const reports = await this.prisma.report.findMany({
      where: { userId, id: { lt: before } },
      orderBy: { id: 'desc' },
      take: limit,
      omit: { csv: true },
    });
    return { reports: reports.map(toProto) };
  }
}
