import 'dotenv/config';
import { createBusinessApiServer } from './http.js';
import { createDomainApi } from './domain-api.js';
import { createPrismaIdentityRepository } from './identity-repository.js';
import { prisma } from './prisma.js';

const host = process.env.API_HOST || '127.0.0.1';
const port = Number(process.env.API_PORT || 4000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('API_PORT must be an integer from 1 to 65535.');

const server = createBusinessApiServer({
  identity: createPrismaIdentityRepository(prisma),
  domain: createDomainApi(prisma),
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
