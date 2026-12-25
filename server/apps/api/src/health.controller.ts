import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from './auth.guard';

@ApiExcludeController()
@Controller('health')
export class HealthController {
  /** Only about the gateway. If another service is down, the routes that need it return 503. */
  @Get()
  @Public()
  check() {
    return { status: 'ok' };
  }
}
