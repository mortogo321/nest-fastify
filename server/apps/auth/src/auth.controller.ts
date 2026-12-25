import { randomBytes } from 'node:crypto';
import { saveEvent } from '@app/common/events';
import { grpcError } from '@app/common/grpc';
import { PrismaService } from '@app/common/prisma';
import {
  type AuthServiceController,
  AuthServiceControllerMethods,
  type GetUserRequest,
  type RefreshRequest,
  type SignInRequest,
  type SignOutRequest,
  type SignUpRequest,
  type User,
  type ValidateTokenRequest,
} from '@app/proto/auth';
import { Controller } from '@nestjs/common';
import { GrpcStatus } from '@nestjs/microservices';
import { hash, verify } from 'argon2';
import { Sessions } from './sessions';

@Controller()
@AuthServiceControllerMethods()
export class AuthController implements AuthServiceController {
  private readonly unknownUserHash = hash(randomBytes(32));

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: Sessions,
  ) {}

  async signUp({ email, password, name }: SignUpRequest) {
    const passwordHash = await hash(password);
    return this.prisma.$transaction(async (tx) => {
      const [user] = await tx.user.createManyAndReturn({
        data: { email: email.toLowerCase(), name, passwordHash },
        skipDuplicates: true,
      });
      if (!user) {
        throw grpcError(GrpcStatus.ALREADY_EXISTS, 'This email address already has an account');
      }
      await saveEvent(tx, 'user.registered', { userId: user.id });
      return this.sessions.start(tx, user.id);
    });
  }

  async signIn({ email, password }: SignInRequest) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    // Also takes its time without a user. A quick answer would tell that there is no account.
    const isRight = await verify(user?.passwordHash ?? (await this.unknownUserHash), password);
    if (!user || !isRight) {
      throw grpcError(GrpcStatus.UNAUTHENTICATED, 'Wrong email address or password');
    }
    return this.sessions.start(this.prisma, user.id);
  }

  refresh({ refreshToken }: RefreshRequest) {
    return this.sessions.refresh(refreshToken);
  }

  async signOut({ sessionId }: SignOutRequest) {
    await this.sessions.end(sessionId);
    return {};
  }

  validateToken({ accessToken }: ValidateTokenRequest) {
    return this.sessions.validate(accessToken);
  }

  async getUser({ userId }: GetUserRequest): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw grpcError(GrpcStatus.NOT_FOUND, 'There is no such user');
    }
    const { id, email, name, createdAt } = user;
    return { id, email, name, createdAt: createdAt.toISOString() };
  }
}
