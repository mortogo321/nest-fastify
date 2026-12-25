import { saveEvent } from '@app/common/events';
import { grpcError } from '@app/common/grpc';
import { PrismaService } from '@app/common/prisma';
import type { Payment as PaymentRow } from '@app/prisma';
import {
  type CreatePaymentRequest,
  type ListPaymentsRequest,
  type Payment,
  type PaymentRequest,
  type PaymentServiceController,
  PaymentServiceControllerMethods,
} from '@app/proto/payment';
import { Controller } from '@nestjs/common';
import { GrpcStatus } from '@nestjs/microservices';
import { FakeProvider } from './fake-provider';

// gRPC only sends the fields that are in payment.proto
const toProto = ({ createdAt, ...payment }: PaymentRow): Payment => ({
  ...payment,
  createdAt: createdAt.toISOString(),
});

@Controller()
@PaymentServiceControllerMethods()
export class PaymentController implements PaymentServiceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: FakeProvider,
  ) {}

  async createPayment(request: CreatePaymentRequest) {
    const { userId, idempotencyKey, amount, currency, source, description } = request;
    await this.prisma.payment.createMany({ data: request, skipDuplicates: true });
    const payment = await this.prisma.payment.findUniqueOrThrow({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
    });
    if (
      payment.amount !== amount ||
      payment.currency !== currency ||
      payment.source !== source ||
      payment.description !== description
    ) {
      throw grpcError(GrpcStatus.ALREADY_EXISTS, 'This idempotency key is of another payment');
    }
    // It is new, or the service stopped before it knew the answer of the provider
    if (payment.status === 'pending') {
      return toProto(await this.charge(payment));
    }
    return toProto(payment);
  }

  async getPayment({ userId, id }: PaymentRequest) {
    const payment = await this.prisma.payment.findUnique({ where: { id, userId } });
    if (!payment) {
      throw grpcError(GrpcStatus.NOT_FOUND, 'There is no such payment');
    }
    return toProto(payment);
  }

  async listPayments({ userId, limit, before }: ListPaymentsRequest) {
    const payments = await this.prisma.payment.findMany({
      where: { userId, id: { lt: before } },
      orderBy: { id: 'desc' },
      take: limit,
    });
    return { payments: payments.map(toProto) };
  }

  async refundPayment({ userId, id }: PaymentRequest) {
    const payment = await this.prisma.$transaction(async (tx) => {
      // Of two refunds at once, the second waits here, and then finds nothing to refund
      const [refunded] = await tx.payment.updateManyAndReturn({
        where: { id, userId, status: 'succeeded' },
        data: { status: 'refunded' },
      });
      if (refunded) {
        await this.provider.refund(refunded);
        const { amount, currency } = refunded;
        await saveEvent(tx, 'payment.refunded', { userId, amount, currency });
      }
      return refunded;
    });
    if (!payment) {
      const { status } = await this.getPayment({ userId, id });
      throw grpcError(GrpcStatus.FAILED_PRECONDITION, `A ${status} payment cannot be refunded`);
    }
    return toProto(payment);
  }

  private async charge(payment: PaymentRow) {
    const { id, userId, amount, currency } = payment;
    const status = await this.provider.charge(payment);
    return this.prisma.$transaction(async (tx) => {
      // Of two requests with the same key at once, only the first finds a pending payment
      const { count } = await tx.payment.updateMany({
        where: { id, status: 'pending' },
        data: { status },
      });
      if (count === 1 && status === 'succeeded') {
        await saveEvent(tx, 'payment.succeeded', { userId, amount, currency });
      }
      return tx.payment.findUniqueOrThrow({ where: { id } });
    });
  }
}
