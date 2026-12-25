import { PrismaClient } from '@app/prisma';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from './config';

@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor() {
    super({
      adapter: new PrismaPg({
        connectionString: config.DATABASE_URL,
        connectionTimeoutMillis: 5_000,
        statement_timeout: 5_000,
      }),
    });
  }

  onApplicationShutdown() {
    return this.$disconnect();
  }
}
