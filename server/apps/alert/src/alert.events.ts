import { config } from '@app/common/config';
import { type EventData, OnEvent } from '@app/common/events';
import { PrismaService } from '@app/common/prisma';
import { AUTH_SERVICE_NAME, type AuthServiceClient } from '@app/proto/auth';
import { Controller, Inject } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { firstValueFrom } from 'rxjs';

const money = (cents: number, currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).format(cents / 100);

/**
 * Writes to the user when something happens. The emails contain no text from the user: nobody checks
 * who owns an address, so an account could be a way to send any text to a stranger.
 */
@Controller()
export class AlertEvents {
  private readonly mailer = createTransport({
    url: config.SMTP_URL,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  });

  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUTH_SERVICE_NAME) private readonly auth: AuthServiceClient,
  ) {}

  @OnEvent('user.registered')
  welcome({ eventId, userId }: EventData<'user.registered'>) {
    return this.send(eventId, userId, 'Welcome', 'Your account is ready.');
  }

  @OnEvent('payment.succeeded')
  confirmPayment({ eventId, userId, amount, currency }: EventData<'payment.succeeded'>) {
    const text = `We received your payment of ${money(amount, currency)}.`;
    return this.send(eventId, userId, 'Thank you for your payment', text);
  }

  @OnEvent('payment.refunded')
  confirmRefund({ eventId, userId, amount, currency }: EventData<'payment.refunded'>) {
    const text = `You get back ${money(amount, currency)}.`;
    return this.send(eventId, userId, 'Your refund', text);
  }

  @OnEvent('report.ready')
  announceReport({ eventId, userId, reportId }: EventData<'report.ready'>) {
    return this.send(eventId, userId, 'Your report is ready', `You can download ${reportId} now.`);
  }

  private async send(eventId: string, userId: string, subject: string, text: string) {
    const { email } = await firstValueFrom(this.auth.getUser({ userId }));
    await this.prisma.$transaction(
      async (tx) => {
        const { count } = await tx.notification.createMany({
          data: { eventId, userId, subject, text },
          skipDuplicates: true,
        });
        // It is 0 if the event arrived twice. Without the email, there is no notification either,
        // so the next try starts from the beginning.
        if (count === 1) {
          await this.mailer.sendMail({ from: config.MAIL_FROM, to: email, subject, text });
        }
      },
      { timeout: 60_000 },
    );
  }
}
