import { type EventData, OnEvent, saveEvent } from '@app/common/events';
import { PrismaService } from '@app/common/prisma';
import { PAYMENT_SERVICE_NAME, type Payment, type PaymentServiceClient } from '@app/proto/payment';
import { Controller, Inject } from '@nestjs/common';
import { firstValueFrom } from 'rxjs';
import { toCsv } from './csv';

const PAGE_SIZE = 1_000;

@Controller()
export class ReportEvents {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_SERVICE_NAME) private readonly payments: PaymentServiceClient,
  ) {}

  @OnEvent('report.requested')
  async writeReport({ reportId: id }: EventData<'report.requested'>) {
    const { userId } = await this.prisma.report.findUniqueOrThrow({
      where: { id },
      select: { userId: true },
    });
    const csv = toCsv(await this.allPayments(userId));

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.report.updateMany({
        where: { id, status: 'pending' },
        data: { status: 'ready', csv },
      });
      // It is 0 if the event arrived twice
      if (count === 1) {
        await saveEvent(tx, 'report.ready', { userId, reportId: id });
      }
    });
  }

  private async allPayments(userId: string) {
    const all: Payment[] = [];
    let page: Payment[];
    do {
      const request = { userId, limit: PAGE_SIZE, before: all.at(-1)?.id };
      ({ payments: page } = await firstValueFrom(this.payments.listPayments(request)));
      all.push(...page);
    } while (page.length === PAGE_SIZE);
    return all;
  }
}
