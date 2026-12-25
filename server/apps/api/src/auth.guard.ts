import { AUTH_SERVICE_NAME, type AuthServiceClient, type Login } from '@app/proto/auth';
import {
  applyDecorators,
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiSecurity } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { firstValueFrom } from 'rxjs';

const PUBLIC = 'public';

/** This route works without a token. All others need one. */
export const Public = () => applyDecorators(SetMetadata(PUBLIC, true), ApiSecurity({}));

/** Who sends the request. Always take the user ID from here, never from the request itself. */
export const CurrentLogin = createParamDecorator(
  (_: unknown, context: ExecutionContext) => getRequest(context).login,
);

const getRequest = (context: ExecutionContext) =>
  context.switchToHttp().getRequest<FastifyRequest & { login?: Login }>();

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH_SERVICE_NAME) private readonly auth: AuthServiceClient,
  ) {}

  async canActivate(context: ExecutionContext) {
    if (this.reflector.get(PUBLIC, context.getHandler())) {
      return true;
    }
    const request = getRequest(context);
    const accessToken = request.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!accessToken) {
      throw new UnauthorizedException('Please sign in');
    }
    request.login = await firstValueFrom(this.auth.validateToken({ accessToken }));
    return true;
  }
}
