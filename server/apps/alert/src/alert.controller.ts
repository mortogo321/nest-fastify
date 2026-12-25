import { PrismaService } from '@app/common/prisma';
import {
  type AlertServiceController,
  AlertServiceControllerMethods,
  type ListNotificationsRequest,
} from '@app/proto/alert';
import { Controller } from '@nestjs/common';

@Controller()
@AlertServiceControllerMethods()
export class AlertController implements AlertServiceController {
  constructor(private readonly prisma: PrismaService) {}

  async listNotifications({ userId, limit, before }: ListNotificationsRequest) {
    const notifications = await this.prisma.notification.findMany({
      where: { userId, id: { lt: before } },
      orderBy: { id: 'desc' },
      take: limit,
    });
    return {
      notifications: notifications.map(({ id, subject, text, sentAt }) => ({
        id,
        subject,
        text,
        sentAt: sentAt.toISOString(),
      })),
    };
  }
}
