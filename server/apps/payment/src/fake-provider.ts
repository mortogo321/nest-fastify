import type { Payment } from '@app/prisma';
import { Injectable } from '@nestjs/common';

/**
 * Stands in for a payment provider like Stripe. A real one gets the ID of the payment as the
 * idempotency key, because both methods can run again for the same payment, after a crash.
 */
@Injectable()
export class FakeProvider {
  async charge({ source }: Payment) {
    return source === 'tok_declined' ? 'declined' : 'succeeded';
  }

  async refund(_payment: Payment) {}
}
