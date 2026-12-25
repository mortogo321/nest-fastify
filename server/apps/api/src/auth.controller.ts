import { AUTH_SERVICE_NAME, type AuthServiceClient, type Login } from '@app/proto/auth';
import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { map } from 'rxjs';
import { CurrentLogin, Public } from './auth.guard';
import { Refresh, SignIn, SignUp, Tokens, User } from './schemas';

/** Few tries for each address, because this is where somebody would guess passwords */
const LimitTries = () => RouteConfig({ rateLimit: { max: 10, timeWindow: 60_000 } });

@ApiTags('Account')
@Controller()
export class AuthController {
  constructor(@Inject(AUTH_SERVICE_NAME) private readonly auth: AuthServiceClient) {}

  @Post('auth/sign-up')
  @Public()
  @LimitTries()
  @ApiOperation({ summary: 'Creates an account, and signs in' })
  @ApiCreatedResponse({ standardSchema: Tokens })
  signUp(@Body({ schema: SignUp }) body: SignUp) {
    return this.auth.signUp(body);
  }

  @Post('auth/sign-in')
  @Public()
  @LimitTries()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: Tokens })
  signIn(@Body({ schema: SignIn }) body: SignIn) {
    return this.auth.signIn(body);
  }

  @Post('auth/refresh')
  @Public()
  @LimitTries()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Replaces both tokens. Using an old refresh token again ends the login.',
  })
  @ApiOkResponse({ standardSchema: Tokens })
  refresh(@Body({ schema: Refresh }) body: Refresh) {
    return this.auth.refresh(body);
  }

  @Post('auth/sign-out')
  @HttpCode(204)
  signOut(@CurrentLogin() { sessionId }: Login) {
    return this.auth.signOut({ sessionId }).pipe(map(() => undefined));
  }

  @Get('me')
  @ApiOkResponse({ standardSchema: User })
  me(@CurrentLogin() { userId }: Login) {
    return this.auth.getUser({ userId });
  }
}
