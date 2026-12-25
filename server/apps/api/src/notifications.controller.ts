import { ALERT_SERVICE_NAME, type AlertServiceClient } from '@app/proto/alert';
import type { Login } from '@app/proto/auth';
import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentLogin } from './auth.guard';
import { Notification, Page } from './schemas';

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(@Inject(ALERT_SERVICE_NAME) private readonly alert: AlertServiceClient) {}

  @Get()
  @ApiOperation({ summary: 'The emails to you, newest first' })
  @ApiOkResponse({ standardSchema: z.object({ notifications: z.array(Notification) }) })
  list(@CurrentLogin() { userId }: Login, @Query({ schema: Page }) page: Page) {
    return this.alert.listNotifications({ ...page, userId });
  }
}
