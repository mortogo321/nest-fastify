import { execFileSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';
import { rabbitmq } from './rabbitmq';

/** Creates the database and the part of RabbitMQ that only the tests use */
export default async function setup({ config: { env } }: TestProject) {
  execFileSync('bun', ['run', 'migrate'], { env: { ...process.env, ...env } });

  await rabbitmq('PUT', 'vhosts/test');
  // An event that failed comes back after 0.1 seconds, and is a dead letter after 4 seconds
  await rabbitmq('PUT', 'policies/test/quick-retries', {
    pattern: '^(alert|worker)$',
    'apply-to': 'quorum_queues',
    definition: { 'delayed-retry-min': 100, 'delayed-retry-max': 500, 'delivery-limit': 10 },
  });
}
