import { startService } from '@app/common/service';
import { PaymentModule } from './payment.module';

void startService('payment', PaymentModule, 8003);
