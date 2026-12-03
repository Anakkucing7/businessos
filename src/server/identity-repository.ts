import type { PrismaClient } from '../generated/prisma/client';
import type { IdentityRepository } from '../modules/identity/auth';

export function createPrismaIdentityRepository(client: PrismaClient): IdentityRepository {
  return {
    async findSessionByTokenHash(tokenHash, now) {
      return client.identitySession.findFirst({
        where: { tokenHash, revokedAt: null, expiresAt: { gt: now } },
        select: { userId: true, expiresAt: true, revokedAt: true },
      });
    },
    async findMembership(userId, organizationId) {
      return client.organizationMembership.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: {
          organizationId: true,
          role: true,
          organization: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, email: true, displayName: true } },
        },
      });
    },
  };
}
