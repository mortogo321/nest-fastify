import { randomBytes } from 'node:crypto';
import { z } from 'zod';

const Address = z.string().regex(/^.+:\d+$/, 'Expected a host and a port, like localhost:5001');

const Settings = z.object({
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose']).default('log'),

  // Where the services listen. Each one takes the port from its own address below.
  HOST: z.string().default('localhost'),

  AUTH_URL: Address.default('localhost:5001'),
  ALERT_URL: Address.default('localhost:5002'),
  PAYMENT_URL: Address.default('localhost:5003'),
  WORKER_URL: Address.default('localhost:5004'),

  DATABASE_URL: z
    .url({ protocol: /^postgres(ql)?$/ })
    .default('postgresql://nest:nest@localhost:5432/nest'),
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }).default('amqp://nest:nest@localhost:5672'),
  SMTP_URL: z.url({ protocol: /^smtps?$/ }).default('smtp://localhost:1025'),
  MAIL_FROM: z.string().default('nest-fastify <no-reply@localhost>'),

  // With a random one, a restart of the auth service ends all access tokens. The refresh tokens
  // still work, because they are in the database.
  JWT_SECRET: z
    .string()
    .min(32)
    .default(() => randomBytes(32).toString('hex')),

  CORS_ORIGINS: z
    .string()
    .transform((origins) => origins.split(',').map((origin) => origin.trim()))
    .default([]),
  TRUST_PROXY: z.string().optional(),
});

// Docker Compose passes a setting that is not set as an empty text
const environment = Object.entries(process.env).filter(([, value]) => value !== '');
const settings = Settings.safeParse(Object.fromEntries(environment));
if (!settings.success) {
  throw new Error(`Wrong settings\n${z.prettifyError(settings.error)}`);
}

export const config = settings.data;
