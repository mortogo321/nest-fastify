import { startService } from '@app/common/service';
import { AuthModule } from './auth.module';

void startService('auth', AuthModule, 8001);
