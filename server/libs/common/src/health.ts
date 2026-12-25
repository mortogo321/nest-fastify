import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { EventSender } from './events';
import { PrismaService } from './prisma';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventSender,
  ) {}

  /** Status 503 while PostgreSQL or RabbitMQ is down */
  @Get()
  async check() {
    const postgres = await this.prisma.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    );
    const rabbitmq = this.events.isConnected;
    if (!postgres || !rabbitmq) {
      throw new ServiceUnavailableException({ postgres, rabbitmq });
    }
    return { postgres, rabbitmq };
  }
}
