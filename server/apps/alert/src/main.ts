import { eventQueue } from '@app/common/events';
import { startService } from '@app/common/service';
import { AlertModule } from './alert.module';

void startService('alert', AlertModule, 8002, eventQueue('alert'));
