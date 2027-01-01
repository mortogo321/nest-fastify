# NestJS Microservices on Fastify

[![CI](https://github.com/mortogo321/nest-fastify/actions/workflows/ci.yml/badge.svg)](https://github.com/mortogo321/nest-fastify/actions/workflows/ci.yml)
[![NestJS 12](https://img.shields.io/badge/nestjs-12-E0234E.svg)](https://nestjs.com/)
[![Node.js 26](https://img.shields.io/badge/node-26-5FA04E.svg)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Five services that work together as the backend of a small shop. People create an account, pay, get
a refund, and download a report of their payments. They get an email about each of these.

Built with NestJS and TypeScript, gRPC, RabbitMQ and PostgreSQL. The payments are not real, and the
emails go to a test mailbox on your computer.

## Architecture

```mermaid
flowchart LR
    client([Client]) -->|":8000"| api["api<br>the gateway"]
    api -->|gRPC| auth["auth<br>accounts and logins"]
    api -->|gRPC| payment["payment<br>payments and refunds"]
    api -->|gRPC| worker["worker<br>reports"]
    api -->|gRPC| alert["alert<br>emails"]
    auth & payment & worker -.->|events| rabbitmq[["RabbitMQ"]]
    rabbitmq -.-> worker & alert
```

- **One public address:** clients only reach the gateway. It checks the input and the login of each
  request, and then asks the other services. They also ask each other: `worker` gets the payments from
  `payment`, and `alert` gets the email address from `auth`.
- **No event gets lost** (transactional outbox): a service saves an event in the same database
  transaction as the change that it is about. From there, the event goes to RabbitMQ as soon as
  RabbitMQ is running.
- **Failures are tried again:** if a service cannot handle an event, the event comes back after 10
  seconds, and then less and less often, for 3 hours. After that, it goes to the queue
  `dead-letters`.
- **Nothing happens twice:** each payment has an idempotency key, and each event has an ID. If one
  arrives again, there is no second charge and no second email.

## Quick start

Needs Docker 25 or newer with Compose, and `make`. This builds and starts everything:

```bash
make up
```

- http://localhost:8000/docs has all endpoints, and can send requests to them. Sign up there, copy
  the `accessToken` from the answer, and paste it into the Authorize window.
- http://localhost:8025 shows the emails.
- http://localhost:15672 shows the queues and events in RabbitMQ. The user name and the password are
  `nest`.

`make down` stops everything and keeps the data.

## Stop a service

This creates an account and pays while `alert`, the service for emails, is not running. It needs
`curl` and `jq`.

```bash
docker compose stop alert

API=http://localhost:8000/api/v1
TOKEN=$(curl -s $API/auth/sign-up -H 'Content-Type: application/json' \
  -d '{"email": "ann@example.com", "password": "correct horse", "name": "Ann"}' | jq -r .accessToken)
curl $API/payments -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" -H 'Idempotency-Key: first order' \
  -d '{"amount": 1250, "currency": "EUR", "source": "tok_visa"}'

docker compose start alert
```

The payment succeeds, and both emails arrive once `alert` is back. Send the payment again with the
same key, and the answer is the first payment.

Only the endpoints that need a stopped service return an error. If you stop `payment` and start a
report, the report waits until `payment` is back.

## Add your own event

This sends an email when a payment is declined. First, add the event and its data to `Events` in
[events.ts](server/libs/common/src/events.ts):

```ts
'payment.declined': { userId: string };
```

Then save it in the transaction that changes the payment, in `charge` in
[payment.controller.ts](server/apps/payment/src/payment.controller.ts):

```ts
if (count === 1 && status === 'declined') {
  await saveEvent(tx, 'payment.declined', { userId });
}
```

And handle it, here in [alert.events.ts](server/apps/alert/src/alert.events.ts):

```ts
@OnEvent('payment.declined')
explainDecline({ eventId, userId }: EventData<'payment.declined'>) {
  return this.send(eventId, userId, 'Your payment was declined', 'Please try another card.');
}
```

If the method throws, the event comes back later. The same event can also arrive twice, and `send`
uses the `eventId` to send only one email.

`alert` and `worker` can handle events. Another service also can with `eventQueue` in its `main.ts`.

## API

All paths start with `/api/v1`. Interactive documentation: http://localhost:8000/docs

| Endpoint | What it does |
|---|---|
| `POST /auth/sign-up` | Creates an account with `email`, `password` and `name`, and signs in |
| `POST /auth/sign-in` | Signs in with `email` and `password` |
| `POST /auth/refresh` | Replaces both tokens. Needs the `refreshToken`. |
| `POST /auth/sign-out` | Ends this login |
| `GET /me` | Shows your account |
| `POST /payments` | Pays, see below |
| `GET /payments` | Lists your payments |
| `GET /payments/{id}` | Shows a payment |
| `POST /payments/{id}/refund` | Gives back the full amount |
| `POST /reports` | Starts a report about all your payments |
| `GET /reports` | Lists your reports |
| `GET /reports/{id}` | Shows if a report is ready |
| `GET /reports/{id}/csv` | Downloads a report |
| `GET /notifications` | Lists the emails to you |
| `GET /health` | Shows that the gateway is running. Without `/api/v1`. |

- **Login:** all endpoints except the first three and `/health` need the header `Authorization: Bearer`
  with the `accessToken`, which works for 15 minutes. The `refreshToken` works once, within 30 days.
  If somebody uses it again, it may be stolen, so that login ends.
- **Payments** need an `amount` in cents, a `currency` (`USD`, `EUR`, `GBP` or `THB`), and a `source`:
  `tok_visa`, or `tok_declined` for a payment that fails. A `description` is optional. Set the header
  `Idempotency-Key` to a new text for each payment.
- **Lists** start with the newest. `limit` is 20 by default and at most 100. For the next page, set
  `before` to the last ID.

Errors are JSON with a `message`:

| Status | Reason |
|---|---|
| 400 | The request is not valid. The message can be a list of reasons. |
| 401 | The access token is missing or too old, or the email address or password is wrong |
| 404 | There is nothing at this address, or it belongs to somebody else |
| 409 | The email address already has an account, the key belongs to another payment, the payment cannot be refunded, or the report is not ready |
| 429 | Too many requests from your address. In one minute, it can sign up, sign in and refresh 10 times each, and send 100 other requests. |
| 503, 504 | A service that this endpoint needs is down |

## Settings

Lines in `.env` for Docker Compose (see [.env.example](.env.example)), or environment variables. All
of them are optional, and an empty one counts as missing. The deploy job in
[ci.yml](.github/workflows/ci.yml) fills them from the variables and secrets of the GitHub
repository.

| Variable | Default | Meaning |
|---|---|---|
| `JWT_SECRET` | random at each start | Signs the access tokens. Needs 32 characters or more. |
| `CORS_ORIGINS` | | Websites that can use the API from the browser, separated by commas, for example `https://example.com` |
| `TRUST_PROXY` | | Addresses of proxies that tell the address of the visitor in `X-Forwarded-For` |
| `SMTP_URL` | `smtp://localhost:1025` | Email server. In Docker Compose, the default is its own container, which only shows the emails. |
| `MAIL_FROM` | `nest-fastify <no-reply@localhost>` | Sender of the emails |
| `DATABASE_URL` | `postgresql://nest:nest@localhost:5432/nest` | Address of PostgreSQL. In Docker Compose, the default is its own container. |
| `RABBITMQ_URL` | `amqp://nest:nest@localhost:5672` | Address of RabbitMQ. In Docker Compose, the default is its own container. |
| `LOG_LEVEL` | `log` | How much the services write to the log: `fatal`, `error`, `warn`, `log`, `debug` or `verbose` |

Without Docker Compose, `HOST` is the address where the services listen, `localhost` by default.
`AUTH_URL`, `ALERT_URL`, `PAYMENT_URL` and `WORKER_URL` tell how they find each other, for example
`localhost:5001`.

## Putting it online

Docker Compose opens the ports on the computer itself only. For a public API, set these in `.env`,
with the output of `openssl rand -hex 32` as the secret:

```bash
JWT_SECRET=
TRUST_PROXY=uniquelocal
SMTP_URL=smtps://user:password@smtp.example.com
MAIL_FROM=Shop <shop@example.com>
```

Then put a proxy for HTTPS in front of port 8000. For [Caddy](https://caddyserver.com/), this
`Caddyfile` is enough:

```
api.example.com {
    reverse_proxy localhost:8000
}
```

Any other proxy must add the address of the visitor to `X-Forwarded-For`, and redirect HTTP to
HTTPS. Caddy does both by itself. `uniquelocal` stands for all private addresses, because the
requests of the proxy come from the network of Docker.

## Good to know

- **gRPC has no login.** Whoever reaches the ports 5001 to 5004 can read and change everything. Docker
  Compose does not open them.
- **The payments are not real.** A real provider goes into
  [fake-provider.ts](server/apps/payment/src/fake-provider.ts).
- **Nobody checks who owns an email address.** So the emails contain no text from users. Otherwise
  somebody could sign up with the address of a stranger, and use the service to send spam.
- **An email can arrive twice** if `alert` crashes after it sends the email, but before it saves that.
- **Nothing watches the dead letters.** To try one again, open the exchange `events` in the
  management page of RabbitMQ, and publish the payload with its `pattern` as the routing key.
- **The limits are in the memory of the gateway.** If you run it more than once, each one counts for
  itself.
- **The services behind the gateway share one database.** Each has its own tables, but all of them
  use the table `events`, where the events wait for RabbitMQ. The password of PostgreSQL and RabbitMQ
  is `nest`, and only your computer can reach them.

## Development

Needs [Node.js](https://nodejs.org/) 26, [Bun](https://bun.sh/), Docker and `make`.

```bash
make setup    # install the dependencies and generate the code
make dev      # all services. One starts again when its code changes.
make lint     # Biome and TypeScript
make test     # starts PostgreSQL, RabbitMQ and Mailpit
make smoke    # checks the services of make up or make dev
```

Run `make down` before `make dev`, because both use port 8000 and the same queues.

```
server/
  apps/
    api/           Endpoints, input checks, limits, and the login of each request
    auth/          Accounts and logins
    payment/       Payments, and the provider that is not real
    worker/        Reports
    alert/         Emails
  libs/common/     Settings, database, gRPC, events and health checks of the services
  proto/           What the services can ask each other
  prisma/          Tables
  test/            Tests, and the client of make smoke
```

After a change in `proto/` or `prisma/schema.prisma`, run `make setup` again. A change of the tables
also needs a migration: `bunx prisma migrate dev` in `server/` creates it.

The tests start all services with a real PostgreSQL and RabbitMQ, and stop some of them to see what
happens. They have their own database, queues and ports. CI also builds the image, starts everything,
and uses the API like a client.

Some packages stay on an older version: TypeScript on 6, because the Nest CLI needs it,
`@fastify/static` on 10, because NestJS needs it, and Prisma on 7, because version 8 is a rewrite
with another API.

## License

MIT, see [LICENSE](LICENSE).
