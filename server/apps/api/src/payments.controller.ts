import type { Login } from '@app/proto/auth';
import { PAYMENT_SERVICE_NAME, type PaymentServiceClient } from '@app/proto/payment';
import {
  BadRequestException,
  Body,
  Controller,
  createParamDecorator,
  type ExecutionContext,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentLogin } from './auth.guard';
import { Id, NewPayment, Page, Payment } from './schemas';

const IdempotencyKey = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const { headers } = context.switchToHttp().getRequest<FastifyRequest>();
  const key = headers['idempotency-key'];
  if (typeof key !== 'string' || key.length < 1 || key.length > 100) {
    throw new BadRequestException('The header Idempotency-Key must have 1 to 100 characters');
  }
  return key;
});

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(@Inject(PAYMENT_SERVICE_NAME) private readonly payments: PaymentServiceClient) {}

  @Post()
  @ApiOperation({
    summary: 'Charges tok_visa. A payment with tok_declined is saved too, but declined.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Any text. The same one returns the first payment again, instead of paying twice.',
  })
  @ApiCreatedResponse({ standardSchema: Payment })
  create(
    @CurrentLogin() { userId }: Login,
    @IdempotencyKey() idempotencyKey: string,
    @Body({ schema: NewPayment }) body: NewPayment,
  ) {
    return this.payments.createPayment({ ...body, userId, idempotencyKey });
  }

  @Get()
  @ApiOperation({ summary: 'Newest first' })
  @ApiOkResponse({ standardSchema: z.object({ payments: z.array(Payment) }) })
  list(@CurrentLogin() { userId }: Login, @Query({ schema: Page }) page: Page) {
    return this.payments.listPayments({ ...page, userId });
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: Payment })
  get(@CurrentLogin() { userId }: Login, @Param('id', { schema: Id }) id: string) {
    return this.payments.getPayment({ userId, id });
  }

  @Post(':id/refund')
  @HttpCode(200)
  @ApiOperation({ summary: 'Gives back the full amount' })
  @ApiOkResponse({ standardSchema: Payment })
  refund(@CurrentLogin() { userId }: Login, @Param('id', { schema: Id }) id: string) {
    return this.payments.refundPayment({ userId, id });
  }
}
