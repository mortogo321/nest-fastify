import { createHash, randomBytes, randomUUIDv7 } from 'node:crypto';
import { grpcError } from '@app/common/grpc';
import { PrismaService } from '@app/common/prisma';
import type { Prisma } from '@app/prisma';
import type { Login, Tokens } from '@app/proto/auth';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { GrpcStatus } from '@nestjs/microservices';
import { z } from 'zod';

const ACCESS_TOKEN_SECONDS = 15 * 60;
const SESSION_DAYS = 30;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

// It starts with the ID of the session, so an old token still tells which session it was for
const newRefreshToken = (sessionId: string) =>
  `${sessionId}.${randomBytes(32).toString('base64url')}`;

const sessionEnd = () => new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

const signedOut = () => grpcError(GrpcStatus.UNAUTHENTICATED, 'Please sign in');

/** A session is one login on one device. It ends 30 days after the last refresh. */
@Injectable()
export class Sessions {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async start(tx: Prisma.TransactionClient, userId: string) {
    await tx.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });

    const id = randomUUIDv7();
    const refreshToken = newRefreshToken(id);
    await tx.session.create({
      data: { id, userId, tokenHash: hash(refreshToken), expiresAt: sessionEnd() },
    });
    return this.tokens(userId, id, refreshToken);
  }

  async refresh(oldToken: string) {
    const [id = ''] = oldToken.split('.');
    if (!z.uuid().safeParse(id).success) {
      throw signedOut();
    }
    const refreshToken = newRefreshToken(id);
    const [session] = await this.prisma.session.updateManyAndReturn({
      where: { id, tokenHash: hash(oldToken), expiresAt: { gt: new Date() } },
      data: { tokenHash: hash(refreshToken), expiresAt: sessionEnd() },
    });
    if (!session) {
      // Somebody used this token before, so there are two copies of it. One may be stolen, and
      // nobody can tell which, so the session ends for both.
      await this.end(id);
      throw signedOut();
    }
    return this.tokens(session.userId, id, refreshToken);
  }

  async end(id: string) {
    await this.prisma.session.deleteMany({ where: { id } });
  }

  async validate(accessToken: string): Promise<Login> {
    const token = await this.jwt.verifyAsync<{ sid: string }>(accessToken).catch(() => undefined);
    // Looks for the session, because the token itself stays valid for a while after signing out
    const session = token && (await this.prisma.session.findUnique({ where: { id: token.sid } }));
    if (!session) {
      throw signedOut();
    }
    return { userId: session.userId, sessionId: session.id };
  }

  private async tokens(userId: string, sessionId: string, refreshToken: string): Promise<Tokens> {
    const accessToken = await this.jwt.signAsync(
      { sub: userId, sid: sessionId },
      { expiresIn: ACCESS_TOKEN_SECONDS },
    );
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS };
  }
}
