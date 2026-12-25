import { afterAll, beforeAll, expect, test } from 'vitest';
import { toCsv } from '../apps/worker/src/csv';
import { mailsTo, newUser, prisma, startAll, stopAll } from './services';

beforeAll(startAll);
afterAll(stopAll);

test('a report has all payments', async () => {
  const user = await newUser();
  // More than the worker asks for at once
  await prisma.payment.createMany({
    data: Array.from({ length: 1_500 }, (_, i) => ({
      userId: user.id,
      idempotencyKey: `payment ${i}`,
      status: 'succeeded' as const,
      amount: 100 + i,
      currency: 'EUR',
      source: 'tok_visa',
      description: '',
    })),
  });

  const { status, body: report } = await user.post('/api/v1/reports');
  expect(status).toBe(202);
  const url = `/api/v1/reports/${report.id}`;
  await expect.poll(async () => (await user.get(url)).body.status).toBe('ready');

  const file = await user.get(`${url}/csv`);
  expect(file.headers).toMatchObject({
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="payments.csv"',
  });
  const [header, ...rows] = file.body.trim().split('\r\n');
  expect(header).toBe('"id","created_at","status","amount","currency","description"');
  expect(new Set(rows).size).toBe(1_500);
  expect(rows[0]).toMatch(/,"succeeded","15.99","EUR",""$/);

  await expect
    .poll(() => mailsTo(user.email))
    .toContain(`Your report is ready: You can download ${report.id} now.`);
});

test('a report is private', async () => {
  const owner = await newUser();
  const other = await newUser();
  const { body: report } = await owner.post('/api/v1/reports');

  expect((await other.get(`/api/v1/reports/${report.id}`)).status).toBe(404);
  expect((await other.get(`/api/v1/reports/${report.id}/csv`)).status).toBe(404);
  expect((await other.get('/api/v1/reports')).body).toEqual({ reports: [] });
  expect((await owner.get('/api/v1/reports')).body.reports).toMatchObject([{ id: report.id }]);
});

test.each([
  ['Tea, "green"', '"Tea, ""green"""'],
  ['=1+1', `"'=1+1"`],
  ['+1', `"'+1"`],
  ['-1', `"'-1"`],
  ['@SUM(A1)', `"'@SUM(A1)"`],
])('the description %s is safe in a spreadsheet', (description, cell) => {
  const payment = {
    id: '1',
    status: 'succeeded',
    amount: 5,
    currency: 'EUR',
    description,
    createdAt: '2026-12-25T00:00:00.000Z',
  };
  const [, row] = toCsv([payment]).split('\r\n');
  expect(row).toBe(`"1","2026-12-25T00:00:00.000Z","succeeded","0.05","EUR",${cell}`);
});
