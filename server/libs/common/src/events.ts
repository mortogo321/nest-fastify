import { setTimeout } from 'node:timers/promises';
import type { Event, Prisma } from '@app/prisma';
import {
  applyDecorators,
  type CallHandler,
  type ExecutionContext,
  Injectable,
  Logger,
  type NestInterceptor,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  UseInterceptors,
} from '@nestjs/common';
import { EventPattern, type RmqContext, type RmqOptions, Transport } from '@nestjs/microservices';
import { connect } from 'amqp-connection-manager';
import type { ConfirmChannel } from 'amqplib';
import { tap } from 'rxjs';
import { config } from './config';
import { PrismaService } from './prisma';

/** All events, and what they carry */
export interface Events {
  'user.registered': { userId: string };
  'payment.succeeded': { userId: string; amount: number; currency: string };
  'payment.refunded': { userId: string; amount: number; currency: string };
  'report.requested': { reportId: string };
  'report.ready': { userId: string; reportId: string };
}

type EventType = keyof Events;

/** What a handler gets. An event can arrive twice, and then has the same ID. */
export type EventData<T extends EventType> = Events[T] & { eventId: string };

const EXCHANGE = 'events';
const DEAD_LETTERS = 'dead-letters';

/**
 * Saves an event in the transaction of the change that it is about. So a change never goes without
 * its event, even if RabbitMQ is down or the service stops right after the change.
 */
export async function saveEvent<T extends EventType>(
  tx: Prisma.TransactionClient,
  type: T,
  data: Events[T],
) {
  await tx.event.create({ data: { type, data } });
}

/** Sends the saved events to RabbitMQ, once a second */
@Injectable()
export class EventSender implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(EventSender.name);
  private readonly stopped = new AbortController();
  private loop?: Promise<void>;
  /** IDs of events that no queue wanted */
  private readonly returned = new Set<string>();

  private readonly connection = connect(config.RABBITMQ_URL)
    .on('connectFailed', ({ err }) => this.logger.error(err))
    .on('disconnect', ({ err }) => this.logger.error(err));

  private readonly channel = this.connection
    .createChannel({
      publishTimeout: 5_000,
      setup: async (channel: ConfirmChannel) => {
        await channel.assertExchange(EXCHANGE, 'topic');
        await channel.assertQueue(DEAD_LETTERS, {
          // By default, RabbitMQ drops a message that somebody looked at and put back 20 times
          arguments: { 'x-queue-type': 'quorum', 'x-delivery-limit': -1 },
        });
        channel.on('return', ({ properties }) => this.returned.add(properties.messageId));
      },
    })
    .on('error', (error) => this.logger.error(error));

  constructor(private readonly prisma: PrismaService) {}

  get isConnected() {
    return this.connection.isConnected();
  }

  onApplicationBootstrap() {
    this.loop = this.run();
  }

  async onModuleDestroy() {
    this.stopped.abort();
    await this.loop;
    await this.connection.close();
  }

  private async run() {
    const { signal } = this.stopped;
    while (!signal.aborted) {
      if (this.isConnected) {
        await this.sendEvents().catch((error) => this.logger.error(error));
      }
      await setTimeout(1_000, undefined, { signal }).catch(() => {});
    }
  }

  /** The events are only gone from the table when RabbitMQ has confirmed all of them */
  private sendEvents() {
    return this.prisma.$transaction(
      async (tx) => {
        // Skips the events that another service is sending right now. The ones that no queue wanted
        // go last, because many of them would hold up all others.
        const events = await tx.$queryRaw<Event[]>`
          DELETE FROM events
          WHERE id IN (SELECT id FROM events ORDER BY tries, id LIMIT 100 FOR UPDATE SKIP LOCKED)
          RETURNING id, type, data, tries`;
        await Promise.all(events.map((event) => this.publish(event)));

        // The queue of a service that has never run does not exist yet: try again later
        const unwanted = events
          .filter(({ id }) => this.returned.delete(id))
          .map((event) => ({ ...event, tries: event.tries + 1 }));
        if (unwanted.length > 0) {
          await tx.event.createMany({ data: unwanted as Prisma.EventCreateManyInput[] });
        }
      },
      { timeout: 15_000 },
    );
  }

  private publish({ id, type, data }: Event) {
    const message = { pattern: type, data: { ...(data as object), eventId: id } };
    return this.channel.publish(EXCHANGE, type, Buffer.from(JSON.stringify(message)), {
      messageId: id,
      persistent: true,
      mandatory: true,
    });
  }
}

/** The queue of a service. It gets all events that the service has a method for, see OnEvent. */
export function eventQueue(name: string): RmqOptions {
  return {
    transport: Transport.RMQ,
    options: {
      urls: [config.RABBITMQ_URL],
      exchange: EXCHANGE,
      wildcards: true,
      queue: name,
      queueOptions: {
        arguments: {
          'x-queue-type': 'quorum',
          // An event that failed comes back after 10 seconds, the next time after 20, and so on up
          // to 5 minutes. After 50 times, which takes 3 hours, it goes to the dead letters.
          'x-delayed-retry-type': 'failed',
          'x-delayed-retry-min': 10_000,
          'x-delayed-retry-max': 300_000,
          'x-delivery-limit': 50,
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': DEAD_LETTERS,
        },
      },
      noAck: false,
      // Events at the same time. Less than the 10 database connections of a service, because an
      // event can keep one busy for a while.
      prefetchCount: 5,
      gracefulShutdown: true,
    },
  };
}

/** Tells RabbitMQ if the event is done, or should come back later */
@Injectable()
class SettleEvent implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const rmq = context.switchToRpc().getContext<RmqContext>();
    const channel = rmq.getChannelRef();
    const message = rmq.getMessage();
    return next.handle().pipe(
      tap({
        complete: () => channel.ack(message),
        // Not nack, because RabbitMQ would not count it as a failure, and try forever
        error: () => channel.reject(message, true),
      }),
    );
  }
}

type EventHandler<T extends EventType> = (data: EventData<T>) => Promise<void>;

/** Calls the method for each event of this type. If it throws, the event comes back later. */
export function OnEvent<T extends EventType>(
  type: T,
): (target: object, name: string, method: TypedPropertyDescriptor<EventHandler<T>>) => void {
  return applyDecorators(EventPattern<string>(type, Transport.RMQ), UseInterceptors(SettleEvent));
}
