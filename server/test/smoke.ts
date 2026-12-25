/** Uses the running services like a client: make smoke */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

const API = 'http://localhost:8000';
const MAILPIT = 'http://localhost:8025';

let accessToken = '';

async function call(path: string, status: number, options: RequestInit = {}) {
  const response = await fetch(`${API}/api/v1/${path}`, {
    ...options,
    headers: {
      ...options.headers,
      authorization: `Bearer ${accessToken}`,
      ...(options.body && { 'content-type': 'application/json' }),
    },
  });
  const text = await response.text();
  assert.equal(response.status, status, `${path}: ${text}`);
  return response.headers.get('content-type')?.startsWith('application/json')
    ? JSON.parse(text)
    : text;
}

const post = (path: string, status: number, body?: object, headers?: Record<string, string>) =>
  call(path, status, { method: 'POST', body: body && JSON.stringify(body), headers });

/** Tries again for 30 seconds, for everything that happens in the background */
async function eventually(check: () => Promise<void>) {
  const end = Date.now() + 30_000;
  while (true) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > end) {
        throw error;
      }
      await setTimeout(500);
    }
  }
}

console.log('The documentation and its script');
const docs = await fetch(`${API}/docs`);
const script = (await docs.text()).match(/src="([^"]+swagger-ui-bundle\.js)"/)?.[1];
assert(script);
const { headers } = await fetch(new URL(script, docs.url));
assert.match(headers.get('content-type') ?? '', /javascript/);

console.log('An account');
await call('me', 401);
const email = `smoke-${randomUUID()}@example.com`;
const account = { email, password: randomUUID(), name: 'Smoke' };
({ accessToken } = await post('auth/sign-up', 201, account));
assert.equal((await call('me', 200)).email, email);

console.log('A payment and its refund');
const order = { amount: 1250, currency: 'EUR', source: 'tok_visa' };
const key = { 'idempotency-key': randomUUID() };
const payment = await post('payments', 201, order, key);
assert.equal(payment.status, 'succeeded');
assert.equal((await post('payments', 201, order, key)).id, payment.id);
assert.equal((await post(`payments/${payment.id}/refund`, 200)).status, 'refunded');

console.log('A report');
const report = await post('reports', 202);
await eventually(async () => {
  const csv = await call(`reports/${report.id}/csv`, 200);
  assert.match(csv, new RegExp(`"${payment.id}",.+,"refunded","12.50","EUR"`));
});

console.log('An email about each of them');
const subjects = ['Thank you for your payment', 'Welcome', 'Your refund', 'Your report is ready'];
await eventually(async () => {
  const response = await fetch(`${MAILPIT}/api/v1/search?query=to:${email}`);
  const { messages } = (await response.json()) as { messages: { Subject: string }[] };
  assert.deepEqual(messages.map(({ Subject }) => Subject).sort(), subjects);
});
assert.equal((await call('notifications', 200)).notifications.length, subjects.length);

console.log('Signing out');
await post('auth/sign-out', 204);
await call('me', 401);
