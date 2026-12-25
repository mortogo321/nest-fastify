import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { mailsTo, newUser, startAll, stopAll, type Visitor } from './services';

beforeAll(startAll);
afterAll(stopAll);

const PAYMENT = { amount: 1999, currency: 'USD', source: 'tok_visa', description: 'Coffee' };

const pay = (user: Visitor, changes: object = {}, key: string = randomUUID()) =>
  user.post('/api/v1/payments', { ...PAYMENT, ...changes }, { 'idempotency-key': key });

test('a payment gets a confirmation', async () => {
  const user = await newUser();

  const { status, body } = await pay(user);
  expect(status).toBe(201);
  const { source, ...rest } = PAYMENT;
  expect(body).toMatchObject({ ...rest, status: 'succeeded' });
  expect((await user.get(`/api/v1/payments/${body.id}`)).body).toEqual(body);
  await expect
    .poll(() => mailsTo(user.email))
    .toContain('Thank you for your payment: We received your payment of $19.99.');
});

test('the same key never pays twice', async () => {
  const user = await newUser();
  const other = await newUser();

  const answers = await Promise.all(Array.from({ length: 5 }, () => pay(user, {}, 'one key')));
  const payments = new Set(answers.map(({ body }) => body.id));
  expect(payments.size).toBe(1);
  expect((await pay(user, { amount: 1 }, 'one key')).status).toBe(409);

  // The keys of other users do not matter
  const { status, body } = await pay(other, { amount: 1 }, 'one key');
  expect(status).toBe(201);
  expect(payments).not.toContain(body.id);

  await expect.poll(() => mailsTo(user.email)).toHaveLength(2);
});

test('a payment can be refunded once', async () => {
  const user = await newUser();
  const { body: payment } = await pay(user);

  const refund = () => user.post(`/api/v1/payments/${payment.id}/refund`);
  const answers = await Promise.all([refund(), refund(), refund()]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);

  await expect
    .poll(() => mailsTo(user.email))
    .toEqual([
      'Thank you for your payment: We received your payment of $19.99.',
      'Welcome: Your account is ready.',
      'Your refund: You get back $19.99.',
    ]);
});

test('a declined payment cannot be refunded', async () => {
  const user = await newUser();

  const { status, body } = await pay(user, { source: 'tok_declined' });
  expect(status).toBe(201);
  expect(body.status).toBe('declined');
  expect((await user.post(`/api/v1/payments/${body.id}/refund`)).status).toBe(409);
});

test('the list has pages', async () => {
  const user = await newUser();
  for (const amount of [1, 2, 3]) {
    await pay(user, { amount });
  }

  const page = async (query: string) => {
    const { body } = await user.get(`/api/v1/payments?limit=2${query}`);
    return body.payments as { id: string; amount: number }[];
  };
  const first = await page('');
  expect(first.map(({ amount }) => amount)).toEqual([3, 2]);
  const second = await page(`&before=${first.at(-1)?.id}`);
  expect(second.map(({ amount }) => amount)).toEqual([1]);
});

test('a payment is private', async () => {
  const owner = await newUser();
  const other = await newUser();
  const { body: payment } = await pay(owner);

  expect((await other.get(`/api/v1/payments/${payment.id}`)).status).toBe(404);
  expect((await other.post(`/api/v1/payments/${payment.id}/refund`)).status).toBe(404);
  expect((await other.get('/api/v1/payments')).body).toEqual({ payments: [] });
  expect((await owner.get(`/api/v1/payments/${payment.id}`)).body).toEqual(payment);
});

test('wrong input gets a 400', async () => {
  const user = await newUser();

  const wrong = [
    { amount: 0 },
    { amount: 1.5 },
    { amount: '5' },
    { currency: 'XXX' },
    { description: 'a\0b' },
    { extra: 1 },
  ];
  for (const changes of wrong) {
    expect(await pay(user, changes), JSON.stringify(changes)).toMatchObject({ status: 400 });
  }
  expect((await user.post('/api/v1/payments', PAYMENT)).body.message).toContain('Idempotency-Key');
  expect((await user.get('/api/v1/payments/1')).status).toBe(400);
  expect((await user.get('/api/v1/payments?limit=101')).status).toBe(400);
});
