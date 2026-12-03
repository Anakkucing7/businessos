import 'dotenv/config';
import { createBusinessApiServer } from './http.js';
import { prisma } from './prisma.js';

const identity = {
  async findSessionByTokenHash(tokenHash: string, now: Date) {
    return prisma.identitySession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: now } },
      select: { userId: true, expiresAt: true, revokedAt: true },
    });
  },
  async findMembership(userId: string, organizationId: string) {
    const membership = await prisma.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: {
        organizationId: true,
        role: true,
        organization: { select: { id: true, name: true, slug: true } },
        user: { select: { id: true, email: true, displayName: true } },
      },
    });
    return membership;
  },
};

const host = process.env.API_HOST || '127.0.0.1';
const port = Number(process.env.API_PORT || 4000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('API_PORT must be an integer from 1 to 65535.');

const server = createBusinessApiServer({
  identity,
  async checkDatabase() {
    await prisma.$queryRaw`SELECT 1`;
  },
  logError(event) {
    process.stderr.write(`${JSON.stringify({ level: 'error', event: 'api.request_failed', ...event })}\n`);
  },
});

server.listen(port, host, () => {
  process.stdout.write(`BusinessOS API listening on http://${host}:${port}\n`);
});

let shuttingDown = false;
function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() => { void prisma.$disconnect().finally(() => { process.exitCode = 0; }); });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
