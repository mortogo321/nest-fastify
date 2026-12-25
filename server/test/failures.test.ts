import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { saveEvent } from '@app/common/events';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { rabbitmq } from './rabbitmq';
import { mailsTo, newUser, prisma, start, startAll, stop, stopAll } from './services';

beforeAll(startAll);
afterAll(stopAll);

/** How many events with this data are not in RabbitMQ yet */
const waiting = (data: object) => prisma.event.count({ where: { data: { equals: data } } });

test('a service that is down is a 503, and its events wait', async () => {
  const user = await newUser();
  await expect.poll(() => mailsTo(user.email)).toHaveLength(1);

  await stop('auth');
  const { status, body } = await user.get('/api/v1/me');
  expect(status).toBe(503);
  // The error of gRPC would tell the address of the service
  expect(body).toEqual({ statusCode: 503, message: 'Please try again later' });
  // alert has to ask auth for the email address, so this event fails and comes back
  const payment = { userId: user.id, amount: 1, currency: 'USD' };
  await saveEvent(prisma, 'payment.succeeded', payment);
  await expect.poll(() => waiting(payment)).toBe(0);
  expect(await mailsTo(user.email)).toHaveLength(1);

  await start('auth');
  await expect.poll(() => mailsTo(user.email)).toHaveLength(2);
  await expect.poll(async () => (await user.get('/api/v1/me')).status).toBe(200);
});

test('a report waits for the payments', async () => {
  const user = await newUser();
  await stop('payment');

  const { body: report } = await user.post('/api/v1/reports');
  await expect.poll(() => waiting({ reportId: report.id })).toBe(0);
  expect((await user.get(`/api/v1/reports/${report.id}/csv`)).status).toBe(409);

  await start('payment');
  const url = `/api/v1/reports/${report.id}/csv`;
  await expect.poll(async () => (await user.get(url)).status).toBe(200);
});

test('an event waits for a service that has never run', async () => {
  await stop('alert');
  await rabbitmq('DELETE', 'queues/test/alert');

  const user = await newUser();
  await setTimeout(1_500);
  expect(await waiting({ userId: user.id })).toBe(1);

  await start('alert');
  await expect.poll(() => mailsTo(user.email)).toEqual(['Welcome: Your account is ready.']);
});

test('events that no queue wants do not hold up the others', async () => {
  const type = 'nobody.wants.this';
  // More than the four services send at once
  await prisma.event.createMany({ data: Array.from({ length: 500 }, () => ({ type, data: {} })) });

  const user = await newUser();
  await expect.poll(() => mailsTo(user.email)).toHaveLength(1);

  const remove = () => prisma.event.deleteMany({ where: { type } });
  await expect.poll(async () => (await remove()).count).toBe(0);
});

test('an event that arrives twice sends one email', async () => {
  const user = await newUser();
  const payment = { userId: user.id, amount: 100, currency: 'EUR' };
  const event = { id: randomUUID(), type: 'payment.succeeded', data: payment };
  await prisma.event.create({ data: event });
  await expect.poll(() => mailsTo(user.email)).toHaveLength(2);

  await prisma.event.create({ data: event });
  await expect.poll(() => waiting(payment)).toBe(0);
  await saveEvent(prisma, 'payment.refunded', payment);

  await expect.poll(() => mailsTo(user.email)).toContain('Your refund: You get back €1.00.');
  expect(await mailsTo(user.email)).toHaveLength(3);
});

test('an event that always fails becomes a dead letter', async () => {
  const nobody = randomUUID();
  await saveEvent(prisma, 'user.registered', { userId: nobody });

  const takeDeadLetters = () =>
    rabbitmq<{ payload: string }[]>('POST', 'queues/test/dead-letters/get', {
      count: 100,
      ackmode: 'ack_requeue_false',
      encoding: 'auto',
    });
  await expect
    .poll(async () => (await takeDeadLetters()).map(({ payload }) => payload).join())
    .toContain(nobody);
});
