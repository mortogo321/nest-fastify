import type { Login } from '@app/proto/auth';
import { WORKER_SERVICE_NAME, type WorkerServiceClient } from '@app/proto/worker';
import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { map } from 'rxjs';
import { z } from 'zod';
import { CurrentLogin } from './auth.guard';
import { Id, Page, Report } from './schemas';

@ApiTags('Reports')
@Controller('reports')
export class ReportsController {
  constructor(@Inject(WORKER_SERVICE_NAME) private readonly worker: WorkerServiceClient) {}

  @Post()
  @HttpCode(202)
  @ApiOperation({
    summary: 'Starts a report about all your payments. An email arrives when it is ready.',
  })
  @ApiAcceptedResponse({ standardSchema: Report })
  create(@CurrentLogin() { userId }: Login) {
    return this.worker.createReport({ userId });
  }

  @Get()
  @ApiOperation({ summary: 'Newest first' })
  @ApiOkResponse({ standardSchema: z.object({ reports: z.array(Report) }) })
  list(@CurrentLogin() { userId }: Login, @Query({ schema: Page }) page: Page) {
    return this.worker.listReports({ ...page, userId });
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: Report })
  get(@CurrentLogin() { userId }: Login, @Param('id', { schema: Id }) id: string) {
    return this.worker.getReport({ userId, id });
  }

  @Get(':id/csv')
  @ApiProduces('text/csv')
  @ApiOkResponse({ schema: { type: 'string' } })
  download(@CurrentLogin() { userId }: Login, @Param('id', { schema: Id }) id: string) {
    const headers = {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="payments.csv"',
    };
    return this.worker
      .getReportFile({ userId, id })
      .pipe(map(({ csv }) => new StreamableFile(Buffer.from(csv), headers)));
  }
}
