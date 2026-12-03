import { createBusinessApiHandler } from '../../src/server/http.js';
import { createDomainApi } from '../../src/server/domain-api.js';
import { createPrismaIdentityRepository } from '../../src/server/identity-repository.js';
import { prisma } from '../../src/server/prisma.js';

const handler = createBusinessApiHandler({
  identity: createPrismaIdentityRepository(prisma),
  domain: createDomainApi(prisma),
  async checkDatabase() {
    await prisma.$queryRaw`SELECT 1`;
  },
  logError(event) {
    process.stderr.write(`${JSON.stringify({ level: 'error', event: 'api.request_failed', ...event })}\n`);
  },
});

export default handler;
