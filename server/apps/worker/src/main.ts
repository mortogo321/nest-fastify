import { eventQueue } from '@app/common/events';
import { startService } from '@app/common/service';
import { WorkerModule } from './worker.module';

void startService('worker', WorkerModule, 8004, eventQueue('worker'));
