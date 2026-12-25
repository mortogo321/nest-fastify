import { type ArgumentsHost, Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { GrpcStatus } from '@nestjs/microservices';

/** Errors that a service made for the user, with a text that the user may see */
const USER_ERRORS: Record<number, HttpStatus> = {
  [GrpcStatus.UNAUTHENTICATED]: HttpStatus.UNAUTHORIZED,
  [GrpcStatus.NOT_FOUND]: HttpStatus.NOT_FOUND,
  [GrpcStatus.ALREADY_EXISTS]: HttpStatus.CONFLICT,
  [GrpcStatus.FAILED_PRECONDITION]: HttpStatus.CONFLICT,
};

/** Turns the gRPC errors of the other services into HTTP errors */
@Catch()
export class GrpcErrorFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(GrpcErrorFilter.name);

  override catch(error: unknown, host: ArgumentsHost) {
    super.catch(this.toHttp(error), host);
  }

  private toHttp(error: unknown) {
    if (!(error instanceof Error && 'code' in error && 'details' in error)) {
      return error;
    }
    const { code, details } = error;
    const status = USER_ERRORS[code as GrpcStatus];
    if (status) {
      return new HttpException(String(details), status);
    }
    // The text would tell the addresses of the services
    this.logger.error(error);
    switch (code) {
      case GrpcStatus.UNAVAILABLE:
        return new HttpException('Please try again later', HttpStatus.SERVICE_UNAVAILABLE);
      case GrpcStatus.DEADLINE_EXCEEDED:
        return new HttpException('This took too long', HttpStatus.GATEWAY_TIMEOUT);
      default:
        return new HttpException('Internal server error', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
