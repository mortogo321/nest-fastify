import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { mailsTo, newUser, startAll, stopAll, Visitor } from './services';

beforeAll(startAll);
afterAll(stopAll);

test('a new account gets a welcome email', async () => {
  const user = await newUser();

  expect((await user.get('/api/v1/me')).body).toMatchObject({ email: user.email, name: 'Ann' });
  await expect.poll(() => mailsTo(user.email)).toEqual(['Welcome: Your account is ready.']);
  const { body } = await user.get('/api/v1/notifications');
  expect(body.notifications).toMatchObject([{ subject: 'Welcome' }]);
});

test('an email address has only one account', async () => {
  const { email, password } = await newUser();

  const account = { email: email.toUpperCase(), password, name: 'Bob' };
  expect((await new Visitor().post('/api/v1/auth/sign-up', account)).status).toBe(409);
});

test('signing in does not tell who has an account', async () => {
  const { email } = await newUser();
  const visitor = new Visitor();

  const user = await visitor.post('/api/v1/auth/sign-in', { email, password: 'wrong' });
  const nobody = await visitor.post('/api/v1/auth/sign-in', {
    email: visitor.email,
    password: 'wrong',
  });

  expect(user.status).toBe(401);
  expect(nobody).toMatchObject({ status: 401, body: user.body });
});

test('an old refresh token ends the login', async () => {
  const user = await newUser();
  const { email, password } = user;
  const { body: login } = await user.post('/api/v1/auth/sign-in', { email, password });

  const refresh = ({ refreshToken }: { refreshToken: string }) =>
    user.post('/api/v1/auth/refresh', { refreshToken });
  const next = await refresh(login);
  expect(next.status).toBe(200);
  expect((await refresh(login)).status).toBe(401);
  expect((await refresh(next.body)).status).toBe(401);

  // The first login, from the new account, goes on
  expect((await user.get('/api/v1/me')).status).toBe(200);
  user.accessToken = next.body.accessToken;
  expect((await user.get('/api/v1/me')).status).toBe(401);
});

test('an access token stops working after signing out', async () => {
  const user = await newUser();

  expect((await user.post('/api/v1/auth/sign-out')).status).toBe(204);
  expect((await user.get('/api/v1/me')).status).toBe(401);
});

test('all other routes need a token', async () => {
  const visitor = new Visitor();
  const { body: docs } = await visitor.get('/docs-json');

  const open: string[] = [];
  for (const [path, methods] of Object.entries<object>(docs.paths)) {
    for (const method of Object.keys(methods)) {
      const url = path.replace('{id}', randomUUID());
      const { status } = await (method === 'get' ? visitor.get(url) : visitor.post(url));
      if (status !== 401) {
        open.push(path);
      }
    }
  }
  expect(open).toEqual(['/api/v1/auth/sign-up', '/api/v1/auth/sign-in', '/api/v1/auth/refresh']);
});

test('an address can try 10 passwords per minute', async () => {
  const visitor = new Visitor();
  const login = { email: visitor.email, password: 'wrong' };

  const answers = await Promise.all(
    Array.from({ length: 11 }, () => visitor.post('/api/v1/auth/sign-in', login)),
  );
  const statuses = answers.map(({ status }) => status);
  expect(statuses.sort()).toEqual([...Array(10).fill(401), 429]);
});
