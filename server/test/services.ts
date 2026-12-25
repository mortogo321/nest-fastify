import { randomUUID } from 'node:crypto';
import { eventQueue } from '@app/common/events';
import { PrismaService } from '@app/common/prisma';
import { startService } from '@app/common/service';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { expect } from 'vitest';
import { AlertModule } from '../apps/alert/src/alert.module';
import { createGateway } from '../apps/api/src/gateway';
import { AuthModule } from '../apps/auth/src/auth.module';
import { PaymentModule } from '../apps/payment/src/payment.module';
import { WorkerModule } from '../apps/worker/src/worker.module';

const SERVICES = {
  auth: () => startService('auth', AuthModule, 0),
  alert: () => startService('alert', AlertModule, 0, eventQueue('alert')),
  payment: () => startService('payment', PaymentModule, 0),
  worker: () => startService('worker', WorkerModule, 0, eventQueue('worker')),
};
type ServiceName = keyof typeof SERVICES;

const running = new Map<ServiceName, NestFastifyApplication>();
let gateway: NestFastifyApplication;

export const prisma = new PrismaService();

export async function start(name: ServiceName) {
  running.set(name, await SERVICES[name]());
}

export async function stop(name: ServiceName) {
  await running.get(name)?.close();
  running.delete(name);
}

export async function startAll() {
  await Promise.all([start('auth'), start('alert'), start('payment'), start('worker')]);
  gateway = await createGateway();
  await gateway.init();
}

export async function stopAll() {
  await Promise.all([gateway.close(), ...[...running.keys()].map(stop)]);
  await prisma.$disconnect();
}

/** Sends requests from an address of its own, because the gateway limits the requests per address */
export class Visitor {
  private static count = 0;
  private readonly remoteAddress = `10.0.0.${++Visitor.count}`;
  readonly email = `${randomUUID()}@example.com`;
  readonly password = 'correct horse';
  accessToken = '';

  get(path: string) {
    return this.send('GET', path);
  }

  post(path: string, body?: object, headers?: Record<string, string>) {
    return this.send('POST', path, body, headers);
  }

  private async send(
    method: 'GET' | 'POST',
    path: string,
    body?: object,
    headers?: Record<string, string>,
  ) {
    const response = await gateway.inject({
      method,
      url: path,
      remoteAddress: this.remoteAddress,
      headers: { ...headers, authorization: `Bearer ${this.accessToken}` },
      payload: body,
    });
    const isJson = response.headers['content-type']?.toString().startsWith('application/json');
    return {
      status: response.statusCode,
      headers: response.headers,
      body: isJson ? response.json() : response.body,
    };
  }
}

/** Somebody with an account */
export async function newUser() {
  const user = new Visitor();
  const { email, password } = user;
  const { status, body } = await user.post('/api/v1/auth/sign-up', {
    email,
    password,
    name: 'Ann',
  });
  expect(status).toBe(201);
  user.accessToken = body.accessToken;
  const { id }: { id: string } = (await user.get('/api/v1/me')).body;
  return Object.assign(user, { id });
}

/** The emails to this address that arrived in Mailpit */
export async function mailsTo(email: string) {
  const response = await fetch(`http://localhost:8025/api/v1/search?query=to:${email}`);
  const { messages } = (await response.json()) as { messages: Record<string, string>[] };
  return messages.map(({ Subject, Snippet }) => `${Subject}: ${Snippet}`).sort();
}
