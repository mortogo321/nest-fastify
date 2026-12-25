import { Module } from '@nestjs/common';
import { FakeProvider } from './fake-provider';
import { PaymentController } from './payment.controller';

@Module({
  controllers: [PaymentController],
  providers: [FakeProvider],
})
export class PaymentModule {}
