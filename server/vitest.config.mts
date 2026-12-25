import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ['test/*.test.ts'],
    globalSetup: 'test/setup.ts',
    // Their own ports, database and part of RabbitMQ, so "bun run dev" can go on at the same time
    env: {
      LOG_LEVEL: 'fatal',
      AUTH_URL: 'localhost:6001',
      ALERT_URL: 'localhost:6002',
      PAYMENT_URL: 'localhost:6003',
      WORKER_URL: 'localhost:6004',
      DATABASE_URL: 'postgresql://nest:nest@localhost:5432/test',
      RABBITMQ_URL: 'amqp://nest:nest@localhost:5672/test',
    },
    // Each file starts all services, and they need these ports
    fileParallelism: false,
    testTimeout: 20_000,
    expect: { poll: { interval: 50, timeout: 10_000 } },
  },
});
